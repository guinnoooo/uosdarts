-- Launching Christmas gives every account 500 tokens, once (only on the
-- first launch, when no start time has been recorded yet).
do $p$
declare d text := pg_get_functiondef('public.super_christmas_launch()'::regprocedure);
begin
  if position($o$  update card_catalogue set active = true$o$ in d) = 0 then raise exception 'launch'; end if;
  d := replace(d, $o$  update card_catalogue set active = true$o$, $o$  -- The first launch gives every account 500 tokens.
  if (select value->'started' from card_settings where key = 'christmas') is null then
    update accounts set tokens = tokens + 500 where not banned;
  end if;
  update card_catalogue set active = true$o$);
  execute d;
end $p$;
