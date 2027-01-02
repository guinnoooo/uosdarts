-- Career mode: players with 250 darts on record are in the society, not
-- 300, so Joe Hopkins (the Accy D's captain) is in it as himself.
do $do$
declare f text := pg_get_functiondef('career_load(boolean)'::regprocedure); n text;
begin
  n := replace(f, $a$coalesce((d.career->>'darts')::int, 0) >= 300$a$, $a$coalesce((d.career->>'darts')::int, 0) >= 250$a$);
  if n = f then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;
