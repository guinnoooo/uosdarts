-- Advanced stats: a 100+ visit that left less than 51 (but wasn't a
-- checkout) still counts as a scoring visit, on top of ones that left 51 or
-- more. Busts never count. Bands are still cumulative (a 180 is
-- also a 140+ and a 100+). Darts to win still counts every 501 leg won.
create or replace function public.player_advanced(p_slug text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with p as (select id from players where slug = p_slug),
  mine as (
    select m.id as match_id, m.start_score,
           case when coalesce(m.player1_id, m.counted_p1_id) = p.id then 1 else 2 end as side
      from p
      join matches m on p.id in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id))
      join tournaments t on t.id = m.tournament_id and t.deleted_at is null
     where stat_pid(m.tournament_id, p.id) is not null
  ),
  vis as (
    select v.leg_id, v.score, v.darts,
           not coalesce(v.is_bust, false) and (v.remaining >= 51 or (v.score >= 100 and v.remaining > 0)) as scoring,
           mi.start_score, l.winner = mi.side as won
      from mine mi
      join visits v on v.match_id = mi.match_id and v.player = mi.side
      join legs l on l.id = v.leg_id and not l.bull_off
  ),
  per_leg as (
    select leg_id, bool_or(score = 180) as had180, bool_or(won) as won, max(start_score) as start_score, sum(darts)::int as darts
      from vis group by leg_id
  )
  select jsonb_build_object(
    'legs', (select count(*) from per_leg),
    'legs_180', (select count(*) filter (where had180) from per_leg),
    'visits', (select count(*) filter (where scoring) from vis),
    'v100', (select count(*) filter (where scoring and score >= 100) from vis),
    'v140', (select count(*) filter (where scoring and score >= 140) from vis),
    'v180', (select count(*) filter (where scoring and score = 180) from vis),
    'dtw', coalesce((select jsonb_agg(jsonb_build_array(darts, n) order by darts)
                       from (select darts, count(*)::int as n from per_leg where won and start_score = 501 group by darts) d), '[]'::jsonb))
$$;
