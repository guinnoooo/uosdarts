-- Squad Battles: matches are the best of three legs again, you can attack
-- anyone near you in the ranking or play a friendly with anyone at all, and a
-- few more names in the groups the venues help.

-- Jack Warburton in the league is Jack Warby here.
insert into squad_groups values ('slingers', 'jack-warby'), ('alumni', 'damien-reed'), ('alumni', 'elliot-hopkins'), ('alumni', 'jordan-sollof'), ('alumni', 'ste-smith'), ('alumni', 'stephen-godfrey')
on conflict do nothing;

-- Longer matches make every buff count for more, so they come down a little.
-- Any that have been changed since are left alone.
update squad_venues v set amount = n.amt from (values
  ('understudies', '{1.5,2.2,3}'::text[], '{1.3,1.8,2.3}'::text[]), ('academicals', '{1.5,2.2,3}', '{1.3,1.8,2.3}'), ('slingers', '{1.5,2.2,3}', '{1.3,1.8,2.3}'), ('alumni', '{1.5,2.2,3}', '{1.3,1.8,2.3}'),
  ('best', '{4,4,4}', '{3.2,3.2,3.2}'), ('fed', '{0.9,1.3,1.8}', '{0.7,1,1.3}'), ('drinkers', '{3,4,5}', '{2.3,3,3.7}'), ('legends', '{2.5,3.3,4}', '{1.6,2.2,2.8}')) n(buff, was, amt)
 where v.buff = n.buff and v.amount = n.was;

-- Plays a battle on. Each match is the best of three legs, from 701 in the
-- trebles and doubles and 501 in the singles, first to six matches. With
-- p_hand it stops whenever the away side is on a finish, for them to throw it
-- (throw says who, what's left and how good they are); log is every visit
-- since it last stopped. On a finish, doubles and trebles go in as often as
-- they do for a decent thrower in the throwing game with that card, so
-- neither side has an edge.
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
  g1 int := coalesce((p->'legs'->>0)::int, 0); g2 int := coalesce((p->'legs'->>1)::int, 0); p1 int := coalesce((p->'pts'->>0)::int, 0); p2 int := coalesce((p->'pts'->>1)::int, 0);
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
      if g1 + g2 = 0 then d1 := 0; d2 := 0; p1 := 0; p2 := 0; end if;
      -- Whoever starts the match also starts a deciding leg.
      who := case when position(substr('tds', g, 1) in starts) > 0 then 1 when m % 2 = 1 then first_ else 3 - first_ end;
      if g1 + g2 = 1 then who := 3 - who; end if;
      r1 := st; r2 := st; t1 := 0; t2 := 0; n := 0; fresh := false;
    end if;
    while r1 > 0 and r2 > 0 loop
      left_ := case who when 1 then r1 else r2 end;
      fin := left_ <= 170 and left_ not in (169, 168, 166, 165, 163, 162, 159);
      if who = 1 then slot := pl[from_[m] + t1 % size[m]]; av := ha[slot] + mod[g] + case when g1 = 1 and g2 = 1 then last_ else 0 end;
      else slot := pl[18 + from_[m] + t2 % size[m]]; av := aa[slot] + mod[3 + g]; end if;
      if p_hand and who = 2 and fin then
        return p || jsonb_build_object('m', m, 'won', jsonb_build_array(w1, w2), 'rem', jsonb_build_array(r1, r2), 'who', 2, 'turn', jsonb_build_array(t1, t2), 'darts', jsonb_build_array(d1, d2), 'legs', jsonb_build_array(g1, g2), 'pts', jsonb_build_array(p1, p2), 'kick', kick, 'matches', ms, 'log', lg,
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
    p1 := p1 + st - r1; p2 := p2 + st - r2;
    if r1 = 0 then g1 := g1 + 1; else g2 := g2 + 1; end if;
    fresh := true;
    if g1 < 2 and g2 < 2 then
      if p_hand then lg := lg || jsonb_build_array(jsonb_build_object('m', m, 'leg', case when r1 = 0 then 1 else 2 end, 'legs', jsonb_build_array(g1, g2))); end if;
      continue;
    end if;
    ms := ms || jsonb_build_array(jsonb_build_object('g', g, 'h', (select jsonb_agg(pl[i] - 1 order by i) from generate_series(from_[m], from_[m] + size[m] - 1) i), 'a', (select jsonb_agg(pl[18 + i] - 1 order by i) from generate_series(from_[m], from_[m] + size[m] - 1) i),
      'w', case when g1 = 2 then 1 else 2 end, 'legs', jsonb_build_array(g1, g2), 'avg', jsonb_build_array(round(p1 * 3.0 / greatest(d1, 1), 1), round(p2 * 3.0 / greatest(d2, 1), 1))));
    if g1 = 2 then w1 := w1 + 1; else w2 := w2 + 1; end if;
    if p_hand then lg := lg || jsonb_build_array(jsonb_build_object('m', m, 'w', case when g1 = 2 then 1 else 2 end)); end if;
    m := m + 1; g1 := 0; g2 := 0;
  end loop;
  return (p - 'throw') || jsonb_build_object('m', m, 'won', jsonb_build_array(w1, w2), 'rem', null, 'legs', null, 'matches', ms, 'log', lg, 'kick', kick, 'done', true);
end $$;

-- ------------------------------------------------------- who you can play

-- What a ranked battle would do to both ratings: { win, lose } for the
-- attacker, and the same for the one at home. It goes on the two ratings,
-- with 60 points for a home venue. If the attacker's team is further ahead of
-- theirs than the ratings say, it meets that halfway, so picking on weak
-- teams doesn't pay. A rating point between two teams counts as 40.
-- Your first ten count double, and the one at home moves half as far.
create or replace function _squad_stakes(h_elo numeric, a_elo numeric, h_played int, a_played int, p_venue boolean, h_team int, a_team int) returns jsonb
language plpgsql stable set search_path to 'public' as $$
declare gap numeric := a_elo - h_elo; ahead numeric := (a_team - h_team) * 40; e numeric; ka numeric; kh numeric;
begin
  if ahead > gap then gap := (gap + ahead) / 2; end if;
  e := 1 / (1 + power(10, -(gap - case when p_venue then 60 else 0 end) / 400));
  ka := case when a_played < _squad_placing() then 48 else 24 end;
  kh := 0.5 * case when h_played < _squad_placing() then 48 else 24 end;
  return jsonb_build_object('win', round(ka * (1 - e), 1), 'lose', round(-ka * e, 1), 'home_win', round(kh * e, 1), 'home_lose', round(-kh * (1 - e), 1));
end $$;

-- How many ranked battles someone has already had against someone today.
create or replace function _squad_today(p_home uuid, p_away uuid) returns int
language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from squad_battles where kind = 'ranked' and status = 'done' and home = p_home and away = p_away
     and created_at >= date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London';
$$;

-- Moves both ratings after a ranked battle (call it before the battle is
-- marked done). Attacking the same person again the same day counts for half
-- the second time and nothing after that.
drop function if exists _squad_rank(uuid, uuid, boolean, boolean);
create or replace function _squad_rank(p_home uuid, p_away uuid, p_home_won boolean, p_home_team jsonb, p_away_team jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s int; h squad_ranks; a squad_ranks; x jsonb; m numeric; dh numeric; da numeric;
begin
  select id into s from squad_seasons where ended_at is null for share;
  if s is null or p_home = p_away then return null; end if;
  insert into squad_ranks (season, user_id) select s, u from unnest(array[p_home, p_away]) u order by u on conflict do nothing;
  perform 1 from squad_ranks where season = s and user_id in (p_home, p_away) order by user_id for update;
  select * into h from squad_ranks where season = s and user_id = p_home;
  select * into a from squad_ranks where season = s and user_id = p_away;
  m := case _squad_today(p_home, p_away) when 0 then 1 when 1 then 0.5 else 0 end;
  x := _squad_stakes(h.rating, a.rating, h.played, a.played, jsonb_typeof(p_home_team->'venue') = 'object', _squad_rating(p_home_team), _squad_rating(p_away_team));
  dh := m * (x->>case when p_home_won then 'home_win' else 'home_lose' end)::numeric;
  da := m * (x->>case when p_home_won then 'lose' else 'win' end)::numeric;
  update squad_ranks set rating = greatest(0, rating + dh) where season = s and user_id = p_home;
  update squad_ranks set rating = greatest(0, rating + da), played = played + 1, won = won + case when p_home_won then 0 else 1 end where season = s and user_id = p_away;
  return jsonb_build_object('home', round(dh, 1), 'away', round(da, 1));
end $$;

create or replace function _squad_finish(p_id bigint, p_home_won boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles; c jsonb;
begin
  select * into b from squad_battles where id = p_id and status != 'done' for update;
  if b.id is null then return; end if;
  if b.kind = 'ranked' then c := _squad_rank(b.home, b.away, p_home_won, b.home_team, b.away_team); end if;
  update squad_battles set status = 'done', home_won = p_home_won, change = c, moved_at = now() where id = p_id;
end $$;

-- Everyone someone can play. near is who they can play for the ranking:
-- within 200 points of them, and always at least the nearest 15.
create or replace function _squad_pool(p_user uuid) returns table (user_id uuid, team jsonb, rating int, elo numeric, played int, near boolean)
language sql stable security definer set search_path to 'public' as $$
  with s as (select id from squad_seasons where ended_at is null),
  me as materialized (select coalesce((select k.rating from squad_ranks k, s where k.season = s.id and k.user_id = p_user), 1000) as r),
  x as materialized (select a.user_id, _squad_any(a.user_id) as team, coalesce(k.rating, 1000) as elo, coalesce(k.played, 0) as played
           from accounts a cross join s left join squad_ranks k on k.season = s.id and k.user_id = a.user_id where a.user_id != p_user and not a.banned)
  select x.user_id, x.team, _squad_rating(x.team), x.elo, x.played, abs(x.elo - me.r) <= 200 or row_number() over (order by abs(x.elo - me.r), x.user_id) <= 15
    from x, me where x.team is not null;
$$;
drop function if exists _squad_rivals(uuid);

-- The battle tab: one you're in the middle of, or everyone you can play with
-- what it'd do to your rating, and your last few. A battle left for a day is
-- lost.
create or replace function squad_battle() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles; mine jsonb; my squad_ranks; top_ numeric;
begin
  perform _squad_check();
  select * into b from squad_battles where away = auth.uid() and status != 'done';
  if b.id is not null and b.created_at < now() - interval '1 day' then perform _squad_finish(b.id, true); b := null; end if;
  if b.id is not null then return jsonb_build_object('open', _squad_battle(b)); end if;
  mine := _squad_any(auth.uid());
  select k.* into my from squad_ranks k join squad_seasons s on s.id = k.season and s.ended_at is null where k.user_id = auth.uid();
  select max(round(k.rating)) into top_ from squad_ranks k join squad_seasons s on s.id = k.season and s.ended_at is null join accounts a on a.user_id = k.user_id and not a.banned where k.played >= _squad_placing();
  return jsonb_build_object('ready', mine is not null, 'rating', case when mine is not null then _squad_rating(mine) end, 'elo', round(coalesce(my.rating, 1000)),
    'rivals', (select coalesce(jsonb_agg(jsonb_build_object('id', r.user_id, 'name', _squad_name(r.user_id), 'rating', r.rating, 'elo', round(r.elo), 'near', r.near,
                   'tier', case when r.played >= _squad_placing() then case when round(r.elo) = top_ then 'top' else _squad_tier(r.elo) end end)
                 || case when r.near and mine is not null then jsonb_build_object('today', _squad_today(r.user_id, auth.uid()),
                     'stakes', _squad_stakes(r.elo, coalesce(my.rating, 1000), r.played, coalesce(my.played, 0), jsonb_typeof(r.team->'venue') = 'object', r.rating, _squad_rating(mine)) - 'home_win' - 'home_lose') else '{}' end
                 order by r.elo desc, r.rating desc), '[]') from _squad_pool(auth.uid()) r),
    'recent', (select coalesce(jsonb_agg(z.j order by z.id desc), '[]') from (select x.id, jsonb_build_object('attack', x.away = auth.uid(), 'friendly', x.kind = 'friendly', 'who', _squad_name(case when x.away = auth.uid() then x.home else x.away end), 'at', x.created_at,
                   'won', x.home_won = (x.home = auth.uid()), 'score', case when x.away = auth.uid() then jsonb_build_array(x.game->'won'->1, x.game->'won'->0) else x.game->'won' end,
                   'change', case when x.away = auth.uid() then x.change->'away' else x.change->'home' end) as j
                 from squad_battles x where x.kind in ('ranked', 'friendly') and x.status = 'done' and auth.uid() in (x.home, x.away) and (x.kind = 'ranked' or x.away = auth.uid()) order by x.id desc limit 10) z));
end $$;

-- Someone's six players and venue, before you play them.
create or replace function squad_rival(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare t jsonb;
begin
  perform _squad_check();
  if exists (select 1 from accounts where user_id = p_user and banned) then return null; end if;
  t := _squad_view(_squad_any(p_user));
  return jsonb_build_object('cards', (select jsonb_agg(c order by c->>'name') from jsonb_array_elements(t->'cards') c), 'venue', t->'venue');
end $$;

drop function if exists squad_attack(uuid);
create or replace function squad_attack(p_user uuid, p_friendly boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare h jsonb; a jsonb; b squad_battles; near_ boolean;
begin
  perform _squad_check();
  perform pg_advisory_xact_lock(hashtext('squad' || auth.uid()::text));
  if exists (select 1 from squad_battles where away = auth.uid() and status != 'done') then raise exception 'Finish the battle you''re in first'; end if;
  select r.team, r.near into h, near_ from _squad_pool(auth.uid()) r where r.user_id = p_user;
  a := _squad_any(auth.uid());
  if h is null then raise exception 'They don''t have a team to play'; end if;
  if a is null then raise exception 'You need six different players first'; end if;
  if not near_ and not p_friendly then raise exception 'They''re too far from you in the ranking, but you can play a friendly'; end if;
  insert into squad_battles (kind, home, away, home_team, away_team, game, status, created_by)
  values (case when p_friendly then 'friendly' else 'ranked' end, p_user, auth.uid(), h, a, '{"won": [0, 0], "matches": []}', 'bull', auth.uid()) returning * into b;
  return _squad_battle(b);
end $$;

do $$
declare r record; f text; n text;
begin
  f := pg_get_functiondef('_squad_battle(squad_battles)'::regprocedure);
  n := replace(replace(f, '''status'', b.status,', '''status'', b.status, ''friendly'', b.kind = ''friendly'','), 'jsonb_build_object(''m'', m, ''g'', g,', 'jsonb_build_object(''m'', m, ''g'', g, ''legs'', jsonb_build_array(b.game->''legs''->1, b.game->''legs''->0),');
  if position('''friendly''' in n) = 0 or position('''legs''' in n) = 0 then raise exception 'battle not patched'; end if;
  execute n;
  f := pg_get_functiondef('super_squad_sim(int)'::regprocedure);
  n := replace(f, '::boolean, jsonb_typeof(o.team->''venue'') = ''object'')', '::boolean, o.team, r.team)');
  if n = f then raise exception 'sim not patched'; end if;
  execute n;
  f := pg_get_functiondef('super_squad_clear()'::regprocedure);
  n := replace(f, 'where kind = ''ranked''', 'where kind in (''ranked'', ''friendly'')');
  if n = f then raise exception 'clear not patched'; end if;
  execute n;
  f := pg_get_functiondef('super_squad_buff_test(text,text[],int)'::regprocedure);
  n := replace(f, 'n int := 300', 'n int := 200');
  if n = f then raise exception 'test not patched'; end if;
  execute n;
  for r in select oid::regprocedure as p, proname from pg_proc where pronamespace = 'public'::regnamespace and (proname like '\_squad\_%' or proname like 'squad\_%' or proname like 'super\_squad\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.p);
    if r.proname not like '\_%' then execute format('grant execute on function %s to authenticated', r.p); end if;
  end loop;
end $$;
