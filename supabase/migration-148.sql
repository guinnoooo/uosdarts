-- Trading card transfer market, like FIFA's.
--
-- A player lists one of their cards (one card_pulls row) with a starting
-- bid and, if they like, a buy now price. The listing runs for 24 hours, or
-- until someone pays the buy now price.
--   * Bidding holds the tokens straight away. Being outbid hands them back.
--   * A bid has to beat the current one by 5% (at least 10 tokens). A bid at
--     or above the buy now price simply buys it.
--   * When a listing ends with a bid, the card moves to the top bidder and
--     the seller gets the tokens. With no bids it just comes off the market.
--   * The seller can take a listing down only while nobody has bid.
-- card_market_settle() closes listings whose time is up. pg_cron runs it
-- every minute, and every market call runs it first too.
--
-- Free copies given to super admins (pack = 'gift') can't be listed. Like
-- the packs, the market is for super admins only while cards are on trial.

create table if not exists public.card_listings (
  id bigint generated always as identity primary key,
  pull_id bigint not null references public.card_pulls(id) on delete cascade,
  seller uuid not null references auth.users(id) on delete cascade,
  start_price integer not null check (start_price >= 10),
  buy_now integer check (buy_now is null or buy_now > start_price),
  bid integer,
  bidder uuid references auth.users(id) on delete set null,
  bids integer not null default 0,
  status text not null default 'open' check (status in ('open', 'sold', 'expired', 'cancelled')),
  created_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '24 hours',
  closed_at timestamptz,
  buyer uuid references auth.users(id) on delete set null,
  sold_price integer
);
create unique index if not exists card_listings_one_open on public.card_listings (pull_id) where status = 'open';
create index if not exists card_listings_open_ends on public.card_listings (ends_at) where status = 'open';
alter table public.card_listings enable row level security;

-- Hands the card to the buyer and the tokens to the seller.
create or replace function public._card_listing_sell(l card_listings, p_buyer uuid, p_price integer)
returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  update card_pulls set user_id = p_buyer where id = l.pull_id;
  update accounts set tokens = tokens + p_price where user_id = l.seller;
  update card_listings set status = 'sold', buyer = p_buyer, sold_price = p_price, closed_at = now() where id = l.id;
end $function$;
revoke all on function public._card_listing_sell(card_listings, uuid, integer) from public, anon, authenticated;

create or replace function public.card_market_settle()
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare l card_listings; n int := 0;
begin
  for l in select * from card_listings where status = 'open' and ends_at <= now() for update skip locked loop
    if l.bidder is not null and l.bid is not null then
      perform _card_listing_sell(l, l.bidder, l.bid);
    else
      update card_listings set status = 'expired', closed_at = now() where id = l.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;
revoke all on function public.card_market_settle() from public, anon, authenticated;

create or replace function public.card_list(p_pull bigint, p_start integer, p_buy_now integer default null)
returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare p card_pulls; lid bigint;
begin
  if auth.uid() is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  perform card_market_settle();
  select * into p from card_pulls where id = p_pull for update;
  if p.id is null or p.user_id != auth.uid() then raise exception 'That card isn''t yours'; end if;
  if p.pack = 'gift' then raise exception 'Free copies can''t be sold'; end if;
  if exists (select 1 from card_listings where pull_id = p_pull and status = 'open') then raise exception 'That card is already on the market'; end if;
  if p_start is null or p_start < 10 then raise exception 'The starting bid has to be at least 10 tokens'; end if;
  if p_buy_now is not null and p_buy_now <= p_start then raise exception 'Buy now has to be more than the starting bid'; end if;
  insert into card_listings (pull_id, seller, start_price, buy_now) values (p_pull, auth.uid(), p_start, p_buy_now)
  returning id into lid;
  return lid;
end $function$;

-- The least a new bid can be.
create or replace function public.card_min_bid(l card_listings)
returns integer
language sql immutable as $function$
  select case when l.bid is null then l.start_price else l.bid + greatest(10, ceil(l.bid * 0.05)::int) end;
$function$;

create or replace function public.card_bid(p_listing bigint, p_amount integer)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare l card_listings; a accounts; uid uuid := auth.uid();
begin
  if uid is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  perform card_market_settle();
  select * into l from card_listings where id = p_listing for update;
  if l.id is null or l.status != 'open' or l.ends_at <= now() then raise exception 'That listing has ended'; end if;
  if l.seller = uid then raise exception 'You can''t bid on your own card'; end if;
  if l.bidder = uid then raise exception 'You''re already the top bidder'; end if;
  if l.buy_now is not null and p_amount >= l.buy_now then return card_buy_now(p_listing); end if;
  if p_amount is null or p_amount < card_min_bid(l) then raise exception 'The lowest bid you can make is % tokens', card_min_bid(l); end if;
  select * into a from accounts where user_id = uid for update;
  if a.user_id is null or a.banned then raise exception 'Your account can''t trade'; end if;
  if a.tokens < p_amount then raise exception 'You only have % tokens', a.tokens; end if;
  update accounts set tokens = tokens - p_amount where user_id = uid;
  if l.bidder is not null then update accounts set tokens = tokens + l.bid where user_id = l.bidder; end if;
  update card_listings set bid = p_amount, bidder = uid, bids = bids + 1 where id = l.id;
  return jsonb_build_object('bid', p_amount, 'tokens', a.tokens - p_amount);
end $function$;

create or replace function public.card_buy_now(p_listing bigint)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare l card_listings; a accounts; uid uuid := auth.uid(); held int;
begin
  if uid is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  perform card_market_settle();
  select * into l from card_listings where id = p_listing for update;
  if l.id is null or l.status != 'open' or l.ends_at <= now() then raise exception 'That listing has ended'; end if;
  if l.buy_now is null then raise exception 'That card has no buy now price'; end if;
  if l.seller = uid then raise exception 'You can''t buy your own card'; end if;
  select * into a from accounts where user_id = uid for update;
  if a.user_id is null or a.banned then raise exception 'Your account can''t trade'; end if;
  -- Your own top bid counts towards the price.
  held := coalesce(case when l.bidder = uid then l.bid end, 0);
  if a.tokens + held < l.buy_now then raise exception 'You only have % tokens', a.tokens; end if;
  if l.bidder is not null then update accounts set tokens = tokens + l.bid where user_id = l.bidder; end if;
  update accounts set tokens = tokens - l.buy_now where user_id = uid;
  perform _card_listing_sell(l, uid, l.buy_now);
  return jsonb_build_object('bought', true, 'price', l.buy_now);
end $function$;

create or replace function public.card_cancel_listing(p_listing bigint)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare l card_listings;
begin
  if auth.uid() is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  select * into l from card_listings where id = p_listing for update;
  if l.id is null or l.seller != auth.uid() then raise exception 'That isn''t your listing'; end if;
  if l.status != 'open' then raise exception 'That listing has already ended'; end if;
  if l.bidder is not null then raise exception 'Someone has bid, so it has to run to the end'; end if;
  update card_listings set status = 'cancelled', closed_at = now() where id = l.id;
end $function$;

-- Everything the market tab needs: open listings, your own recent listings,
-- and your token balance.
create or replace function public.card_market()
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid();
begin
  if uid is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  perform card_market_settle();
  return jsonb_build_object(
    'tokens', (select tokens from accounts where user_id = uid),
    'listings', coalesce((select jsonb_agg(j order by j->>'ends_at') from (
      select jsonb_build_object('id', l.id, 'pull_id', l.pull_id, 'start_price', l.start_price, 'buy_now', l.buy_now,
               'bid', l.bid, 'bids', l.bids, 'min_bid', card_min_bid(l), 'ends_at', l.ends_at, 'status', l.status,
               'mine', l.seller = uid, 'leading', l.bidder = uid, 'sold_price', l.sold_price, 'won', l.buyer = uid,
               'seller_name', (select display_name from accounts where user_id = l.seller),
               'card', jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
                        'info', c.info, 'print_run', c.print_run, 'serial', p.serial)) as j
        from card_listings l join card_pulls p on p.id = l.pull_id join card_catalogue c on c.id = p.card_id
       where l.status = 'open' or ((l.seller = uid or l.buyer = uid) and l.closed_at > now() - interval '7 days')) x), '[]'::jsonb));
end $function$;

-- Resetting a collection takes its cards off the market first and hands any
-- held bids back.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.card_reset_trial'::regproc);
  if position('delete from card_pulls where user_id = auth.uid() and pack != ''gift'';' in d) = 0 then raise exception 'card_reset_trial has changed'; end if;
  execute replace(d, 'delete from card_pulls where user_id = auth.uid() and pack != ''gift'';',
    'update accounts a set tokens = a.tokens + l.bid from card_listings l join card_pulls p on p.id = l.pull_id
      where l.status = ''open'' and p.user_id = auth.uid() and l.bidder = a.user_id and l.bid is not null;
  update card_listings l set status = ''cancelled'', closed_at = now() from card_pulls p
   where p.id = l.pull_id and l.status = ''open'' and p.user_id = auth.uid();
  delete from card_pulls where user_id = auth.uid() and pack != ''gift'';');
end $do$;

revoke all on function public.card_list(bigint, integer, integer) from public, anon;
revoke all on function public.card_bid(bigint, integer) from public, anon;
revoke all on function public.card_buy_now(bigint) from public, anon;
revoke all on function public.card_cancel_listing(bigint) from public, anon;
revoke all on function public.card_market() from public, anon;
grant execute on function public.card_list(bigint, integer, integer) to authenticated;
grant execute on function public.card_bid(bigint, integer) to authenticated;
grant execute on function public.card_buy_now(bigint) to authenticated;
grant execute on function public.card_cancel_listing(bigint) to authenticated;
grant execute on function public.card_market() to authenticated;

select cron.schedule('card-market-settle', '* * * * *', 'select public.card_market_settle()');

-- Your copies of one card, with any open listing, for the Sell button on the
-- collection page. (Applied live as migration-149.)
create or replace function public.card_my_copies(p_card text)
returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'serial', p.serial, 'gift', p.pack = 'gift', 'pulled_at', p.pulled_at,
           'listing', (select jsonb_build_object('id', l.id, 'bid', l.bid, 'buy_now', l.buy_now, 'ends_at', l.ends_at)
                         from card_listings l where l.pull_id = p.id and l.status = 'open'))
           order by p.pack = 'gift', p.serial nulls last, p.pulled_at)
    from card_pulls p where p.user_id = auth.uid() and p.card_id = p_card), '[]'::jsonb);
end $function$;
revoke all on function public.card_my_copies(text) from public, anon;
grant execute on function public.card_my_copies(text) to authenticated;
