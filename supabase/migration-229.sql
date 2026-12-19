-- Trebleless visit % is dropped: stats_table no longer returns slow.
do $$ declare n text := pg_get_functiondef('public.stats_table(int,text,text)'::regprocedure);
  a text := '
           count(*) filter (where not bust and (remaining >= 51 or (score >= 100 and remaining > 0)) and score <= 70) as slow,';
begin
  if position(a in n) = 0 or position('pv.svis, pv.s100, pv.s140, pv.slow,' in n) = 0 then raise exception 'patch'; end if;
  n := replace(n, a, '');
  n := replace(n, 'pv.svis, pv.s100, pv.s140, pv.slow,', 'pv.svis, pv.s100, pv.s140,');
  execute n;
end $$;
