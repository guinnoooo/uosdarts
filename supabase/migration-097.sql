-- Fantasy teams lock at midday (UK time) on the Monday of each game week,
-- or earlier if a PC or major in that week starts (or a match in one is
-- started) before then. As soon as a week locks, picking for the next
-- week opens.

create or replace function public.fantasy_lock(p_gw date)
 returns timestamptz
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select least(
           (p_gw + time '12:00') at time zone 'Europe/London',
           min(t.starts_at),
           (select min(m.started_at) from matches m where m.tournament_id in (select id from fantasy_events(p_gw))))
    from fantasy_events(p_gw) t;
$function$;
