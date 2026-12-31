-- Free drafts: kept with the free pack vouchers, as pack 'draft'. Starting a
-- draft uses one before it takes any tokens. The shop lists them apart from
-- free packs (drafts), since they aren't opened like one.

alter table drafts add column if not exists free boolean not null default false;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('draft_start()'::regprocedure);
  n := replace(f, 'declare live boolean := _draft_live();', 'declare live boolean := _draft_live(); used boolean := false;');
  n := replace(n, E'  if live then\n    update accounts', E'  if live then\n    update card_pack_vouchers set qty = qty - 1 where user_id = auth.uid() and pack = ''draft'' and qty > 0;\n    used := found;\n  end if;\n  if live and not used then\n    update accounts');
  n := replace(n, 'insert into drafts (user_id, test, offer, ver) values (auth.uid(), not live, _draft_five(true, ''{}''), 3)', 'insert into drafts (user_id, test, free, offer, ver) values (auth.uid(), not live, used, _draft_five(true, ''{}''), 3)');
  if position('used := found' in n) = 0 or position('test, free, offer' in n) = 0 or position('used boolean' in n) = 0 then raise exception 'draft_start not patched'; end if;
  execute n;
  f := pg_get_functiondef('draft_state()'::regprocedure);
  n := replace(f, '''entry'', 250,', '''entry'', 250, ''free'', coalesce((select qty from card_pack_vouchers where user_id = auth.uid() and pack = ''draft''), 0),');
  if n = f then raise exception 'draft_state not patched'; end if;
  execute n;
  f := pg_get_functiondef('card_shop()'::regprocedure);
  n := replace(f, 'from card_pack_vouchers where user_id = auth.uid() and qty > 0),', 'from card_pack_vouchers where user_id = auth.uid() and qty > 0 and pack != ''draft''),' || E'\n    ''drafts'', coalesce((select qty from card_pack_vouchers where user_id = auth.uid() and pack = ''draft''), 0),');
  if n = f then raise exception 'card_shop not patched'; end if;
  execute n;
end $$;

-- Two each for everyone, for the launch (run once, 31 Dec 2026).
-- insert into card_pack_vouchers (user_id, pack, qty) select user_id, 'draft', 2 from accounts where not banned;
