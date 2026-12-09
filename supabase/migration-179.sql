-- Legend, Stage Winner, Location and Full Art can be prestiged like Base,
-- Foil and Holo: three of a level make one of the next, up to Prestige II.
-- They have no print limit, so combining never runs into numbered copies.
do $$
declare d text := pg_get_functiondef('card_combine(text, integer)'::regprocedure);
  a text := $a$c.kind not in ('base', 'foil', 'holo') then raise exception 'Only Base, Foil and Holo cards can be prestiged'$a$;
begin
  if position(a in d) = 0 then raise exception 'card_combine has changed: patch not applied'; end if;
  d := replace(d, a, $b$c.kind not in ('base', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art') then raise exception 'Only Base, Foil, Holo, Legend, Stage Winner, Location and Full Art cards can be prestiged'$b$);
  execute d;
end $$;
