-- Fixing board calls on the night.
--
-- Swapping a match's referee now keeps the marker queue honest. The person
-- taken off goes back to the front of the queue, because they still owe a
-- turn, unless they're marking another match right now (the two markers
-- went to each other's games). The person put on comes out of the queue,
-- because they've done their turn.
--
-- Changing a match's board to one another match is already on swaps the two,
-- in one statement, so a board is never briefly free for a new call to land on.
--
-- Uncalling a match gives its referee their place back too, instead of losing
-- it when the match is called again with someone new.

create or replace function public.ref_requeue(p_tournament uuid, p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_player is null then return; end if;
  -- Marking something else right now, so they've not missed a turn.
  if exists (select 1 from matches
              where tournament_id = p_tournament and referee_id = p_player
                and (status = 'live' or (status = 'pending' and called_at is not null))) then
    return;
  end if;
  insert into ref_queue (tournament_id, player_id, queued_at)
  values (p_tournament, p_player,
          least(now(), coalesce((select min(queued_at) from ref_queue where tournament_id = p_tournament), now()))
            - interval '1 second')
  on conflict (tournament_id, player_id) do update set queued_at = excluded.queued_at;
end $$;
revoke all on function public.ref_requeue(uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_set_referee(p_match uuid, p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m matches;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into m from matches where id = p_match for update;
  if not found then raise exception 'Match not found'; end if;
  if p_player is not distinct from m.referee_id then return; end if;
  if p_player is not null and p_player in (m.player1_id, m.player2_id) then
    raise exception 'A player can''t mark their own match';
  end if;

  update matches
     set referee_id = p_player,
         referee_name = (select name from players where id = p_player)
   where id = p_match;

  if m.status != 'complete' then
    delete from ref_queue where tournament_id = m.tournament_id and player_id = p_player;
    perform ref_requeue(m.tournament_id, m.referee_id);
  end if;
end $$;

-- Returns the match it swapped with, if any, so the page can say so.
create or replace function public.admin_set_board(p_match uuid, p_board text)
returns text language plpgsql security definer set search_path = public as $$
declare
  m matches;
  o matches;
  b text := nullif(btrim(p_board), '');
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into m from matches where id = p_match for update;
  if not found then raise exception 'Match not found'; end if;
  if b is not distinct from m.board then return null; end if;
  perform pg_advisory_xact_lock(hashtext('boards:' || m.tournament_id::text));

  if b is not null and m.status != 'complete' then
    select * into o from matches
     where tournament_id = m.tournament_id and id != p_match and board = b
       and (status = 'live' or (status = 'pending' and called_at is not null))
     limit 1;
  end if;

  if o.id is null then
    update matches set board = b where id = p_match;
    return null;
  end if;

  update matches
     set board = case when id = p_match then b else m.board end
   where id in (p_match, o.id);
  return coalesce(o.p1_name, (select name from players where id = o.player1_id), 'TBC')
         || ' v ' || coalesce(o.p2_name, (select name from players where id = o.player2_id), 'TBC');
end $$;
grant execute on function public.admin_set_board(uuid, text) to authenticated;

create or replace function public.admin_uncall(p_match uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m matches;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into m from matches where id = p_match for update;
  if not found then raise exception 'Match not found'; end if;
  if m.status != 'pending' then raise exception 'That match has already started'; end if;
  update matches set called_at = null, referee_id = null, referee_name = null where id = p_match;
  perform ref_requeue(m.tournament_id, m.referee_id);
end $$;
grant execute on function public.admin_uncall(uuid) to authenticated;
