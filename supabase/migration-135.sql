-- Markets close at the time set on them.
--
-- Betting was already refused after closes_at (future_bet_block and
-- boost_bet_block check the clock), but a market's status stayed 'open', so
-- the super admin page, and any page left open since before the close, still
-- showed it as open. This flips futures, specials and superboosts to
-- 'closed' once their closing time passes, checked every minute by pg_cron.
-- A market closed this way can be reopened from the super admin page by
-- moving its closing time later and setting it back to Open.

create extension if not exists pg_cron;

create or replace function public.close_expired_markets()
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare a int; b int;
begin
  update futures_markets set status = 'closed'
   where status in ('open', 'suspended') and closes_at is not null and closes_at <= now();
  get diagnostics a = row_count;
  update superboosts set status = 'closed'
   where status = 'open' and closes_at is not null and closes_at <= now();
  get diagnostics b = row_count;
  return a + b;
end $function$;
revoke all on function public.close_expired_markets() from public, anon, authenticated;

select public.close_expired_markets();
select cron.schedule('close-expired-markets', '* * * * *', 'select public.close_expired_markets()');
