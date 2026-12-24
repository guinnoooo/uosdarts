-- Bigger Christmas bonus for the lower three tiers.
do $$
declare f text;
  r text[][] := array[
    array[$a$(3, 'Christmas Pudding', 200, 500, '{"xmasday": 2}'::jsonb)$a$, $a$(3, 'Christmas Pudding', 200, 650, '{"xmasday": 3}'::jsonb)$a$],
    array[$a$(2, 'Christmas Cracker', 100, 350, '{"xmasday": 1}'::jsonb)$a$, $a$(2, 'Christmas Cracker', 100, 500, '{"xmasday": 2}'::jsonb)$a$],
    array[$a$(1, 'Stocking Filler', 0, 200, '{}'::jsonb)$a$, $a$(1, 'Stocking Filler', 0, 350, '{"xmasday": 1}'::jsonb)$a$]];
  i int;
begin
  f := pg_get_functiondef('_card_xmas_scores'::regproc);
  for i in 1 .. array_length(r, 1) loop
    if position(r[i][1] in f) = 0 then raise exception 'tier % not found', i; end if;
    f := replace(f, r[i][1], r[i][2]);
  end loop;
  execute f;
end $$;
