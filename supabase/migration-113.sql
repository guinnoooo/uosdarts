-- Change who throws first only before anything has been scored in the match.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.swap_leg_starter(uuid)'::regprocedure);
  n := replace(d, 'if exists (select 1 from visits where leg_id = l.id) then', 'if exists (select 1 from visits where match_id = p_match) then');
  n := replace(n, 'Undo this leg''''s scores first', 'Only before the first score of the match');
  if n = d or position('where match_id = p_match) then' in n) = 0 then raise exception 'swap_leg_starter not as expected'; end if;
  execute n;
end $$;
