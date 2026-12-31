-- More special cards in every pack, so what a pack quick sells for is closer
-- to what it costs (about 65 to 80%, always under the price so packs can't be
-- bought and sold for a profit). A normal card is special 2.25% of the time
-- (was 1.5%), a Holo or better slot 35% (was 20%), and all three cards in a
-- Gold pack are now special (was one).

update card_odds o set value = v.val, default_value = v.val
  from (values ('std_base', 78.75), ('std_chase', 2.25), ('hi_holo', 65), ('hi_chase', 35)) v(k, val) where o.key = v.k;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('card_open_pack(text, bigint, boolean)'::regprocedure);
  n := replace(f, 'when ''mythical'' then array[''hi'', ''hi'', ''chase'']', 'when ''mythical'' then array[''chase'', ''chase'', ''chase'']');
  if n = f then raise exception 'card_open_pack not patched'; end if;
  execute n;
end $$;
