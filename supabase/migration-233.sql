do $p$
declare d text := pg_get_functiondef('public.stats_table(integer,text,text)'::regprocedure);
begin
  if position($o$           sum(e.legs_won) filter (where e.tons is not null) as lw,$o$ in d) = 0 then raise exception 'missing lw'; end if;
  d := replace(d, $o$           sum(e.legs_won) filter (where e.tons is not null) as lw,$o$,
                  $o$           sum(e.legs_won) filter (where e.tons is not null) as lw,
           sum(least(coalesce(e.max180, 0), e.legs_won + e.legs_lost)) filter (where e.tons is not null) as l180,$o$);
  if position($o$plg.l21, plg.legs180,$o$ in d) = 0 then raise exception 'missing legs180'; end if;
  d := replace(d, $o$plg.l21, plg.legs180,$o$,
                  $o$plg.l21, case when plg.legs180 is null and ext.l180 is null then null else coalesce(plg.legs180, 0) + coalesce(ext.l180, 0) end as legs180,$o$);
  execute d;
end $p$;

do $$
begin
  perform stats_table(null, '2026/27', 'competitive');
  perform stats_table(30, null, 'pc');
end $$;
