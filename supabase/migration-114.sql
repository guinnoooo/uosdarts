-- More for the betting summary picture: how many bets won, betslips won,
-- the night's best punter, the longest price that landed and the most
-- backed player to win a match.

create or replace function public.admin_betting_summary(p_day date)
returns jsonb language sql stable security definer set search_path = public as $$
  with bounds as (
    select (p_day::timestamp + interval '6 hours') at time zone 'Europe/London' as t0,
           (p_day::timestamp + interval '30 hours') at time zone 'Europe/London' as t1
  ), b as (
    select b.*, coalesce(a.display_name, 'Someone') as who,
           (select count(*) from bet_selections s where s.bet_id = b.id) as picks
      from bets b join accounts a on a.user_id = b.user_id, bounds
     where b.placed_at >= bounds.t0 and b.placed_at < bounds.t1
  ), named as (
    select b.*, case when b.kind = 'acca' then b.picks || '-pick betslip' else b.selection end as what from b
  ), g as (
    select s.match_id, b.kind, b.stake, b.status, b.payout
      from bet_selections s join b on b.id = s.bet_id
     where b.status != 'cancelled' and s.match_id is not null
  )
  select case when not is_admin() then null else jsonb_build_object(
    'day', p_day,
    'bets', (select count(*) from b where status in ('won', 'lost', 'cashed_out')),
    'punters', (select count(distinct user_id) from b where status != 'cancelled'),
    'staked', (select coalesce(sum(stake), 0) from b where status in ('won', 'lost', 'cashed_out')),
    'paid', (select coalesce(sum(payout), 0) from b where status in ('won', 'cashed_out')),
    'open', (select count(*) from b where status = 'open'),
    'won_n', (select count(*) from b where status = 'won'),
    'slips', (select count(*) from b where kind = 'acca' and status in ('won', 'lost')),
    'slips_won', (select count(*) from b where kind = 'acca' and status = 'won'),
    'top_punter', (select to_jsonb(x) from (
        select min(who) as who, sum(case when status in ('won', 'cashed_out') then payout else 0 end) - sum(stake) as net
          from b where status in ('won', 'lost', 'cashed_out') group by user_id order by 2 desc limit 1) x),
    'longest', (select to_jsonb(x) from (
        select who, what, price from named where status = 'won' order by decimal_odds desc, id limit 1) x),
    'most_backed', (select to_jsonb(x) from (
        select s.label as who, count(*) as n from bet_selections s join b on b.id = s.bet_id
         where s.market = 'win' and b.status != 'cancelled' group by s.label order by 2 desc, 1 limit 1) x),
    'wins', (select coalesce(jsonb_agg(x), '[]') from (
        select who, what, price, stake, payout - stake as profit from named
         where status = 'won' order by payout - stake desc, id limit 3) x),
    'losses', (select coalesce(jsonb_agg(x), '[]') from (
        select who, what, price, stake from named
         where status = 'lost' order by stake desc, id limit 3) x),
    'games', (select coalesce(jsonb_agg(x), '[]') from (
        select coalesce(p1.name, m.p1_name, 'TBC') || ' v ' || coalesce(p2.name, m.p2_name, 'TBC') as game,
               t.name as event,
               coalesce(sum(g.stake) filter (where g.kind != 'acca'), 0) as staked,
               count(*) filter (where g.kind = 'acca') as slips,
               coalesce(sum(g.payout) filter (where g.kind != 'acca' and g.status = 'won'), 0)
                 - coalesce(sum(g.stake) filter (where g.kind != 'acca' and g.status in ('won', 'lost')), 0) as punters_net
          from g join matches m on m.id = g.match_id join tournaments t on t.id = m.tournament_id
          left join players p1 on p1.id = m.player1_id left join players p2 on p2.id = m.player2_id
         group by 1, 2
         order by 3 desc, 4 desc limit 3) x)
  ) end;
$$;
grant execute on function public.admin_betting_summary(date) to authenticated;
