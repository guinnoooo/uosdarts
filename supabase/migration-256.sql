-- Season 3 launch and Christmas Day packs.
--
-- card_launch_season3() (super admins) switches on the Season 3 cards
-- (Refractors, Precious Metal Gems, Big Drinkers, Jack McTight), adds their
-- drop rates and puts the two Christmas Day packs in the shop until midnight
-- at the end of 25 December. Until then the packs are hidden, and super
-- admins can test them.
--
-- Special cards are drawn by group. Refractors and Gems are split by tier so a
-- 1/1 doesn't drop as often as an unnumbered card.

alter table card_pulls drop constraint card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check check (pack = any (array['standard', 'premium', 'mythical', 'jumbo', 'pick', 'gift', 'prestige', 'sbc', 'christmas', 'present0', 'present1', 'present2', 'present3', 'present4', 'present5', 'xmasday', 'xmasjumbo']));

create or replace function _card_chase_grp(p_kind text, p_info jsonb) returns text
language sql immutable as $$
  select case
    when p_kind in ('tribute', 'special') then 'one-of-one'
    when p_kind = 'refractor' then case p_info->>'tier' when 'refractor' then 'refractor' when 'super' then 'superfractor' else 'refractor-colour' end
    when p_kind = 'gem' then 'gem-' || coalesce(p_info->>'tier', 'ruby')
    else p_kind end
$$;

create or replace function _xmasday_ends() returns timestamptz
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select (value->>'ends')::timestamptz from card_settings where key = 'xmasday'), '2026-12-26T00:00:00Z')
$$;

create or replace function _card_pack_name(p text) returns text
language sql immutable as $$
  select case p when 'mythical' then 'Gold' when 'pick' then 'Player Pick' when 'christmas' then 'Christmas'
    when 'xmasday' then 'Christmas Day' when 'xmasjumbo' then 'Christmas Day Jumbo' else initcap(p) end
$$;

insert into card_settings (key, value) values
  ('xmasday', '{"ends": "2026-12-26T00:00:00Z"}'::jsonb),
  ('season3', jsonb_build_object('live', false,
    'odds', '{"chase_refractor": 40, "chase_refractor-colour": 22, "chase_superfractor": 1,
              "chase_gem-ruby": 28, "chase_gem-sapphire": 16, "chase_gem-emerald": 5, "chase_gem-diamond": 0.75,
              "chase_drinker": 35, "qs_refractor": 100, "qs_gem": 150, "qs_drinker": 100}'::jsonb,
    'labels', '{"chase_refractor": {"grp": "chase", "sort": 13, "label": "Refractor"},
                "chase_refractor-colour": {"grp": "chase", "sort": 14, "label": "Red, Blue and Green Refractor"},
                "chase_superfractor": {"grp": "chase", "sort": 15, "label": "Superfractor"},
                "chase_gem-ruby": {"grp": "chase", "sort": 16, "label": "Ruby Gem"},
                "chase_gem-sapphire": {"grp": "chase", "sort": 17, "label": "Sapphire Gem"},
                "chase_gem-emerald": {"grp": "chase", "sort": 18, "label": "Emerald Gem"},
                "chase_gem-diamond": {"grp": "chase", "sort": 19, "label": "Diamond Gem"},
                "chase_drinker": {"grp": "chase", "sort": 20, "label": "Big Drinker"},
                "qs_refractor": {"grp": "quicksell", "sort": 17, "label": "Refractor"},
                "qs_gem": {"grp": "quicksell", "sort": 18, "label": "Precious Metal Gem"},
                "qs_drinker": {"grp": "quicksell", "sort": 19, "label": "Big Drinker"}}'::jsonb))
on conflict (key) do nothing;

insert into card_odds (key, grp, label, sort, value, default_value) values
  ('price_xmasday', 'price', 'Christmas Day pack', 7, 250, 250),
  ('price_xmasjumbo', 'price', 'Christmas Day Jumbo', 8, 750, 750),
  ('xd_base', 'xd', 'Base', 1, 50, 50),
  ('xd_foil', 'xd', 'Foil', 2, 28, 28),
  ('xd_holo', 'xd', 'Holo', 3, 14, 14),
  ('xd_chase', 'xd', 'Special card', 4, 8, 8),
  ('xdhi_holo', 'xdhi', 'Holo', 1, 60, 60),
  ('xdhi_chase', 'xdhi', 'Special card', 2, 40, 40)
on conflict (key) do nothing;

-- Hidden until the launch; super admins can test them.
update card_settings set value = value || '["xmasday", "xmasjumbo"]'::jsonb where key = 'packs_hidden' and not value ? 'xmasday';
update card_settings set value = value || '["xmasday", "xmasjumbo"]'::jsonb where key = 'packs_testing' and not value ? 'xmasday';

do $$
declare f text; r text[][] := array[
  array[$a$    when 'christmas' then array['std', 'std', 'std', 'xmas', 'xmas5']$a$,
        $a$    when 'christmas' then array['std', 'std', 'std', 'xmas', 'xmas5']
    when 'xmasday' then array['xd', 'xd', 'xd', 'xdhi', 'new']
    when 'xmasjumbo' then array_fill('xd'::text, array[11]) || array['xdhi', 'xdhi', 'new', 'new']$a$],
  array[$a$    if p_pack = 'christmas' and now() >= _xmas_ends() then raise exception 'The Christmas pack has finished for this year'; end if;$a$,
        $a$    if p_pack = 'christmas' and now() >= _xmas_ends() then raise exception 'The Christmas pack has finished for this year'; end if;
    if p_pack in ('xmasday', 'xmasjumbo') and now() >= _xmasday_ends() then raise exception 'The Christmas Day packs have finished'; end if;$a$],
  array[$a$      when 'top' then 'top'$a$,
        $a$      when 'xd' then _card_pick(array['base', 'foil', 'holo', 'chase'],
        array[(o->>'xd_base')::numeric, (o->>'xd_foil')::numeric, (o->>'xd_holo')::numeric, (o->>'xd_chase')::numeric])
      when 'xdhi' then _card_pick(array['holo', 'chase'], array[(o->>'xdhi_holo')::numeric, (o->>'xdhi_chase')::numeric])
      when 'new' then 'new'
      when 'top' then 'top'$a$],
  array[$a$    if v_kind in ('chase', 'top') then$a$, $a$    if v_kind in ('chase', 'top', 'new') then$a$],
  array[$a$lateral (select case when cc.kind in ('tribute', 'special') then 'one-of-one' else cc.kind end as grp) g$a$,
        $a$lateral (select _card_chase_grp(cc.kind, cc.info) as grp) g$a$],
  array[$a$'special', 'totw') and cc.player_slug != all (v_used)$a$,
        $a$'special', 'totw', 'refractor', 'gem', 'drinker') and cc.player_slug != all (v_used)$a$],
  array[$a$             and (v_kind = 'chase' or cc.kind in ('legend', 'one-of-one', 'tribute', 'special'))$a$,
        $a$             and (v_kind = 'chase' or (v_kind = 'top' and cc.kind in ('legend', 'one-of-one', 'tribute', 'special')) or (v_kind = 'new' and cc.info->>'season' = '3'))$a$]];
  i int;
begin
  f := pg_get_functiondef('card_open_pack'::regproc);
  for i in 1 .. array_length(r, 1) loop
    if position(r[i][1] in f) = 0 then raise exception 'card_open_pack: piece % not found', i; end if;
    f := replace(f, r[i][1], r[i][2]);
  end loop;
  execute f;

  f := pg_get_functiondef('card_get_odds'::regproc);
  if position($a$select case when kind in ('tribute', 'special') then 'one-of-one' else kind end as k$a$ in f) = 0 then raise exception 'card_get_odds: grp not found'; end if;
  if position($a$    'counts', $a$ in f) = 0 then raise exception 'card_get_odds: counts not found'; end if;
  f := replace(f, $a$select case when kind in ('tribute', 'special') then 'one-of-one' else kind end as k$a$, $a$select _card_chase_grp(kind, info) as k$a$);
  f := replace(f, $a$    'counts', $a$, $a$    'season3', (select jsonb_build_object('live', coalesce((value->>'live')::boolean, false), 'cards', (select count(*) from card_catalogue where info->>'season' = '3' and not active), 'ends', _xmasday_ends()) from card_settings where key = 'season3'),
    'counts', $a$);
  execute f;

  f := pg_get_functiondef('card_shop'::regproc);
  if position($a$'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),$a$ in f) = 0 then raise exception 'card_shop: hidden not found'; end if;
  f := replace(f, $a$'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),$a$,
    $a$'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) || case when now() >= _xmasday_ends() then '["xmasday", "xmasjumbo"]'::jsonb else '[]'::jsonb end,$a$);
  execute f;

  f := pg_get_functiondef('super_set_pack_hidden'::regproc);
  if position($a$'pick', 'christmas') then$a$ in f) = 0 then raise exception 'super_set_pack_hidden: list not found'; end if;
  f := replace(f, $a$'pick', 'christmas') then$a$, $a$'pick', 'christmas', 'xmasday', 'xmasjumbo') then$a$);
  execute f;
end $$;

create or replace function card_launch_season3() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  s jsonb;
  n int;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select value into s from card_settings where key = 'season3' for update;
  if s is null then raise exception 'Season 3 isn''t set up'; end if;
  if coalesce((s->>'live')::boolean, false) then raise exception 'Season 3 is already live'; end if;

  insert into card_odds (key, grp, label, sort, value, default_value)
  select l.key, l.value->>'grp', l.value->>'label', (l.value->>'sort')::int, (s->'odds'->>l.key)::numeric, (s->'odds'->>l.key)::numeric
    from jsonb_each(s->'labels') l
  on conflict (key) do nothing;

  update card_catalogue set active = true where not active and info->>'season' = '3';
  get diagnostics n = row_count;
  if now() < _xmasday_ends() then
    update card_settings set value = coalesce((select jsonb_agg(v) from jsonb_array_elements(value) v where v not in ('"xmasday"', '"xmasjumbo"')), '[]'::jsonb) where key = 'packs_hidden';
  end if;
  update card_settings set value = jsonb_set(value, '{live}', 'true'::jsonb) where key = 'season3';
  return jsonb_build_object('cards', n, 'packs_until', _xmasday_ends());
end $$;

revoke execute on function card_launch_season3() from anon;
