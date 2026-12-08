-- Prestige: combine three copies of the same Base, Foil or Holo card into one
-- card a level up. Three normal cards make a Prestige I, three Prestige I make
-- a Prestige II. Free copies and copies on the market can't be used.

alter table card_pulls add column if not exists prestige smallint not null default 0;
alter table card_pulls drop constraint if exists card_pulls_prestige_check;
alter table card_pulls add constraint card_pulls_prestige_check check (prestige between 0 and 2);
alter table card_pulls drop constraint if exists card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check check (pack in ('standard', 'premium', 'mythical', 'gift', 'prestige'));

-- Copies that can go into a combine: yours, not free, not on the market.
create or replace function public._card_spare(p_user uuid, p_card text, p_level int)
 returns setof card_pulls
 language sql stable security definer set search_path to 'public'
as $$
  select p.* from card_pulls p
   where p.user_id = p_user and p.card_id = p_card and p.prestige = p_level and p.pack != 'gift'
     and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')
   order by p.pulled_at;
$$;

create or replace function public.card_combine(p_card text, p_level int)
 returns jsonb
 language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); c card_catalogue; ids bigint[]; nid bigint;
begin
  if uid is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  select * into c from card_catalogue where id = p_card;
  if c.id is null or c.kind not in ('base', 'foil', 'holo') then raise exception 'Only Base, Foil and Holo cards can be prestiged'; end if;
  if p_level not in (0, 1) then raise exception 'That card is already at the top level'; end if;
  perform pg_advisory_xact_lock(hashtext('combine:' || uid::text || ':' || p_card));
  select array_agg(id) into ids from (select id from _card_spare(uid, p_card, p_level) limit 3) x;
  if coalesce(array_length(ids, 1), 0) < 3 then
    raise exception 'You need 3 % copies you own outright (not free and not on the market)',
      case p_level when 0 then 'normal' else 'Prestige I' end;
  end if;
  delete from card_pulls where id = any (ids);
  insert into card_pulls (user_id, card_id, serial, pack, prestige) values (uid, p_card, null, 'prestige', p_level + 1)
  returning id into nid;
  return jsonb_build_object('pull_id', nid, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
                            'info', c.info, 'prestige', p_level + 1);
end $$;
revoke execute on function public.card_combine(text, int) from public, anon;
grant execute on function public.card_combine(text, int) to authenticated;
revoke execute on function public._card_spare(uuid, text, int) from public, anon, authenticated;

-- The collection now says how many copies you have at each level, how many of
-- those can be combined, and your best level of each card.
drop function if exists public.card_collection();
create function public.card_collection()
 returns table(id text, kind text, player_slug text, name text, info jsonb, print_run integer, copies integer, serials integer[],
               first_pulled timestamptz, pulled_total integer, levels integer[], spare integer[], prestige integer)
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  return query
  select c.id, c.kind, c.player_slug, c.name, c.info, c.print_run,
         count(p.id)::int,
         coalesce(array_agg(p.serial order by p.serial) filter (where p.serial is not null), '{}'),
         min(p.pulled_at),
         (select count(*)::int from card_pulls a where a.card_id = c.id and a.pack != 'gift'),
         array[count(p.id) filter (where p.prestige = 0), count(p.id) filter (where p.prestige = 1), count(p.id) filter (where p.prestige = 2)]::int[],
         array[count(p.id) filter (where p.prestige = 0 and p.pack != 'gift' and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')),
               count(p.id) filter (where p.prestige = 1 and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')),
               0]::int[],
         coalesce(max(p.prestige), 0)::int
    from card_catalogue c
    left join card_pulls p on p.card_id = c.id and p.user_id = auth.uid()
   where c.active
   group by c.id;
end $$;
grant execute on function public.card_collection() to authenticated;

-- Copies and the market carry each copy's level.
do $$
declare d text;
begin
  select pg_get_functiondef('public.card_my_copies'::regproc) into d;
  if position('''gift'', p.pack = ''gift'',' in d) = 0 then raise exception 'card_my_copies has changed'; end if;
  execute replace(d, '''gift'', p.pack = ''gift'',', '''gift'', p.pack = ''gift'', ''prestige'', p.prestige,');

  select pg_get_functiondef('public.card_market'::regproc) into d;
  if position('''print_run'', c.print_run, ''serial'', p.serial)' in d) = 0 then raise exception 'card_market has changed'; end if;
  execute replace(d, '''print_run'', c.print_run, ''serial'', p.serial)', '''print_run'', c.print_run, ''serial'', p.serial, ''prestige'', p.prestige)');
end $$;
