-- When withdrawing or replacing a player, the admin can also void every bet
-- on them in that tournament: bets on any match they've played in, betslip
-- selections on those matches, and bets on them to win. Settled bets are
-- reversed too: winnings are taken back and stakes returned. That can leave
-- someone's balance below zero if they've already spent the winnings.

create or replace function public.void_all_player_bets(p_tournament uuid, p_player uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  b bets;
  bid bigint;
  n int := 0;
begin
  select array_agg(id) into ids from matches
   where tournament_id = p_tournament and p_player in (player1_id, player2_id);

  if ids is not null then
    perform lock_match_bets(i) from unnest(ids) i;
    for b in select * from bets where match_id = any(ids) and status in ('open', 'won', 'lost') for update loop
      update accounts set tokens = tokens + b.stake - case when b.status = 'won' then b.payout else 0 end
       where user_id = b.user_id;
      update bets set status = 'void', payout = 0, settled_at = now(), void_manual = true where id = b.id;
      n := n + 1;
    end loop;
    -- Betslips: that selection goes void and the slip is worked out again on
    -- the rest, paying the difference either way.
    for bid in select distinct s.bet_id from bet_selections s join bets x on x.id = s.bet_id
                where s.match_id = any(ids) and s.status != 'void' and x.status not in ('cancelled', 'cashed_out') loop
      update bet_selections set status = 'void', settled_at = now()
       where bet_id = bid and match_id = any(ids) and status != 'void';
      perform settle_bet_from_selections(bid);
      n := n + 1;
    end loop;
  end if;

  for b in select * from bets
            where tournament_id = p_tournament and player_id = p_player and status in ('open', 'won', 'lost')
              and match_id is null and future_id is null and boost_id is null
            for update loop
    update accounts set tokens = tokens + b.stake - case when b.status = 'won' then b.payout else 0 end
     where user_id = b.user_id;
    update bets set status = 'void', payout = 0, settled_at = now(), void_manual = true where id = b.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.void_all_player_bets(uuid, uuid) from public, anon, authenticated;

-- An extra choice on withdraw and replace, off unless the admin ticks it.
do $$
declare
  d text;
  n text;
  lock_line text := E'perform pg_advisory_xact_lock(hashtext(''boards:'' || p_tournament::text));\n';
begin
  d := pg_get_functiondef('public.admin_withdraw_player(uuid,uuid)'::regprocedure);
  n := replace(d, 'admin_withdraw_player(p_tournament uuid, p_player uuid)',
                  'admin_withdraw_player(p_tournament uuid, p_player uuid, p_void_all boolean DEFAULT false)');
  n := replace(n, lock_line, lock_line || E'  if p_void_all then perform void_all_player_bets(p_tournament, p_player); end if;\n');
  if position('p_void_all boolean' in n) = 0 or position('then perform void_all_player_bets' in n) = 0 then
    raise exception 'admin_withdraw_player not as expected';
  end if;
  drop function public.admin_withdraw_player(uuid, uuid);
  execute n;

  d := pg_get_functiondef('public.admin_replace_player(uuid,uuid,uuid)'::regprocedure);
  n := replace(d, 'admin_replace_player(p_tournament uuid, p_old uuid, p_new uuid)',
                  'admin_replace_player(p_tournament uuid, p_old uuid, p_new uuid, p_void_all boolean DEFAULT false)');
  n := replace(n, lock_line, lock_line || E'  if p_void_all then perform void_all_player_bets(p_tournament, p_old); end if;\n');
  if position('p_void_all boolean' in n) = 0 or position('then perform void_all_player_bets' in n) = 0 then
    raise exception 'admin_replace_player not as expected';
  end if;
  drop function public.admin_replace_player(uuid, uuid, uuid);
  execute n;
end $$;
grant execute on function public.admin_withdraw_player(uuid, uuid, boolean) to authenticated;
grant execute on function public.admin_replace_player(uuid, uuid, uuid, boolean) to authenticated;
