-- The unnumbered Refractor can be prestiged like Base cards: three of a
-- level combine into one of the next. The numbered Refractors can't.
do $$
declare d text := pg_get_functiondef('card_combine(text,integer)'::regprocedure);
  a text := $a$if c.id is null or c.kind not in ('base', 'xmas', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art') then raise exception 'Only Base, Christmas Series, Foil, Holo, Legend, Stage Winner, Location and Full Art cards can be prestiged'; end if;$a$;
  b text := $b$if c.id is null or (c.kind not in ('base', 'xmas', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art')
       and not (c.kind = 'refractor' and coalesce(c.info->>'tier', 'refractor') = 'refractor')) then
    raise exception 'Only Base, Christmas Series, Foil, Holo, Legend, Stage Winner, Location, Full Art and unnumbered Refractor cards can be prestiged'; end if;$b$;
begin
  if position(a in d) = 0 then raise exception 'card_combine has changed'; end if;
  execute replace(d, a, b);
end $$;
