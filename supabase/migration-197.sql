-- Squad Building Challenges (SBCs).
--
-- An SBC is a timed event with tiers. Each tier asks for some cards (its
-- requirements) and gives something back (its reward). The cards you hand in
-- are gone for good. Tier 1 must be done before tier 2 opens, and so on, and
-- each tier can be done once per account.
--
-- requirements: a list of slots, each one a set of cards that all match it:
--   { "label": "3 Holo cards", "count": 3,
--     "kinds": ["holo"],            -- any of these kinds (left out: any kind)
--     "min_prestige": 0, "max_prestige": 2,
--     "players": ["matt-duke"],     -- only these players' cards
--     "cards": ["legend:..."],      -- only these exact cards
--     "season": 2,                  -- only cards from this season
--     "numbered": true,             -- only numbered copies
--     "different_players": true }   -- no two cards of the same player
-- reward: { "label": "...", "tokens": 500, "cards": ["card id", ...],
--           "random": [{ "kinds": ["legend"], "count": 1 }] }
-- Reward cards don't need to be active, so a card can be SBC-only by leaving
-- it inactive (packs only drop active cards).
--
-- The page sends the cards slot by slot, so the database never has to guess
-- which card was meant for which slot.

alter table public.card_pulls drop constraint card_pulls_pack_check;
alter table public.card_pulls add constraint card_pulls_pack_check check (pack = any (array[
  'standard', 'premium', 'mythical', 'jumbo', 'pick', 'gift', 'prestige', 'sbc']));

create table public.card_sbcs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  blurb text not null default '',
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.card_sbc_tiers (
  sbc_id uuid not null references public.card_sbcs (id) on delete cascade,
  tier int not null check (tier >= 1),
  title text not null default '',
  blurb text not null default '',
  requirements jsonb not null default '[]',
  reward jsonb not null default '{}',
  primary key (sbc_id, tier)
);

create table public.card_sbc_done (
  sbc_id uuid not null,
  tier int not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  done_at timestamptz not null default now(),
  handed_in jsonb not null default '[]',
  got jsonb not null default '{}',
  primary key (sbc_id, tier, user_id),
  foreign key (sbc_id, tier) references public.card_sbc_tiers (sbc_id, tier) on delete cascade
);
create index card_sbc_done_user on public.card_sbc_done (user_id);

-- Only reached through the functions below.
alter table public.card_sbcs enable row level security;
alter table public.card_sbc_tiers enable row level security;
alter table public.card_sbc_done enable row level security;

-- Does a card match a slot?
create or replace function public._card_sbc_fits(p_slot jsonb, c card_catalogue, p card_pulls)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
  select (p_slot->'kinds' is null or jsonb_array_length(p_slot->'kinds') = 0 or p_slot->'kinds' ? c.kind)
     and (p_slot->'players' is null or jsonb_array_length(p_slot->'players') = 0 or p_slot->'players' ? c.player_slug)
     and (p_slot->'cards' is null or jsonb_array_length(p_slot->'cards') = 0 or p_slot->'cards' ? c.id)
     and coalesce(p.prestige, 0) >= coalesce((p_slot->>'min_prestige')::int, 0)
     and coalesce(p.prestige, 0) <= coalesce((p_slot->>'max_prestige')::int, 2)
     and (p_slot->>'season' is null or coalesce((c.info->>'season')::int, 1) = (p_slot->>'season')::int)
     and (not coalesce((p_slot->>'numbered')::boolean, false) or p.serial is not null);
$function$;

-- Give one card to an account, with the next free number if it's numbered.
-- Returns null if a numbered run has none left.
create or replace function public._card_grant(p_user uuid, p_card text, p_pack text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare c card_catalogue; v_serial int; v_id bigint;
begin
  select * into c from card_catalogue where id = p_card;
  if c.id is null then raise exception 'There''s no card %', p_card; end if;
  if c.print_run is not null then
    perform pg_advisory_xact_lock(hashtext('card:' || c.id));
    select min(n) into v_serial from generate_series(1, c.print_run) n where not exists (select 1 from card_pulls cp where cp.card_id = c.id and cp.serial = n);
    if v_serial is null then return null; end if;
  elsif coalesce((c.info->>'numbered')::boolean, false) then
    perform pg_advisory_xact_lock(hashtext('card:' || c.id));
    select coalesce(max(cp.serial), 0) + 1 into v_serial from card_pulls cp where cp.card_id = c.id;
  end if;
  insert into card_pulls (user_id, card_id, serial, pack) values (p_user, c.id, v_serial, p_pack) returning id into v_id;
  return jsonb_build_object('pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
    'info', c.info, 'serial', v_serial, 'print_run', c.print_run, 'prestige', 0);
end $function$;
revoke all on function public._card_grant(uuid, text, text) from public, anon, authenticated;

-- Every SBC running now (super admins also see ones that haven't started or
-- have ended), with your progress.
create or replace function public.card_sbc_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); sup boolean := is_super();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id, 'title', s.title, 'blurb', s.blurb, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
             'live', now() between s.starts_at and s.ends_at,
             'tiers', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'tier', t.tier, 'title', t.title, 'blurb', t.blurb,
                        'requirements', t.requirements, 'reward', t.reward,
                        'reward_cards', coalesce((select jsonb_agg(to_jsonb(cc) - 'active' - 'created_at') from card_catalogue cc
                                                   where t.reward->'cards' ? cc.id), '[]'),
                        'done', d.done_at is not null, 'done_at', d.done_at,
                        'locked', t.tier > 1 and not exists (select 1 from card_sbc_done d2 where d2.sbc_id = s.id and d2.tier = t.tier - 1 and d2.user_id = uid))
                      order by t.tier)
                 from card_sbc_tiers t
                 left join card_sbc_done d on d.sbc_id = t.sbc_id and d.tier = t.tier and d.user_id = uid
                where t.sbc_id = s.id), '[]'))
           order by s.ends_at)
      from card_sbcs s
     where (now() between s.starts_at and s.ends_at) or sup), '[]');
end $function$;

-- Hand in cards for a tier. p_slots: one list of pull ids per slot, in the
-- tier's order.
create or replace function public.card_sbc_submit(p_sbc uuid, p_tier int, p_slots jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  s card_sbcs; t card_sbc_tiers;
  slot jsonb; ids bigint[]; all_ids bigint[] := '{}'; i int;
  bad int; n int;
  got jsonb := '[]'; g jsonb; r jsonb; cid text; k int;
  v_tokens bigint := 0; bal bigint;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select * into s from card_sbcs where id = p_sbc;
  if s.id is null then raise exception 'That challenge has gone'; end if;
  if now() < s.starts_at then raise exception 'That challenge hasn''t started yet'; end if;
  if now() > s.ends_at then raise exception 'That challenge has ended'; end if;
  select * into t from card_sbc_tiers where sbc_id = s.id and tier = p_tier;
  if t.sbc_id is null then raise exception 'That tier has gone'; end if;
  if jsonb_array_length(t.requirements) = 0 then raise exception 'That tier isn''t open yet'; end if;
  perform pg_advisory_xact_lock(hashtext('sbc:' || uid::text));
  if exists (select 1 from card_sbc_done where sbc_id = s.id and tier = p_tier and user_id = uid) then raise exception 'You''ve already done this tier'; end if;
  if p_tier > 1 and not exists (select 1 from card_sbc_done where sbc_id = s.id and tier = p_tier - 1 and user_id = uid) then
    raise exception 'Finish tier % first', p_tier - 1;
  end if;
  if jsonb_typeof(p_slots) != 'array' or jsonb_array_length(p_slots) != jsonb_array_length(t.requirements) then
    raise exception 'Fill every slot first';
  end if;

  perform card_market_settle();
  perform 1 from accounts where user_id = uid for update;

  for i in 0 .. jsonb_array_length(t.requirements) - 1 loop
    slot := t.requirements->i;
    select coalesce(array_agg(distinct x::bigint), '{}') into ids from jsonb_array_elements_text(p_slots->i) x;
    if cardinality(ids) != coalesce((slot->>'count')::int, 1) then
      raise exception '% needs % card(s)', coalesce(slot->>'label', 'Slot ' || (i + 1)), coalesce((slot->>'count')::int, 1);
    end if;
    if ids && all_ids then raise exception 'A card can only go in one slot'; end if;
    all_ids := all_ids || ids;
  end loop;

  perform 1 from card_pulls where id = any (all_ids) order by id for update;
  if (select count(*) from _card_tradeable(uid) where id = any (all_ids)) != cardinality(all_ids) then
    raise exception 'Only cards you own outright can be handed in (not free copies, and not ones on the market)';
  end if;

  for i in 0 .. jsonb_array_length(t.requirements) - 1 loop
    slot := t.requirements->i;
    select array_agg(x::bigint) into ids from jsonb_array_elements_text(p_slots->i) x;
    select count(*) filter (where not _card_sbc_fits(slot, c, p)) into bad
      from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = any (ids);
    if bad > 0 then raise exception 'Some cards don''t fit %', coalesce(slot->>'label', 'slot ' || (i + 1)); end if;
    if coalesce((slot->>'different_players')::boolean, false) then
      select count(*) - count(distinct c.player_slug) into n from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = any (ids);
      if n > 0 then raise exception '% needs different players', coalesce(slot->>'label', 'Slot ' || (i + 1)); end if;
    end if;
  end loop;

  -- What they handed in, kept for the record.
  select coalesce(jsonb_agg(jsonb_build_object('card_id', p.card_id, 'serial', p.serial, 'prestige', p.prestige)), '[]') into r
    from card_pulls p where p.id = any (all_ids);
  perform _card_trades_void(all_ids);
  delete from card_pulls where id = any (all_ids);

  -- The reward.
  for cid in select jsonb_array_elements_text(coalesce(t.reward->'cards', '[]')) loop
    g := _card_grant(uid, cid, 'sbc');
    if g is null then raise exception 'The reward card has run out, so nothing was handed in'; end if;
    got := got || jsonb_build_array(g);
  end loop;
  for slot in select * from jsonb_array_elements(coalesce(t.reward->'random', '[]')) loop
    for k in 1 .. coalesce((slot->>'count')::int, 1) loop
      select cc.id into cid from card_catalogue cc
       where cc.active and (slot->'kinds' is null or slot->'kinds' ? cc.kind)
         and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id) < cc.print_run)
       order by random() limit 1;
      if cid is null then raise exception 'There are no reward cards left, so nothing was handed in'; end if;
      got := got || jsonb_build_array(_card_grant(uid, cid, 'sbc'));
    end loop;
  end loop;
  v_tokens := coalesce((t.reward->>'tokens')::bigint, 0);
  update accounts set tokens = tokens + v_tokens where user_id = uid returning tokens into bal;

  insert into card_sbc_done (sbc_id, tier, user_id, handed_in, got)
  values (s.id, p_tier, uid, r, jsonb_build_object('cards', got, 'tokens', v_tokens));
  return jsonb_build_object('cards', got, 'tokens', v_tokens, 'balance', bal);
end $function$;

-- Super admins: make or change an SBC and its tiers in one go. Tiers not in
-- p_tiers are removed, unless someone has already done them.
create or replace function public.super_sbc_save(p_id uuid, p_title text, p_blurb text, p_starts timestamptz, p_ends timestamptz, p_tiers jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid; t jsonb;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give it a title'; end if;
  if p_ends <= p_starts then raise exception 'It has to end after it starts'; end if;
  if p_id is null then
    insert into card_sbcs (title, blurb, starts_at, ends_at) values (trim(p_title), coalesce(p_blurb, ''), p_starts, p_ends) returning id into v_id;
  else
    update card_sbcs set title = trim(p_title), blurb = coalesce(p_blurb, ''), starts_at = p_starts, ends_at = p_ends where id = p_id returning id into v_id;
    if v_id is null then raise exception 'That challenge has gone'; end if;
  end if;
  if exists (select 1 from card_sbc_done d where d.sbc_id = v_id
              and d.tier not in (select (x->>'tier')::int from jsonb_array_elements(coalesce(p_tiers, '[]')) x)) then
    raise exception 'A tier someone has already done can''t be removed';
  end if;
  delete from card_sbc_tiers where sbc_id = v_id
     and tier not in (select (x->>'tier')::int from jsonb_array_elements(coalesce(p_tiers, '[]')) x);
  for t in select * from jsonb_array_elements(coalesce(p_tiers, '[]')) loop
    insert into card_sbc_tiers (sbc_id, tier, title, blurb, requirements, reward)
    values (v_id, (t->>'tier')::int, coalesce(t->>'title', ''), coalesce(t->>'blurb', ''), coalesce(t->'requirements', '[]'), coalesce(t->'reward', '{}'))
    on conflict (sbc_id, tier) do update set title = excluded.title, blurb = excluded.blurb, requirements = excluded.requirements, reward = excluded.reward;
  end loop;
  return v_id;
end $function$;

create or replace function public.super_sbc_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  delete from card_sbcs where id = p_id;
end $function$;

revoke all on function public.card_sbc_list(), public.card_sbc_submit(uuid, int, jsonb),
  public.super_sbc_save(uuid, text, text, timestamptz, timestamptz, jsonb), public.super_sbc_delete(uuid) from public, anon;
grant execute on function public.card_sbc_list(), public.card_sbc_submit(uuid, int, jsonb),
  public.super_sbc_save(uuid, text, text, timestamptz, timestamptz, jsonb), public.super_sbc_delete(uuid) to authenticated;

-- The first one: Legends SBC, from now until Monday's PC. The tiers are
-- placeholders until the details are in, and nobody can do one with no
-- requirements set (the page shows "Coming soon").
insert into public.card_sbcs (title, blurb, starts_at, ends_at)
values ('Legends SBC', 'Three tiers. Finish each one to open the next.', now(), '2026-12-14 19:00 Europe/London');
insert into public.card_sbc_tiers (sbc_id, tier, title)
select id, x, 'Tier ' || x from public.card_sbcs, generate_series(1, 3) x where title = 'Legends SBC';
