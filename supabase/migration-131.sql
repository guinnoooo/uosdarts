-- Trading cards, trial version. Only super admins can open packs or see a
-- collection for now, and every pack is free.
--
-- card_catalogue is every card that exists. Base, Foil and Holo are made for
-- everyone who has played a finished match in a competition this calendar
-- year (friendlies don't count), apart from players who have a Legend card.
-- Those rows are added by card_sync_roster(), which the cards page runs when
-- it loads, so new players get cards without another migration. Rows are
-- never removed, so a card someone owns keeps working in January.
--
-- Everything else (Legend, Moments, Stage Winner, Signature, 1 of 1) is added
-- by hand below. print_run caps how many can ever be pulled: Moments 25,
-- Signature 10, 1 of 1 one. Null means no cap.
--
-- Packs are rolled in the database, so the odds and print runs can't be
-- changed from the browser.

create table if not exists public.card_catalogue (
  id text primary key,
  kind text not null check (kind in ('base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one')),
  player_slug text not null,
  name text not null,
  info jsonb not null default '{}'::jsonb,
  print_run integer check (print_run is null or print_run > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.card_pulls (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id text not null references public.card_catalogue(id),
  serial integer,
  pack text not null check (pack in ('standard', 'premium', 'mythical')),
  pulled_at timestamptz not null default now(),
  unique (card_id, serial)
);
create index if not exists card_pulls_user_idx on public.card_pulls (user_id);
create index if not exists card_pulls_card_idx on public.card_pulls (card_id);

-- No policies: the functions below are the only way in.
alter table public.card_catalogue enable row level security;
alter table public.card_pulls enable row level security;

-- ------------------------------------------------------------ the roster

create or replace function public._card_sync_roster()
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  insert into card_catalogue (id, kind, player_slug, name)
  select k || ':' || p.slug, k, p.slug, p.name
    from players p
    cross join unnest(array['base', 'foil', 'holo']) k
   where p.slug is not null
     and not exists (select 1 from card_catalogue l where l.kind = 'legend' and l.player_slug = p.slug)
     and exists (
       select 1 from matches m join tournaments t on t.id = m.tournament_id
        where m.status = 'complete'
          and t.starts_at >= date_trunc('year', now())
          and not t.is_friendly and t.deleted_at is null
          and p.id in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id)))
  on conflict (id) do update set name = excluded.name
   where card_catalogue.name is distinct from excluded.name;
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public._card_sync_roster() from public, anon, authenticated;

create or replace function public.card_sync_roster()
returns integer
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  return _card_sync_roster();
end $function$;

-- ------------------------------------------------------------ opening a pack

-- Standard: 5 cards, each Base 70%, Foil 20%, Holo 8%, chase card 2%.
-- Premium: 4 of those, then one Holo (75%) or chase card (25%).
-- Mythical: 3 cards, two Holo-or-chase slots and one guaranteed chase card.
-- A chase card picks its type by weight (Legend 30, Stage Winner 25,
-- Moments 20, Signature 17, 1 of 1 8) among cards with stock left, then a
-- card of that type at random.
create or replace function public.card_open_pack(p_pack text)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_slots text[];
  v_slot text;
  v_kind text;
  r double precision;
  c card_catalogue;
  v_cid text;
  v_serial int;
  v_id bigint;
  v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  v_slots := case p_pack
    when 'standard' then array['std', 'std', 'std', 'std', 'std']
    when 'premium' then array['std', 'std', 'std', 'std', 'hi']
    when 'mythical' then array['hi', 'hi', 'chase']
  end;
  if v_slots is null then raise exception 'Unknown pack'; end if;

  foreach v_slot in array v_slots loop
    r := random();
    v_kind := case v_slot
      when 'std' then case when r < 0.70 then 'base' when r < 0.90 then 'foil' when r < 0.98 then 'holo' else 'chase' end
      when 'hi' then case when r < 0.75 then 'holo' else 'chase' end
      else 'chase'
    end;
    c := null;
    v_cid := null;

    if v_kind = 'chase' then
      select x.id into v_cid from (
        select cc.id, cc.kind, count(*) over (partition by cc.kind) as n_kind
          from card_catalogue cc
         where cc.active and cc.kind in ('legend', 'moments', 'stage-winner', 'signature', 'one-of-one')
           and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id) < cc.print_run)
      ) x
      order by -ln(1 - random()) * x.n_kind / (case x.kind when 'legend' then 30 when 'stage-winner' then 25
                                                  when 'moments' then 20 when 'signature' then 17 else 8 end)
      limit 1;
      if v_cid is null then v_kind := 'holo';
      else select * into c from card_catalogue where card_catalogue.id = v_cid; end if;
    end if;

    if c.id is null then
      select * into c from card_catalogue where active and kind = v_kind order by random() limit 1;
    end if;
    if c.id is null then
      select * into c from card_catalogue where active and kind = 'base' order by random() limit 1;
    end if;
    if c.id is null then raise exception 'There are no cards to pull yet'; end if;

    v_serial := null;
    if c.print_run is not null then
      -- One pull at a time per numbered card, so two packs can't share a number.
      perform pg_advisory_xact_lock(hashtext('card:' || c.id));
      select coalesce(max(serial), 0) + 1 into v_serial from card_pulls where card_id = c.id;
      if v_serial > c.print_run then
        select * into c from card_catalogue where active and kind = 'legend' order by random() limit 1;
        v_serial := null;
      end if;
    end if;

    insert into card_pulls (user_id, card_id, serial, pack) values (auth.uid(), c.id, v_serial, p_pack)
    returning id into v_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
      'info', c.info, 'serial', v_serial, 'print_run', c.print_run));
  end loop;
  return v_out;
end $function$;

-- ------------------------------------------------------------ the collection

-- Every card in the set, with how many of each the caller owns and the
-- numbers on their copies, so the page can show the gaps too.
create or replace function public.card_collection()
returns table (id text, kind text, player_slug text, name text, info jsonb, print_run integer,
               copies integer, serials integer[], first_pulled timestamptz, pulled_total integer)
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  return query
  select c.id, c.kind, c.player_slug, c.name, c.info, c.print_run,
         count(p.id)::int,
         coalesce(array_agg(p.serial order by p.serial) filter (where p.serial is not null), '{}'),
         min(p.pulled_at),
         (select count(*)::int from card_pulls a where a.card_id = c.id)
    from card_catalogue c
    left join card_pulls p on p.card_id = c.id and p.user_id = auth.uid()
   where c.active
   group by c.id;
end $function$;

-- Clears the caller's own pulls, so the trial can start again. Numbered
-- cards go back into the pool.
create or replace function public.card_reset_trial()
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  if not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  delete from card_pulls where user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.card_sync_roster() from public, anon;
revoke all on function public.card_open_pack(text) from public, anon;
revoke all on function public.card_collection() from public, anon;
revoke all on function public.card_reset_trial() from public, anon;
grant execute on function public.card_sync_roster() to authenticated;
grant execute on function public.card_open_pack(text) to authenticated;
grant execute on function public.card_collection() to authenticated;
grant execute on function public.card_reset_trial() to authenticated;

-- ------------------------------------------------------------ the special cards

insert into public.card_catalogue (id, kind, player_slug, name, info, print_run) values
  ('legend:adam-warner', 'legend', 'adam-warner', 'Adam Warner', '{}', null),
  ('legend:conall-doughty', 'legend', 'conall-doughty', 'Conall Doughty', '{}', null),
  ('legend:lewis-forrest', 'legend', 'lewis-forrest', 'Lewis Forrest', '{}', null),
  ('legend:luke-davies', 'legend', 'luke-davies', 'Luke Davies', '{}', null),
  ('legend:matt-watts', 'legend', 'matt-watts', 'Matt Watts', '{}', null),
  ('moments:jonny-stevens--ham-cup', 'moments', 'jonny-stevens', 'Jonny Stevens',
    '{"key": "ham-cup", "title": "Ham Cup Champion", "sub": "Ham Cup 2025/26"}', 25),
  ('moments:mikey-guinness--92ave', 'moments', 'mikey-guinness', 'Mikey Guinness',
    '{"key": "92ave", "title": "92 Average"}', 25),
  ('stage-winner:matt-watts', 'stage-winner', 'matt-watts', 'Matt Watts',
    '{"event": "Dartsity 2024", "score": "3–1", "opponent": "Filip Brom", "result": "UoS won 7–0"}', null)
on conflict (id) do nothing;

insert into public.card_catalogue (id, kind, player_slug, name, print_run)
select 'signature:' || slug, 'signature', slug, name, 10 from public.players
 where slug in ('luke-egan', 'max-halder', 'dan-wells', 'ed-browne', 'ben-ocallaghan',
                'jack-newton', 'james-henderson', 'nathan-hennessy')
on conflict (id) do nothing;

insert into public.card_catalogue (id, kind, player_slug, name, print_run)
select 'one-of-one:' || slug, 'one-of-one', slug, name, 1 from public.players
 where slug in ('sam-tookey', 'mike-britland', 'aidan-garratt', 'barney-chaudhry', 'dan-campbell', 'mikey-guinness')
on conflict (id) do nothing;

select public._card_sync_roster();
