-- Battles after the day's `most` still pay, at half (no first-of-the-day bonus).
do $do$
declare f text := pg_get_functiondef('_squad_finish'::regproc); n text;
begin
  n := replace(f, $a$    if n < (pay->>'most')::int then
      amt := case when p_home_won then (pay->>'lose')::int else (pay->>'win')::int end + case when n = 0 then (pay->>'first')::int else 0 end;
      if amt > 0 then update accounts set tokens = tokens + amt where user_id = b.away; end if;
    end if;$a$, $a$    amt := case when p_home_won then (pay->>'lose')::int else (pay->>'win')::int end;
    if n >= (pay->>'most')::int then amt := round(amt / 2.0)::int; end if;
    amt := amt + case when n = 0 then (pay->>'first')::int else 0 end;
    if amt > 0 then update accounts set tokens = tokens + amt where user_id = b.away; end if;$a$);
  if n = f then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;
