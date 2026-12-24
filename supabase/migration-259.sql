-- The Christmas Day packs were worth about twice their price in quick sells,
-- so buying and selling them straight back made tokens. These odds keep them
-- far better than the usual packs (which return 0.3 to 0.6 of their price)
-- while returning about 0.75 to 0.8, so they can't be farmed. The Jumbo is
-- 500 tokens with one guaranteed special.
update card_odds set value = 53, default_value = 53 where key = 'xd_base';
update card_odds set value = 28, default_value = 28 where key = 'xd_foil';
update card_odds set value = 17, default_value = 17 where key = 'xd_holo';
update card_odds set value = 2, default_value = 2 where key = 'xd_chase';
update card_odds set value = 85, default_value = 85 where key = 'xdhi_holo';
update card_odds set value = 15, default_value = 15 where key = 'xdhi_chase';
update card_odds set value = 500, default_value = 500 where key = 'price_xmasjumbo';
do $$
declare f text;
  a text := $a$    when 'xmasjumbo' then array_fill('xd'::text, array[11]) || array['xdhi', 'xdhi', 'chase', 'chase']$a$;
  b text := $a$    when 'xmasjumbo' then array_fill('xd'::text, array[12]) || array['xdhi', 'xdhi', 'chase']$a$;
begin
  f := pg_get_functiondef('card_open_pack'::regproc);
  if position(a in f) = 0 then raise exception 'jumbo slots not found'; end if;
  execute replace(f, a, b);
end $$;
