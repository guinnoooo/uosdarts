-- One player's fantasy points for a week, split by what earned them, for the
-- breakdown window on the Fantasy page. Main events and the Europa
-- separately, plus the role extras (power, finish, dark). Only for weeks
-- that have locked, like everything else about a week's teams.

create or replace function public.fantasy_player_week(p_player uuid, p_gw date)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if coalesce(fantasy_lock(p_gw) > now(), true) then return null; end if;
  perform 1 from fantasy_pp(p_gw, false) limit 1;
  perform 1 from fantasy_pp(p_gw, true) limit 1;
  return jsonb_build_object(
    'main', (select jsonb_build_object('points', points, 'power', power, 'finish', finish, 'dark', dark, 'detail', detail)
               from fantasy_pp_cache where gw = p_gw and not europa and player_id = p_player),
    'europa', (select jsonb_build_object('points', points, 'detail', detail)
                 from fantasy_pp_cache where gw = p_gw and europa and player_id = p_player));
end $function$;

grant execute on function public.fantasy_player_week(uuid, date) to anon, authenticated;
