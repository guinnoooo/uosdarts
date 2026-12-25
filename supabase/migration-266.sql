-- A one-off: the next pack anyone opens (not a Player Pick, where the card
-- might not be the one kept) has a Superfractor in its first slot. The flag
-- is deleted as the pack claims it, so only one pack can get it.
do $$
declare d text := pg_get_functiondef('card_open_pack(text,bigint,boolean)'::regprocedure);
  a1 text := $a$  v_pickid bigint;
begin$a$;
  b1 text := $b$  v_pickid bigint;
  v_force boolean := false;
begin$b$;
  a2 text := $a$  foreach v_slot in array v_slots loop$a$;
  b2 text := $b$  if not v_pick then
    delete from card_settings where key = 'force_super' returning true into v_force;
    v_force := coalesce(v_force, false);
  end if;
  foreach v_slot in array v_slots loop$b$;
  a3 text := $a$    v_cid := null;

    if v_kind in ('chase', 'top') then$a$;
  b3 text := $b$    v_cid := null;

    if v_force then
      v_force := false;
      select * into c from card_catalogue cc where cc.kind = 'refractor' and cc.info->>'tier' = 'super' and cc.active
         and not exists (select 1 from card_pulls cp where cp.card_id = cc.id and cp.pack != 'gift')
       order by random() limit 1;
    end if;

    if c.id is null and v_kind in ('chase', 'top') then$b$;
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(replace(replace(d, a1, b1), a2, b2), a3, b3);
end $$;

insert into card_settings (key, value) values ('force_super', 'true'::jsonb)
  on conflict (key) do update set value = excluded.value;
