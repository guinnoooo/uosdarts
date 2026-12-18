-- A player's stats over a recent stretch (the last p_days days), for the
-- time filter in a profile's Advanced Stats. The same numbers the full view
-- shows: averages (with serious DartConnect-style games, as the full view
-- does), counts from live-scored legs (not friendlies only counted for
-- averages), PC and major wins, the events and
-- matches in that time, and the scoring breakdown. Read-only.
create or replace function public.player_period(p_slug text, p_days int)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  p players;
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 400)));
begin
  select * into p from players where slug = p_slug;
  if not found then return null; end if;
  return (
    with mine as (
      select m.*, t.is_friendly, t.name as tname,
             case when coalesce(m.player1_id, m.counted_p1_id) = p.id then 1 else 2 end as side,
             coalesce(m.finished_at, m.started_at, t.starts_at) as at,
             p.id in (m.player1_id, m.player2_id) as direct
        from matches m
        join tournaments t on t.id = m.tournament_id and t.deleted_at is null
       where p.id in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id))
         and coalesce(m.started_at, m.finished_at, t.starts_at) >= since
    ),
    counted as (select * from mine where stat_pid(mine.tournament_id, p.id) is not null),
    vis as (
      select v.leg_id, v.score, v.darts, v.remaining, v.is_bust, v.darts_at_double, c.start_score,
             l.winner = c.side as won, coalesce(l.bull_off, false) as bull_off, c.direct,
             row_number() over (partition by v.leg_id order by v.id) as n
        from counted c
        join visits v on v.match_id = c.id and v.player = c.side
        left join legs l on l.id = v.leg_id
    ),
    per_leg as (
      select leg_id, bool_or(score = 180) as had180, bool_or(won) as won, max(start_score) as start_score, sum(darts)::int as darts,
             bool_and(direct) as direct
        from vis where not bull_off group by leg_id
    ),
    ext as (
      select sum((e.legs_won + e.legs_lost) * 1503.0 / e.avg) as darts, sum((e.legs_won + e.legs_lost) * 501.0) as scored,
             sum(case when e.first9 is not null then (e.legs_won + e.legs_lost) * 9.0 end) as d9,
             sum(case when e.first9 is not null then (e.legs_won + e.legs_lost) * 3.0 * e.first9 end) as s9
        from external_events e
       where e.player_id = p.id and e.serious and e.avg > 0 and e.played_on >= since::date
    ),
    tot as (
      select coalesce(sum(v.darts), 0) + coalesce((select darts from ext), 0) as darts,
             coalesce(sum(v.score), 0) + coalesce((select scored from ext), 0) as scored,
             coalesce(sum(v.darts) filter (where v.n <= 3), 0) + coalesce((select d9 from ext), 0) as d9,
             coalesce(sum(v.score) filter (where v.n <= 3), 0) + coalesce((select s9 from ext), 0) as s9,
             coalesce(sum(v.darts_at_double), 0) as dbl_at
        from vis v
    ),
    wins as (
      select count(*) filter (where op.is_pc and op.reached = 'winner')::int as pc_wins,
             count(*) filter (where op.is_major and op.reached = 'winner')::int as major_wins
        from oom_points op
       where op.player_id = p.id and op.played_on >= since::date
         and not exists (select 1 from tournaments t where t.id = op.tournament_id and t.deleted_at is not null)
    )
    select jsonb_build_object(
      'since', since::date,
      'career', (select jsonb_build_object(
          'darts', tot.darts,
          'avg', case when tot.darts > 0 then to_char(tot.scored / tot.darts * 3, 'FM990.00') end,
          'first9', case when tot.d9 > 0 then to_char(tot.s9 / tot.d9 * 3, 'FM990.00') end,
          'dbl_pct', case when tot.dbl_at > 0 then to_char(least(100, (select count(*) from per_leg where won)::numeric / tot.dbl_at * 100), 'FM990.0') || '%' end)
        from tot),
      'stats', jsonb_build_object(
          'hit_180s', (select count(*) from vis where direct and score = 180),
          'checkouts_100_plus', (select count(*) from vis where direct and remaining = 0 and score >= 100),
          'high_checkout', (select max(score) from vis where direct and remaining = 0),
          'sheet_legs', (select count(*) from per_leg where direct and won and darts <= 21),
          'pc_wins', (select pc_wins from wins),
          'major_wins', (select major_wins from wins)),
      'events', coalesce((select jsonb_agg(e order by e.day nulls first, e.name) from (
          select t.id::text as id, t.name, t.starts_at::date as day,
                 case when t.is_major then 'major' when t.is_pc then 'pc' else 'event' end as kind,
                 round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2) as avg,
                 (select count(*) from matches m2 where m2.tournament_id = t.id and m2.status = 'complete'
                     and p.id in (coalesce(m2.player1_id, m2.counted_p1_id), coalesce(m2.player2_id, m2.counted_p2_id))) as played,
                 (select count(*) from matches m2 where m2.tournament_id = t.id and m2.status = 'complete'
                     and match_winner_side(m2) = case when coalesce(m2.player1_id, m2.counted_p1_id) = p.id then 1
                                                      when coalesce(m2.player2_id, m2.counted_p2_id) = p.id then 2 end) as won,
                 (select op.reached from oom_points op where op.player_id = p.id and op.tournament_id = t.id limit 1) as reached,
                 (select op.points from oom_points op where op.player_id = p.id and op.tournament_id = t.id limit 1) as points
            from mine mi
            join tournaments t on t.id = mi.tournament_id
            join visits v on v.match_id = mi.id and v.player = mi.side
           where not coalesce(t.is_friendly, false)
           group by t.id
          union all
          select 'x' || e.id, e.event, e.played_on, 'external', e.avg, null, null, null, null
            from external_events e where e.player_id = p.id and e.played_on >= since::date
             and e.source is distinct from 'Challonge' and e.show_as_event
          union all
          select 'o' || op.id, op.event_name, op.played_on, case when op.is_major then 'major' when op.is_pc then 'pc' else 'event' end,
                 null, null, null, op.reached, op.points
            from oom_points op where op.player_id = p.id and op.played_on >= since::date and op.tournament_id is null
        ) e), '[]'::jsonb),
      'matches', coalesce((select jsonb_agg(x order by x.at desc) from (
          select mi.id, case when coalesce(mi.is_friendly, false) then 'Friendly' else mi.tname end as event, mi.at,
                 case when mi.side = 1 then coalesce(p2.name, mi.p2_name) else coalesce(p1.name, mi.p1_name) end as opponent,
                 case when mi.side = 1 then mi.p1_legs else mi.p2_legs end as legs_for,
                 case when mi.side = 1 then mi.p2_legs else mi.p1_legs end as legs_against,
                 match_winner_side(m) = mi.side as won,
                 (select round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2) from visits v
                   where v.match_id = mi.id and v.player = mi.side) as avg
            from mine mi
            join matches m on m.id = mi.id
            left join players p1 on p1.id = coalesce(mi.player1_id, mi.counted_p1_id)
            left join players p2 on p2.id = coalesce(mi.player2_id, mi.counted_p2_id)
           where mi.status = 'complete'
           order by mi.at desc limit 50) x), '[]'::jsonb),
      'adv', jsonb_build_object(
          'legs', (select count(*) from per_leg),
          'legs_180', (select count(*) filter (where had180) from per_leg),
          'visits', (select count(*) from vis where not bull_off and not coalesce(is_bust, false)
                       and (remaining >= 51 or (score >= 100 and remaining > 0))),
          'v100', (select count(*) from vis where not bull_off and not coalesce(is_bust, false)
                     and (remaining >= 51 or (score >= 100 and remaining > 0)) and score >= 100),
          'v140', (select count(*) from vis where not bull_off and not coalesce(is_bust, false)
                     and (remaining >= 51 or (score >= 100 and remaining > 0)) and score >= 140),
          'v180', (select count(*) from vis where not bull_off and not coalesce(is_bust, false)
                     and (remaining >= 51 or (score >= 100 and remaining > 0)) and score = 180),
          'dtw', coalesce((select jsonb_agg(jsonb_build_array(darts, n) order by darts)
                   from (select darts, count(*)::int as n from per_leg where won and start_score = 501 group by darts) d), '[]'::jsonb))
    )
  );
end $$;
grant execute on function public.player_period(text, int) to anon, authenticated;
