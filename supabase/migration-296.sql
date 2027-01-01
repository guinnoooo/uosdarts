-- Squad Battles, first part: what a card is worth in one, the team you set
-- from your own cards, home venues (Location cards) and the engine that plays
-- one team against another. Only super admins can see it (card_settings
-- squads.live). Draft has its own ratings and engine and isn't touched.

insert into card_settings (key, value) values ('squads', '{"live": false}') on conflict (key) do nothing;

-- What a card adds to its player's rating, by type and prestige level. Draft's
-- numbers at level 0; three copies make the next level, so each is a real step
-- up. A Prestige II Legend is the best a player can be.
create table if not exists squad_bonus (grp text primary key, lvl numeric[] not null check (cardinality(lvl) = 3));
insert into squad_bonus values
  ('base', '{0,2,5}'), ('xmas', '{1,3,6}'), ('foil', '{2,4,7}'), ('holo', '{3,6,10}'),
  ('refractor', '{5,9,13}'), ('full-art', '{5,9,13}'), ('stage-winner', '{5,9,13}'), ('legend', '{9,13,17}'),
  ('drinker', '{5,5,5}'), ('alt-art', '{5,5,5}'), ('committee', '{6,6,6}'), ('totw', '{6,6,6}'),
  ('moments', '{7,7,7}'), ('gem-ruby', '{7,7,7}'), ('captain', '{7,7,7}'), ('refractor-colour', '{8,8,8}'), ('gem-sapphire', '{8,8,8}'),
  ('signature', '{9,9,9}'), ('gem-emerald', '{11,11,11}'), ('superfractor', '{15,15,15}'), ('gem-diamond', '{15,15,15}'), ('one-of-one', '{15,15,15}')
on conflict (grp) do update set lvl = excluded.lvl;

-- Each Location card's buff for the home team, by prestige level. They're
-- sized to be worth the same: two even teams go from 50% to about 57, 60 and
-- 63% for the one at home. amount is points of average, or for finishing the
-- share of darts at a double; for 'first' it's which matches (s, d, t).
create table if not exists squad_venues (
  card_id text primary key references card_catalogue(id), buff text not null, title text not null, blurb text not null, amount text[] not null check (cardinality(amount) = 3));
insert into squad_venues values
  ('location:beehive', 'singles', 'Packed house', 'Your team plays better in singles', '{1.8,2.5,3.2}'),
  ('location:bradgate-wmc', 'doubles', 'Pairs night', 'Your team plays better in doubles', '{2.6,3.9,5.2}'),
  ('location:crookes-social-club', 'trebles', 'Team night', 'Your team plays better in trebles', '{4,6,8.5}'),
  ('location:club-baize', 'finish', 'Steady hands', 'Your team hits more doubles', '{0.02,0.03,0.04}'),
  ('location:cosy-joes', 'visitors', 'Karaoke', 'The visitors miss more doubles', '{0.02,0.028,0.036}'),
  ('location:university-arms', 'captain', 'Captain''s local', 'Your captain plays much better', '{5.5,8,10.5}'),
  ('location:springvale-tavern', 'underdogs', 'Underdogs', 'Your two lowest-rated players play better', '{2.4,3.5,4.6}'),
  ('location:balby-rec', 'first', 'Home throw', 'Your team throws first', '{s,sd,sdt}'),
  ('location:cube-and-triangle', 'decider', 'Last orders', 'Your team plays better in deciding legs', '{2.3,3.5,4.7}')
on conflict (card_id) do update set buff = excluded.buff, title = excluded.title, blurb = excluded.blurb, amount = excluded.amount;

-- The team someone has set: six copies of theirs in order (the first is the
-- captain, then they pair up 1-2, 3-4, 5-6) and a Location to play at home.
-- Cards can still be sold or traded; the slot is then empty.
create table if not exists squad_teams (
  user_id uuid primary key references auth.users(id) on delete cascade, slots bigint[] not null default array_fill(null::bigint, array[6]) check (cardinality(slots) = 6),
  venue bigint, updated_at timestamptz not null default now());

-- Every battle, with both teams as they were when it was played.
create table if not exists squad_battles (
  id bigint generated always as identity primary key, kind text not null default 'test',
  home uuid references auth.users(id) on delete set null, away uuid references auth.users(id) on delete set null,
  home_team jsonb not null, away_team jsonb not null, game jsonb not null, home_won boolean not null,
  created_by uuid, created_at timestamptz not null default now());
create index if not exists squad_battles_home on squad_battles (home, id desc);
create index if not exists squad_battles_away on squad_battles (away, id desc);
alter table squad_bonus enable row level security;
alter table squad_venues enable row level security;
alter table squad_teams enable row level security;
alter table squad_battles enable row level security;
revoke all on squad_bonus, squad_venues, squad_teams, squad_battles from anon, authenticated;

create or replace function _squad_live() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select (value->>'live')::boolean from card_settings where key = 'squads'), false);
$$;
create or replace function _squad_check() returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not card_player() then raise exception 'Log in to play Squad Battles'; end if;
  if not _squad_live() and not is_super() then raise exception 'Squad Battles isn''t open yet'; end if;
end $$;

-- Every card someone owns that can be in a team, with what it's worth. raw is
-- the player's rating plus the card's bonus, with no ceiling.
create or replace function _squad_owned(p_user uuid) returns table (pull bigint, card text, people text[], grp text, prestige int, serial int, raw numeric)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.card_id, d.people, d.grp, p.prestige::int, p.serial, r.ovr + b.lvl[p.prestige + 1]
    from card_pulls p join draft_cards d on d.id = p.card_id join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r
   where p.user_id = p_user and r.ovr is not null;
$$;

-- raw as a rating out of 99: the best possible card (a Prestige II Adam
-- Warner) is 99 and the weakest Base about 50.
create or replace function _squad_show(p_raw numeric) returns int
language sql immutable as $$ select greatest(1, least(99, round(50 + (p_raw - 55) * 49 / 57)))::int $$;
-- The three-dart average it plays at. Gaps are 60% of Draft's, so the better
-- team usually wins without it being a formality.
create or replace function _squad_avg(p_raw numeric) returns numeric
language sql immutable as $$ select (92 + (p_raw - 92) * 0.6 - 22) / 1.1 $$;

create or replace function _squad_card(p_card text, p_prestige int, p_serial int) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select _draft_card(p_card) || jsonb_build_object('prestige', p_prestige, 'serial', p_serial);
$$;

-- A team as it's played and kept: its six cards in order with what each is
-- worth, and the venue. Null if there aren't six. This never goes to a page.
create or replace function _squad_saved(p_user uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when count(o.pull) = 6 then jsonb_build_object(
      'cards', jsonb_agg(jsonb_build_object('card', o.card, 'prestige', o.prestige, 'serial', o.serial, 'raw', o.raw) order by s.i),
      'venue', (select jsonb_build_object('card', p.card_id, 'prestige', p.prestige) from card_pulls p join squad_venues v on v.card_id = p.card_id
                 where p.id = (select venue from squad_teams where user_id = p_user) and p.user_id = p_user)) end
    from squad_teams t cross join lateral unnest(t.slots) with ordinality s(pull, i) left join _squad_owned(p_user) o on o.pull = s.pull
   where t.user_id = p_user;
$$;

-- The best six someone could set, each a different player, best first.
create or replace function _squad_best(p_user uuid) returns table (pull bigint, card text, prestige int, serial int, raw numeric, i int)
language sql stable security definer set search_path to 'public' as $$
  select x.pull, x.card, x.prestige, x.serial, x.raw, x.i from (
    select y.*, row_number() over (order by y.raw desc, y.pull)::int as i from (
      select distinct on (o.people) o.* from _squad_owned(p_user) o order by o.people, o.raw desc, o.pull) y) x
   where x.i <= 6;
$$;
create or replace function _squad_best_venue(p_user uuid) returns bigint
language sql stable security definer set search_path to 'public' as $$
  select p.id from card_pulls p join squad_venues v on v.card_id = p.card_id where p.user_id = p_user order by p.prestige desc, p.id limit 1;
$$;
-- Their set team, or their best six if they haven't set a full one.
create or replace function _squad_any(p_user uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(_squad_saved(p_user), (select case when count(*) = 6 then jsonb_build_object(
      'cards', jsonb_agg(jsonb_build_object('card', b.card, 'prestige', b.prestige, 'serial', b.serial, 'raw', b.raw) order by b.i),
      'venue', (select jsonb_build_object('card', p.card_id, 'prestige', p.prestige) from card_pulls p where p.id = _squad_best_venue(p_user))) end from _squad_best(p_user) b));
$$;
create or replace function _squad_rating(p_team jsonb) returns int
language sql immutable as $$ select _squad_show(avg((c->>'raw')::numeric)) from jsonb_array_elements(p_team->'cards') c $$;

-- A leg. p_a and p_b are averages in throwing order (home first); p_fa and
-- p_fb move each side's chance at a double.
create or replace function _squad_leg(p_a numeric[], p_b numeric[], p_fa numeric, p_fb numeric, p_first int, p_start int) returns jsonb
language plpgsql set search_path to 'public' as $$
declare
  na int := cardinality(p_a); av numeric[] := p_a || p_b; q float8[]; d float8[]; size int[] := array[cardinality(p_a), cardinality(p_b)];
  turn int[] := array[0, 0]; rem int[] := array[p_start, p_start]; darts int[] := array[0, 0];
  who int := p_first; m int; k int; st int; s int; x float8; t int; left_ int; bust boolean; dbl boolean; visits int := 0;
  pt float8; ps float8; pd float8; pq float8;
begin
  for k in 1..cardinality(av) loop
    x := greatest(28, least(84, av[k]));
    q[k] := case when x < 34 then 0.281 + (x - 30) * 0.0308 when x < 50 then 0.404 + (x - 34) * 0.0111
                 when x < 66 then 0.582 + (x - 50) * 0.0099 else 0.741 + (x - 66) * 0.0093 end;
    d[k] := least(0.45, greatest(0.05, (0.54 * x - 10.7) / 100 + case when k <= na then p_fa else p_fb end));
  end loop;
  loop
    m := turn[who] % size[who] + 1 + case when who = 2 then na else 0 end;
    turn[who] := turn[who] + 1;
    pq := q[m]; pd := d[m]; pt := 0.02 + 0.42 * pq * pq; ps := pt + 0.28 + 0.32 * pq;
    st := rem[who]; left_ := st; bust := false;
    for k in 1..3 loop
      dbl := left_ = 50 or (left_ <= 40 and left_ % 2 = 0);
      x := random();
      if left_ > 60 then
        if x < pt then s := 60;
        elsif x < ps then s := 20;
        else
          x := random();
          s := case when x < 0.38 then 5 when x < 0.76 then 1 when x < 0.80 then 15 when x < 0.84 then 3 when x < 0.92 then 12 else 0 end;
        end if;
      elsif dbl then
        if x < pd then s := left_;
        elsif random() < 0.45 then s := left_ / 2;
        else s := 0; end if;
      else
        t := case when left_ > 40 then 40 when left_ > 32 then 32 when left_ > 16 then 16 when left_ > 8 then 8 when left_ > 4 then 4 else 2 end;
        if x < 0.45 + 0.45 * pq then s := left_ - t;
        elsif random() < 0.15 then s := 0;
        else s := 1 + floor(random() * 20)::int; end if;
      end if;
      darts[who] := darts[who] + 1;
      left_ := left_ - s;
      exit when left_ = 0 and dbl;
      if left_ < 2 then bust := true; exit; end if;
    end loop;
    if bust then left_ := st; end if;
    rem[who] := left_;
    visits := visits + 1;
    exit when left_ = 0 or visits >= 300;
    who := 3 - who;
  end loop;
  if left_ != 0 then who := case when rem[1] <= rem[2] then 1 else 2 end; end if;
  return jsonb_build_object('w', who, 'd', darts[who], 'da', darts[1], 'db', darts[2], 'sa', p_start - rem[1], 'sb', p_start - rem[2]);
end $$;

-- A battle between two kept teams: the same eleven matches as Draft, first to
-- six, with the home side's venue working for it.
create or replace function _squad_game(p_home jsonb, p_away jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  ha numeric[]; aa numeric[]; low int[]; v squad_venues; amt text; n numeric := 0; fa numeric := 0; fb numeric := 0;
  f record; side numeric[]; final_ numeric[]; i int; k int := 0; first_ int := 1 + floor(random() * 2)::int; fst int;
  w int[]; legs jsonb; l jsonb; da int; db int; sa int; sb int; ms jsonb := '[]'; won int := 0;
begin
  select array_agg(_squad_avg((c->>'raw')::numeric) order by o) into ha from jsonb_array_elements(p_home->'cards') with ordinality x(c, o);
  select array_agg(_squad_avg((c->>'raw')::numeric) order by o) into aa from jsonb_array_elements(p_away->'cards') with ordinality x(c, o);
  select array_agg(o) into low from (select o::int from unnest(ha) with ordinality x(a, o) order by a, o desc limit 2) y;
  select * into v from squad_venues where card_id = p_home->'venue'->>'card';
  if v.card_id is not null then
    amt := v.amount[coalesce((p_home->'venue'->>'prestige')::int, 0) + 1];
    if v.buff != 'first' then n := amt::numeric; end if;
    if v.buff = 'finish' then fa := n; elsif v.buff = 'visitors' then fb := -n; end if;
  end if;
  if v.buff = 'captain' then ha[1] := ha[1] + n; end if;
  if v.buff = 'underdogs' then foreach i in array low loop ha[i] := ha[i] + n; end loop; end if;
  for f in select * from (values ('Trebles', 1, 3), ('Trebles', 4, 6), ('Doubles', 1, 2), ('Doubles', 3, 4), ('Doubles', 5, 6),
                                 ('Singles', 1, 1), ('Singles', 2, 2), ('Singles', 3, 3), ('Singles', 4, 4), ('Singles', 5, 5), ('Singles', 6, 6)) z(kind, a, b) loop
    k := k + 1;
    side := ha[f.a:f.b];
    if v.buff = lower(f.kind) then side := array(select x + n from unnest(side) with ordinality y(x, o) order by o); end if;
    final_ := case when v.buff = 'decider' then array(select x + n from unnest(side) with ordinality y(x, o) order by o) else side end;
    fst := case when v.buff = 'first' and position(lower(left(f.kind, 1)) in amt) > 0 then 1 when k % 2 = 1 then first_ else 3 - first_ end;
    w := array[0, 0]; legs := '[]'; da := 0; db := 0; sa := 0; sb := 0;
    while w[1] < 2 and w[2] < 2 loop
      l := _squad_leg(case when w[1] = 1 and w[2] = 1 then final_ else side end, aa[f.a:f.b], fa, fb, fst, case when f.kind = 'Singles' then 501 else 701 end);
      w[(l->>'w')::int] := w[(l->>'w')::int] + 1;
      da := da + (l->>'da')::int; db := db + (l->>'db')::int; sa := sa + (l->>'sa')::int; sb := sb + (l->>'sb')::int;
      legs := legs || jsonb_build_array(jsonb_build_object('w', l->'w', 'd', l->'d'));
      fst := 3 - fst;
    end loop;
    if w[1] = 2 then won := won + 1; end if;
    ms := ms || jsonb_build_array(jsonb_build_object('kind', f.kind, 'from', f.a - 1, 'to', f.b, 'for', w[1], 'against', w[2], 'legs', legs,
                                                     'avg', jsonb_build_array(round(sa * 3.0 / da, 1), round(sb * 3.0 / db, 1))));
  end loop;
  return jsonb_build_object('matches', ms, 'for', won, 'against', 11 - won, 'won', won >= 6);
end $$;

-- A kept team as a page sees it: the cards, the venue and one rating.
create or replace function _squad_view(p_team jsonb) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('rating', _squad_rating(p_team),
    'cards', (select jsonb_agg(_squad_card(c->>'card', (c->>'prestige')::int, (c->>'serial')::int) order by o) from jsonb_array_elements(p_team->'cards') with ordinality x(c, o)),
    'venue', case when jsonb_typeof(p_team->'venue') = 'object' then _squad_card(p_team->'venue'->>'card', (p_team->'venue'->>'prestige')::int, null) end);
$$;

create or replace function squad_state() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare t squad_teams; super_ boolean := is_super(); team jsonb;
begin
  perform _squad_check();
  select * into t from squad_teams where user_id = auth.uid();
  team := _squad_saved(auth.uid());
  return jsonb_build_object('live', _squad_live(), 'super', super_,
    'slots', (select jsonb_agg(case when o.pull is not null then _squad_card(o.card, o.prestige, o.serial) || jsonb_build_object('pull', o.pull)
                                 || case when super_ then jsonb_build_object('ovr', _squad_show(o.raw)) else '{}' end end order by s.i)
                from unnest(coalesce(t.slots, array_fill(null::bigint, array[6]))) with ordinality s(pull, i) left join _squad_owned(auth.uid()) o on o.pull = s.pull),
    'venue', (select _squad_card(p.card_id, p.prestige, null) || jsonb_build_object('pull', p.id) from card_pulls p join squad_venues v on v.card_id = p.card_id where p.id = t.venue and p.user_id = auth.uid()),
    'rating', case when team is not null then _squad_rating(team) end,
    'venues', (select jsonb_object_agg(card_id, jsonb_build_object('title', title, 'blurb', blurb)) from squad_venues));
end $$;

-- What can go in a slot: one of each card at each level. The order says
-- nothing about ratings; super admins also get the numbers.
create or replace function squad_cards() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare super_ boolean := is_super();
begin
  perform _squad_check();
  return jsonb_build_object(
    'cards', (select coalesce(jsonb_agg(_squad_card(o.card, o.prestige, o.serial) || jsonb_build_object('pull', o.pull)
                || case when super_ then jsonb_build_object('ovr', _squad_show(o.raw)) else '{}' end order by o.card, o.prestige), '[]')
                from (select distinct on (card, prestige) * from _squad_owned(auth.uid()) order by card, prestige, serial nulls last, pull) o),
    'venues', (select coalesce(jsonb_agg(_squad_card(v.card_id, v.prestige, null) || jsonb_build_object('pull', v.id) order by v.card_id), '[]')
                 from (select distinct on (p.card_id) p.* from card_pulls p join squad_venues q on q.card_id = p.card_id where p.user_id = auth.uid() order by p.card_id, p.prestige desc, p.id) v));
end $$;

create or replace function squad_save(p_slots bigint[], p_venue bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare n int;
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
  insert into squad_teams (user_id, slots, venue) values (auth.uid(), p_slots, p_venue)
  on conflict (user_id) do update set slots = excluded.slots, venue = excluded.venue, updated_at = now();
  return squad_state();
end $$;

-- Fills the team with the best six, keeping the venue if there is one.
create or replace function squad_auto() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s bigint[]; v bigint;
begin
  perform _squad_check();
  select array_agg(pull order by i) into s from _squad_best(auth.uid());
  if s is null then raise exception 'You need some player cards first'; end if;
  while cardinality(s) < 6 loop s := s || null::bigint; end loop;
  select p.id into v from squad_teams t join card_pulls p on p.id = t.venue and p.user_id = t.user_id where t.user_id = auth.uid();
  return squad_save(s, coalesce(v, _squad_best_venue(auth.uid())));
end $$;

-- ------------------------------------------------------------ super admins

-- Everyone who could field a team, with its rating.
create or replace function super_squad_people() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'name', x.name, 'rating', _squad_rating(x.team), 'set', x.saved, 'venue', x.team->'venue'->>'card') order by _squad_rating(x.team) desc, x.name), '[]')
    from (select a.user_id, coalesce(nullif(a.display_name, ''), split_part(a.email, '@', 1)) as name, _squad_any(a.user_id) as team, _squad_saved(a.user_id) is not null as saved
            from accounts a where not a.banned) x where x.team is not null);
end $$;

-- Plays one battle between two people's teams and says how often the home side
-- would win it. Nobody is told and nothing is won.
create or replace function super_squad_test(p_home uuid, p_away uuid, p_runs int default 100) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare h jsonb; a jsonb; g jsonb; w int := 0; n int := greatest(0, least(150, coalesce(p_runs, 100))); nid bigint;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  h := _squad_any(p_home); a := _squad_any(p_away);
  if h is null or a is null then raise exception 'They don''t have six different players yet'; end if;
  g := _squad_game(h, a);
  for i in 1..n loop if (_squad_game(h, a)->>'won')::boolean then w := w + 1; end if; end loop;
  insert into squad_battles (kind, home, away, home_team, away_team, game, home_won, created_by)
  values ('test', p_home, p_away, h, a, g, (g->>'won')::boolean, auth.uid()) returning id into nid;
  return jsonb_build_object('id', nid, 'home', _squad_view(h), 'away', _squad_view(a), 'game', g, 'runs', n, 'home_pct', case when n > 0 then round(100.0 * w / n) end);
end $$;

do $$
declare r record; f text; n text;
begin
  for r in select oid::regprocedure as p, proname from pg_proc where pronamespace = 'public'::regnamespace and (proname like '\_squad\_%' or proname like 'squad\_%' or proname like 'super\_squad\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.p);
    if r.proname not like '\_%' then execute format('grant execute on function %s to authenticated', r.p); end if;
  end loop;
  f := pg_get_functiondef('card_shop()'::regprocedure);
  if position('''squads''' in f) = 0 then
    n := replace(f, E'    ''draft'', case', E'    ''squads'', case when _squad_live() then ''live'' when is_super() then ''test'' end,\n    ''draft'', case');
    if n = f then raise exception 'card_shop not patched'; end if;
    execute n;
  end if;
end $$;
