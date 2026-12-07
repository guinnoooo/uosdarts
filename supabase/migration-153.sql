-- No paid changes: a team can't make more changes than its free ones (1 a week, up to 2 saved).
-- A first team and a Wildcard week are still unlimited.
do $$
declare d text; anchor text := 'if bank < 0 then raise exception ''That''''s £%m over budget'', -bank; end if;';
begin
  select pg_get_functiondef('public.fantasy_save'::regproc) into d;
  if position(anchor in d) = 0 then raise exception 'fantasy_save has changed'; end if;
  execute replace(d, anchor, anchor || $add$
  if exists (select 1 from fantasy_picks where user_id = uid and gw < nxt)
     and not fantasy_chip_on(uid, nxt, 'wildcard')
     and (select count(*) from unnest(p_players) x
           where x not in (select player_id from fantasy_squad(uid, nxt - 1))) > fantasy_free(uid, nxt) then
    raise exception 'You only have % free change% this week', fantasy_free(uid, nxt),
      case when fantasy_free(uid, nxt) = 1 then '' else 's' end;
  end if;$add$);
end $$;
