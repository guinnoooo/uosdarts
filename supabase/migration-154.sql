-- No repeats in a pack: once a person (or venue) is in a pack, no other card
-- of them can come out of the same pack, so no Base and Holo of the same
-- player together. Edits card_open_pack in place.
do $$
declare d text;
begin
  select pg_get_functiondef('public.card_open_pack'::regproc) into d;
  if position('v_out jsonb := ''[]''::jsonb;' in d) = 0
     or position('where cc.active and cc.kind in (''legend'', ''moments'', ''stage-winner'', ''signature'', ''one-of-one'', ''tribute'', ''location'')' in d) = 0
     or position('select * into c from card_catalogue where active and kind = v_kind order by random() limit 1;' in d) = 0
     or position('select * into c from card_catalogue where active and kind = ''base'' order by random() limit 1;' in d) = 0
     or position('select * into c from card_catalogue where active and kind = ''legend'' order by random() limit 1;' in d) = 0
     or position('    insert into card_pulls (user_id, card_id, serial, pack) values (auth.uid(), c.id, v_serial, p_pack)' in d) = 0
  then raise exception 'card_open_pack has changed'; end if;
  d := replace(d, 'v_out jsonb := ''[]''::jsonb;', 'v_out jsonb := ''[]''::jsonb;
  v_used text[] := ''{}'';  -- people already in this pack');
  d := replace(d, 'where cc.active and cc.kind in (''legend'', ''moments'', ''stage-winner'', ''signature'', ''one-of-one'', ''tribute'', ''location'')',
                  'where cc.active and cc.kind in (''legend'', ''moments'', ''stage-winner'', ''signature'', ''one-of-one'', ''tribute'', ''location'') and cc.player_slug != all (v_used)');
  d := replace(d, 'select * into c from card_catalogue where active and kind = v_kind order by random() limit 1;',
                  'select * into c from card_catalogue where active and kind = v_kind and player_slug != all (v_used) order by random() limit 1;');
  d := replace(d, 'select * into c from card_catalogue where active and kind = ''base'' order by random() limit 1;',
                  'select * into c from card_catalogue where active and kind = ''base'' and player_slug != all (v_used) order by random() limit 1;');
  d := replace(d, 'select * into c from card_catalogue where active and kind = ''legend'' order by random() limit 1;',
                  'select * into c from card_catalogue where active and kind = ''legend'' and player_slug != all (v_used) order by random() limit 1;');
  d := replace(d, '    insert into card_pulls (user_id, card_id, serial, pack) values (auth.uid(), c.id, v_serial, p_pack)',
                  '    v_used := v_used || c.player_slug;
    insert into card_pulls (user_id, card_id, serial, pack) values (auth.uid(), c.id, v_serial, p_pack)');
  execute d;
end $$;
