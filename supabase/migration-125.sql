-- DartBot: how many darts each player has thrown at a double, so a bot's
-- checkout rate can lean on the player's own rate only as far as their
-- record goes. Same matches as their figures: everything except friendlies
-- that haven't been counted, and bull offs.
drop function if exists public.dartbot_players();
create function public.dartbot_players()
returns table(id uuid, name text, slug text, bot_name text, provisional_avg numeric, career jsonb, dbl_darts integer)
language sql stable security definer set search_path to 'public' as $function$
  with dd as (
    select case v.player when 1 then m.player1_id else m.player2_id end as pid, sum(v.darts_at_double)::int as n
      from visits v
      join matches m on m.id = v.match_id
      join tournaments t on t.id = m.tournament_id
     where t.deleted_at is null and (not t.is_friendly or t.friendly_counted)
     group by 1)
  select p.id, p.name, p.slug, coalesce(p.bot_name, p.name || ' Bot'), p.provisional_avg, mc.career, coalesce(dd.n, 0)
    from players p
    left join model_cache mc on mc.player_id = p.id
    left join dd on dd.pid = p.id
   where p.provisional_avg is not null or (mc.career->>'darts')::int > 0
   order by p.name;
$function$;
grant execute on function public.dartbot_players() to anon, authenticated;
