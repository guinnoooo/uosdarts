-- Reset every collection and refund the tokens spent on packs since they
-- went live. No pack purchase log exists, so the spend is worked out from the
-- pulls themselves: each opening stores all its cards with one timestamp, at
-- the price set then (Standard 100, Premium 500, Gold 2,500). No cards had
-- been prestiged or traded, so the pulls cover every opening.
do $$
declare n_bad int;
begin
  select count(*) into n_bad from card_pulls where pack not in ('standard', 'premium', 'mythical');
  if n_bad > 0 or exists (select 1 from card_listings) then
    raise exception 'Cards were prestiged, gifted or traded: work out refunds by hand';
  end if;

  update accounts a set tokens = a.tokens + r.spent
    from (select user_id, sum(case pack when 'standard' then 100 when 'premium' then 500 else 2500 end) as spent
            from (select distinct user_id, pack, pulled_at from card_pulls) o
           group by user_id) r
   where a.user_id = r.user_id;

  delete from card_pulls;
end $$;
