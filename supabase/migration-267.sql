-- The one-off guarantee from migration-266, made general: card_settings
-- 'force_next' = {"grp": <chase group, e.g. gem-diamond or superfractor>,
-- "not": [user ids left out]}. The next pack opened by anyone not left out
-- (and not a Player Pick) has an unpulled card from that group in its first
-- slot, and the setting is deleted as that pack claims it.
-- Set now: a Diamond Gem, for anyone but Butcher.
do $$
declare d text := pg_get_functiondef('card_open_pack(text,bigint,boolean)'::regprocedure);
  a1 text := $a$    delete from card_settings where key = 'force_super' returning true into v_force;
    v_force := coalesce(v_force, false);$a$;
  b1 text := $b$    delete from card_settings where key = 'force_next'
     and not coalesce(value->'not', '[]'::jsonb) ? auth.uid()::text
     returning value->>'grp' into v_grp;
    v_force := v_grp is not null;$b$;
  a2 text := $a$      select * into c from card_catalogue cc where cc.kind = 'refractor' and cc.info->>'tier' = 'super' and cc.active
         and not exists (select 1 from card_pulls cp where cp.card_id = cc.id and cp.pack != 'gift')
       order by random() limit 1;$a$;
  b2 text := $b$      select * into c from card_catalogue cc where cc.active and _card_chase_grp(cc.kind, cc.info) = v_grp
         and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id and cp.pack != 'gift') < cc.print_run)
       order by random() limit 1;$b$;
  a3 text := $a$  v_force boolean := false;$a$;
  b3 text := $b$  v_force boolean := false;
  v_grp text;$b$;
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(replace(replace(d, a1, b1), a2, b2), a3, b3);
end $$;

insert into card_settings (key, value)
  values ('force_next', '{"grp": "gem-diamond", "not": ["c9322b86-86a8-4525-a616-a527d78aaeaf"]}'::jsonb)
  on conflict (key) do update set value = excluded.value;
