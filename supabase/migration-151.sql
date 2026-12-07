-- Free transfers roll over: one new free change each gameweek, saved up to a maximum of two.
-- A team's first week is free; the week after it has 1; an unused free change carries over.
-- A Wildcard week uses none of the saved free changes.
create or replace function public.fantasy_free(p_user uuid, p_gw date) returns integer
language plpgsql stable security definer set search_path to 'public' as $b$
declare g date; f integer; carry integer := 0; first date;
begin
  select min(gw) into first from fantasy_picks where user_id = p_user;
  if first is null or p_gw <= first then return 1; end if;
  for g in select x.gw from fantasy_gws() x where x.gw >= first and x.gw <= p_gw order by x.gw loop
    f := case when g = first then 0 else least(2, carry + 1) end;
    if g = p_gw then return f; end if;
    carry := greatest(0, f - case when fantasy_chip_on(p_user, g, 'wildcard') then 0 else fantasy_changes(p_user, g) end);
  end loop;
  return least(2, carry + 1);
end $b$;

do $$
declare d text;
begin
  select pg_get_functiondef('public.fantasy_team_points'::regproc) into d;
  if position('greatest(0, fantasy_changes(p_user, p_gw) - 1)' in d) = 0 then raise exception 'fantasy_team_points has changed'; end if;
  execute replace(d, 'greatest(0, fantasy_changes(p_user, p_gw) - 1)', 'greatest(0, fantasy_changes(p_user, p_gw) - fantasy_free(p_user, p_gw))');

  select pg_get_functiondef('public.fantasy_my_team'::regproc) into d;
  if position('''budget'', fantasy_budget(), ''hit'', fantasy_hit(),' in d) = 0 then raise exception 'fantasy_my_team has changed'; end if;
  execute replace(d, '''budget'', fantasy_budget(), ''hit'', fantasy_hit(),',
    '''budget'', fantasy_budget(), ''hit'', fantasy_hit(), ''free'', case when nxt is null then 1 else fantasy_free(uid, nxt) end,');
end $$;
