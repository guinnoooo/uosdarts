-- The fifth card of a Christmas pack can also be a Bauble or a Snow Globe,
-- with their own drop rates (0 to start with, so nothing changes until set).
insert into card_odds (key, grp, label, sort, value, default_value) values
  ('xmas5_bauble', 'xmas5', 'Bauble', 2, 0, 0),
  ('xmas5_snowglobe', 'xmas5', 'Snow Globe', 3, 0, 0)
on conflict (key) do nothing;
update card_odds set sort = 4 where key = 'xmas5_chase';

do $p$
declare d text := pg_get_functiondef('public.card_open_pack(text,bigint,boolean)'::regprocedure);
begin
  if position($o$      when 'xmas5' then _card_pick(array['xmas', 'chase'], array[(o->>'xmas5_series')::numeric, (o->>'xmas5_chase')::numeric])$o$ in d) = 0 then raise exception 'xmas5'; end if;
  d := replace(d, $o$      when 'xmas5' then _card_pick(array['xmas', 'chase'], array[(o->>'xmas5_series')::numeric, (o->>'xmas5_chase')::numeric])$o$,
                  $o$      when 'xmas5' then _card_pick(array['xmas', 'bauble', 'snowglobe', 'chase'],
        array[(o->>'xmas5_series')::numeric, (o->>'xmas5_bauble')::numeric, (o->>'xmas5_snowglobe')::numeric, (o->>'xmas5_chase')::numeric])$o$);
  execute d;
end $p$;
