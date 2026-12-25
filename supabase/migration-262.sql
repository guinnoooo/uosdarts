-- Christmas Day only: the 125-token Christmas pack is off sale while the
-- Christmas Day packs are on (it's back from the 26th until the Christmas
-- event ends), and the Christmas Day packs get slightly better special odds.
-- They still quick sell for less than they cost.
update card_odds set value = 52.5, default_value = 52.5 where key = 'xd_base';
update card_odds set value = 2.5, default_value = 2.5 where key = 'xd_chase';
update card_odds set value = 82, default_value = 82 where key = 'xdhi_holo';
update card_odds set value = 18, default_value = 18 where key = 'xdhi_chase';
do $$
declare f text;
  a1 text := $a$|| case when now() >= _xmasday_ends() then '["xmasday", "xmasjumbo"]'::jsonb else '[]'::jsonb end,$a$;
  b1 text := $a$|| case when now() >= _xmasday_ends() then '["xmasday", "xmasjumbo"]'::jsonb else '["christmas"]'::jsonb end,$a$;
  a2 text := $a$    if p_pack = 'christmas' and now() >= _xmas_ends() then raise exception 'The Christmas pack has finished for this year'; end if;$a$;
  b2 text := $a$    if p_pack = 'christmas' and now() >= _xmas_ends() then raise exception 'The Christmas pack has finished for this year'; end if;
    if p_pack = 'christmas' and now() < _xmasday_ends() then raise exception 'The Christmas pack is back tomorrow. Today it''s the Christmas Day packs'; end if;$a$;
begin
  f := pg_get_functiondef('card_shop'::regproc);
  if position(a1 in f) = 0 then raise exception 'card_shop: hidden not found'; end if;
  execute replace(f, a1, b1);
  f := pg_get_functiondef('card_open_pack'::regproc);
  if position(a2 in f) = 0 then raise exception 'card_open_pack: christmas check not found'; end if;
  execute replace(f, a2, b2);
end $$;
