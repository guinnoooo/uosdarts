-- Tournament winner bets stay open while the tournament is played, when the
-- market is on, and close when the final starts.
--
-- Loopholes closed with it:
-- * A player in a match that's under way can't be backed until it finishes,
--   so nobody at the board can bet on a leg they've just watched before it's
--   entered. That covers a match that's started on the board but not yet in
--   the scorer (started_at set or darts entered), the same test match bets use.
-- * A player knocked out can't be backed.
-- * Outright bets can only be cancelled before the tournament starts, so a bet
--   can't be taken back once its player starts losing.
-- * Events with no knockout (a single league table) still close at the start,
--   as there's no final to close on.

-- A match that's under way: live in the scorer, or started on the board.
create or replace function public.match_in_play(m matches)
returns boolean language sql stable security definer set search_path = public as $$
  select m.status = 'live'
      or (m.status = 'pending' and (m.started_at is not null or exists (select 1 from visits v where v.match_id = m.id)));
$$;

create or replace function public.outright_bet_block(p_tournament uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when t.id is null then 'Tournament not found'
    when t.deleted_at is not null or t.is_friendly or t.kind is not null then 'This tournament can''t be bet on'
    when not t.outright_odds then 'There''s no tournament winner market for this event'
    when t.status = 'complete' then 'This tournament has finished'
    when not exists (select 1 from matches m where m.tournament_id = t.id) then 'Betting opens once the draw is made'
    when t.format = 'groups' and tournament_started(t.id) then 'Betting closed when the tournament started'
    when exists (select 1 from matches m
                  where m.tournament_id = t.id and m.stage = 'knockout' and m.next_match_id is null
                    and (m.status = 'complete' or match_in_play(m)))
      then 'Betting closed when the final started'
  end
  from (select 1) x left join tournaments t on t.id = p_tournament;
$$;

create or replace function public.outright_player_block(p_tournament uuid, p_player uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from matches m
                  where m.tournament_id = p_tournament and p_player in (m.player1_id, m.player2_id) and match_in_play(m))
      then 'They''re playing right now. You can back them again once their match finishes'
    when exists (select 1 from matches m
                  where m.tournament_id = p_tournament and m.stage = 'knockout' and m.status = 'complete'
                    and p_player in (m.player1_id, m.player2_id) and m.winner_id is distinct from p_player)
      then 'They''re out of the tournament'
  end;
$$;

-- Cancelling: only before the tournament starts.
create or replace function public.outright_cancel_block(p_tournament uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(outright_bet_block(p_tournament),
                  case when tournament_started(p_tournament) then 'Betting closed when the tournament started' end);
$$;

do $$
declare
  f text;
  d text;
  n text;
begin
  -- The player check when placing.
  f := 'public.place_bet_internal(uuid,uuid,uuid,smallint,uuid,text,text,text,numeric,integer,integer)';
  d := pg_get_functiondef(f::regprocedure);
  n := replace(d, E'    why := outright_bet_block(p_tournament);\n    if why is not null then raise exception ''%'', why; end if;\n',
               E'    why := coalesce(outright_bet_block(p_tournament), outright_player_block(p_tournament, p_player));\n    if why is not null then raise exception ''%'', why; end if;\n');
  if n = d then raise exception 'Outright check not found in place_bet_internal'; end if;
  execute n;

  -- Cancelling, and whether My bets offers it.
  foreach f in array array['public.cancel_bet(bigint)', 'public.my_bets(integer)', 'public.my_bets_on(uuid,uuid)'] loop
    d := pg_get_functiondef(f::regprocedure);
    n := replace(d, 'else outright_bet_block(b.tournament_id) end', 'else outright_cancel_block(b.tournament_id) end');
    if n = d then raise exception 'Outright check not found in %', f; end if;
    execute n;
  end loop;
end $$;
