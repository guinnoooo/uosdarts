-- Betting summary: a bet with several picks is an acca.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.admin_betting_summary(date)'::regprocedure);
  n := replace(d, '''-pick betslip''', '''-fold acca''');
  if n = d then raise exception 'wording not found'; end if;
  execute n;
end $$;
