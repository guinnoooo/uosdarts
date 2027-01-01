-- No more bogey numbers from the scoring played for you. A missed dart that
-- would leave one lands somewhere else near the bed, treble 17 is tried when
-- 20, 19 and 18 all would, and anything still on a bogey takes the single or a
-- harmless miss instead.
do $do$
declare f text := pg_get_functiondef('_squad_run'::regproc); n text; b text := '(169, 168, 166, 165, 163, 162, 159)';
begin
  n := replace(f, 'when left_ - 54 not in (169, 168, 166, 165, 163, 162, 159) then 18 else 20 end;', 'when left_ - 54 not in (169, 168, 166, 165, 163, 162, 159) then 18 when left_ - 51 not in (169, 168, 166, 165, 163, 162, 159) then 17 else 20 end;');
  n := replace(n, 'else x := random(); s := case tn', 'else for q in 1..6 loop x := random(); s := case tn');
  n := replace(n, 'when x < 0.92 then 6 else 0 end end; end if;', 'when x < 0.92 then 6 else 0 end end; exit when left_ - s not in ' || b || '; end loop; end if;');
  n := replace(n, 'elsif x < ps then s := tn;', 'elsif x < ps and left_ - tn not in ' || b || ' then s := tn; elsif x < ps then s := 3 * tn;');
  if n = f or position('for q in 1..6' in n) = 0 or position('then 17 else 20' in n) = 0 or position('end loop; end if;' in n) = 0 then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;

do $do$
declare f text := pg_get_functiondef('_squad_run'::regproc); n text; b text := '(169, 168, 166, 165, 163, 162, 159)';
begin
  n := replace(f, 'exit when left_ - s not in ' || b || '; end loop; end if;',
    'exit when left_ - s not in ' || b || '; end loop; end if;
          -- Still a bogey: the single instead of a treble, or a miss somewhere harmless.
          if left_ - s in ' || b || ' then
            s := coalesce((select o from unnest(case when s = 3 * tn then array[tn, 1, 5, 3, 0] else array[3, 12, 15, 7, 8, 0] end) o where left_ - o not in ' || b || ' limit 1), s);
          end if;');
  if n = f then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;
