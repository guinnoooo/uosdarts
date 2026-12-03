-- "Void all their bets, even paid ones" no longer takes anyone below 0
-- tokens. Taking back winnings that have already been spent used to leave
-- the account negative (Luke Egan, 30 Nov, after Lewis Collet was withdrawn
-- from Europa 10). Now winnings are taken back only as far as the account
-- has tokens; anything beyond that is written off.
create or replace function public.void_all_player_bets(p_tournament uuid, p_player uuid)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare
  ids uuid[];
  b bets;
  bid bigint;
  n int := 0;
  hit uuid[];
begin
  select array_agg(id) into ids from matches
   where tournament_id = p_tournament and p_player in (player1_id, player2_id);

  -- Everyone whose balance this could take down, so they can be floored at 0
  -- at the end. Anyone already below 0 is left as they were.
  select array_agg(distinct x.user_id) into hit from (
    select user_id from bets where match_id = any(coalesce(ids, '{}')) and status in ('open', 'won', 'lost')
    union
    select x.user_id from bet_selections s join bets x on x.id = s.bet_id
     where s.match_id = any(coalesce(ids, '{}')) and s.status != 'void' and x.status not in ('cancelled', 'cashed_out')
    union
    select user_id from bets
     where tournament_id = p_tournament and player_id = p_player and status in ('open', 'won', 'lost')
       and match_id is null and future_id is null and boost_id is null) x
   join accounts a on a.user_id = x.user_id and a.tokens >= 0;

  if ids is not null then
    perform lock_match_bets(i) from unnest(ids) i;
    for b in select * from bets where match_id = any(ids) and status in ('open', 'won', 'lost') for update loop
      update accounts set tokens = tokens + b.stake - case when b.status = 'won' then b.payout else 0 end
       where user_id = b.user_id;
      update bets set status = 'void', payout = 0, settled_at = now(), void_manual = true where id = b.id;
      n := n + 1;
    end loop;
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

  update accounts set tokens = 0 where user_id = any(coalesce(hit, '{}')) and tokens < 0;
  return n;
end $function$;

-- Luke Egan: back to 0 after the 30 Nov void took him to -300.
update accounts set tokens = tokens + 300
 where user_id = '4eb061b7-5845-48c7-92a6-19f20f59fee5' and tokens = -300;
