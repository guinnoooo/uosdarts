-- How each GuinnessBet market has actually done, for the weekly check of the
-- margins. Settled picks from bets placed in the last 28 days (cancelled
-- bets left out), one row per market and price band:
--   picks, how often they won against the chance the price implied, and for
--   single bets what was staked and what punters made (negative = book won).
-- Overs and unders are the 'a' and 'b' picks on the average and 100+ markets.
-- Only bets from 1 Dec 2026, when the current lines and margins (markets
-- version 2) went live; earlier bets were struck at the old ones. Average
-- picks only from markets version 4, when their lines were corrected for very
-- high and very low averages (a bet's model_version ends in that number).
with sel as (
  select s.market, s.pick, s.decimal_odds d, s.status, b.kind, b.stake, b.status bst, b.payout
    from bet_selections s join bets b on b.id = s.bet_id
   where b.placed_at >= greatest(now() - interval '28 days', '2026-12-01'::timestamptz) and b.status != 'cancelled' and s.status in ('won', 'lost')
     and (s.market not like 'avg%' or b.model_version % 100 >= 4))
select market,
       case when market = 'win' then case when d < 1.8 then 'fav (shorter than 4/5)' when d < 4 then '4/5 to 3/1' else 'over 3/1' end
            when market like 'avg%' or market like 'tons%' then case pick when 'a' then 'over' else 'under' end
            else 'all' end as band,
       count(*) picks,
       round(100 * avg(1 / d)) implied_pct,
       round(100.0 * avg((status = 'won')::int)) won_pct,
       coalesce(sum(stake) filter (where kind = 'market'), 0) single_staked,
       coalesce(sum(payout) filter (where kind = 'market' and bst = 'won'), 0)
         - coalesce(sum(stake) filter (where kind = 'market' and bst in ('won', 'lost')), 0) punters_net
  from sel group by 1, 2 order by 1, 2;
