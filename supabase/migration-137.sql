-- Provisional draws. Drawing an event now makes a provisional draw that only
-- admins can see. The admin can redraw it as often as they like, then press
-- Start event, which shows the draw to everyone and can't be undone.
--
-- tournaments.draw_provisional is true between the draw and Start event.
-- While it is true:
--   * the matches are hidden from everyone but admins (the matches read
--     policy), so the public pages, live pages and realtime don't show them
--   * none of them can be bet on (bettable_matches) or go live (a trigger)
--   * the board caller leaves the event alone (auto_board_calls)
--   * byes aren't settled yet. Start event settles them, so a redraw never
--     has results, points or fantasy scores to undo.
-- Existing events have draw_provisional false and behave as before.

alter table public.tournaments add column if not exists draw_provisional boolean not null default false;

-- Admins see everything. Everyone else sees every match except those in an
-- event whose draw is still provisional. Both subqueries run once per query.
drop policy if exists "public read" on public.matches;
create policy "public read" on public.matches for select using (
  (select is_admin())
  or tournament_id is null
  or tournament_id not in (select id from public.tournaments where draw_provisional)
);

create or replace function public.bettable_matches()
returns table(id uuid, tournament_id uuid, tournament text, starts_at timestamp with time zone, stage text, round integer, slot integer,
              group_label text, game_label text, legs_to_win integer, sets_to_win integer, start_score integer,
              player1_id uuid, player2_id uuid, p1_name text, p2_name text, ko_rounds integer)
language sql stable security definer set search_path to 'public' as $function$
    select m.id, m.tournament_id, t.name as tournament, t.starts_at, m.stage, m.round, m.slot, m.group_label, m.game_label,
           m.legs_to_win, m.sets_to_win, m.start_score, m.player1_id, m.player2_id, p1.name as p1_name, p2.name as p2_name,
           (select max(x.round) from matches x where x.tournament_id = m.tournament_id and x.stage = 'knockout') as ko_rounds
      from matches m
      join tournaments t on t.id = m.tournament_id and t.deleted_at is null and not coalesce(t.is_friendly, false)
                        and not t.draw_provisional
      join players p1 on p1.id = m.player1_id
      join players p2 on p2.id = m.player2_id
     where m.status = 'pending' and m.started_at is null
       and not exists (select 1 from visits v where v.match_id = m.id);
$function$;

-- No match goes live before the event is started.
create or replace function public.matches_block_provisional()
returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if exists (select 1 from tournaments where id = new.tournament_id and draw_provisional) then
    raise exception 'The draw for this event hasn''t been confirmed yet. An admin needs to press Start event.';
  end if;
  return new;
end $function$;
drop trigger if exists matches_block_provisional on public.matches;
create trigger matches_block_provisional before update of status on public.matches
  for each row when (new.status = 'live' and old.status is distinct from 'live')
  execute function public.matches_block_provisional();

-- The board caller skips an event whose draw is provisional.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.auto_board_calls'::regproc);
  if position('or t.is_friendly then return;' in d) = 0 then
    raise exception 'auto_board_calls has changed; update this migration';
  end if;
  execute replace(d, 'or t.is_friendly then return;', 'or t.is_friendly or t.draw_provisional then return;');
end $do$;

-- Redraw: wipes a provisional draw so the admin page can draw again.
create or replace function public.admin_clear_draw(p_tournament uuid)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from tournaments where id = p_tournament and draw_provisional) then
    raise exception 'This event has started, so it can''t be redrawn';
  end if;
  if exists (select 1 from matches m where m.tournament_id = p_tournament
              and (m.status != 'pending' or m.started_at is not null
                   or exists (select 1 from visits v where v.match_id = m.id))) then
    raise exception 'A match in this event has already been played, so it can''t be redrawn';
  end if;
  delete from matches where tournament_id = p_tournament;
  get diagnostics n = row_count;
  update tournament_players set group_label = null where tournament_id = p_tournament;
  return n;
end $function$;

-- Start event: shows the draw to everyone and settles the byes. There's no
-- going back to provisional after this.
create or replace function public.admin_start_event(p_tournament uuid)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from tournaments where id = p_tournament and draw_provisional) then
    raise exception 'This event has already started';
  end if;
  if not exists (select 1 from matches where tournament_id = p_tournament) then
    raise exception 'Draw the event first';
  end if;
  update tournaments set draw_provisional = false where id = p_tournament;
  n := admin_resolve_byes(p_tournament);
  perform auto_board_calls(p_tournament);
  return n;
end $function$;

revoke all on function public.admin_clear_draw(uuid) from public, anon;
revoke all on function public.admin_start_event(uuid) from public, anon;
grant execute on function public.admin_clear_draw(uuid) to authenticated;
grant execute on function public.admin_start_event(uuid) to authenticated;
