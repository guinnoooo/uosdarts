-- Replacing a player with someone new once the draw's made. The new player
-- takes the old one's seat in every match they haven't played yet, instead
-- of the opponent getting a walkover. Only before that match starts: once
-- darts are thrown, withdraw them instead.
--
-- The old player is marked withdrawn, so rounds they played still count for
-- them. Bets on the matches that change are void (betslips carry on without
-- that selection), and bets on the old player to win are refunded.

create or replace function public.admin_replace_player(p_tournament uuid, p_old uuid, p_new uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  t tournaments;
  tp tournament_players;
  m matches;
  n int := 0;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into t from tournaments where id = p_tournament for update;
  if not found or t.deleted_at is not null then raise exception 'Tournament not found'; end if;
  if t.status = 'complete' then raise exception 'That tournament has finished'; end if;
  if p_new is null or p_new = p_old then raise exception 'Pick who''s coming in'; end if;
  select * into tp from tournament_players where tournament_id = p_tournament and player_id = p_old for update;
  if not found then raise exception 'They aren''t in this tournament'; end if;
  if tp.withdrawn_at is not null then raise exception 'They''ve already been withdrawn'; end if;
  if exists (select 1 from tournament_players where tournament_id = p_tournament and player_id = p_new) then
    raise exception 'The new player is already in this tournament';
  end if;

  -- Not drawn yet: just swap them on the list.
  if not exists (select 1 from matches where tournament_id = p_tournament) then
    update tournament_players set player_id = p_new where tournament_id = p_tournament and player_id = p_old;
    return 'swapped';
  end if;

  perform pg_advisory_xact_lock(hashtext('boards:' || p_tournament::text));
  if exists (select 1 from matches x where x.tournament_id = p_tournament and x.status != 'complete'
                and p_old in (x.player1_id, x.player2_id) and match_in_play(x)) then
    raise exception 'Their match has started, so they can''t be swapped now. Withdraw them instead';
  end if;
  if not exists (select 1 from matches x where x.tournament_id = p_tournament and x.status != 'complete'
                    and p_old in (x.player1_id, x.player2_id)) then
    raise exception 'They have no matches left to play, so there''s nothing to swap';
  end if;

  update tournament_players set withdrawn_at = now() where tournament_id = p_tournament and player_id = p_old;
  insert into tournament_players (tournament_id, player_id, group_label)
  values (p_tournament, p_new, tp.group_label);

  delete from ref_queue where tournament_id = p_tournament and player_id = p_old;
  update matches set referee_id = null, referee_name = null
   where tournament_id = p_tournament and referee_id = p_old and status != 'complete';

  with v as (
    update bets set status = 'void', settled_at = now()
     where tournament_id = p_tournament and player_id = p_old and status = 'open'
       and match_id is null and future_id is null and boost_id is null
    returning user_id, stake)
  update accounts a set tokens = a.tokens + x.back
    from (select user_id, sum(stake) as back from v group by user_id) x
   where a.user_id = x.user_id;

  for m in select * from matches
            where tournament_id = p_tournament and status != 'complete' and p_old in (player1_id, player2_id)
            for update loop
    perform lock_match_bets(m.id);
    perform void_open_bets(p_tournament, m.id);
    perform void_match_selections(m.id);
    update matches
       set player1_id = case when player1_id = p_old then p_new else player1_id end,
           player2_id = case when player2_id = p_old then p_new else player2_id end,
           scorer_id = null, scorer2_id = null,
           version = version + 1, updated_at = now()
     where id = m.id;
    n := n + 1;
  end loop;

  perform auto_board_calls(p_tournament);
  return format('replaced in %s match(es)', n);
end $$;
grant execute on function public.admin_replace_player(uuid, uuid, uuid) to authenticated;
