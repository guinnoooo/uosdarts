-- Approved (counted) friendlies now count towards everything, not just
-- averages: 180s, 100+ checkouts, high checkout and sheet legs too. And
-- friendlies can be left out: stats_table's 'competitive' kind keeps away
-- games shown as events, and player_period takes p_friendlies (and a null
-- p_days for all time).

-- player_visits: counted players as well as entered ones.
create or replace view public.player_visits as
 SELECT CASE WHEN se.player_id IS NULL THEN pv.pid ELSE NULL::uuid END AS player_id,
    m.tournament_id, v.leg_id, v.score, v.darts, v.remaining, v.is_bust, v.darts_at_double
   FROM visits v
     JOIN matches m ON m.id = v.match_id
     JOIN tournaments t ON t.id = m.tournament_id AND t.deleted_at IS NULL
     CROSS JOIN LATERAL ( SELECT CASE WHEN v.player = 1 THEN coalesce(m.player1_id, m.counted_p1_id)
                                      ELSE coalesce(m.player2_id, m.counted_p2_id) END AS pid) pv
     LEFT JOIN stats_excluded se ON se.tournament_id = m.tournament_id AND se.player_id = pv.pid;

do $$ declare n text; c int;
begin
  -- player_stats: sheet legs for counted players too
  n := pg_get_functiondef('public.player_stats(text)'::regprocedure);
  c := (length(n) - length(replace(n, 'case when l.winner = 1 then m.player1_id else m.player2_id end', ''))) / length('case when l.winner = 1 then m.player1_id else m.player2_id end');
  if c != 1 or position('group by l.id, m.tournament_id, m.player1_id, m.player2_id, l.winner' in n) = 0 then raise exception 'player_stats %', c; end if;
  n := replace(n, 'case when l.winner = 1 then m.player1_id else m.player2_id end',
    'case when l.winner = 1 then coalesce(m.player1_id, m.counted_p1_id) else coalesce(m.player2_id, m.counted_p2_id) end');
  n := replace(n, 'group by l.id, m.tournament_id, m.player1_id, m.player2_id, l.winner',
    'group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner');
  execute n;

  -- stats_table: counts include counted friendlies; 'competitive' keeps
  -- away games shown as events
  n := pg_get_functiondef('public.stats_table(int,text,text)'::regprocedure);
  c := (length(n) - length(replace(n, 'where direct and ', ''))) / length('where direct and ');
  if c != 8 then raise exception 'stats_table direct %', c; end if;
  n := replace(n, 'where direct and ', 'where ');
  if position('where coalesce(p_kind, ''all'') = ''all'' and e.serious' in n) = 0 then raise exception 'stats_table ext'; end if;
  n := replace(n, 'where coalesce(p_kind, ''all'') = ''all'' and e.serious',
    'where (coalesce(p_kind, ''all'') = ''all'' or (p_kind = ''competitive'' and e.show_as_event)) and e.serious');
  execute n;

  -- player_period: all time when p_days is null, friendlies optional
  n := pg_get_functiondef('public.player_period(text,int)'::regprocedure);
  n := replace(n, 'public.player_period(p_slug text, p_days integer)', 'public.player_period(p_slug text, p_days integer DEFAULT NULL::integer, p_friendlies boolean DEFAULT true)');
  n := replace(n, 'since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 400)));',
    'since timestamptz := case when p_days is null then null else now() - make_interval(days => greatest(1, least(p_days, 400))) end;');
  n := replace(n, 'and coalesce(m.started_at, m.finished_at, t.starts_at) >= since',
    'and (since is null or coalesce(m.started_at, m.finished_at, t.starts_at) >= since)
         and (p_friendlies or not coalesce(t.is_friendly, false))');
  n := replace(n, 'e.serious and e.avg > 0 and e.played_on >= since::date', 'e.serious and e.avg > 0 and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)');
  n := replace(n, 'e.player_id = p.id and e.played_on >= since::date', 'e.player_id = p.id and (since is null or e.played_on >= since::date)');
  n := replace(n, 'op.played_on >= since::date', '(since is null or op.played_on >= since::date)');
  n := replace(n, 'where direct and ', 'where ');
  if position('where direct' in n) > 0 or position('coalesce(p_days, 7)' in n) > 0 or position('p_friendlies or not' in n) = 0
     or position('(since is null or e.played_on >= since::date) and (p_friendlies' in n) = 0
     or (length(n) - length(replace(n, '(since is null or op.played_on', ''))) / length('(since is null or op.played_on') != 2
  then raise exception 'player_period patch failed'; end if;
  drop function public.player_period(text, int);
  execute n;
  grant execute on function public.player_period(text, int, boolean) to anon, authenticated;
end $$;
