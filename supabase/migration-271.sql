-- Futures: settled losers go to the bottom of a market's list, under the
-- runners still in it (winners stay at the top). Before, the board put
-- losers above the runners and the admin list mixed them in by price.
do $$
declare d text;
  a1 text := $a$s.result = 'won' desc nulls last, frac_decimal(s.price)$a$;
  b1 text := $b$case when s.result = 'won' then 0 when s.result is null then 1 else 2 end, frac_decimal(s.price)$b$;
  a2 text := $a$case when s.pair_no is not null then s.id end,
                             frac_decimal(coalesce(s.price, s.suggested)$a$;
  b2 text := $b$case when s.pair_no is not null then s.id end,
                             case when s.result = 'won' then 0 when s.result is null then 1 else 2 end,
                             frac_decimal(coalesce(s.price, s.suggested)$b$;
begin
  d := pg_get_functiondef('futures_board()'::regprocedure);
  if position(a1 in d) = 0 then raise exception 'futures_board has changed'; end if;
  execute replace(d, a1, b1);
  d := pg_get_functiondef('super_futures()'::regprocedure);
  if position(a2 in d) = 0 then raise exception 'super_futures has changed'; end if;
  execute replace(d, a2, b2);
end $$;
