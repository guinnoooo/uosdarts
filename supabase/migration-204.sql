-- Advanced stats on a player's profile, from every live-scored leg on the
-- site (bull-offs and excluded events left out, as for the averages).
-- Visit bands are cumulative: a 180 also counts as 140+ and 100+.
-- Darts to win only counts 501 legs.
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
    select v.leg_id, v.score, v.darts, mi.start_score, l.winner = mi.side as won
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
    'visits', (select count(*) from vis),
    'v100', (select count(*) filter (where score >= 100) from vis),
    'v140', (select count(*) filter (where score >= 140) from vis),
    'v180', (select count(*) filter (where score = 180) from vis),
    'dtw', coalesce((select jsonb_agg(jsonb_build_array(darts, n) order by darts)
                       from (select darts, count(*)::int as n from per_leg where won and start_score = 501 group by darts) d), '[]'::jsonb))
$$;

grant execute on function public.player_advanced(text) to anon, authenticated;
