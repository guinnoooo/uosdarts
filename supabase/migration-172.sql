-- Daily games go live for everyone. The tester account (Mikey,
-- mikeyg999@outlook.com) has everything it won in testing taken back: 100
-- tokens of logged payouts plus 70 won before logging started (its balance
-- went from 9,623 to 9,693). It had no free packs. Its streak, today's spin
-- and today's Higher or Lower game are cleared so it starts fresh.

do $$
declare me uuid := 'b200eb76-d392-4c02-b814-47960527c1b7'; won int;
begin
  select coalesce(sum(tokens), 0) + 70 into won from card_daily_log where user_id = me;
  if won != 170 then raise exception 'Expected 170 tokens to take back, found %', won; end if;
  update accounts set tokens = tokens - won where user_id = me;
  delete from card_pack_vouchers where user_id = me;
  delete from card_daily_streak where user_id = me;
  delete from card_daily_wheel where user_id = me;
  delete from card_daily_hl where user_id = me;
  delete from card_daily_log where user_id = me;
  update card_settings set value = 'true' where key = 'daily_open';
  update card_settings set value = '[]' where key = 'daily_testers';
end $$;
