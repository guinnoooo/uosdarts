-- Christmas pack drop rates tuned so the tree takes real commitment: about
-- 0.45 Baubles and 0.10 Snow Globes a pack. Their quick sell prices drop to
-- match, so a pack doesn't quick sell for more than it costs. The shop also
-- says whether Christmas is live, for the launch pop-up.
update card_odds set value = v.n, default_value = v.n
  from (values ('xmas_series', 63), ('xmas_bauble', 30), ('xmas_snowglobe', 7),
               ('xmas5_series', 62), ('xmas5_bauble', 15), ('xmas5_snowglobe', 3), ('xmas5_chase', 20),
               ('qs_bauble', 20), ('qs_snowglobe', 40)) v(k, n)
 where key = v.k;

do $p$
declare d text := pg_get_functiondef('public.card_shop()'::regprocedure);
begin
  if position($o$    'tree', _xmas_tree_open(),$o$ in d) = 0 then raise exception 'shop'; end if;
  d := replace(d, $o$    'tree', _xmas_tree_open(),$o$, $o$    'tree', _xmas_tree_open(),
    'christmas', _xmas_live(),$o$);
  execute d;
end $p$;
