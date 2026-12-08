-- Cards open to everyone. Any signed-in, unblocked account can see its
-- collection, prestige cards and use the market. Pack sales stay off until a
-- super admin switches them on (card_settings.packs_open). Every card from the
-- trial is wiped, the super admins' free copies go, and so does the trial's
-- reset button. Super admins can look at anyone's collection.

create table if not exists card_settings (key text primary key, value jsonb not null);
alter table card_settings enable row level security;
revoke all on card_settings from anon, authenticated;
insert into card_settings (key, value) values ('packs_open', 'false') on conflict (key) do nothing;

-- Who can play: signed in, with an account, not blocked.
create or replace function public.card_player() returns boolean
 language sql stable security definer set search_path to 'public'
as $$ select auth.uid() is not null and exists (select 1 from accounts where user_id = auth.uid() and not banned) $$;

-- Swap the trial's super admin check for that in every player-facing function.
do $$
declare f text; d text;
begin
  foreach f in array array['card_bid', 'card_buy_now', 'card_cancel_listing', 'card_combine', 'card_list',
                           'card_market', 'card_my_copies', 'card_open_pack', 'card_shop'] loop
    select pg_get_functiondef(('public.' || f)::regproc) into d;
    if d !~ 'if [^\n]*is_super\(\) then raise exception ''Trading cards are in a closed trial''; end if;' then
      raise exception '% has changed', f;
    end if;
    execute regexp_replace(d, 'if [^\n]*is_super\(\) then raise exception ''Trading cards are in a closed trial''; end if;',
                           'if not card_player() then raise exception ''Log in to collect cards''; end if;');
  end loop;

  -- Packs only while sales are on.
  select pg_get_functiondef('public.card_open_pack'::regproc) into d;
  execute replace(d, 'if not card_player() then raise exception ''Log in to collect cards''; end if;',
    'if not card_player() then raise exception ''Log in to collect cards''; end if;
  if not coalesce((select value = ''true''::jsonb from card_settings where key = ''packs_open''), false) then
    raise exception ''Packs aren''''t on sale yet'';
  end if;');

  -- The shop says whether packs are on sale.
  select pg_get_functiondef('public.card_shop'::regproc) into d;
  if position('''tokens'', (select tokens' in d) = 0 then raise exception 'card_shop has changed'; end if;
  execute replace(d, '''tokens'', (select tokens',
    '''packs_open'', coalesce((select value = ''true''::jsonb from card_settings where key = ''packs_open''), false),
    ''tokens'', (select tokens');
end $$;

-- A collection for any one person; card_collection is yours, and super admins
-- can ask for anyone's.
create or replace function public._card_collection_for(p_uid uuid)
 returns table(id text, kind text, player_slug text, name text, info jsonb, print_run integer, copies integer, serials integer[],
               first_pulled timestamptz, pulled_total integer, levels integer[], spare integer[], prestige integer)
 language sql stable security definer set search_path to 'public'
as $$
  select c.id, c.kind, c.player_slug, c.name, c.info, c.print_run,
         count(p.id)::int,
         coalesce(array_agg(p.serial order by p.serial) filter (where p.serial is not null), '{}'),
         min(p.pulled_at),
         (select count(*)::int from card_pulls a where a.card_id = c.id),
         array[count(p.id) filter (where p.prestige = 0), count(p.id) filter (where p.prestige = 1), count(p.id) filter (where p.prestige = 2)]::int[],
         array[count(p.id) filter (where p.prestige = 0 and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')),
               count(p.id) filter (where p.prestige = 1 and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')),
               0]::int[],
         coalesce(max(p.prestige), 0)::int
    from card_catalogue c
    left join card_pulls p on p.card_id = c.id and p.user_id = p_uid
   where c.active
   group by c.id;
$$;
revoke execute on function public._card_collection_for(uuid) from public, anon, authenticated;

drop function if exists public.card_collection();
create function public.card_collection()
 returns table(id text, kind text, player_slug text, name text, info jsonb, print_run integer, copies integer, serials integer[],
               first_pulled timestamptz, pulled_total integer, levels integer[], spare integer[], prestige integer)
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  return query select * from _card_collection_for(auth.uid());
end $$;

create or replace function public.super_card_collection(p_user uuid)
 returns table(id text, kind text, player_slug text, name text, info jsonb, print_run integer, copies integer, serials integer[],
               first_pulled timestamptz, pulled_total integer, levels integer[], spare integer[], prestige integer)
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return query select * from _card_collection_for(p_user);
end $$;

-- Everyone who has cards, most first.
create or replace function public.super_card_collectors()
 returns table(user_id uuid, display_name text, cards integer, distinct_cards integer)
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return query
  select a.user_id, a.display_name, count(p.id)::int, count(distinct p.card_id)::int
    from card_pulls p join accounts a on a.user_id = p.user_id
   group by a.user_id, a.display_name
   order by count(p.id) desc, a.display_name;
end $$;

-- Pack sales on or off.
create or replace function public.super_set_packs_open(p_open boolean)
 returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  insert into card_settings (key, value) values ('packs_open', to_jsonb(coalesce(p_open, false)))
  on conflict (key) do update set value = excluded.value;
end $$;

revoke execute on function public.card_player() from public, anon;
grant execute on function public.card_player() to authenticated;
revoke execute on function public.card_collection() from public, anon;
grant execute on function public.card_collection() to authenticated;
revoke execute on function public.super_card_collection(uuid) from public, anon;
grant execute on function public.super_card_collection(uuid) to authenticated;
revoke execute on function public.super_card_collectors() from public, anon;
grant execute on function public.super_card_collectors() to authenticated;
revoke execute on function public.super_set_packs_open(boolean) from public, anon;
grant execute on function public.super_set_packs_open(boolean) to authenticated;

-- No more free copies for super admins, and no trial reset.
drop trigger if exists card_catalogue_gift on card_catalogue;
drop function if exists public.card_gift_to_supers();
drop function if exists public.card_reset_trial();

-- Wipe the trial: every listing (open bids are handed back by the refund
-- trigger), then every card anyone holds, free copies included.
delete from card_listings;
delete from card_pulls;
