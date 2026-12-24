-- A super admin's test open (which keeps nothing) can draw the Season 3 cards
-- before they launch, with their drop rates, so the Christmas Day packs can be
-- tried as they'll be.
do $$
declare f text;
  a text := $a$           where cc.active and cc.kind in ('legend'$a$;
  b text := $a$           where (cc.active or (v_kind = 'new' and coalesce(current_setting('uos.test', true), '') = 'on')) and cc.kind in ('legend'$a$;
begin
  f := pg_get_functiondef('card_open_pack'::regproc);
  if position(a in f) = 0 then raise exception 'card_open_pack: active check not found'; end if;
  if position($a$  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into o from card_odds;$a$ in f) = 0 then raise exception 'card_open_pack: odds not found'; end if;
  f := replace(f, $a$  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into o from card_odds;$a$, $a$  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into o from card_odds;
  if coalesce(current_setting('uos.test', true), '') = 'on' then
    o := coalesce((select value->'odds' from card_settings where key = 'season3'), '{}'::jsonb) || o;
  end if;$a$);
  execute replace(f, a, b);
  f := pg_get_functiondef('card_test_open'::regproc);
  if position($a$    r := card_open_pack(p_pack);$a$ in f) = 0 then raise exception 'card_test_open: open not found'; end if;
  execute replace(f, $a$    r := card_open_pack(p_pack);$a$, $a$    perform set_config('uos.test', 'on', true);
    r := card_open_pack(p_pack);
    perform set_config('uos.test', '', true);$a$);
end $$;
