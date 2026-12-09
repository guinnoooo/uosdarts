-- 1. Adam Khalil's Season 2 signature in Yellowtail, where the G of
--    "Sex God" reads clearly.
-- 2. Special 1 of 1s: one-off cards made for one person, like the Tribute,
--    each with its own design (info.design). The first is The Vendor, for
--    Toby Williams. Specials share the 1 of 1 weight with the 1 of 1s and the
--    Tribute. It's a Season 2 card, so it stays switched off until the
--    Season 2 launch, and its quick sell price (2,500, as for a 1 of 1) goes
--    in with the other Season 2 prices.

update card_catalogue set info = info || '{"font": "yellowtail"}'::jsonb where id = 'signature:adam-khalil--s2';

alter table card_catalogue drop constraint if exists card_catalogue_kind_check;
alter table card_catalogue add constraint card_catalogue_kind_check check (kind = any (array[
  'base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location',
  'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special']));

insert into card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('special:toby-williams--vendor', 'special', 'toby-williams', 'Toby Williams',
   '{"season": 2, "design": "vendor", "title": "The Vendor", "nickname": "The Carvery"}'::jsonb, 1, false)
on conflict (id) do nothing;

update card_settings
   set value = jsonb_set(jsonb_set(value, '{odds,qs_special}', '2500'::jsonb),
                         '{labels,qs_special}', '{"grp": "quicksell", "label": "Special 1 of 1", "sort": 16}'::jsonb)
 where key = 'season2';

do $$
declare d text := pg_get_functiondef('card_open_pack(text, bigint, boolean)'::regprocedure);
  a text := $a$case when cc.kind = 'tribute' then 'one-of-one' else cc.kind end$a$;
  b text := $b$'full-art', 'alt-art')$b$;
begin
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'card_open_pack has changed: patch not applied'; end if;
  d := replace(d, a, $x$case when cc.kind in ('tribute', 'special') then 'one-of-one' else cc.kind end$x$);
  d := replace(d, b, $x$'full-art', 'alt-art', 'special')$x$);
  execute d;
end $$;

do $$
declare d text := pg_get_functiondef('card_get_odds()'::regprocedure);
  a text := $a$case when kind = 'tribute' then 'one-of-one' else kind end$a$;
begin
  if position(a in d) = 0 then raise exception 'card_get_odds has changed: patch not applied'; end if;
  d := replace(d, a, $x$case when kind in ('tribute', 'special') then 'one-of-one' else kind end$x$);
  execute d;
end $$;
