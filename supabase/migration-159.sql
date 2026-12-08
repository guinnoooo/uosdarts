-- The GuinnessBet leaderboard ranks by betting profit: what settled bets paid
-- back minus what was staked on them. Won and cashed out bets count their
-- payout, lost bets count nothing back, and void or cancelled bets count as
-- zero either way. Open bets count once they settle. Tokens spent elsewhere
-- (card packs, the card market) and weekly top-ups don't move it.
create or replace function public.leaderboard()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform apply_topups(null);
  return coalesce((
    select jsonb_agg(x order by x.profit desc, x.placed desc, x.name)
      from (
        select a.display_name as name,
               coalesce(s.profit, 0) as profit,
               coalesce(s.placed, 0) as placed, coalesce(s.won, 0) as won,
               a.user_id = auth.uid() as me
          from accounts a
          left join (select user_id,
                            sum(case when status in ('won', 'lost', 'cashed_out') then coalesce(payout, 0) - stake else 0 end) as profit,
                            count(*) as placed, count(*) filter (where status = 'won') as won
                       from bets where status not in ('void', 'cancelled') group by user_id) s on s.user_id = a.user_id
         where not a.banned and a.can_bet
      ) x), '[]'::jsonb);
end $function$;
