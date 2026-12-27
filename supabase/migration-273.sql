-- Chopmaster's suggested prices take reply speed into account: quicker is
-- better at the game. In each round closed since the prices were last set
-- (chop_config.priced_round), a reply's place is scored from first (+0.5) to
-- last (-0.5). A runner's share of the book is multiplied by exp(1.2 x their
-- average score), about 1.8x for always first and 0.55x for always last, and
-- then everyone is scaled back to the book's size. Rounds whose reply order
-- isn't known (round 1) count for nobody, and nor do the Chopmaster's
-- automatic places. Suggestions now come after any round closes, as well as
-- when the field shrinks, and stale suggestions on settled runners go.
alter table chop_config add column if not exists priced_round int;
update chop_config set priced_round = 1 where priced_round is null;

create or replace function _chop_futures_sync() returns void
language plpgsql security definer set search_path = public as $$
declare c chop_config; r record; n_in int; fresh text; p numeric; shorter text; longer text; fresh_rounds boolean;
begin
  select * into c from chop_config;
  if c.futures_market is null then return; end if;

  -- Out: settled as lost. Back in: reopened, if it was Chopmaster that settled it.
  for r in select p.id, p.out_round, s.id as sel, s.result from chop_people p
             join lateral (select _chop_sel(p.id) as id) x on x.id is not null
             join futures_selections s on s.id = x.id loop
    if r.out_round is not null and r.result is null then
      perform settle_future_selection(r.sel, 'lost');
      insert into chop_settled values (r.sel) on conflict do nothing;
    elsif r.out_round is null and r.result = 'lost' and exists (select 1 from chop_settled where selection = r.sel) then
      perform settle_future_selection(r.sel, null);
      delete from chop_settled where selection = r.sel;
    end if;
  end loop;
  update futures_selections set proposed = null, proposed_reason = null, proposed_at = null, proposed_form = null
   where market_id = c.futures_market and result is not null and proposed_reason like 'Chopmaster:%';

  if c.book_target is null then return; end if;
  select count(*) into n_in from chop_people where out_round is null;
  fresh_rounds := exists (select 1 from chop_rounds where closed_at is not null and n > coalesce(c.priced_round, 0));
  for r in
    with counted as (
      select round, count(*) as cnt from chop_replies where ord is not null group by round),
    speed as (
      select x.person, avg(0.5 - (x.ord - 1)::numeric / greatest(k.cnt - 1, 1)) as s
        from chop_replies x
        join chop_rounds rd on rd.n = x.round and rd.closed_at is not null and rd.n > coalesce(c.priced_round, 0)
        join counted k on k.round = x.round
       where x.ord is not null
       group by x.person),
    sel as (
      select s.id, s.price, s.rejected, 1 / frac_decimal(s.price) as q,
             (select p.id from chop_people p where _chop_sel(p.id) = s.id limit 1) as person
        from futures_selections s
       where s.market_id = c.futures_market and s.result is null and s.price is not null),
    w as (select sel.*, coalesce(exp(1.2 * speed.s), 1) as m from sel left join speed on speed.person = sel.person)
    select w.*, sum(q * m) over () as wsum, sum(q) over () as qsum from w
  loop
    fresh := null;
    if fresh_rounds or r.qsum < c.book_target * 0.95 then
      p := least(0.9, r.q * r.m * c.book_target / r.wsum);
      -- The nearer rung of the price ladder.
      shorter := ladder_price(p); longer := ladder_price_out(p);
      fresh := case when abs(ln(frac_decimal(shorter) * p)) <= abs(ln(frac_decimal(longer) * p)) then shorter else longer end;
      if fresh = r.price or fresh = r.rejected then fresh := null; end if;
    end if;
    if fresh is not null then
      update futures_selections
         set proposed = fresh, proposed_form = fresh, proposed_at = now(),
             proposed_reason = format('Chopmaster: %s left in', n_in)
               || case when r.m >= 1.1 then ', quick to reply' when r.m <= 0.9 then ', slow to reply' else '' end
       where id = r.id;
    else
      update futures_selections set proposed = null, proposed_reason = null, proposed_at = null, proposed_form = null
       where id = r.id and proposed is not null and proposed_reason like 'Chopmaster:%';
    end if;
  end loop;
end $$;

-- Setting prices by hand (or approving them) resets the book size the
-- suggestions aim for and the rounds they have already used.
create or replace function _chop_book_reset() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update chop_config set
    book_target = (select sum(1 / frac_decimal(price)) from futures_selections
                    where market_id = chop_config.futures_market and result is null and price is not null),
    priced_round = (select max(n) from chop_rounds where closed_at is not null)
   where futures_market = new.market_id;
  return null;
end $$;

revoke all on function _chop_futures_sync(), _chop_book_reset() from public, anon, authenticated;

select _chop_futures_sync();
