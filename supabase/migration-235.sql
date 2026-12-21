-- Christmas cards and pack, for super admins to test before anyone else
-- sees them. The cards stay inactive (so every list, count, market and
-- trade ignores them) until launch; card_settings 'cards_testing' names the
-- kinds a super admin can see and pull meanwhile, and 'packs_testing' the
-- packs they can open while the pack is hidden.

alter table card_catalogue drop constraint card_catalogue_kind_check;
alter table card_catalogue add constraint card_catalogue_kind_check check (kind = any (array['base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw', 'xmas', 'bauble', 'snowglobe']));
alter table card_pulls drop constraint card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check check (pack = any (array['standard', 'premium', 'mythical', 'jumbo', 'pick', 'gift', 'prestige', 'sbc', 'christmas']));

insert into card_settings (key, value) values
  ('cards_testing', '["xmas", "bauble", "snowglobe"]'),
  ('packs_testing', '["christmas"]')
on conflict (key) do update set value = excluded.value;

update card_settings set value = (
  select coalesce(jsonb_agg(distinct v), '[]'::jsonb) from (
    select jsonb_array_elements_text(coalesce(value, '[]'::jsonb)) v union select 'christmas') x)
 where key = 'packs_hidden';

insert into card_odds (key, grp, label, sort, value, default_value) values
  ('price_christmas', 'price', 'Christmas', 6, 100, 100),
  ('xmas_series', 'xmas', 'Christmas Series', 1, 90, 90),
  ('xmas_bauble', 'xmas', 'Bauble', 2, 7, 7),
  ('xmas_snowglobe', 'xmas', 'Snow Globe', 3, 3, 3),
  ('xmas5_series', 'xmas5', 'Christmas Series', 1, 80, 80),
  ('xmas5_chase', 'xmas5', 'Special card', 2, 20, 20),
  ('qs_xmas', 'quicksell', 'Christmas Series', 20, 5, 5),
  ('qs_bauble', 'quicksell', 'Bauble', 21, 60, 60),
  ('qs_snowglobe', 'quicksell', 'Snow Globe', 22, 120, 120)
on conflict (key) do nothing;

-- A Christmas Series card for every player linked to an account, a Bauble
-- for the next ten on the order of merit, and a Snow Globe for the top five.
-- None are numbered, and they belong to no season.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'xmas:' || p.slug, 'xmas', p.slug, p.name, '{"series": "christmas"}'::jsonb, null, false
  from accounts a join players p on p.id = a.player_id
 where not a.banned and not coalesce(p.is_team, false) and p.slug is not null
on conflict (id) do nothing;

insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select k || ':' || p.slug, k, p.slug, p.name, '{"series": "christmas"}'::jsonb, null, false
  from (values
    ('snowglobe', 'tom-halliday'), ('snowglobe', 'ben-ocallaghan'), ('snowglobe', 'joel-keaney'), ('snowglobe', 'mikey-guinness'), ('snowglobe', 'dan-wells'),
    ('bauble', 'aidan-garratt'), ('bauble', 'max-halder'), ('bauble', 'matt-duke'), ('bauble', 'barney-chaudhry'), ('bauble', 'luke-egan'),
    ('bauble', 'dan-buckley'), ('bauble', 'liam-english'), ('bauble', 'iwan-james'), ('bauble', 'alfie-mortimer'), ('bauble', 'jude-cockin')) v(k, slug)
  join players p on p.slug = v.slug
on conflict (id) do nothing;

-- Collections: a super admin also sees the cards being tested.
do $p$
declare d text := pg_get_functiondef('public._card_collection_for(uuid)'::regprocedure);
begin
  if position($o$   where c.active
   group by c.id;$o$ in d) = 0 then raise exception 'collection'; end if;
  d := replace(d, $o$   where c.active
   group by c.id;$o$, $o$   where c.active
      or (is_super() and coalesce((select value from card_settings where key = 'cards_testing'), '[]'::jsonb) ? c.kind)
   group by c.id;$o$);
  execute d;
end $p$;

-- Cards being tested can't go on the market or into a trade.
do $p$
declare d text := pg_get_functiondef('public._card_tradeable(uuid)'::regprocedure);
begin
  if position($o$and p.pack != 'gift'$o$ in d) = 0 then raise exception 'tradeable'; end if;
  d := replace(d, $o$and p.pack != 'gift'$o$, $o$and p.pack != 'gift'
     and exists (select 1 from card_catalogue c where c.id = p.card_id and c.active)$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.card_list(bigint,integer,integer)'::regprocedure);
begin
  if position($o$  if p.pack = 'gift' then raise exception 'Free copies can''t be sold'; end if;$o$ in d) = 0 then raise exception 'list'; end if;
  d := replace(d, $o$  if p.pack = 'gift' then raise exception 'Free copies can''t be sold'; end if;$o$,
                  $o$  if p.pack = 'gift' then raise exception 'Free copies can''t be sold'; end if;
  if not exists (select 1 from card_catalogue c where c.id = p.card_id and c.active) then raise exception 'That card can''t be sold yet'; end if;$o$);
  execute d;
end $p$;

-- Pinned cards on a profile only show once they're out.
do $p$
declare d text := pg_get_functiondef('public.profile_view(text,text)'::regprocedure);
begin
  if position($o$         where c.id = any (coalesce(pr.pinned_cards, '{}'))$o$ in d) = 0 then raise exception 'profile'; end if;
  d := replace(d, $o$         where c.id = any (coalesce(pr.pinned_cards, '{}'))$o$, $o$         where c.id = any (coalesce(pr.pinned_cards, '{}')) and c.active$o$);
  execute d;
end $p$;

-- The shop tells a super admin which hidden packs they can still open.
do $p$
declare d text := pg_get_functiondef('public.card_shop()'::regprocedure);
begin
  if position($o$    'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),$o$ in d) = 0 then raise exception 'shop'; end if;
  d := replace(d, $o$    'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),$o$,
                  $o$    'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),
    'testing', case when is_super() then coalesce((select value from card_settings where key = 'packs_testing'), '[]'::jsonb) else '[]'::jsonb end,$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.super_set_pack_hidden(text,boolean)'::regprocedure);
begin
  if position($o$('standard', 'premium', 'mythical', 'jumbo', 'pick')$o$ in d) = 0 then raise exception 'hidden'; end if;
  d := replace(d, $o$('standard', 'premium', 'mythical', 'jumbo', 'pick')$o$, $o$('standard', 'premium', 'mythical', 'jumbo', 'pick', 'christmas')$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public._card_pack_name(text)'::regprocedure);
begin
  if position($o$when 'pick' then 'Player Pick'$o$ in d) = 0 then raise exception 'name'; end if;
  d := replace(d, $o$when 'pick' then 'Player Pick'$o$, $o$when 'pick' then 'Player Pick' when 'christmas' then 'Christmas'$o$);
  execute d;
end $p$;

-- The Christmas pack: three normal cards, a guaranteed Christmas card
-- (Christmas Series, Bauble or Snow Globe), then a Christmas Series or a
-- special card.
do $p$
declare d text := pg_get_functiondef('public.card_open_pack(text,bigint,boolean)'::regprocedure);
begin
  if position($o$    when 'pick' then array['hi', 'hi', 'hi', 'hi']
  end;$o$ in d) = 0 then raise exception 'slots'; end if;
  d := replace(d, $o$    when 'pick' then array['hi', 'hi', 'hi', 'hi']
  end;$o$, $o$    when 'pick' then array['hi', 'hi', 'hi', 'hi']
    when 'christmas' then array['std', 'std', 'std', 'xmas', 'xmas5']
  end;$o$);

  if position($o$    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack then$o$ in d) = 0 then raise exception 'hidden check'; end if;
  d := replace(d, $o$    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack then$o$,
                  $o$    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack
       and not (is_super() and coalesce((select value from card_settings where key = 'packs_testing'), '[]'::jsonb) ? p_pack) then$o$);

  if position($o$      when 'hi' then _card_pick(array['holo', 'chase'], array[(o->>'hi_holo')::numeric, (o->>'hi_chase')::numeric])$o$ in d) = 0 then raise exception 'kinds'; end if;
  d := replace(d, $o$      when 'hi' then _card_pick(array['holo', 'chase'], array[(o->>'hi_holo')::numeric, (o->>'hi_chase')::numeric])$o$,
                  $o$      when 'hi' then _card_pick(array['holo', 'chase'], array[(o->>'hi_holo')::numeric, (o->>'hi_chase')::numeric])
      when 'xmas' then _card_pick(array['xmas', 'bauble', 'snowglobe'],
        array[(o->>'xmas_series')::numeric, (o->>'xmas_bauble')::numeric, (o->>'xmas_snowglobe')::numeric])
      when 'xmas5' then _card_pick(array['xmas', 'chase'], array[(o->>'xmas5_series')::numeric, (o->>'xmas5_chase')::numeric])$o$);

  -- Christmas cards can be pulled while they're being tested (the pack
  -- itself is only open to super admins then); a Bauble or Snow Globe that
  -- can't be found falls back to a Christmas Series card.
  if position($o$    if c.id is null then
      select * into c from card_catalogue where active and kind = v_kind and player_slug != all (v_used) order by random() limit 1;
    end if;$o$ in d) = 0 then raise exception 'pick card'; end if;
  d := replace(d, $o$    if c.id is null then
      select * into c from card_catalogue where active and kind = v_kind and player_slug != all (v_used) order by random() limit 1;
    end if;$o$, $o$    if c.id is null and v_kind in ('xmas', 'bauble', 'snowglobe') then
      select * into c from card_catalogue cc where cc.kind = v_kind and cc.player_slug != all (v_used)
         and (cc.active or coalesce((select value from card_settings where key = 'cards_testing'), '[]'::jsonb) ? cc.kind)
       order by random() limit 1;
      if c.id is null then
        select * into c from card_catalogue cc where cc.kind = 'xmas' and cc.player_slug != all (v_used)
           and (cc.active or coalesce((select value from card_settings where key = 'cards_testing'), '[]'::jsonb) ? cc.kind)
         order by random() limit 1;
      end if;
    end if;
    if c.id is null then
      select * into c from card_catalogue where active and kind = v_kind and player_slug != all (v_used) order by random() limit 1;
    end if;$o$);
  execute d;
end $p$;
