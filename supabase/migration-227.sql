-- PC Order of Merit checks, 2026/27.
-- PC 2: Ed Browne beat Matt Hawkins in the last 16 and lost to Matt Watts in
-- the quarter-final (Challonge import), so he reached the quarters: 300, not 200.
update oom_points op set reached = 'quarter', points = 300
  from players p
 where p.id = op.player_id and p.name = 'Ed Browne'
   and op.season = '2026/27' and op.tournament_id is null and op.event_name = 'Players Championship 2'
   and op.reached = 'last_16';

-- Points for events on the site are dated by the event, not by when they
-- were awarded (PCs 10 to 12 were awarded a day or more later).
update oom_points op set played_on = t.starts_at::date
  from tournaments t
 where t.id = op.tournament_id and op.played_on is distinct from t.starts_at::date;

-- admin_award_points dates the points by the event from now on.
do $$ declare n text;
begin
  n := pg_get_functiondef('public.admin_award_points(uuid,text,text)'::regprocedure);
  if position('tournament_id, is_pc, is_major)' in n) = 0 or position('p_tournament, t.is_pc, t.is_major' in n) = 0 then raise exception 'patch'; end if;
  n := replace(n, 'tournament_id, is_pc, is_major)', 'tournament_id, is_pc, is_major, played_on)');
  n := replace(n, 'p_tournament, t.is_pc, t.is_major', 'p_tournament, t.is_pc, t.is_major, t.starts_at::date');
  execute n;
end $$;
