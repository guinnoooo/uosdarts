-- SBCs: prestiged cards, and a choice of reward.
--
-- A reward card can now be given at a prestige level, and a reward can let
-- the player pick some cards from a set list:
--   "cards":  ["legend:matt-duke", {"card": "holo:liam-english", "prestige": 2}]
--   "random": [{"kinds": ["legend"], "count": 1, "prestige": 1}]
--   "choose": {"count": 1, "from": ["legend:matt-duke", {"card": "legend:dan-wells", "prestige": 1}]}
-- A plain card id means no prestige. A slot can also ask for an exact
-- prestige level with "prestige": 1 (min_prestige and max_prestige still work).

-- A reward entry, as a card id and a prestige level.
create or replace function public._card_sbc_entry(p jsonb)
returns table(card_id text, prestige int)
language sql
immutable
as $function$
  select case when jsonb_typeof(p) = 'string' then p #>> '{}' else p->>'card' end,
         case when jsonb_typeof(p) = 'string' then 0 else least(2, greatest(0, coalesce((p->>'prestige')::int, 0))) end;
$function$;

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
     and (p_slot->>'prestige' is null or coalesce(p.prestige, 0) = (p_slot->>'prestige')::int)
     and (p_slot->>'season' is null or coalesce((c.info->>'season')::int, 1) = (p_slot->>'season')::int)
     and (not coalesce((p_slot->>'numbered')::boolean, false) or p.serial is not null);
$function$;

drop function public._card_grant(uuid, text, text);
create function public._card_grant(p_user uuid, p_card text, p_pack text, p_prestige int default 0)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare c card_catalogue; v_serial int; v_id bigint; v_pr int := least(2, greatest(0, coalesce(p_prestige, 0)));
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
  insert into card_pulls (user_id, card_id, serial, pack, prestige) values (p_user, c.id, v_serial, p_pack, v_pr) returning id into v_id;
  return jsonb_build_object('pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
    'info', c.info, 'serial', v_serial, 'print_run', c.print_run, 'prestige', v_pr);
end $function$;
revoke all on function public._card_grant(uuid, text, text, int) from public, anon, authenticated;

-- The cards a list of reward entries names, with their prestige and place.
create or replace function public._card_sbc_cards(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(jsonb_agg((to_jsonb(cc) - 'active' - 'created_at') || jsonb_build_object('prestige', e.prestige, 'option', x.n - 1) order by x.n), '[]')
    from jsonb_array_elements(coalesce(p, '[]')) with ordinality x(v, n)
    cross join lateral _card_sbc_entry(x.v) e
    join card_catalogue cc on cc.id = e.card_id;
$function$;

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
                        'reward_cards', _card_sbc_cards(t.reward->'cards'),
                        'choice_cards', _card_sbc_cards(t.reward->'choose'->'from'),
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

-- p_choice: which of the "choose" cards they picked, counted from 0.
drop function public.card_sbc_submit(uuid, int, jsonb);
create function public.card_sbc_submit(p_sbc uuid, p_tier int, p_slots jsonb, p_choice jsonb default '[]')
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
  got jsonb := '[]'; g jsonb; r jsonb; cid text; k int; e record;
  picks int[]; opts jsonb; need int;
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

  -- The reward choice, checked before anything is handed in.
  opts := coalesce(t.reward->'choose'->'from', '[]');
  if jsonb_array_length(opts) > 0 then
    need := least(coalesce((t.reward->'choose'->>'count')::int, 1), jsonb_array_length(opts));
    select coalesce(array_agg(distinct x::int), '{}') into picks
      from jsonb_array_elements_text(case when jsonb_typeof(p_choice) = 'array' then p_choice else '[]' end) x;
    if cardinality(picks) != need then raise exception 'Pick % reward card(s) first', need; end if;
    if exists (select 1 from unnest(picks) p where p < 0 or p >= jsonb_array_length(opts)) then raise exception 'That reward isn''t on offer'; end if;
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

  select coalesce(jsonb_agg(jsonb_build_object('card_id', p.card_id, 'serial', p.serial, 'prestige', p.prestige)), '[]') into r
    from card_pulls p where p.id = any (all_ids);
  perform _card_trades_void(all_ids);
  delete from card_pulls where id = any (all_ids);

  -- The reward: set cards, the cards they chose, then random ones.
  for e in select x.* from jsonb_array_elements(coalesce(t.reward->'cards', '[]')) v, lateral _card_sbc_entry(v) x loop
    g := _card_grant(uid, e.card_id, 'sbc', e.prestige);
    if g is null then raise exception 'The reward card has run out, so nothing was handed in'; end if;
    got := got || jsonb_build_array(g);
  end loop;
  if jsonb_array_length(opts) > 0 then
    for e in select x.* from unnest(picks) p, lateral _card_sbc_entry(opts->p) x loop
      g := _card_grant(uid, e.card_id, 'sbc', e.prestige);
      if g is null then raise exception 'That reward card has run out, so nothing was handed in. Pick another'; end if;
      got := got || jsonb_build_array(g);
    end loop;
  end if;
  for slot in select * from jsonb_array_elements(coalesce(t.reward->'random', '[]')) loop
    for k in 1 .. coalesce((slot->>'count')::int, 1) loop
      select cc.id into cid from card_catalogue cc
       where cc.active and (slot->'kinds' is null or slot->'kinds' ? cc.kind)
         and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id) < cc.print_run)
       order by random() limit 1;
      if cid is null then raise exception 'There are no reward cards left, so nothing was handed in'; end if;
      got := got || jsonb_build_array(_card_grant(uid, cid, 'sbc', coalesce((slot->>'prestige')::int, 0)));
    end loop;
  end loop;
  v_tokens := coalesce((t.reward->>'tokens')::bigint, 0);
  update accounts set tokens = tokens + v_tokens where user_id = uid returning tokens into bal;

  insert into card_sbc_done (sbc_id, tier, user_id, handed_in, got)
  values (s.id, p_tier, uid, r, jsonb_build_object('cards', got, 'tokens', v_tokens));
  return jsonb_build_object('cards', got, 'tokens', v_tokens, 'balance', bal);
end $function$;

revoke all on function public.card_sbc_submit(uuid, int, jsonb, jsonb) from public, anon;
grant execute on function public.card_sbc_submit(uuid, int, jsonb, jsonb) to authenticated;
