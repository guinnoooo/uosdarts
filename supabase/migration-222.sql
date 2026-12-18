-- Legs lost too: player_advanced and player_period now also give legs_won,
-- legs_lost (for Leg win %) and dtl, the darts thrown in each 501 leg lost,
-- for the darts-in-a-leg chart. Patched in place.
do $$ declare n text; c int;
begin
  n := pg_get_functiondef('public.player_advanced(text)'::regprocedure);
  n := replace(n, 'mi.start_score, l.winner = mi.side as won', 'mi.start_score, l.winner = mi.side as won, l.winner is not null as decided');
  n := replace(n, 'bool_or(won) as won, max(start_score)', 'bool_or(won) as won, bool_or(decided) as decided, max(start_score)');
  n := replace(n, '''legs_180'', (select count(*) filter (where had180) from per_leg),', '''legs_180'', (select count(*) filter (where had180) from per_leg),
    ''legs_won'', (select count(*) filter (where won) from per_leg),
    ''legs_lost'', (select count(*) filter (where decided and not won) from per_leg),
    ''dtl'', coalesce((select jsonb_agg(jsonb_build_array(darts, n) order by darts)
                       from (select darts, count(*)::int as n from per_leg where decided and not won and start_score = 501 group by darts) d), ''[]''::jsonb),');
  c := (length(n) - length(replace(n, 'decided', ''))) / 7;
  if c != 5 then raise exception 'player_advanced replace: %', c; end if;
  execute n;

  n := pg_get_functiondef('public.player_period(text,int)'::regprocedure);
  n := replace(n, 'l.winner = c.side as won,', 'l.winner = c.side as won, l.winner is not null as decided,');
  n := replace(n, 'bool_or(won) as won, max(start_score)', 'bool_or(won) as won, bool_or(decided) as decided, max(start_score)');
  n := replace(n, '''legs_180'', (select count(*) filter (where had180) from per_leg),', '''legs_180'', (select count(*) filter (where had180) from per_leg),
          ''legs_won'', (select count(*) filter (where won) from per_leg),
          ''legs_lost'', (select count(*) filter (where decided and not won) from per_leg),
          ''dtl'', coalesce((select jsonb_agg(jsonb_build_array(darts, n) order by darts)
                   from (select darts, count(*)::int as n from per_leg where decided and not won and start_score = 501 group by darts) d), ''[]''::jsonb),');
  c := (length(n) - length(replace(n, 'decided', ''))) / 7;
  if c != 5 then raise exception 'player_period replace: %', c; end if;
  execute n;
end $$;
