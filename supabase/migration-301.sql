-- Squad Battles: who plays in which treble, double and single is up to you;
-- super admins can set each venue's buff; and a ranking with seasons, tiers
-- and rewards, ready for when people can play each other. Still hidden until
-- card_settings squads.live.

-- Who plays where, as places in the team (1 is the captain). t is the two
-- trebles, d the three doubles and s the six singles, each with everyone in
-- it once. Null plays them in order.
alter table squad_teams add column if not exists lineup jsonb;

create or replace function _squad_lineup(p jsonb) returns jsonb
language sql immutable as $$ select coalesce(nullif(p, 'null'), '{"t": [1, 2, 3, 4, 5, 6], "d": [1, 2, 3, 4, 5, 6], "s": [1, 2, 3, 4, 5, 6]}') $$;

create or replace function _squad_any(p_user uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when count(*) = 6 then jsonb_build_object(
      'cards', jsonb_agg(jsonb_build_object('card', s.card, 'prestige', s.prestige, 'serial', s.serial, 'raw', s.raw) order by s.i),
      'lineup', _squad_lineup((select lineup from squad_teams where user_id = p_user)),
      'venue', (select jsonb_build_object('card', p.card_id, 'prestige', p.prestige) from card_pulls p join squad_venues v on v.card_id = p.card_id
                 where p.user_id = p_user and p.id = case when exists (select 1 from squad_teams where user_id = p_user)
                   then (select venue from squad_teams where user_id = p_user) else _squad_best_venue(p_user) end)) end
    from _squad_places(p_user) s;
$$;

create or replace function squad_state() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare own boolean; team jsonb; v bigint;
begin
  perform _squad_check();
  own := exists (select 1 from squad_teams where user_id = auth.uid());
  team := _squad_any(auth.uid());
  v := case when own then (select venue from squad_teams where user_id = auth.uid()) else _squad_best_venue(auth.uid()) end;
  return jsonb_build_object('live', _squad_live(), 'super', is_super(), 'own', own,
    'slots', (select jsonb_agg(case when s.pull is not null then _squad_card(s.card, s.prestige, s.serial) || jsonb_build_object('pull', s.pull, 'ovr', _squad_show(s.raw), 'auto', own and not s.chosen) end order by g.i)
                from generate_series(1, 6) g(i) left join _squad_places(auth.uid()) s on s.i = g.i),
    'lineup', _squad_lineup((select lineup from squad_teams where user_id = auth.uid())),
    'venue', (select _squad_card(p.card_id, p.prestige, null) || jsonb_build_object('pull', p.id) from card_pulls p join squad_venues q on q.card_id = p.card_id where p.id = v and p.user_id = auth.uid()),
    'rating', case when team is not null then _squad_rating(team) end,
    'venues', (select jsonb_object_agg(card_id, jsonb_build_object('title', title, 'blurb', blurb)) from squad_venues));
end $$;

drop function if exists squad_save(bigint[], bigint);
create or replace function squad_save(p_slots bigint[], p_venue bigint, p_lineup jsonb default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare n int; k text;
begin
  perform _squad_check();
  if coalesce(cardinality(p_slots), 0) != 6 then raise exception 'A team has six places'; end if;
  select count(*) into n from unnest(p_slots) x where x is not null;
  if (select count(*) from _squad_owned(auth.uid()) o where o.pull = any (p_slots)) != n then raise exception 'One of those cards isn''t yours, or can''t play'; end if;
  if exists (select 1 from _squad_owned(auth.uid()) o, unnest(o.people) who where o.pull = any (p_slots) group by who having count(*) > 1) then
    raise exception 'You can only have each player once';
  end if;
  if p_venue is not null and not exists (select 1 from card_pulls p join squad_venues v on v.card_id = p.card_id where p.id = p_venue and p.user_id = auth.uid()) then
    raise exception 'That isn''t one of your Location cards';
  end if;
  if p_lineup is not null then
    foreach k in array array['t', 'd', 's'] loop
      if jsonb_typeof(p_lineup->k) is distinct from 'array' or (select array_agg(x order by x) from jsonb_array_elements_text(p_lineup->k) x) is distinct from array['1', '2', '3', '4', '5', '6'] then
        raise exception 'Everyone plays one treble, one double and one single';
      end if;
    end loop;
    p_lineup := jsonb_build_object('t', p_lineup->'t', 'd', p_lineup->'d', 's', p_lineup->'s');
  end if;
  insert into squad_teams (user_id, slots, venue, lineup) values (auth.uid(), p_slots, p_venue, p_lineup)
  on conflict (user_id) do update set slots = excluded.slots, venue = excluded.venue, lineup = coalesce(excluded.lineup, squad_teams.lineup), updated_at = now();
  return squad_state();
end $$;

-- A battle between two kept teams, eleven matches, first to six. h and a in
-- each match are who played it, as places in the team from 0. A venue can
-- carry its own buff and amount, to try one that isn't saved.
create or replace function _squad_game(p_home jsonb, p_away jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  ha numeric[]; aa numeric[]; low int[]; v squad_venues; amt text; n numeric := 0; fa numeric := 0; fb numeric := 0;
  hl jsonb := _squad_lineup(p_home->'lineup'); al jsonb := _squad_lineup(p_away->'lineup'); hi int[]; ai int[]; away_ numeric[];
  f record; side numeric[]; final_ numeric[]; i int; k int := 0; first_ int := 1 + floor(random() * 2)::int; fst int;
  w int[]; legs jsonb; l jsonb; da int; db int; sa int; sb int; ms jsonb := '[]'; won int := 0;
begin
  select array_agg(_squad_avg((c->>'raw')::numeric) order by o) into ha from jsonb_array_elements(p_home->'cards') with ordinality x(c, o);
  select array_agg(_squad_avg((c->>'raw')::numeric) order by o) into aa from jsonb_array_elements(p_away->'cards') with ordinality x(c, o);
  select array_agg(o) into low from (select o::int from unnest(ha) with ordinality x(a, o) order by a, o desc limit 2) y;
  if p_home->'venue'->>'buff' is not null then
    v.buff := p_home->'venue'->>'buff'; amt := p_home->'venue'->>'amount';
  else
    select * into v from squad_venues where card_id = p_home->'venue'->>'card';
    amt := v.amount[coalesce((p_home->'venue'->>'prestige')::int, 0) + 1];
  end if;
  if v.buff not in ('first', 'none') then n := amt::numeric; end if;
  if v.buff = 'finish' then fa := n; elsif v.buff = 'visitors' then fb := -n; end if;
  if v.buff = 'captain' then ha[1] := ha[1] + n; end if;
  if v.buff = 'underdogs' then foreach i in array low loop ha[i] := ha[i] + n; end loop; end if;
  if v.buff = 'all' then ha := array(select x + n from unnest(ha) with ordinality y(x, o) order by o); end if;
  if v.buff = 'hostile' then aa := array(select x - n from unnest(aa) with ordinality y(x, o) order by o); end if;
  for f in select * from (values ('Trebles', 1, 3), ('Trebles', 4, 6), ('Doubles', 1, 2), ('Doubles', 3, 4), ('Doubles', 5, 6),
                                 ('Singles', 1, 1), ('Singles', 2, 2), ('Singles', 3, 3), ('Singles', 4, 4), ('Singles', 5, 5), ('Singles', 6, 6)) z(kind, a, b) loop
    k := k + 1;
    hi := array(select x::int from jsonb_array_elements_text(hl->lower(left(f.kind, 1))) with ordinality y(x, o) where o between f.a and f.b order by o);
    ai := array(select x::int from jsonb_array_elements_text(al->lower(left(f.kind, 1))) with ordinality y(x, o) where o between f.a and f.b order by o);
    side := array(select ha[x] from unnest(hi) with ordinality y(x, o) order by o);
    away_ := array(select aa[x] from unnest(ai) with ordinality y(x, o) order by o);
    if v.buff = lower(f.kind) then side := array(select x + n from unnest(side) with ordinality y(x, o) order by o); end if;
    final_ := case when v.buff = 'decider' then array(select x + n from unnest(side) with ordinality y(x, o) order by o) else side end;
    fst := case when v.buff = 'first' and position(lower(left(f.kind, 1)) in amt) > 0 then 1 when k % 2 = 1 then first_ else 3 - first_ end;
    w := array[0, 0]; legs := '[]'; da := 0; db := 0; sa := 0; sb := 0;
    while w[1] < 2 and w[2] < 2 loop
      l := _squad_leg(case when w[1] = 1 and w[2] = 1 then final_ else side end, away_, fa, fb, fst, case when f.kind = 'Singles' then 501 else 701 end);
      w[(l->>'w')::int] := w[(l->>'w')::int] + 1;
      da := da + (l->>'da')::int; db := db + (l->>'db')::int; sa := sa + (l->>'sa')::int; sb := sb + (l->>'sb')::int;
      legs := legs || jsonb_build_array(jsonb_build_object('w', l->'w', 'd', l->'d'));
      fst := 3 - fst;
    end loop;
    if w[1] = 2 then won := won + 1; end if;
    ms := ms || jsonb_build_array(jsonb_build_object('kind', f.kind, 'h', (select jsonb_agg(x - 1 order by o) from unnest(hi) with ordinality y(x, o)), 'a', (select jsonb_agg(x - 1 order by o) from unnest(ai) with ordinality y(x, o)),
                                                     'for', w[1], 'against', w[2], 'legs', legs, 'avg', jsonb_build_array(round(sa * 3.0 / da, 1), round(sb * 3.0 / db, 1))));
  end loop;
  return jsonb_build_object('matches', ms, 'for', won, 'against', 11 - won, 'won', won >= 6);
end $$;

-- ---------------------------------------------------------------- ranking

-- A season runs until a super admin ends it, which pays the rewards and
-- starts the next. ends_on is only what people are told.
create table if not exists squad_seasons (
  id int generated always as identity primary key, name text not null, ends_on date, started_at timestamptz not null default now(), ended_at timestamptz);
create unique index if not exists squad_seasons_one on squad_seasons ((true)) where ended_at is null;
insert into squad_seasons (name) select 'Season 1' where not exists (select 1 from squad_seasons);

-- rating is an Elo rating. tier and place are only filled in at the end.
create table if not exists squad_ranks (
  season int not null references squad_seasons(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
  rating numeric not null default 1000, played int not null default 0, won int not null default 0,
  tier text, place int, reward jsonb, primary key (season, user_id));

-- From the bottom up: the rating each starts at and what it's worth at the
-- end of a season.
create table if not exists squad_tiers (
  pos int primary key, tier text not null unique, from_rating int not null, tokens int not null default 0, pack text, packs int not null default 0);
insert into squad_tiers values (1, 'Bronze', 0, 50, null, 0), (2, 'Silver', 950, 50, 'standard', 1), (3, 'Gold', 1025, 100, 'premium', 1),
  (4, 'Platinum', 1100, 150, 'premium', 2), (5, 'Diamond', 1175, 250, 'jumbo', 1), (6, 'Champion', 1250, 500, 'mythical', 1)
on conflict (pos) do nothing;
alter table squad_seasons enable row level security;
alter table squad_ranks enable row level security;
alter table squad_tiers enable row level security;
revoke all on squad_seasons, squad_ranks, squad_tiers from anon, authenticated;

create or replace function _squad_tier(p_rating numeric) returns text
language sql stable security definer set search_path to 'public' as $$
  select tier from squad_tiers where from_rating <= greatest(p_rating, 0) order by from_rating desc limit 1;
$$;
-- Battles before you have a tier, and so before a season pays you.
create or replace function _squad_placing() returns int language sql immutable as $$ select 10 $$;

-- Moves both ratings after a ranked battle (call it before the battle is
-- saved). The away team is the one that chose to play. A home venue is worth
-- 60 points, so a loss to one costs less and a win at your own earns less. Your
-- first ten count double. The team at home wasn't there to throw, so theirs
-- moves half as far. Attacking the same person again the same day counts for
-- half the second time and nothing after that.
create or replace function _squad_rank(p_home uuid, p_away uuid, p_home_won boolean, p_venue boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s int; h squad_ranks; a squad_ranks; e numeric; m numeric; dh numeric; da numeric; n int;
begin
  select id into s from squad_seasons where ended_at is null for share;
  if s is null or p_home = p_away then return null; end if;
  insert into squad_ranks (season, user_id) select s, x from unnest(array[p_home, p_away]) x order by x on conflict do nothing;
  perform 1 from squad_ranks where season = s and user_id in (p_home, p_away) order by user_id for update;
  select * into h from squad_ranks where season = s and user_id = p_home;
  select * into a from squad_ranks where season = s and user_id = p_away;
  select count(*) into n from squad_battles where kind = 'ranked' and home = p_home and away = p_away
     and created_at >= date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London';
  m := case n when 0 then 1 when 1 then 0.5 else 0 end;
  e := 1 / (1 + power(10, (a.rating - h.rating - case when p_venue then 60 else 0 end) / 400));
  dh := m * 0.5 * case when h.played < _squad_placing() then 48 else 24 end * (case when p_home_won then 1 else 0 end - e);
  da := m * case when a.played < _squad_placing() then 48 else 24 end * (e - case when p_home_won then 1 else 0 end);
  update squad_ranks set rating = greatest(0, rating + dh) where season = s and user_id = p_home;
  update squad_ranks set rating = greatest(0, rating + da), played = played + 1, won = won + case when p_home_won then 0 else 1 end where season = s and user_id = p_away;
  return jsonb_build_object('home', round(dh, 1), 'away', round(da, 1));
end $$;

-- The ranking page: this season, the tiers, where you are and everyone who
-- has played enough to be ranked.
create or replace function squad_ranking() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare s squad_seasons;
begin
  perform _squad_check();
  select * into s from squad_seasons where ended_at is null;
  return (with r as (
      select k.*, coalesce(nullif(a.display_name, ''), 'Unnamed') as name, _squad_tier(k.rating) as now_tier,
             case when k.played >= _squad_placing() then rank() over (partition by k.played >= _squad_placing() order by round(k.rating) desc) end as at
        from squad_ranks k join accounts a on a.user_id = k.user_id where k.season = s.id and not a.banned)
    select jsonb_build_object('name', s.name, 'ends_on', s.ends_on, 'placing', _squad_placing(),
      'tiers', (select jsonb_agg(jsonb_build_object('tier', t.tier, 'from', t.from_rating, 'tokens', t.tokens, 'pack', t.pack, 'packs', t.packs,
                        'people', (select count(*) from r where r.at is not null and r.now_tier = t.tier)) order by t.pos desc) from squad_tiers t),
      'me', (select jsonb_build_object('rating', round(r.rating), 'played', r.played, 'won', r.won, 'place', r.at, 'tier', case when r.at is not null then r.now_tier end) from r where r.user_id = auth.uid()),
      'table', (select coalesce(jsonb_agg(jsonb_build_object('place', r.at, 'name', r.name, 'rating', round(r.rating), 'tier', r.now_tier, 'played', r.played, 'won', r.won, 'me', r.user_id = auth.uid()) order by r.at, r.name), '[]') from r where r.at is not null),
      'last', (select jsonb_build_object('name', l.name, 'tier', k.tier, 'place', k.place, 'reward', k.reward) from squad_ranks k join squad_seasons l on l.id = k.season
                where k.user_id = auth.uid() and l.id = (select max(id) from squad_seasons where ended_at is not null) and k.tier is not null)));
end $$;

-- ------------------------------------------------------------ super admins

-- Every Location card with its buff, the tiers and the season, to edit.
create or replace function super_squad_setup() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return jsonb_build_object(
    'venues', (select jsonb_agg(_squad_card(c.id, 0, null) || jsonb_build_object('buff', coalesce(v.buff, 'none'), 'title', v.title, 'blurb', v.blurb, 'amount', v.amount,
                        'owners', (select count(distinct p.user_id) from card_pulls p where p.card_id = c.id and p.user_id is not null)) order by c.name)
                 from card_catalogue c left join squad_venues v on v.card_id = c.id where c.kind = 'location' and c.active),
    'tiers', (select jsonb_agg(to_jsonb(t) order by pos) from squad_tiers t),
    'season', (select jsonb_build_object('name', name, 'ends_on', ends_on, 'started_at', started_at) from squad_seasons where ended_at is null),
    'ranked', (select count(*) from squad_ranks k join squad_seasons s on s.id = k.season where s.ended_at is null and k.played > 0));
end $$;

create or replace function _squad_buff_check(p_buff text, p_amount text[]) returns void
language plpgsql immutable as $$
declare x text; top numeric;
begin
  if p_buff not in ('none', 'singles', 'doubles', 'trebles', 'all', 'hostile', 'finish', 'visitors', 'captain', 'underdogs', 'decider', 'first') then raise exception 'No buff called %', p_buff; end if;
  if coalesce(cardinality(p_amount), 0) != 3 then raise exception 'A buff needs a strength for each of the three levels'; end if;
  top := case when p_buff in ('finish', 'visitors') then 0.2 else 20 end;
  foreach x in array p_amount loop
    if p_buff = 'first' then
      if x is null or x !~ '^[sdt]{1,3}$' then raise exception 'Pick which matches they throw first in'; end if;
    elsif x is null or x !~ '^\d{1,2}(\.\d{1,4})?$' or x::numeric > top then raise exception 'A strength has to be between 0 and %', case when top < 1 then '20%' else '20' end;
    end if;
  end loop;
end $$;

create or replace function super_squad_venue(p_card text, p_buff text, p_title text, p_blurb text, p_amount text[]) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if not exists (select 1 from card_catalogue where id = p_card and kind = 'location') then raise exception 'That isn''t a Location card'; end if;
  perform _squad_buff_check(p_buff, p_amount);
  if p_buff != 'none' and (coalesce(trim(p_title), '') = '' or coalesce(trim(p_blurb), '') = '') then raise exception 'Give the buff a name and say what it does'; end if;
  insert into squad_venues (card_id, buff, title, blurb, amount) values (p_card, p_buff, left(trim(coalesce(p_title, '')), 40), left(trim(coalesce(p_blurb, '')), 120), p_amount)
  on conflict (card_id) do update set buff = excluded.buff, title = excluded.title, blurb = excluded.blurb, amount = excluded.amount;
end $$;

-- How often the home team wins with a buff, at each level, when the two teams
-- are otherwise the same.
create or replace function super_squad_buff_test(p_buff text, p_amount text[]) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare t jsonb; r jsonb := '[]'; w int; i int; n int := 240;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  perform _squad_buff_check(p_buff, p_amount);
  select jsonb_build_object('cards', jsonb_agg(jsonb_build_object('raw', x))) into t from unnest(array[98, 94, 91, 88, 86, 84]) x;
  for i in 1..3 loop
    w := 0;
    for k in 1..n loop if (_squad_game(t || jsonb_build_object('venue', jsonb_build_object('buff', p_buff, 'amount', p_amount[i])), t)->>'won')::boolean then w := w + 1; end if; end loop;
    r := r || to_jsonb(round(100.0 * w / n));
  end loop;
  return r;
end $$;

create or replace function super_squad_tiers(p_tiers jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  update squad_tiers t set from_rating = (x->>'from_rating')::int, tokens = (x->>'tokens')::int, pack = nullif(x->>'pack', ''), packs = case when nullif(x->>'pack', '') is null then 0 else (x->>'packs')::int end
    from jsonb_array_elements(p_tiers) x where t.pos = (x->>'pos')::int;
  if exists (select 1 from squad_tiers where tokens not between 0 and 5000 or packs not between 0 and 10 or (pack is not null and (packs < 1 or pack not in ('standard', 'premium', 'mythical', 'jumbo')))) then
    raise exception 'Rewards can be up to 5,000 tokens and 1 to 10 packs';
  end if;
  if exists (select 1 from (select from_rating, lag(from_rating) over (order by pos) as below, pos from squad_tiers) y where (pos = 1 and from_rating != 0) or from_rating <= below) then
    raise exception 'The bottom tier starts at 0 and each one has to start above the last';
  end if;
end $$;

create or replace function super_squad_season(p_name text, p_ends date) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the season a name'; end if;
  update squad_seasons set name = left(trim(p_name), 40), ends_on = p_ends where ended_at is null;
end $$;

-- Ends the season: everyone with enough battles gets their tier's reward,
-- and the next starts with each rating halfway back to 1000.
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
  for r in select k.user_id, t.*, rank() over (order by round(k.rating) desc) as at from squad_ranks k join accounts a on a.user_id = k.user_id and not a.banned
             join squad_tiers t on t.tier = _squad_tier(k.rating) where k.season = s and k.played >= _squad_placing() loop
    update squad_ranks set tier = r.tier, place = r.at, reward = jsonb_build_object('tokens', r.tokens, 'pack', r.pack, 'packs', r.packs) where season = s and user_id = r.user_id;
    if r.tokens > 0 then update accounts set tokens = tokens + r.tokens where user_id = r.user_id; end if;
    if r.pack is not null then
      insert into card_pack_vouchers (user_id, pack, qty) values (r.user_id, r.pack, r.packs)
      on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + excluded.qty;
    end if;
    n := n + 1;
  end loop;
  insert into squad_ranks (season, user_id, rating) select nid, user_id, 1000 + (rating - 1000) / 2 from squad_ranks where season = s;
  return jsonb_build_object('paid', n);
end $$;

-- Before it opens: fills the ranking with made-up battles between everyone's
-- real teams, each round everyone attacking someone rated near them, to see
-- how the tiers come out. Clearing puts it back to empty.
create or replace function super_squad_sim(p_rounds int default 5) returns void
language plpgsql security definer set search_path to 'public' as $$
declare r record; o record; s int;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if _squad_live() then raise exception 'It''s open now, so the ranking is real'; end if;
  select id into s from squad_seasons where ended_at is null;
  create temp table if not exists _sq (user_id uuid primary key, team jsonb) on commit drop;
  insert into _sq select x.user_id, x.team from (select a.user_id, _squad_any(a.user_id) as team from accounts a where not a.banned) x where x.team is not null on conflict do nothing;
  insert into squad_ranks (season, user_id) select s, user_id from _sq on conflict do nothing;
  for i in 1..greatest(1, least(8, p_rounds)) loop
    for r in select q.*, k.rating from _sq q join squad_ranks k on k.season = s and k.user_id = q.user_id order by random() loop
      select * into o from (select q.*, k.rating from _sq q join squad_ranks k on k.season = s and k.user_id = q.user_id where q.user_id != r.user_id order by abs(k.rating - r.rating), random() limit 8) z order by random() limit 1;
      perform _squad_rank(o.user_id, r.user_id, (_squad_game(o.team, r.team)->>'won')::boolean, jsonb_typeof(o.team->'venue') = 'object');
    end loop;
  end loop;
end $$;
create or replace function super_squad_clear() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if _squad_live() then raise exception 'It''s open now, so the ranking is real'; end if;
  delete from squad_ranks where season = (select id from squad_seasons where ended_at is null);
end $$;

do $$
declare r record;
begin
  for r in select oid::regprocedure as p, proname from pg_proc where pronamespace = 'public'::regnamespace and (proname like '\_squad\_%' or proname like 'squad\_%' or proname like 'super\_squad\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.p);
    if r.proname not like '\_%' then execute format('grant execute on function %s to authenticated', r.p); end if;
  end loop;
end $$;
