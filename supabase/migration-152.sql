-- Undo this week's changes before the deadline: drop this week's saved picks and bank,
-- so the team falls back to last week's squad with no changes and no points hit.
create or replace function public.fantasy_cancel_changes() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); nxt date := fantasy_next_gw();
begin
  if uid is null then raise exception 'Log in to play'; end if;
  if nxt is null then raise exception 'There''s no week open to change'; end if;
  if not exists (select 1 from fantasy_picks where user_id = uid and gw < nxt) then
    raise exception 'This is your first team, so there''s nothing to go back to';
  end if;
  delete from fantasy_picks where user_id = uid and gw = nxt;
  delete from fantasy_banks where user_id = uid and gw = nxt;
  return jsonb_build_object('gw', nxt, 'changes', 0);
end $$;
revoke execute on function public.fantasy_cancel_changes() from public, anon;
grant execute on function public.fantasy_cancel_changes() to authenticated;
