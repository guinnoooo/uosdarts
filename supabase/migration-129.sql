-- Changing legs to win mid tournament, for rounds still to come. Only
-- matches that haven't started change; anything live or finished keeps the
-- legs it was played to. Bets already on a changed match were priced for the
-- old length, so they're voided and refunded (accas drop that leg).
-- The tournament's round_legs is updated too, so it stays the record of
-- what each round is played to.
create or replace function public.admin_set_round_legs(p_tournament uuid, p_stage text, p_round integer, p_legs integer)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare
  t tournaments;
  m matches;
  n int := 0;
  ko_rounds int;
  rl jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if p_legs is null or p_legs < 1 or p_legs > 15 then raise exception 'Legs to win must be between 1 and 15'; end if;
  if p_stage not in ('knockout', 'group') then raise exception 'Unknown stage'; end if;
  select * into t from tournaments where id = p_tournament for update;
  if not found or t.deleted_at is not null then raise exception 'Tournament not found'; end if;
  if t.status = 'complete' then raise exception 'That tournament has finished'; end if;

  for m in select * from matches x
            where x.tournament_id = p_tournament and x.stage = p_stage
              and (p_stage = 'group' or x.round = p_round)
              and x.status = 'pending' and x.started_at is null and x.legs_to_win != p_legs
              and not exists (select 1 from visits v where v.match_id = x.id)
            for update loop
    perform lock_match_bets(m.id);
    perform void_open_bets(p_tournament, m.id);
    perform void_match_selections(m.id);
    update matches set legs_to_win = p_legs, version = version + 1, updated_at = now() where id = m.id;
    perform refresh_match_state(m.id);
    n := n + 1;
  end loop;

  rl := coalesce(t.round_legs, '{}'::jsonb);
  if p_stage = 'group' then
    rl := jsonb_set(rl, '{group}', to_jsonb(p_legs));
  else
    select coalesce(max(round), 0) into ko_rounds from matches where tournament_id = p_tournament and stage = 'knockout';
    rl := jsonb_set(case when rl ? 'ko' then rl else rl || '{"ko":{}}'::jsonb end,
                    array['ko', (ko_rounds - p_round)::text], to_jsonb(p_legs));
  end if;
  update tournaments set round_legs = rl where id = p_tournament;
  return n;
end $function$;
grant execute on function public.admin_set_round_legs(uuid, text, integer, integer) to authenticated;
