-- Lost legs on the darts chart now show the darts the winner took, so you
-- can see what a player is losing to. dtl in player_advanced and
-- player_period: for each 501 leg they lost, the sum of the winning side's
-- darts in that leg.
do $$ declare n text; f text; c int;
  old text := 'from (select darts, count(*)::int as n from per_leg where decided and not won and start_score = 501 group by darts) d';
  new text := 'from (select darts, count(*)::int as n from (select (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner) as darts from per_leg pl where pl.decided and not pl.won and pl.start_score = 501) x group by darts) d';
begin
  foreach f in array array['public.player_advanced(text)', 'public.player_period(text,int)'] loop
    n := pg_get_functiondef(f::regprocedure);
    c := (length(n) - length(replace(n, old, ''))) / length(old);
    if c != 1 then raise exception '% matches in %', c, f; end if;
    execute replace(n, old, new);
  end loop;
end $$;
