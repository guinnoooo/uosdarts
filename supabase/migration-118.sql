-- Order of merit tie-breaks, for both the main and the PC-only table:
--   1. points (most)
--   2. PC wins this season (most)
--   3. best finish at a PC this season (furthest round). This only matters
--      between players with no PC wins, since anyone with a win has a best
--      finish of winner.
--   4. PCs played this season (fewest: the same points from fewer PCs)
--   5. three-dart average on the site (highest; none counts as lowest)
-- Players only share a rank if all five are level.
--
-- Best finish comes from the round recorded with each player's PC order of
-- merit points. PCs from before live scoring only recorded the players who
-- scored points, so a player knocked out early at one of those has no finish
-- for it. The rest is as migration-117.

create or replace function public.oom_table(p_season text default '2026/27', p_pc_only boolean default false)
returns table(rank integer, player_name text, player_slug text, total_points numeric, events_scored integer)
language sql stable security definer set search_path to 'public' as $function$
  with live_points as (
    select o.*
      from oom_points o
      left join tournaments t on t.id = o.tournament_id
     where o.tournament_id is null or t.deleted_at is null
  ),
  totals as (
    select
      p.id as player_id,
      p.name as player_name,
      p.slug as player_slug,
      coalesce(sum(o.points), 0)::numeric as total_points,
      count(o.id) filter (where o.points > 0)::int as events_scored
    from players p
    left join live_points o
      on o.player_id = p.id
     and o.season = p_season
     and (not p_pc_only or o.is_pc)
    group by p.id, p.name, p.slug
  ),
  pc_wins as (
    select player_id, count(*) as n from live_points
     where season = p_season and is_pc and reached = 'winner' group by player_id
  ),
  best_finish as (
    select player_id,
           max(case reached when 'winner' then 7 when 'final' then 6 when 'semi' then 5
                            when 'quarter' then 4 when 'last_16' then 3 when 'last_32' then 2
                            when 'last_64' then 1 else 0 end) as n
      from live_points
     where season = p_season and is_pc
     group by player_id
  ),
  pc_played as (
    select player_id, count(distinct pc) as n from (
      select player_id, coalesce(tournament_id::text, event_key) as pc
        from live_points where season = p_season and is_pc
      union
      select tp.player_id, t.id::text
        from tournament_players tp join tournaments t on t.id = tp.tournament_id
       where t.is_pc and t.season = p_season and t.deleted_at is null) x
     group by player_id
  ),
  keyed as (
    -- Tie-breaks only separate players with points; everyone on none shares
    -- the bottom rank.
    select tt.*,
           case when tt.total_points > 0 then coalesce(w.n, 0) else 0 end as wins,
           case when tt.total_points > 0 then coalesce(bf.n, 0) else 0 end as best,
           case when tt.total_points > 0 then coalesce(pl.n, 0) else 0 end as played,
           case when tt.total_points > 0 then nullif(mc.career->>'avg', '')::numeric end as avg
      from totals tt
      left join pc_wins w on w.player_id = tt.player_id
      left join best_finish bf on bf.player_id = tt.player_id
      left join pc_played pl on pl.player_id = tt.player_id
      left join model_cache mc on mc.player_id = tt.player_id
  )
  select
    rank() over (order by total_points desc, wins desc, best desc, played asc, avg desc nulls last)::int,
    player_name, player_slug, total_points, events_scored
  from keyed
  order by total_points desc, wins desc, best desc, played asc, avg desc nulls last, player_name;
$function$;
