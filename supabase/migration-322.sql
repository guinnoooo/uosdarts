-- force_next can now name one card ("card": catalogue id) instead of a
-- chase group, and one person ("only": [user ids]) whose next pack gets it.
-- Set now: Lewis Forrest's Diamond Gem in Ed Browne's next pack.
do $$
declare d text := pg_get_functiondef('card_open_pack(text,bigint,boolean)'::regprocedure);
  a1 text := $a$    delete from card_settings where key = 'force_next'
     and not coalesce(value->'not', '[]'::jsonb) ? auth.uid()::text
     returning value->>'grp' into v_grp;
    v_force := v_grp is not null;$a$;
  b1 text := $b$    delete from card_settings where key = 'force_next'
     and not coalesce(value->'not', '[]'::jsonb) ? auth.uid()::text
     and (value->'only' is null or value->'only' ? auth.uid()::text)
     returning value->>'grp', value->>'card' into v_grp, v_card;
    v_force := v_grp is not null or v_card is not null;$b$;
  a2 text := $a$      select * into c from card_catalogue cc where cc.active and _card_chase_grp(cc.kind, cc.info) = v_grp$a$;
  b2 text := $b$      select * into c from card_catalogue cc where cc.active and (case when v_card is not null then cc.id = v_card else _card_chase_grp(cc.kind, cc.info) = v_grp end)$b$;
  a3 text := $a$  v_grp text;$a$;
  b3 text := $b$  v_grp text;
  v_card text;$b$;
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(replace(replace(d, a1, b1), a2, b2), a3, b3);
end $$;

insert into card_settings (key, value)
  values ('force_next', '{"card": "gem:lewis-forrest--diamond", "only": ["b79d9457-51fa-441e-bdef-ac7eb3b0c892"]}'::jsonb)
  on conflict (key) do update set value = excluded.value;
