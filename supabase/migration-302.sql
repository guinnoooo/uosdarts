-- Squad Battles: playing one. You attack someone's saved team. A bull-off
-- decides who throws first, the scoring is played out here, and you throw
-- your own finishes. Venues get themed buffs (franny teams, alumni, big
-- drinkers, legends). Still hidden until card_settings squads.live.

-- Who a themed buff helps. Alumni are marked on the site's player files, so
-- they're listed here too; drinkers and legends come from the cards.
create table if not exists squad_groups (grp text not null, slug text not null, primary key (grp, slug));
alter table squad_groups enable row level security;
revoke all on squad_groups from anon, authenticated;
insert into squad_groups
select 'understudies', unnest(array['will-brice','mike-britland','adam-butcher','dan-campbell','matt-duke','luke-egan','rufus-eden','callum-ellis','oli-graham','tom-graham','mikey-guinness','max-halder','danny-hartland','louis-healy','tom-halliday','alb-jarman','darsh-johar','jack-mcknight','harvey-richards','jack-stoddard','louis-woods-kelly'])
union all select 'academicals', unnest(array['james-beer','luke-davies','lewis-forrest','george-francis','seamus-grant','liam-gray','james-henderson','joe-hopkins','joel-keaney','jack-kelly','adam-khalil','jack-lewis','jack-newton','oliver-nunn','ben-ocallaghan','oliver-pratt','jack-quinn','adam-warner','matt-watts','dan-wells','aidan-wood'])
union all select 'slingers', unnest(array['ed-browne','barney-chaudhry','aidan-garratt','matt-hawkins','cian-hughes','james-lauer','sam-oddy','jake-oneill','ruben-parker','rory-peach','james-phillips','tom-sibley','sam-tookey','tommy-watson','sam-wilkins'])
union all select 'alumni', unnest(array['adam-butcher','harvey-richards','jack-newton','james-beer','lewis-forrest','luke-davies','matt-duke','matt-watts','max-leeves','mikey-guinness','oli-graham'])
union all select 'alumni', slug from players where year = 'Alumni' and slug is not null and not coalesce(is_team, false)
on conflict do nothing;

create or replace function _squad_tags(p_people text[], p_grp text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select distinct g.grp as x from squad_groups g where g.slug = any (p_people) and not (g.grp = 'alumni' and p_grp = 'legend')
    union select 'legends' where p_grp = 'legend'
    union select 'drinkers' where exists (select 1 from card_catalogue c where c.kind = 'drinker' and c.active and c.player_slug = any (p_people))) y;
$$;

create or replace function _squad_any(p_user uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when count(*) = 6 then jsonb_build_object(
      'cards', jsonb_agg(jsonb_build_object('card', s.card, 'prestige', s.prestige, 'serial', s.serial, 'raw', s.raw, 'tags', _squad_tags(d.people, d.grp)) order by s.i),
      'lineup', _squad_lineup((select lineup from squad_teams where user_id = p_user)),
      'venue', (select jsonb_build_object('card', p.card_id, 'prestige', p.prestige) from card_pulls p join squad_venues v on v.card_id = p.card_id
                 where p.user_id = p_user and p.id = case when exists (select 1 from squad_teams where user_id = p_user)
                   then (select venue from squad_teams where user_id = p_user) else _squad_best_venue(p_user) end)) end
    from _squad_places(p_user) s left join draft_cards d on d.id = s.card;
$$;

-- The places in a team that a buff for particular players helps.
create or replace function _squad_helped(p_team jsonb, p_buff text, p_level int) returns int[]
language sql stable set search_path to 'public' as $$
  with c as (select o::int as i, (x->>'raw')::numeric as raw, x->'tags' as tags from jsonb_array_elements(p_team->'cards') with ordinality y(x, o))
  select coalesce(case p_buff
    when 'captain' then array[1]
    when 'best' then array(select i from c order by raw desc, i limit p_level + 1)
    when 'underdogs' then array(select i from c order by raw, i desc limit 2)
    else array(select i from c where tags ? p_buff order by i) end, '{}');
$$;

-- The rating an average plays at, back from _squad_avg and _squad_show.
create or replace function _squad_ovr(p_avg numeric) returns numeric
language sql immutable as $$ select greatest(1, least(110, 50 + ((p_avg * 1.1 - 70) / 0.6 + 37) * 50 / 59)) $$;

-- What a dart landing at (x, y) mm from the middle scores.
create or replace function _squad_score(p_x float8, p_y float8) returns jsonb
language plpgsql immutable as $$
declare r float8 := sqrt(p_x * p_x + p_y * p_y); n int;
begin
  if r <= 6.35 then return '{"v": 50, "dbl": true, "label": "Bull"}'; elsif r <= 15.9 then return '{"v": 25, "dbl": false, "label": "25"}';
  elsif r > 170 then return '{"v": 0, "dbl": false, "label": "Miss"}'; end if;
  n := (array[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5])[(floor((degrees(atan2(p_x, p_y)) + 369) / 18)::int % 20) + 1];
  return case when r >= 162 then jsonb_build_object('v', n * 2, 'dbl', true, 'label', 'D' || n) when r between 99 and 107 then jsonb_build_object('v', n * 3, 'dbl', false, 'label', 'T' || n)
              else jsonb_build_object('v', n, 'dbl', false, 'label', n::text) end;
end $$;

-- A battle, ready to play: both teams' averages in order with the venue's
-- buff worked in, and who plays where. p_first throws first in the first
-- match (1 home, 2 away) and they take turns after that.
create or replace function _squad_begin(p_home jsonb, p_away jsonb, p_first int) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare ha numeric[]; aa numeric[]; v squad_venues; lvl int := coalesce((p_home->'venue'->>'prestige')::int, 0); amt text; n numeric := 0; i int; mod numeric[] := '{0,0,0,0,0,0}'; l jsonb; ls int[] := '{}'; t jsonb; k text;
begin
  select array_agg(_squad_avg((c->>'raw')::numeric) order by o) into ha from jsonb_array_elements(p_home->'cards') with ordinality x(c, o);
  select array_agg(_squad_avg((c->>'raw')::numeric) order by o) into aa from jsonb_array_elements(p_away->'cards') with ordinality x(c, o);
  if p_home->'venue'->>'buff' is not null then
    v.buff := p_home->'venue'->>'buff'; amt := p_home->'venue'->>'amount';
  else
    select * into v from squad_venues where card_id = p_home->'venue'->>'card';
    amt := v.amount[lvl + 1];
  end if;
  if v.buff not in ('first', 'none') then n := amt::numeric; end if;
  if v.buff in ('captain', 'best', 'underdogs', 'understudies', 'academicals', 'slingers', 'alumni', 'drinkers', 'legends') then
    foreach i in array _squad_helped(p_home, v.buff, lvl) loop ha[i] := ha[i] + n; end loop;
  end if;
  -- What each side gets in trebles, doubles and singles: home then away.
  if v.buff in ('trebles', 'all') then mod[1] := n; end if;
  if v.buff in ('doubles', 'all') then mod[2] := n; end if;
  if v.buff in ('singles', 'all', 'fed') then mod[3] := n; end if;
  if v.buff = 'hostile' then mod[4] := -n; mod[5] := -n; end if;
  if v.buff in ('hostile', 'fed') then mod[6] := -n; end if;
  foreach t in array array[_squad_lineup(p_home->'lineup'), _squad_lineup(p_away->'lineup')] loop
    foreach k in array array['t', 'd', 's'] loop ls := ls || array(select x::int from jsonb_array_elements_text(t->k) with ordinality y(x, o) order by o); end loop;
  end loop;
  return jsonb_build_object('h', ha, 'a', aa, 'mod', mod, 'places', ls, 'fa', case when v.buff = 'finish' then n else 0 end, 'fb', case when v.buff = 'visitors' then -n else 0 end,
    'last', case when v.buff = 'decider' then n else 0 end, 'starts', case when v.buff = 'first' then amt else '' end,
    'kick', case when v.buff = 'kicked' and random() < n then 1 + floor(random() * 6)::int else 0 end,
    'first', p_first, 'm', 1, 'won', '[0, 0]'::jsonb, 'rem', null, 'matches', '[]'::jsonb);
end $$;

-- Plays a battle on. Each match is one leg: 701 in the trebles and doubles,
-- 501 in the singles, first to six matches. With p_hand it stops whenever
-- the away side is on a finish, for them to throw it (throw says who, what's
-- left and how good they are); log is every visit since it last stopped.
-- On a finish, doubles and trebles go in as often as they do for a decent
-- thrower in the throwing game with that card, so neither side has an edge.
create or replace function _squad_run(p jsonb, p_hand boolean) returns jsonb
language plpgsql set search_path to 'public' as $$
declare
  ha numeric[] := array(select x::numeric from jsonb_array_elements_text(p->'h') with ordinality y(x, o) order by o);
  aa numeric[] := array(select x::numeric from jsonb_array_elements_text(p->'a') with ordinality y(x, o) order by o);
  mod numeric[] := array(select x::numeric from jsonb_array_elements_text(p->'mod') with ordinality y(x, o) order by o);
  pl int[] := array(select x::int from jsonb_array_elements_text(p->'places') with ordinality y(x, o) order by o);
  fa numeric := (p->>'fa')::numeric; fb numeric := (p->>'fb')::numeric; last_ numeric := (p->>'last')::numeric; starts text := p->>'starts'; kick int := (p->>'kick')::int; first_ int := (p->>'first')::int;
  m int := (p->>'m')::int; w1 int := (p->'won'->>0)::int; w2 int := (p->'won'->>1)::int; ms jsonb := p->'matches'; lg jsonb := '[]';
  fresh boolean := jsonb_typeof(p->'rem') = 'null'; r1 int := (p->'rem'->>0)::int; r2 int := (p->'rem'->>1)::int; who int := (p->>'who')::int;
  t1 int := (p->'turn'->>0)::int; t2 int := (p->'turn'->>1)::int; d1 int := (p->'darts'->>0)::int; d2 int := (p->'darts'->>1)::int;
  from_ int[] := '{1,4,7,9,11,13,14,15,16,17,18}'; size int[] := '{3,3,2,2,2,1,1,1,1,1,1}'; g int; st int; slot int; av numeric; x float8; q float8; ov float8; pt float8; ps float8; pd float8; left_ int; s int; t int; k int; dbl boolean; fin boolean; v0 int; n int := 0;
begin
  while w1 < 6 and w2 < 6 and m <= 11 loop
    g := case when m <= 2 then 1 when m <= 5 then 2 else 3 end;
    st := case g when 3 then 501 else 701 end;
    if fresh then
      if g = 3 and kick > 0 and pl[18 + 12 + m - 5] = kick then
        ms := ms || jsonb_build_array(jsonb_build_object('g', g, 'h', jsonb_build_array(pl[from_[m]] - 1), 'a', jsonb_build_array(kick - 1), 'w', 1, 'kicked', true));
        if p_hand then lg := lg || jsonb_build_array(jsonb_build_object('m', m, 'kicked', kick - 1)); end if;
        w1 := w1 + 1; m := m + 1; kick := 0;
        continue;
      end if;
      who := case when position(substr('tds', g, 1) in starts) > 0 then 1 when m % 2 = 1 then first_ else 3 - first_ end;
      r1 := st; r2 := st; t1 := 0; t2 := 0; d1 := 0; d2 := 0; fresh := false;
    end if;
    while r1 > 0 and r2 > 0 loop
      left_ := case who when 1 then r1 else r2 end;
      fin := left_ <= 170 and left_ not in (169, 168, 166, 165, 163, 162, 159);
      if who = 1 then slot := pl[from_[m] + t1 % size[m]]; av := ha[slot] + mod[g] + case when w1 = 5 and w2 = 5 then last_ else 0 end;
      else slot := pl[18 + from_[m] + t2 % size[m]]; av := aa[slot] + mod[3 + g]; end if;
      if p_hand and who = 2 and fin then
        return p || jsonb_build_object('m', m, 'won', jsonb_build_array(w1, w2), 'rem', jsonb_build_array(r1, r2), 'who', 2, 'turn', jsonb_build_array(t1, t2), 'darts', jsonb_build_array(d1, d2), 'kick', kick, 'matches', ms, 'log', lg,
          'throw', jsonb_build_object('slot', slot - 1, 'left', r2, 'ovr', round(greatest(30, least(100, _squad_ovr(av) + fb * 130))), 'hits', '[]'::jsonb));
      end if;
      -- Ten off for scoring, as finishing this well would put averages up by ten.
      x := greatest(28, least(84, av - 10));
      q := case when x < 34 then 0.281 + (x - 30) * 0.0308 when x < 50 then 0.404 + (x - 34) * 0.0111 when x < 66 then 0.582 + (x - 50) * 0.0099 else 0.741 + (x - 66) * 0.0093 end;
      ov := greatest(0, (_squad_ovr(av) - 50) / 50);
      pd := greatest(0.05, 0.17 + 0.32 * power(ov, 1.7) + case who when 1 then fa else fb end);
      pt := case when fin then 0.12 + 0.36 * power(ov, 1.5) else 0.02 + 0.42 * q * q end;
      ps := pt + 0.28 + 0.32 * q;
      v0 := left_;
      for k in 1..3 loop
        dbl := left_ = 50 or (left_ <= 40 and left_ % 2 = 0);
        x := random();
        if left_ > 60 then
          if x < pt then s := case when left_ = 61 then 57 else 60 end;
          elsif x < ps then s := 20;
          else x := random(); s := case when x < 0.38 then 5 when x < 0.76 then 1 when x < 0.80 then 15 when x < 0.84 then 3 when x < 0.92 then 12 else 0 end; end if;
        elsif dbl then
          if x < pd * (case when left_ = 50 then 0.6 else 1 end) then s := left_;
          elsif random() < 0.45 then s := left_ / 2;
          else s := 0; end if;
        else
          t := case when left_ > 40 then 40 when left_ > 32 then 32 when left_ > 16 then 16 when left_ > 8 then 8 when left_ > 4 then 4 else 2 end;
          if x < 0.45 + 0.45 * q then s := left_ - t; elsif random() < 0.15 then s := 0; else s := 1 + floor(random() * 20)::int; end if;
        end if;
        if who = 1 then d1 := d1 + 1; else d2 := d2 + 1; end if;
        left_ := left_ - s;
        exit when left_ = 0 and dbl;
        if left_ < 2 then left_ := v0; exit; end if;
      end loop;
      if who = 1 then r1 := left_; t1 := t1 + 1; else r2 := left_; t2 := t2 + 1; end if;
      if p_hand then lg := lg || jsonb_build_array(jsonb_build_array(m, who, slot - 1, v0 - left_, left_)); end if;
      who := 3 - who;
      n := n + 1;
      -- Nobody can finish: whoever's closer has it.
      if n > 2000 then if r1 <= r2 then r1 := 0; else r2 := 0; end if; end if;
    end loop;
    ms := ms || jsonb_build_array(jsonb_build_object('g', g, 'h', (select jsonb_agg(pl[i] - 1 order by i) from generate_series(from_[m], from_[m] + size[m] - 1) i), 'a', (select jsonb_agg(pl[18 + i] - 1 order by i) from generate_series(from_[m], from_[m] + size[m] - 1) i),
      'w', case when r1 = 0 then 1 else 2 end, 'avg', jsonb_build_array(round((st - r1) * 3.0 / greatest(d1, 1), 1), round((st - r2) * 3.0 / greatest(d2, 1), 1)), 'left', greatest(r1, r2)));
    if r1 = 0 then w1 := w1 + 1; else w2 := w2 + 1; end if;
    if p_hand then lg := lg || jsonb_build_array(jsonb_build_object('m', m, 'w', case when r1 = 0 then 1 else 2 end)); end if;
    m := m + 1; fresh := true;
  end loop;
  return (p - 'throw') || jsonb_build_object('m', m, 'won', jsonb_build_array(w1, w2), 'rem', null, 'matches', ms, 'log', lg, 'kick', kick, 'done', true);
end $$;

-- A whole battle with nobody throwing, for testing teams and buffs.
create or replace function _squad_game(p_home jsonb, p_away jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  r := _squad_run(_squad_begin(p_home, p_away, 1 + floor(random() * 2)::int), false);
  return jsonb_build_object('matches', r->'matches', 'for', r->'won'->0, 'against', r->'won'->1, 'won', (r->'won'->>0)::int = 6);
end $$;
drop function if exists _squad_leg(numeric[], numeric[], numeric, numeric, int, int);

-- ------------------------------------------------------------- the battles

-- status: bull (the bull-off), playing, or done. game is where it's up to,
-- bull the two bull-off darts each round, change what it did to the ratings.
alter table squad_battles alter column home_won drop not null;
alter table squad_battles add column if not exists status text not null default 'done', add column if not exists bull jsonb not null default '[]',
  add column if not exists darts int not null default 0, add column if not exists change jsonb, add column if not exists moved_at timestamptz not null default now();
create unique index if not exists squad_battles_open on squad_battles (away) where status != 'done';

do $$
declare f text := pg_get_functiondef('_squad_rank(uuid,uuid,boolean,boolean)'::regprocedure); n text;
begin
  n := replace(f, 'where kind = ''ranked'' and home', 'where kind = ''ranked'' and status = ''done'' and home');
  if n = f then raise exception 'rank not patched'; end if;
  execute n;
end $$;

create or replace function _squad_name(p_user uuid) returns text
language sql stable security definer set search_path to 'public' as $$ select coalesce((select nullif(display_name, '') from accounts where user_id = p_user), 'Unnamed') $$;

-- Ends a battle and moves the ratings.
create or replace function _squad_finish(p_id bigint, p_home_won boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles; c jsonb;
begin
  select * into b from squad_battles where id = p_id and status != 'done' for update;
  if b.id is null then return; end if;
  c := _squad_rank(b.home, b.away, p_home_won, jsonb_typeof(b.home_team->'venue') = 'object');
  update squad_battles set status = 'done', home_won = p_home_won, change = c, moved_at = now() where id = p_id;
end $$;

-- The best player in a team, and how good they are, for the bull-off.
create or replace function _squad_top(p_team jsonb) returns jsonb
language sql stable set search_path to 'public' as $$
  select jsonb_build_object('slot', o - 1, 'ovr', _squad_show((c->>'raw')::numeric)) from jsonb_array_elements(p_team->'cards') with ordinality x(c, o) order by (c->>'raw')::numeric desc, o limit 1;
$$;

-- A battle as the attacker sees it: their team's six players, with who's
-- playing where only as each match is reached.
create or replace function _squad_battle(b squad_battles) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare m int := (b.game->>'m')::int; g int; pl jsonb := b.game->'places'; f int; z int;
begin
  g := case when m <= 2 then 1 when m <= 5 then 2 else 3 end;
  f := (array[1,4,7,9,11,13,14,15,16,17,18])[m]; z := (array[3,3,2,2,2,1,1,1,1,1,1])[m];
  return jsonb_build_object('id', b.id, 'status', b.status, 'them', _squad_name(b.home), 'darts', b.darts,
    'mine', _squad_view(b.away_team)->'cards', 'rating', _squad_rating(b.away_team), 'theirs', _squad_view(b.home_team)->'cards', 'their_rating', _squad_rating(b.home_team), 'venue', _squad_view(b.home_team)->'venue',
    'bull', b.bull, 'top', _squad_top(b.away_team), 'their_top', _squad_top(b.home_team)->'slot',
    'won', jsonb_build_array(b.game->'won'->1, b.game->'won'->0), 'matches', b.game->'matches', 'log', b.game->'log', 'throw', b.game->'throw', 'first', (b.game->>'first')::int = 2,
    'now', case when b.status = 'playing' then jsonb_build_object('m', m, 'g', g, 'rem', jsonb_build_array(b.game->'rem'->1, b.game->'rem'->0),
      'h', (select jsonb_agg((pl->>(i - 1))::int - 1 order by i) from generate_series(f, f + z - 1) i), 'a', (select jsonb_agg((pl->>(i + 17))::int - 1 order by i) from generate_series(f, f + z - 1) i)) end,
    'result', case when b.status = 'done' then jsonb_build_object('won', not b.home_won, 'change', b.change->'away', 'gave_up', not coalesce((b.game->>'done')::boolean, false)) end);
end $$;

-- Today's people to attack: six of the nearest to you in the ranking, the
-- same six all day.
create or replace function _squad_rivals(p_user uuid) returns table (user_id uuid, team jsonb, elo numeric)
language sql stable security definer set search_path to 'public' as $$
  with s as (select id from squad_seasons where ended_at is null),
  me as materialized (select coalesce((select rating from squad_ranks k, s where k.season = s.id and k.user_id = p_user), 1000) as r, coalesce(_squad_rating(_squad_any(p_user)), 80) as mine),
  near as (select a.user_id, _squad_any(a.user_id) as team, coalesce(k.rating, 1000) as elo from accounts a cross join s left join squad_ranks k on k.season = s.id and k.user_id = a.user_id
            where a.user_id != p_user and not a.banned),
  pool as (select n.* from near n, me where n.team is not null order by abs(round(n.elo / 25) - round(me.r / 25)), abs(_squad_rating(n.team) - me.mine), n.user_id limit 14)
  select p.user_id, p.team, p.elo from pool p order by md5(p.user_id::text || p_user::text || (now() at time zone 'Europe/London')::date::text) limit 6;
$$;

-- The battle tab: one you're in the middle of, who you can attack, and your
-- last few. A battle left for a day is lost.
create or replace function squad_battle() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles;
begin
  perform _squad_check();
  select * into b from squad_battles where away = auth.uid() and status != 'done';
  if b.id is not null and b.created_at < now() - interval '1 day' then perform _squad_finish(b.id, true); b := null; end if;
  if b.id is not null then return jsonb_build_object('open', _squad_battle(b)); end if;
  return jsonb_build_object('ready', _squad_any(auth.uid()) is not null,
    'rivals', (select coalesce(jsonb_agg(jsonb_build_object('id', r.user_id, 'name', _squad_name(r.user_id), 'rating', _squad_rating(r.team), 'cards', _squad_view(r.team)->'cards', 'venue', _squad_view(r.team)->'venue', 'elo', round(r.elo),
                   'tier', (select _squad_tier(k.rating) from squad_ranks k join squad_seasons s on s.id = k.season and s.ended_at is null where k.user_id = r.user_id and k.played >= _squad_placing()),
                   'today', (select count(*) from squad_battles x where x.home = r.user_id and x.away = auth.uid() and x.kind = 'ranked' and x.created_at >= date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London')) order by _squad_rating(r.team) desc), '[]') from _squad_rivals(auth.uid()) r),
    'recent', (select coalesce(jsonb_agg(z.j order by z.id desc), '[]') from (select x.id, jsonb_build_object('attack', x.away = auth.uid(), 'who', _squad_name(case when x.away = auth.uid() then x.home else x.away end), 'at', x.created_at,
                   'won', x.home_won = (x.home = auth.uid()), 'score', case when x.away = auth.uid() then jsonb_build_array(x.game->'won'->1, x.game->'won'->0) else x.game->'won' end,
                   'change', case when x.away = auth.uid() then x.change->'away' else x.change->'home' end) as j
                 from squad_battles x where x.kind = 'ranked' and x.status = 'done' and auth.uid() in (x.home, x.away) order by x.id desc limit 10) z));
end $$;

create or replace function squad_attack(p_user uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare h jsonb; a jsonb; b squad_battles;
begin
  perform _squad_check();
  perform pg_advisory_xact_lock(hashtext('squad' || auth.uid()::text));
  if exists (select 1 from squad_battles where away = auth.uid() and status != 'done') then raise exception 'Finish the battle you''re in first'; end if;
  if not exists (select 1 from _squad_rivals(auth.uid()) r where r.user_id = p_user) then raise exception 'You can''t attack them today'; end if;
  h := _squad_any(p_user); a := _squad_any(auth.uid());
  if a is null then raise exception 'You need six different players first'; end if;
  insert into squad_battles (kind, home, away, home_team, away_team, game, status, created_by) values ('ranked', p_user, auth.uid(), h, a, '{"won": [0, 0], "matches": []}', 'bull', auth.uid()) returning * into b;
  return _squad_battle(b);
end $$;

-- A battle of yours to throw in. p_n is how many darts it's had, so one sent
-- twice only counts once.
create or replace function _squad_mine(p_id bigint, p_n int, p_status text, p_x float8, p_y float8) returns squad_battles
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles;
begin
  perform _squad_check();
  select * into b from squad_battles where id = p_id and away = auth.uid() for update;
  if b.id is null then raise exception 'That isn''t your battle'; end if;
  if b.status != p_status or b.darts is distinct from p_n then raise exception 'That dart has already been thrown. Reload the page to carry on.'; end if;
  if p_x is null or p_y is null or abs(p_x) > 400 or abs(p_y) > 400 or not (p_x = p_x and p_y = p_y) then raise exception 'That dart didn''t land'; end if;
  if b.darts > 0 and b.moved_at > clock_timestamp() - interval '0.6 seconds' then raise exception 'Too quick. Throw that one again.'; end if;
  return b;
end $$;

-- The bull-off: your best player against theirs. Nearest the bull throws
-- first. Both in the bull, or both in the 25, and it's thrown again.
create or replace function squad_bull(p_id bigint, p_n int, p_x float8, p_y float8) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles; sd float8; a float8; r float8; x float8; y float8; d1 float8; d2 float8; z1 int; z2 int; w int;
begin
  b := _squad_mine(p_id, p_n, 'bull', p_x, p_y);
  sd := 17 - 10 * greatest(0, least(1, ((_squad_top(b.home_team)->>'ovr')::float8 - 50) / 50));
  a := 2 * pi() * random(); r := sd * sqrt(-2 * ln(greatest(random(), 1e-9)));
  x := r * cos(a); y := r * sin(a);
  d1 := r; d2 := sqrt(p_x * p_x + p_y * p_y);
  z1 := case when d1 <= 6.35 then 0 when d1 <= 15.9 then 1 else 2 end; z2 := case when d2 <= 6.35 then 0 when d2 <= 15.9 then 1 else 2 end;
  w := case when z1 < z2 then 1 when z2 < z1 then 2 when z1 < 2 then 0 when d1 < d2 then 1 else 2 end;
  b.bull := b.bull || jsonb_build_array(jsonb_build_object('me', jsonb_build_array(p_x, p_y), 'them', jsonb_build_array(round(x::numeric, 2), round(y::numeric, 2)), 'w', w));
  b.darts := b.darts + 1;
  if w > 0 then
    b.game := _squad_run(_squad_begin(b.home_team, b.away_team, w), true);
    b.status := 'playing';
  end if;
  update squad_battles set bull = b.bull, darts = b.darts, game = b.game, status = b.status, moved_at = clock_timestamp() where id = b.id;
  if (b.game->>'done')::boolean then perform _squad_finish(b.id, true); end if;
  select * into b from squad_battles where id = b.id;
  return _squad_battle(b);
end $$;

-- One dart at your finish. The visit ends with a checkout, a bust or the
-- third dart, and then the battle plays on to your next finish.
create or replace function squad_dart(p_id bigint, p_n int, p_x float8, p_y float8) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles; t jsonb; s jsonb; left_ int; was int; out_ boolean; bust boolean; n int; g jsonb;
begin
  b := _squad_mine(p_id, p_n, 'playing', p_x, p_y);
  g := b.game; t := g->'throw'; was := (g->'rem'->>1)::int;
  s := _squad_score(p_x, p_y);
  left_ := (t->>'left')::int - (s->>'v')::int;
  out_ := left_ = 0 and (s->>'dbl')::boolean;
  bust := not out_ and left_ < 2;
  t := t || jsonb_build_object('left', left_, 'hits', (t->'hits') || jsonb_build_array(s->'label'));
  n := jsonb_array_length(t->'hits');
  if out_ or bust or n = 3 then
    g := jsonb_set(jsonb_set(jsonb_set(g, '{rem,1}', to_jsonb(case when bust then was else left_ end)), '{turn,1}', to_jsonb((g->'turn'->>1)::int + 1)), '{darts,1}', to_jsonb((g->'darts'->>1)::int + n));
    g := _squad_run((g - 'throw') || '{"who": 1}', true);
  else
    g := g || jsonb_build_object('throw', t, 'log', '[]'::jsonb);
  end if;
  update squad_battles set game = g, darts = darts + 1, moved_at = clock_timestamp() where id = b.id;
  if (g->>'done')::boolean then perform _squad_finish(b.id, (g->'won'->>0)::int = 6); end if;
  select * into b from squad_battles where id = b.id;
  return _squad_battle(b) || jsonb_build_object('hit', s || jsonb_build_object('left', case when bust then was else left_ end, 'bust', bust, 'out', out_));
end $$;

create or replace function squad_give_up(p_id bigint) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  perform _squad_check();
  if not exists (select 1 from squad_battles where id = p_id and away = auth.uid() and status != 'done') then raise exception 'That battle is over'; end if;
  perform _squad_finish(p_id, true);
end $$;

-- ---------------------------------------------------------------- your team

-- Adds which of your players your venue helps (only when it's for some of
-- them), and what the venue does at the level you have.
do $$
declare f text := pg_get_functiondef('squad_state()'::regprocedure); n text;
begin
  n := replace(f, '''venues'', (select', '''helped'', (select to_jsonb(_squad_helped(team, q.buff, p.prestige::int)) from card_pulls p join squad_venues q on q.card_id = p.card_id
                 where p.id = v and p.user_id = auth.uid() and team is not null and q.buff in (''captain'', ''best'', ''underdogs'', ''understudies'', ''academicals'', ''slingers'', ''alumni'', ''drinkers'', ''legends'')),
    ''venues'', (select');
  if n = f then raise exception 'state not patched'; end if;
  execute n;
end $$;

-- ------------------------------------------------------------ super admins

create or replace function _squad_buff_check(p_buff text, p_amount text[]) returns void
language plpgsql immutable as $$
declare x text; top numeric;
begin
  if p_buff not in ('none', 'singles', 'doubles', 'trebles', 'all', 'hostile', 'fed', 'finish', 'visitors', 'captain', 'best', 'underdogs', 'decider', 'first', 'kicked', 'understudies', 'academicals', 'slingers', 'alumni', 'drinkers', 'legends') then raise exception 'No buff called %', p_buff; end if;
  if coalesce(cardinality(p_amount), 0) != 3 then raise exception 'A buff needs a strength for each of the three levels'; end if;
  top := case when p_buff in ('finish', 'visitors') then 0.2 when p_buff = 'kicked' then 1 else 20 end;
  foreach x in array p_amount loop
    if p_buff = 'first' then
      if x is null or x !~ '^[sdt]{1,3}$' then raise exception 'Pick which matches they throw first in'; end if;
    elsif x is null or x !~ '^\d{1,2}(\.\d{1,4})?$' or x::numeric > top then raise exception 'A strength has to be between 0 and %', case top when 0.2 then '20%' when 1 then '100%' else '20' end;
    end if;
  end loop;
end $$;

-- p_who: for a buff that only helps some players, how many of the six it is.
drop function if exists super_squad_buff_test(text, text[]);
create or replace function super_squad_buff_test(p_buff text, p_amount text[], p_who int default 3) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare t jsonb; r jsonb := '[]'; w int; i int; n int := 300;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  perform _squad_buff_check(p_buff, p_amount);
  select jsonb_build_object('cards', jsonb_agg(jsonb_build_object('raw', x, 'tags', case when o <= p_who then jsonb_build_array(p_buff) else '[]' end) order by o)) into t from unnest(array[94, 86, 91, 84, 98, 88]) with ordinality y(x, o);
  for i in 1..3 loop
    w := 0;
    for k in 1..n loop if (_squad_game(t || jsonb_build_object('venue', jsonb_build_object('buff', p_buff, 'amount', p_amount[i], 'prestige', i - 1)), t)->>'won')::boolean then w := w + 1; end if; end loop;
    r := r || to_jsonb(round(100.0 * w / n));
  end loop;
  return r;
end $$;

-- Who's in each group, with everyone who could be.
create or replace function super_squad_groups() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return jsonb_build_object('groups', (select jsonb_object_agg(g.grp, g.s) from (select grp, jsonb_agg(slug order by slug) as s from squad_groups group by grp) g),
    'people', (select jsonb_agg(jsonb_build_object('slug', slug, 'name', name) order by name) from (
      select slug, name from draft_players union select slug, name from players p where slug is not null and not coalesce(is_team, false) and not exists (select 1 from draft_players d where d.slug = p.slug)) x));
end $$;
create or replace function super_squad_group(p_grp text, p_slug text, p_in boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_grp not in ('understudies', 'academicals', 'slingers', 'alumni') then raise exception 'No group called %', p_grp; end if;
  if p_in then insert into squad_groups values (p_grp, p_slug) on conflict do nothing; else delete from squad_groups where grp = p_grp and slug = p_slug; end if;
end $$;

create or replace function super_squad_clear() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if _squad_live() then raise exception 'It''s open now, so the ranking is real'; end if;
  delete from squad_ranks where season = (select id from squad_seasons where ended_at is null);
  delete from squad_battles where kind = 'ranked';
end $$;

insert into squad_venues values
  ('location:balby-rec', 'best', 'Big names', 'Your best player plays better. Your best two at Prestige I and your best three at Prestige II', '{4,4,4}'),
  ('location:beehive', 'understudies', 'Home of the Understudies', 'Your Understudies play better', '{1.5,2.2,3}'),
  ('location:bradgate-wmc', 'alumni', 'Old boys', 'Your alumni play better, but not on Legend cards', '{1.5,2.2,3}'),
  ('location:club-baize', 'fed', 'Food before the singles', 'Your team plays better in singles and the visitors play worse', '{0.9,1.3,1.8}'),
  ('location:cosy-joes', 'drinkers', 'Karaoke', 'Anyone with a Big Drinker card plays better, whichever card of theirs you use', '{3,4,5}'),
  ('location:crookes-social-club', 'academicals', 'Home of the Academicals', 'Your Academicals play better', '{1.5,2.2,3}'),
  ('location:cube-and-triangle', 'kicked', 'Kicked out', 'One of the visitors might get kicked out before their single, and you win it', '{0.5,0.75,1}'),
  ('location:springvale-tavern', 'slingers', 'Home of the Slingers', 'Your Slingers play better', '{1.5,2.2,3}'),
  ('location:university-arms', 'legends', 'Hall of fame', 'Your Legend cards play better', '{2.5,3.3,4}')
on conflict (card_id) do update set buff = excluded.buff, title = excluded.title, blurb = excluded.blurb, amount = excluded.amount;

do $$
declare r record;
begin
  for r in select oid::regprocedure as p, proname from pg_proc where pronamespace = 'public'::regnamespace and (proname like '\_squad\_%' or proname like 'squad\_%' or proname like 'super\_squad\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.p);
    if r.proname not like '\_%' then execute format('grant execute on function %s to authenticated', r.p); end if;
  end loop;
end $$;
