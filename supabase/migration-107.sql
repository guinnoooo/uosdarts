-- Withdrawing a player from a tournament that's already started.
--
-- They stay on the entrant list, marked withdrawn, so the rounds they did
-- play still count for points. From then on:
-- * A knockout match they haven't finished goes to their opponent as a
--   walkover, shown like a bye. If the opponent isn't known yet, their seat is
--   left empty and the match goes to whoever arrives (a trigger below).
-- * Group matches they haven't finished are taken out.
-- * Bets on those matches are void. Accas lose that leg and are worked out on
--   the rest, the same as when a match is called off.
-- * Bets on them to win the tournament are void and the stakes go back.
-- * They're taken out of the marker queue, off anything they're down to mark
--   that hasn't finished, and can't be picked to mark again.

alter table public.tournament_players add column if not exists withdrawn_at timestamptz;

create or replace function public.admin_withdraw_player(p_tournament uuid, p_player uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  t tournaments;
  tp tournament_players;
  m matches;
  opp uuid;
  n_wo int := 0;
  n_group int := 0;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into t from tournaments where id = p_tournament for update;
  if not found or t.deleted_at is not null then raise exception 'Tournament not found'; end if;
  if t.status = 'complete' then raise exception 'That tournament has finished'; end if;
  select * into tp from tournament_players where tournament_id = p_tournament and player_id = p_player for update;
  if not found then raise exception 'They aren''t in this tournament'; end if;
  if tp.withdrawn_at is not null then raise exception 'They''ve already been withdrawn'; end if;

  -- Not drawn yet: just take them off the list.
  if not exists (select 1 from matches where tournament_id = p_tournament) then
    delete from tournament_players where tournament_id = p_tournament and player_id = p_player;
    return 'removed';
  end if;

  perform pg_advisory_xact_lock(hashtext('boards:' || p_tournament::text));
  update tournament_players set withdrawn_at = now() where tournament_id = p_tournament and player_id = p_player;

  delete from ref_queue where tournament_id = p_tournament and player_id = p_player;
  update matches set referee_id = null, referee_name = null
   where tournament_id = p_tournament and referee_id = p_player and status != 'complete';

  -- Bets on them to win it.
  with v as (
    update bets set status = 'void', settled_at = now()
     where tournament_id = p_tournament and player_id = p_player and status = 'open'
       and match_id is null and future_id is null and boost_id is null
    returning user_id, stake)
  update accounts a set tokens = a.tokens + x.back
    from (select user_id, sum(stake) as back from v group by user_id) x
   where a.user_id = x.user_id;

  -- Group matches they haven't finished. Deleting a match voids its bets.
  delete from matches
   where tournament_id = p_tournament and stage = 'group' and status != 'complete'
     and p_player in (player1_id, player2_id);
  get diagnostics n_group = row_count;

  for m in select * from matches
            where tournament_id = p_tournament and stage = 'knockout' and status != 'complete'
              and p_player in (player1_id, player2_id)
            order by round
            for update loop
    perform lock_match_bets(m.id);
    perform void_open_bets(p_tournament, m.id);
    perform void_match_selections(m.id);
    opp := case when m.player1_id = p_player then m.player2_id else m.player1_id end;
    if opp is not null then
      update matches
         set player1_id = case when player1_id = p_player then null else player1_id end,
             player2_id = case when player2_id = p_player then null else player2_id end,
             status = 'complete', winner_id = opp, finished_at = now(),
             scorer_id = null, scorer2_id = null,
             version = version + 1, updated_at = now()
       where id = m.id;
      -- Their marker never got to mark it, so they keep their place.
      if m.status = 'pending' and m.started_at is null then perform ref_requeue(p_tournament, m.referee_id); end if;
      n_wo := n_wo + 1;
    else
      update matches
         set player1_id = case when player1_id = p_player then null else player1_id end,
             player2_id = case when player2_id = p_player then null else player2_id end,
             version = version + 1, updated_at = now()
       where id = m.id;
    end if;
  end loop;

  perform auto_board_calls(p_tournament);
  return format('withdrawn: %s walkover(s), %s group match(es) removed', n_wo, n_group);
end $$;
grant execute on function public.admin_withdraw_player(uuid, uuid) to authenticated;

-- A knockout match whose empty seat belonged to a withdrawn player goes to
-- whoever takes the other seat, as soon as they arrive.
create or replace function public.withdrawn_walkover()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  dead int;
begin
  if new.stage != 'knockout' or new.status != 'pending' then return null; end if;
  if (new.player1_id is null) = (new.player2_id is null) then return null; end if;
  dead := case when new.player1_id is null then 1 else 2 end;
  if not exists (select 1 from matches f
                   join tournament_players w on w.tournament_id = f.tournament_id and w.player_id = f.winner_id
                  where f.next_match_id = new.id and f.next_slot = dead and f.status = 'complete'
                    and w.withdrawn_at is not null) then
    return null;
  end if;
  update matches
     set status = 'complete', winner_id = coalesce(new.player1_id, new.player2_id), finished_at = now(),
         version = version + 1, updated_at = now()
   where id = new.id and status = 'pending';
  return null;
end $$;
drop trigger if exists matches_withdrawn_walkover on public.matches;
create trigger matches_withdrawn_walkover after update of player1_id, player2_id on public.matches
  for each row execute function public.withdrawn_walkover();

create or replace function public.outright_player_block(p_tournament uuid, p_player uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from tournament_players
                  where tournament_id = p_tournament and player_id = p_player and withdrawn_at is not null)
      then 'They''ve withdrawn from the tournament'
    when exists (select 1 from matches m
                  where m.tournament_id = p_tournament and p_player in (m.player1_id, m.player2_id) and match_in_play(m))
      then 'They''re playing right now. You can back them again once their match finishes'
    when exists (select 1 from matches m
                  where m.tournament_id = p_tournament and m.stage = 'knockout' and m.status = 'complete'
                    and p_player in (m.player1_id, m.player2_id) and m.winner_id is distinct from p_player)
      then 'They''re out of the tournament'
  end;
$$;

-- Withdrawn players can't be picked to mark.
do $$
declare
  d text;
  n text;
begin
  d := pg_get_functiondef('public.pick_referee(uuid,uuid)'::regprocedure);
  n := replace(d, 'and not player_busy(p_tournament, coalesce(b.player1_id, b.player2_id))',
                  'and not player_busy(p_tournament, coalesce(b.player1_id, b.player2_id))
     and not exists (select 1 from tournament_players w where w.tournament_id = p_tournament
                        and w.player_id = coalesce(b.player1_id, b.player2_id) and w.withdrawn_at is not null)');
  n := replace(n, 'where tp.tournament_id = p_tournament', 'where tp.tournament_id = p_tournament and tp.withdrawn_at is null');
  if n = d or position('w.withdrawn_at' in n) = 0 or position('tp.withdrawn_at' in n) = 0 then
    raise exception 'pick_referee not as expected';
  end if;
  execute n;
end $$;
