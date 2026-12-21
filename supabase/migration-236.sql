-- New pack prices: Premium 175 (was 250), Gold 1,000 (was 1,500), Christmas 125 (was 100).
update card_odds set value = v.p, default_value = v.p
  from (values ('price_premium', 175), ('price_christmas', 125), ('price_mythical', 1000)) v(k, p)
 where key = v.k;
