-- Squad Battles: ratings of its own where they should differ from Draft's,
-- much bigger season rewards with a bonus for finishing top, and tests with
-- any cards.

-- squad is a player's rating in Squad Battles and the Throwing Lab only. Null
-- uses the same one as Draft.
alter table draft_players add column if not exists squad numeric;
update draft_players set squad = 89 where slug = 'oli-graham';
do $$
declare r record; n text;
begin
  for r in select oid, pg_get_functiondef(oid) as f from pg_proc where oid in ('_squad_owned(uuid)'::regprocedure, 'super_throw_cards()'::regprocedure) loop
    n := replace(r.f, 'coalesce(dp.manual, dp.ovr)', 'coalesce(dp.squad, dp.manual, dp.ovr)');
    if n = r.f then raise exception 'rating not patched'; end if;
    execute n;
  end loop;
end $$;

-- The top row is a bonus for whoever finishes first, on top of their tier's.
-- It has no rating to reach.
alter table squad_tiers alter column from_rating drop not null;
insert into squad_tiers values
  (1, 'Bronze', 0, 250, 'premium', 2), (2, 'Silver', 950, 500, 'premium', 4), (3, 'Gold', 1025, 1000, 'jumbo', 3), (4, 'Platinum', 1100, 2000, 'mythical', 2),
  (5, 'Diamond', 1175, 3500, 'mythical', 4), (6, 'Champion', 1250, 6000, 'mythical', 8), (7, 'Rank 1', null, 5000, 'mythical', 5)
on conflict (pos) do update set tokens = excluded.tokens, pack = excluded.pack, packs = excluded.packs;

create or replace function super_squad_tiers(p_tiers jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  update squad_tiers t set from_rating = case when t.pos = 7 then null else (x->>'from_rating')::int end, tokens = (x->>'tokens')::int, pack = nullif(x->>'pack', ''), packs = case when nullif(x->>'pack', '') is null then 0 else (x->>'packs')::int end
    from jsonb_array_elements(p_tiers) x where t.pos = (x->>'pos')::int;
  if exists (select 1 from squad_tiers where tokens not between 0 and 20000 or packs not between 0 and 25 or (pack is not null and (packs < 1 or pack not in ('standard', 'premium', 'mythical', 'jumbo')))) then
    raise exception 'Rewards can be up to 20,000 tokens and 1 to 25 packs';
  end if;
  if exists (select 1 from (select from_rating, lag(from_rating) over (order by pos) as below, pos from squad_tiers where pos < 7) y where from_rating is null or (pos = 1 and from_rating != 0) or from_rating <= below) then
    raise exception 'The bottom tier starts at 0 and each one has to start above the last';
  end if;
end $$;

create or replace function super_squad_season_end(p_next text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s int; nid int; r record; n int := 0;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if not _squad_live() then raise exception 'Squad Battles isn''t open yet, so there''s nothing to pay out'; end if;
  if coalesce(trim(p_next), '') = '' then raise exception 'Give the next season a name'; end if;
  update squad_seasons set ended_at = now() where ended_at is null returning id into s;
  if s is null then raise exception 'No season is running'; end if;
  insert into squad_seasons (name) values (left(trim(p_next), 40)) returning id into nid;
  update squad_ranks k set tier = x.tier, place = x.at, reward = jsonb_build_object('tokens', x.tokens, 'pack', x.pack, 'packs', x.packs)
         || case when x.at = 1 then jsonb_build_object('top', (select jsonb_build_object('tokens', t.tokens, 'pack', t.pack, 'packs', t.packs) from squad_tiers t where t.pos = 7)) else '{}' end
    from (select k2.user_id, t.tier, t.tokens, t.pack, t.packs, rank() over (order by round(k2.rating) desc) as at from squad_ranks k2 join accounts a on a.user_id = k2.user_id and not a.banned
            join squad_tiers t on t.tier = _squad_tier(k2.rating) where k2.season = s and k2.played >= _squad_placing()) x
   where k.season = s and k.user_id = x.user_id;
  for r in select k.user_id, (p->>'tokens')::int as tokens, p->>'pack' as pack, (p->>'packs')::int as packs, i from squad_ranks k cross join lateral unnest(array[k.reward, k.reward->'top']) with ordinality y(p, i) where k.season = s and k.tier is not null and p is not null loop
    if r.tokens > 0 then update accounts set tokens = tokens + r.tokens where user_id = r.user_id; end if;
    if r.pack is not null then
      insert into card_pack_vouchers (user_id, pack, qty) values (r.user_id, r.pack, r.packs)
      on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + excluded.qty;
    end if;
    if r.i = 1 then n := n + 1; end if;
  end loop;
  insert into squad_ranks (season, user_id, rating) select nid, user_id, 1000 + (rating - 1000) / 2 from squad_ranks where season = s;
  return jsonb_build_object('paid', n);
end $$;

-- ------------------------------------------------------- tests with any cards

-- A team for a test: someone's own ({ user }), or any six cards at any level
-- ({ cards: [{ id, lvl }], venue: { id, lvl } }), captain first.
create or replace function _squad_trial_team(p jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare t jsonb; n int;
begin
  if p->>'user' is not null then
    t := _squad_any((p->>'user')::uuid);
    if t is null then raise exception 'They don''t have six different players yet'; end if;
    return t;
  end if;
  select count(*), jsonb_agg(jsonb_build_object('card', d.id, 'prestige', z.lvl, 'serial', null, 'raw', r.ovr + b.lvl[z.lvl + 1], 'tags', _squad_tags(d.people, d.grp)) order by z.o) into n, t
    from (select x->>'id' as id, least(2, greatest(0, coalesce((x->>'lvl')::int, 0))) as lvl, o from jsonb_array_elements(p->'cards') with ordinality y(x, o)) z
    join draft_cards d on d.id = z.id join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.squad, dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r where r.ovr is not null;
  if n != 6 then raise exception 'Pick six cards for each custom team'; end if;
  return jsonb_build_object('cards', t, 'lineup', _squad_lineup(null),
    'venue', (select jsonb_build_object('card', v.card_id, 'prestige', least(2, greatest(0, coalesce((p->'venue'->>'lvl')::int, 0)))) from squad_venues v where v.card_id = p->'venue'->>'id'));
end $$;

-- Someone's team as cards and levels, to start a custom one from.
create or replace function super_squad_team(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare t jsonb;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  t := _squad_any(p_user);
  return jsonb_build_object('cards', (select jsonb_agg(jsonb_build_object('id', c->>'card', 'lvl', (c->>'prestige')::int) order by o) from jsonb_array_elements(t->'cards') with ordinality x(c, o)),
    'venue', case when jsonb_typeof(t->'venue') = 'object' then jsonb_build_object('id', t->'venue'->>'card', 'lvl', (t->'venue'->>'prestige')::int) end);
end $$;

-- Plays two teams against each other. Either one battle on paper and 100 more
-- to see how often the home side wins, or with p_play a real one for you to
-- throw in, as the away side. Neither counts for anything.
drop function if exists super_squad_test(uuid, uuid, int);
create or replace function super_squad_trial(p_home jsonb, p_away jsonb, p_play boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare h jsonb; a jsonb; g jsonb; w int := 0;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  h := _squad_trial_team(p_home); a := _squad_trial_team(p_away);
  if p_play then
    if exists (select 1 from squad_battles where away = auth.uid() and status != 'done') then raise exception 'Finish the battle you''re in first'; end if;
    insert into squad_battles (kind, home, away, home_team, away_team, game, status, created_by)
    values ('test', (p_home->>'user')::uuid, auth.uid(), h, a, '{"won": [0, 0], "matches": []}', 'bull', auth.uid());
    return '{"playing": true}';
  end if;
  g := _squad_game(h, a);
  for i in 1..100 loop if (_squad_game(h, a)->>'won')::boolean then w := w + 1; end if; end loop;
  return jsonb_build_object('home', _squad_view(h), 'away', _squad_view(a), 'game', g, 'home_pct', w);
end $$;

do $$
declare r record; f text; n text;
begin
  f := pg_get_functiondef('_squad_battle(squad_battles)'::regprocedure);
  n := replace(replace(f, '''friendly'', b.kind = ''friendly'',', '''friendly'', b.kind != ''ranked'', ''test'', b.kind = ''test'','), '''them'', _squad_name(b.home),', '''them'', case when b.home is null then ''Test team'' else _squad_name(b.home) end,');
  if position('''test''' in n) = 0 or position('Test team' in n) = 0 then raise exception 'battle not patched'; end if;
  execute n;
  f := pg_get_functiondef('squad_ranking()'::regprocedure);
  n := replace(f, '(select count(*) from r where r.at is not null and r.now_tier = t.tier)', '(select count(*) from r where r.at is not null and case when t.pos = 7 then r.at = 1 else r.now_tier = t.tier end)');
  if n = f then raise exception 'ranking not patched'; end if;
  execute n;
  for r in select oid::regprocedure as p, proname from pg_proc where pronamespace = 'public'::regnamespace and (proname like '\_squad\_%' or proname like 'squad\_%' or proname like 'super\_squad\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.p);
    if r.proname not like '\_%' then execute format('grant execute on function %s to authenticated', r.p); end if;
  end loop;
end $$;
