-- Order of merit seeds for match cards, brackets and the match page: the top
-- 32 on the main order of merit (anyone with points), by player id.
create or replace function public.oom_seeds()
returns table(player_id uuid, seed integer)
language sql stable security definer set search_path to 'public' as $function$
  select p.id, o.rank
    from oom_table() o
    join players p on p.slug = o.player_slug
   where o.total_points > 0 and o.rank <= 32;
$function$;
grant execute on function public.oom_seeds() to anon, authenticated;
