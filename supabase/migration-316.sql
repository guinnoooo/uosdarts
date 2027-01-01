-- The scoring played for you leaves fewer bogey numbers (169, 168, 166, 165,
-- 163, 162, 159): it goes for treble 19 or 18 instead of 20 when 20 would
-- leave one, as a player would, with that bed's neighbours when it misses.
do $do$
declare f text := pg_get_functiondef('_squad_run'::regproc); n text;
begin
  n := replace(f, $a$          if x < pt then s := case when left_ = 61 then 57 else 60 end;
          elsif x < ps then s := 20;
          else x := random(); s := case when x < 0.38 then 5 when x < 0.76 then 1 when x < 0.80 then 15 when x < 0.84 then 3 when x < 0.92 then 12 else 0 end; end if;$a$,
  $a$          tn := case when left_ = 61 then 19
                     when left_ - 60 not in (169, 168, 166, 165, 163, 162, 159) and left_ - 20 not in (169, 168, 166, 165, 163, 162, 159) then 20
                     when left_ - 57 not in (169, 168, 166, 165, 163, 162, 159) and left_ - 19 not in (169, 168, 166, 165, 163, 162, 159) then 19
                     when left_ - 54 not in (169, 168, 166, 165, 163, 162, 159) then 18 else 20 end;
          if x < pt then s := 3 * tn;
          elsif x < ps then s := tn;
          else x := random(); s := case tn
              when 20 then case when x < 0.38 then 5 when x < 0.76 then 1 when x < 0.80 then 15 when x < 0.84 then 3 when x < 0.92 then 12 else 0 end
              when 19 then case when x < 0.38 then 7 when x < 0.76 then 3 when x < 0.80 then 16 when x < 0.84 then 17 when x < 0.92 then 8 else 0 end
              else case when x < 0.38 then 4 when x < 0.76 then 1 when x < 0.80 then 13 when x < 0.84 then 20 when x < 0.92 then 6 else 0 end end; end if;$a$);
  n := replace(n, 'v0 int; n int := 0;', 'v0 int; n int := 0; tn int;');
  if n = f or position('tn int;' in n) = 0 then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;
