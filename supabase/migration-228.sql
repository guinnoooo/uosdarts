-- Trebleless visits for the Stats page: scoring visits (left 51 or more, or
-- a 100+ that didn't check out) of 70 or less, so no big treble. stats_table
-- returns them as slow, beside svis.
do $$ declare n text := pg_get_functiondef('public.stats_table(int,text,text)'::regprocedure);
  a text := 'and score >= 140) as s140,';
begin
  if position(a in n) = 0 or position('pv.svis, pv.s100, pv.s140,' in n) = 0 then raise exception 'patch'; end if;
  n := replace(n, a, a || '
           count(*) filter (where not bust and (remaining >= 51 or (score >= 100 and remaining > 0)) and score <= 70) as slow,');
  n := replace(n, 'pv.svis, pv.s100, pv.s140,', 'pv.svis, pv.s100, pv.s140, pv.slow,');
  execute n;
end $$;
