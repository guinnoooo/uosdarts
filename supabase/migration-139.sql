-- Fantasy teams lock at 6pm on Monday (UK time) again, instead of midday,
-- or earlier if a PC or major in that week starts first.

create or replace function public.fantasy_lock(p_gw date)
returns timestamp with time zone
language sql stable security definer set search_path to 'public' as $function$
  select least(
           (p_gw + time '18:00') at time zone 'Europe/London',
           min(t.starts_at),
           (select min(m.started_at) from matches m where m.tournament_id in (select id from fantasy_events(p_gw))))
    from fantasy_events(p_gw) t;
$function$;
