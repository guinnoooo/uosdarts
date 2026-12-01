-- Shorter error messages for swapping who throws first and replacing a player.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.swap_leg_starter(uuid)'::regprocedure);
  n := replace(d, 'Scores are already in for this leg. Undo them first, then swap', 'Undo this leg''''s scores first');
  if n = d then raise exception 'swap_leg_starter message not found'; end if;
  execute n;
  d := pg_get_functiondef('public.admin_replace_player(uuid,uuid,uuid,boolean)'::regprocedure);
  n := replace(d, 'Their match has started, so they can''''t be swapped now. Withdraw them instead', 'Their match has started. Withdraw them instead');
  n := replace(n, 'They have no matches left to play, so there''''s nothing to swap', 'They have no matches left');
  if n = d then raise exception 'admin_replace_player messages not found'; end if;
  execute n;
end $$;
