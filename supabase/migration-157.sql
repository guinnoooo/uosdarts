-- Fixes from the card system stress test.

-- 1. A held bid was lost if the listed card was deleted (deleting an account
--    deletes its cards, and its listings with them). Hand the bid back first.
create or replace function public.card_listing_refund() returns trigger
 language plpgsql security definer set search_path to 'public'
as $$
begin
  if old.status = 'open' and old.bidder is not null and old.bid is not null then
    update accounts set tokens = tokens + old.bid where user_id = old.bidder;
  end if;
  return old;
end $$;
revoke execute on function public.card_listing_refund() from public, anon, authenticated;
drop trigger if exists card_listing_refund on card_listings;
create trigger card_listing_refund before delete on card_listings for each row execute function card_listing_refund();

-- 2. Combine locks the three copies it takes, so listing one of them at the
--    same moment can't race it.
do $$
declare d text; a text := '  select array_agg(id) into ids from (select id from _card_spare(uid, p_card, p_level) limit 3) x;';
begin
  select pg_get_functiondef('public.card_combine'::regproc) into d;
  if position(a in d) = 0 then raise exception 'card_combine has changed'; end if;
  execute replace(d, a, '  select array_agg(id) into ids from (
    select p.id from card_pulls p
     where p.user_id = uid and p.card_id = p_card and p.prestige = p_level and p.pack != ''gift''
       and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = ''open'')
     order by p.pulled_at limit 3 for update) x;');
end $$;

-- 3. Blocked accounts can't list cards, and are told why when they try to open
--    a pack. Listing prices are capped at 10 million so no sum can overflow.
do $$
declare d text; a text := '  if p.pack = ''gift'' then raise exception ''Free copies can''''t be sold''; end if;';
begin
  select pg_get_functiondef('public.card_list'::regproc) into d;
  if position(a in d) = 0 then raise exception 'card_list has changed'; end if;
  execute replace(d, a, a || '
  if exists (select 1 from accounts where user_id = auth.uid() and banned) then raise exception ''Your account is blocked''; end if;
  if p_start > 10000000 or p_buy_now > 10000000 then raise exception ''Prices can''''t be more than 10,000,000 tokens''; end if;');

  select pg_get_functiondef('public.card_open_pack'::regproc) into d;
  a := '  if v_price > 0 then';
  if position(a in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(d, a, '  if exists (select 1 from accounts where user_id = auth.uid() and banned) then raise exception ''Your account is blocked''; end if;
' || a);
end $$;

-- 4. Tidy permissions: the gift trigger isn't something to call, and nobody
--    reaches the card tables except through these functions.
revoke execute on function public.card_gift_to_supers() from public, anon, authenticated;
revoke all on card_catalogue, card_pulls, card_listings, card_odds from anon, authenticated;
