-- The Stats page: every player's numbers from live-scored matches for a time
-- window (p_days, or a season, or all time) and kind of match (all,
-- competitive, pc, major, event, friendly). Averages include serious
-- away games when looking at everything, as profiles do. Doubles events and
-- team entries are left out; 180s, sheet legs and checkouts only count
-- games a player was entered in directly, as profiles do. Read-only, ~130ms.
create or replace function public.stats_table(p_days int default null, p_season text default null, p_kind text default 'all')
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with win as (
    select case when p_days is not null then now() - make_interval(days => greatest(1, least(p_days, 4000))) end as since,
           case when p_season is not null then make_date(left(p_season, 4)::int, 8, 1) end as season_start
  ),
  ms as (
    select m.id, m.tournament_id, m.status, m.start_score, match_winner_side(m) as wside,
           coalesce(m.player1_id, m.counted_p1_id) as a1, coalesce(m.player2_id, m.counted_p2_id) as a2,
           m.player1_id is not null as d1, m.player2_id is not null as d2
      from matches m
      join tournaments t on t.id = m.tournament_id and t.deleted_at is null and not coalesce(t.is_doubles, false)
      cross join win
     where (win.since is null or coalesce(m.finished_at, m.started_at, t.starts_at) >= win.since)
       and (p_season is null or t.season = p_season)
       and case coalesce(p_kind, 'all')
             when 'competitive' then not coalesce(t.is_friendly, false) and coalesce(cardinality(t.bot_ids), 0) = 0
             when 'pc' then t.is_pc
             when 'major' then t.is_major
             when 'event' then not coalesce(t.is_friendly, false) and not t.is_pc and not t.is_major and t.kind is null
                               and coalesce(cardinality(t.bot_ids), 0) = 0
             when 'friendly' then coalesce(t.is_friendly, false)
             else true end
  ),
  sides as (
    select ms.*, s.side, case s.side when 1 then ms.a1 else ms.a2 end as pid,
           case s.side when 1 then ms.d1 else ms.d2 end as direct,
           case s.side when 1 then ms.a2 else ms.a1 end as opp
      from ms cross join (values (1), (2)) s(side)
  ),
  sd as (
    select sides.* from sides join players p on p.id = sides.pid and not coalesce(p.is_team, false)
     where stat_pid(sides.tournament_id, sides.pid) is not null
  ),
  vis as (
    select sd.pid, sd.direct, sd.id as match_id, sd.side, v.leg_id, v.score, v.darts, v.remaining,
           coalesce(v.is_bust, false) as bust, coalesce(v.darts_at_double, 0) as dad,
           row_number() over (partition by v.leg_id, v.player order by v.id) as n
      from sd join visits v on v.match_id = sd.id and v.player = sd.side
  ),
  vleg as (
    select pid, leg_id, bool_and(direct) as direct, sum(darts)::int as darts, sum(score)::int as scored,
           bool_or(score = 180) as had180, max(case when remaining = 0 then score end) as co
      from vis group by pid, leg_id
  ),
  pl as (
    select vl.*, l.winner = sd.side as won, l.winner is not null as decided, l.starter = sd.side as started, sd.start_score
      from vleg vl
      join legs l on l.id = vl.leg_id and not l.bull_off
      join sd on sd.id = l.match_id and sd.pid = vl.pid
  ),
  pv as (
    select pid,
           sum(darts)::numeric as darts, sum(score)::numeric as scored,
           sum(darts) filter (where n <= 3)::numeric as d9, sum(score) filter (where n <= 3)::numeric as s9,
           sum(dad)::int as dad,
           count(*) as visits,
           count(*) filter (where bust) as busts,
           count(*) filter (where not bust and (remaining >= 51 or (score >= 100 and remaining > 0))) as svis,
           count(*) filter (where not bust and (remaining >= 51 or (score >= 100 and remaining > 0)) and score >= 100) as s100,
           count(*) filter (where not bust and (remaining >= 51 or (score >= 100 and remaining > 0)) and score >= 140) as s140,
           count(*) filter (where direct and score = 180) as c180,
           count(*) filter (where direct and score >= 100 and score < 140 and not bust) as c100,
           count(*) filter (where direct and score >= 140 and score < 180 and not bust) as c140,
           count(*) filter (where direct and remaining = 0 and score >= 100) as co100,
           max(score) filter (where direct and remaining = 0) as hico,
           avg(score) filter (where remaining = 0) as avgco
      from vis group by pid
  ),
  plg as (
    select pid,
           count(*) filter (where decided) as legs,
           count(*) filter (where won) as legs_won,
           count(*) filter (where decided and started) as held_of, count(*) filter (where won and started) as held,
           count(*) filter (where decided and not started) as broke_of, count(*) filter (where won and not started) as broke,
           min(darts) filter (where won and start_score = 501) as best_leg,
           avg(darts) filter (where won and start_score = 501) as dtw,
           count(*) filter (where direct and won and start_score = 501 and darts <= 15) as l15,
           count(*) filter (where direct and won and start_score = 501 and darts <= 18) as l18,
           count(*) filter (where direct and won and darts <= 21) as l21,
           count(*) filter (where had180) as legs180
      from pl group by pid
  ),
  pm as (
    select sd.pid,
           count(*) filter (where sd.status = 'complete') as played,
           count(*) filter (where sd.status = 'complete' and sd.wside = sd.side) as won,
           count(distinct sd.tournament_id) as events,
           count(distinct sd.opp) as opponents
      from sd group by sd.pid
  ),
  mavg as (
    select pid, max(a) as best_match from (
      select pid, match_id, sum(score)::numeric / sum(darts) * 3 as a from vis group by pid, match_id having sum(darts) >= 15) x
     group by pid
  ),
  ext as (
    select e.player_id as pid, sum((e.legs_won + e.legs_lost) * 1503.0 / e.avg) as darts, sum((e.legs_won + e.legs_lost) * 501.0) as scored,
           sum(case when e.first9 is not null then (e.legs_won + e.legs_lost) * 9.0 end) as d9,
           sum(case when e.first9 is not null then (e.legs_won + e.legs_lost) * 3.0 * e.first9 end) as s9
      from external_events e cross join win
     where coalesce(p_kind, 'all') = 'all' and e.serious and e.avg > 0
       and (win.since is null or e.played_on >= win.since::date)
       and (win.season_start is null or e.played_on >= win.season_start)
     group by e.player_id
  ),
  oom as (
    select op.player_id as pid, sum(op.points)::int as pts, count(*) filter (where op.reached = 'winner') as titles,
           count(*) filter (where op.reached in ('winner', 'final')) as finals
      from oom_points op cross join win
     where (win.since is null or op.played_on >= win.since::date)
       and (p_season is null or op.season = p_season)
       and not exists (select 1 from tournaments t where t.id = op.tournament_id and t.deleted_at is not null)
       and case coalesce(p_kind, 'all') when 'pc' then op.is_pc when 'major' then op.is_major
             when 'event' then not op.is_pc and not op.is_major when 'friendly' then false else true end
     group by op.player_id
  )
  select coalesce(jsonb_agg(r order by r.name), '[]'::jsonb) from (
    select p.name, p.slug,
           pm.played, pm.won, pm.events, pm.opponents,
           plg.legs, plg.legs_won, plg.held_of, plg.held, plg.broke_of, plg.broke,
           round((coalesce(pv.scored, 0) + coalesce(ext.scored, 0)) / nullif(coalesce(pv.darts, 0) + coalesce(ext.darts, 0), 0) * 3, 2) as avg,
           round((coalesce(pv.s9, 0) + coalesce(ext.s9, 0)) / nullif(coalesce(pv.d9, 0) + coalesce(ext.d9, 0), 0) * 3, 2) as first9,
           round(least(100, plg.legs_won::numeric / nullif(pv.dad, 0) * 100), 1) as co_pct,
           round(pv.dad::numeric / nullif(plg.legs_won, 0), 1) as dad_per,
           pv.darts::int as darts, pv.visits, pv.busts, pv.svis, pv.s100, pv.s140,
           pv.c180, pv.c140, pv.c100, pv.co100, pv.hico, round(pv.avgco, 1) as avgco,
           plg.best_leg, round(plg.dtw, 1) as dtw, plg.l15, plg.l18, plg.l21, plg.legs180,
           round(mavg.best_match, 2) as best_match,
           oom.pts, oom.titles, oom.finals
      from players p
      join pm on pm.pid = p.id
      left join pv on pv.pid = p.id
      left join plg on plg.pid = p.id
      left join mavg on mavg.pid = p.id
      left join ext on ext.pid = p.id
      left join oom on oom.pid = p.id
     where not coalesce(p.is_team, false)
  ) r;
$$;
grant execute on function public.stats_table(int, text, text) to anon, authenticated;
