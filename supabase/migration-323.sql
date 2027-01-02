-- Career mode: regular Monday night players with fewer than 250 darts on
-- record are in the society too.
do $do$
declare f text := pg_get_functiondef('career_load(boolean)'::regprocedure); n text;
begin
  n := replace(f, $a$coalesce((d.career->>'darts')::int, 0) >= 250$a$,
    $a$(coalesce((d.career->>'darts')::int, 0) >= 250 or d.slug = any(array['harry-james', 'ethan-ruane', 'freddie-taylor', 'henry-carr', 'zak-mills', 'sean-mackenzie', 'callum-ellis', 'thomas-batho']))$a$);
  if n = f then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;
