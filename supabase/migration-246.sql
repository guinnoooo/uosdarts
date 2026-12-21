-- Christmas Series cards can be prestiged like Base: three make a Prestige I,
-- three Prestige I make a Prestige II.
do $p$
declare d text := pg_get_functiondef('public.card_combine(text,integer)'::regprocedure);
begin
  if position($o$c.kind not in ('base', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art') then raise exception 'Only Base, Foil, Holo, Legend, Stage Winner, Location and Full Art cards can be prestiged'$o$ in d) = 0 then raise exception 'combine'; end if;
  d := replace(d, $o$c.kind not in ('base', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art') then raise exception 'Only Base, Foil, Holo, Legend, Stage Winner, Location and Full Art cards can be prestiged'$o$,
                  $o$c.kind not in ('base', 'xmas', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art') then raise exception 'Only Base, Christmas Series, Foil, Holo, Legend, Stage Winner, Location and Full Art cards can be prestiged'$o$);
  execute d;
end $p$;
