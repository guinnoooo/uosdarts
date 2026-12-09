-- Season 2 cards, staged but not live.
--
-- New card types: Rivalry (landscape, two players, /20), A Team Captain
-- (/10), Committee (/25 each), Full Art and Alternate Art (numbered with no
-- limit). Season 2 Signatures (/10) and 1 of 1s use the existing types.
--
-- Every Season 2 card goes into the catalogue switched off (active = false),
-- so packs, collections and the market don't see them. The Season 2 odds are
-- kept in card_settings.season2, not in card_odds, so the live drop rates and
-- the drop rates page are unchanged. card_launch_season2(), super admins
-- only, switches it all on in one go:
--   - every Season 2 card becomes active;
--   - the Season 2 odds and quick sell prices are written into card_odds;
--   - Season 1 cards stay in the same pool, so as their numbered cards run out
--     they simply stop coming up.
--
-- card_open_pack learns the new types (they only come up once active) and
-- gives Full Art and Alternate Art a running number: 1, 2, 3 and so on.

alter table card_catalogue drop constraint if exists card_catalogue_kind_check;
alter table card_catalogue add constraint card_catalogue_kind_check check (kind = any (array[
  'base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location',
  'rivalry', 'captain', 'committee', 'full-art', 'alt-art']));

insert into card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('rivalry:sam-tookey-v-aidan-garratt', 'rivalry', 'sam-tookey-v-aidan-garratt', 'Sam Tookey vs Aidan Garratt', '{"season": 2, "a": {"name": "Sam Tookey", "slug": "sam-tookey"}, "b": {"name": "Aidan Garratt", "slug": "aidan-garratt"}}'::jsonb, 20, false),
  ('rivalry:matt-duke-v-james-streatfield', 'rivalry', 'matt-duke-v-james-streatfield', 'Matt Duke vs James Streatfield', '{"season": 2, "a": {"name": "Matt Duke", "slug": "matt-duke"}, "b": {"name": "James Streatfield", "slug": "james-streatfield"}}'::jsonb, 20, false),
  ('rivalry:aidan-wood-v-jack-warby', 'rivalry', 'aidan-wood-v-jack-warby', 'Aidan Wood vs Jack Warby', '{"season": 2, "a": {"name": "Aidan Wood", "slug": "aidan-wood"}, "b": {"name": "Jack Warby", "slug": "jack-warby"}}'::jsonb, 20, false),
  ('rivalry:james-henderson-v-mikey-guinness', 'rivalry', 'james-henderson-v-mikey-guinness', 'James Henderson vs Mikey Guinness', '{"season": 2, "a": {"name": "James Henderson", "slug": "james-henderson"}, "b": {"name": "Mikey Guinness", "slug": "mikey-guinness"}}'::jsonb, 20, false),
  ('captain:tom-jepson--2023-24', 'captain', 'tom-jepson', 'Tom Jepson', '{"season": 2, "key": "2023-24", "label": "A Team Captain", "team": "A Team", "years": "2023/24"}'::jsonb, 10, false),
  ('captain:tom-halliday--2024-25', 'captain', 'tom-halliday', 'Tom Halliday', '{"season": 2, "key": "2024-25", "label": "A Team Captain", "team": "A Team", "years": "2024/25"}'::jsonb, 10, false),
  ('captain:lewis-forrest--2025-26', 'captain', 'lewis-forrest', 'Lewis Forrest', '{"season": 2, "key": "2025-26", "label": "A Team Captain", "team": "A Team", "years": "2025/26"}'::jsonb, 10, false),
  ('captain:ben-ocallaghan--2026-27', 'captain', 'ben-ocallaghan', 'Ben O''Callaghan', '{"season": 2, "key": "2026-27", "label": "A Team Captain", "team": "A Team", "years": "2026/27"}'::jsonb, 10, false),
  ('committee:aidan-wood--2025-26', 'committee', 'aidan-wood', 'Aidan Wood', '{"season": 2, "key": "2025-26", "role": "President", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:matt-duke--2025-26', 'committee', 'matt-duke', 'Matt Duke', '{"season": 2, "key": "2025-26", "role": "Vice President", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:lewis-forrest--2025-26', 'committee', 'lewis-forrest', 'Lewis Forrest', '{"season": 2, "key": "2025-26", "role": "Captain", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:ben-ocallaghan--2025-26', 'committee', 'ben-ocallaghan', 'Ben O''Callaghan', '{"season": 2, "key": "2025-26", "role": "Treasurer", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:jack-warby--2025-26', 'committee', 'jack-warby', 'Jack Warby', '{"season": 2, "key": "2025-26", "role": "Secretary", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:barney-chaudhry--2025-26', 'committee', 'barney-chaudhry', 'Barney Chaudhry', '{"season": 2, "key": "2025-26", "role": "Social Secretary", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:jake-oneill--2025-26', 'committee', 'jake-oneill', 'Jake O''Neill', '{"season": 2, "key": "2025-26", "role": "Social Secretary", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:ruben-parker--2025-26', 'committee', 'ruben-parker', 'Ruben Parker', '{"season": 2, "key": "2025-26", "role": "Social Media Secretary", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:tom-graham--2025-26', 'committee', 'tom-graham', 'Tom Graham', '{"season": 2, "key": "2025-26", "role": "Inclusions Officer", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:cian-hughes--2025-26', 'committee', 'cian-hughes', 'Cian Hughes', '{"season": 2, "key": "2025-26", "role": "Dartselona Captain", "year": "2025/26"}'::jsonb, 25, false),
  ('committee:ruben-parker--2026-27', 'committee', 'ruben-parker', 'Ruben Parker', '{"season": 2, "key": "2026-27", "role": "President", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:aidan-wood--2026-27', 'committee', 'aidan-wood', 'Aidan Wood', '{"season": 2, "key": "2026-27", "role": "Vice President", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:ben-ocallaghan--2026-27', 'committee', 'ben-ocallaghan', 'Ben O''Callaghan', '{"season": 2, "key": "2026-27", "role": "Captain", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:dan-wells--2026-27', 'committee', 'dan-wells', 'Dan Wells', '{"season": 2, "key": "2026-27", "role": "Treasurer", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:cian-hughes--2026-27', 'committee', 'cian-hughes', 'Cian Hughes', '{"season": 2, "key": "2026-27", "role": "Secretary", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:aidan-garratt--2026-27', 'committee', 'aidan-garratt', 'Aidan Garratt', '{"season": 2, "key": "2026-27", "role": "Social Secretary", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:sam-tookey--2026-27', 'committee', 'sam-tookey', 'Sam Tookey', '{"season": 2, "key": "2026-27", "role": "Social Secretary", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:james-henderson--2026-27', 'committee', 'james-henderson', 'James Henderson', '{"season": 2, "key": "2026-27", "role": "Social Media Secretary", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:dan-campbell--2026-27', 'committee', 'dan-campbell', 'Dan Campbell', '{"season": 2, "key": "2026-27", "role": "Inclusions Officer", "year": "2026/27"}'::jsonb, 25, false),
  ('committee:tom-sibley--2026-27', 'committee', 'tom-sibley', 'Tom Sibley', '{"season": 2, "key": "2026-27", "role": "Dartselona Captain", "year": "2026/27"}'::jsonb, 25, false),
  ('full-art:matt-watts', 'full-art', 'matt-watts', 'Matt Watts', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('full-art:dan-campbell', 'full-art', 'dan-campbell', 'Dan Campbell', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('full-art:luke-davies', 'full-art', 'luke-davies', 'Luke Davies', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('full-art:joel-keaney', 'full-art', 'joel-keaney', 'Joel Keaney', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('full-art:oli-graham', 'full-art', 'oli-graham', 'Oli Graham', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('alt-art:oli-makin', 'alt-art', 'oli-makin', 'Oli Makin', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('alt-art:dan-wells', 'alt-art', 'dan-wells', 'Dan Wells', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('alt-art:luke-egan', 'alt-art', 'luke-egan', 'Luke Egan', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('alt-art:matt-duke', 'alt-art', 'matt-duke', 'Matt Duke', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('alt-art:max-halder', 'alt-art', 'max-halder', 'Max Halder', '{"season": 2, "numbered": true}'::jsonb, null, false),
  ('alt-art:james-beer', 'alt-art', 'james-beer', 'James Beer', '{"season": 2, "numbered": true, "pos": "50% 0%"}'::jsonb, null, false),
  ('signature:tom-halliday--s2', 'signature', 'tom-halliday', 'Tom Halliday', '{"season": 2}'::jsonb, 10, false),
  ('signature:danny-hartland--s2', 'signature', 'danny-hartland', 'Danny Hartland', '{"season": 2}'::jsonb, 10, false),
  ('signature:aidan-wood--s2', 'signature', 'aidan-wood', 'Aidan Wood', '{"season": 2}'::jsonb, 10, false),
  ('signature:jack-warby--s2', 'signature', 'jack-warby', 'Jack Warby', '{"season": 2}'::jsonb, 10, false),
  ('signature:adam-khalil--s2', 'signature', 'adam-khalil', 'Adam Khalil', '{"season": 2}'::jsonb, 10, false),
  ('signature:tom-graham--s2', 'signature', 'tom-graham', 'Tom Graham', '{"season": 2}'::jsonb, 10, false),
  ('one-of-one:tom-sibley--s2', 'one-of-one', 'tom-sibley', 'Tom Sibley', '{"season": 2}'::jsonb, 1, false),
  ('one-of-one:iwan-james--s2', 'one-of-one', 'iwan-james', 'Iwan James', '{"season": 2}'::jsonb, 1, false),
  ('one-of-one:cian-hughes--s2', 'one-of-one', 'cian-hughes', 'Cian Hughes', '{"season": 2}'::jsonb, 1, false),
  ('one-of-one:sam-wilkins--s2', 'one-of-one', 'sam-wilkins', 'Sam Wilkins', '{"season": 2}'::jsonb, 1, false),
  ('one-of-one:sam-oddy--s2', 'one-of-one', 'sam-oddy', 'Sam Oddy', '{"season": 2}'::jsonb, 1, false),
  ('one-of-one:will-brice--s2', 'one-of-one', 'will-brice', 'Will Brice', '{"season": 2}'::jsonb, 1, false),
  ('one-of-one:oli-graham--s2', 'one-of-one', 'oli-graham', 'Oli Graham', '{"season": 2}'::jsonb, 1, false)
on conflict (id) do nothing;

insert into card_settings (key, value) values ('season2', jsonb_build_object(
  'live', false,
  'odds', '{"std_base": 79.5, "std_chase": 1.5, "hi_holo": 80, "hi_chase": 20, "chase_stage-winner": 30, "chase_alt-art": 28, "chase_full-art": 26, "chase_committee": 24, "chase_moments": 22, "chase_location": 18, "chase_signature": 16, "chase_captain": 16, "chase_rivalry": 16, "chase_legend": 8, "chase_one-of-one": 2, "qs_alt-art": 150, "qs_full-art": 200, "qs_committee": 250, "qs_rivalry": 500, "qs_captain": 500}'::jsonb,
  'labels', '{"chase_alt-art": {"grp": "chase", "label": "Alternate Art", "sort": 12}, "chase_full-art": {"grp": "chase", "label": "Full Art", "sort": 13}, "chase_committee": {"grp": "chase", "label": "Committee", "sort": 14}, "chase_captain": {"grp": "chase", "label": "A Team Captain", "sort": 15}, "chase_rivalry": {"grp": "chase", "label": "Rivalry", "sort": 16}, "qs_alt-art": {"grp": "quicksell", "label": "Alternate Art", "sort": 11}, "qs_full-art": {"grp": "quicksell", "label": "Full Art", "sort": 12}, "qs_committee": {"grp": "quicksell", "label": "Committee", "sort": 13}, "qs_rivalry": {"grp": "quicksell", "label": "Rivalry", "sort": 14}, "qs_captain": {"grp": "quicksell", "label": "A Team Captain", "sort": 15}}'::jsonb))
on conflict (key) do nothing;

-- Packs: the new types, and a running number for Full Art and Alternate Art.
do $$
declare
  d text := pg_get_functiondef('card_open_pack(text, bigint, boolean)'::regprocedure);
  a text := $a$cc.kind in ('legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location')$a$;
  b text := $b$    v_used := v_used || c.player_slug;$b$;
begin
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'card_open_pack has changed: patch not applied'; end if;
  d := replace(d, a, $x$cc.kind in ('legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art')$x$);
  d := replace(d, b, $x$    if c.print_run is null and coalesce((c.info->>'numbered')::boolean, false) then
      perform pg_advisory_xact_lock(hashtext('card:' || c.id));
      select coalesce(max(cp.serial), 0) + 1 into v_serial from card_pulls cp where cp.card_id = c.id;
    end if;

$x$ || b);
  execute d;
end $$;

-- One button for launch day. Super admins only.
create or replace function card_launch_season2()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s jsonb;
  n int;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select value into s from card_settings where key = 'season2' for update;
  if s is null then raise exception 'Season 2 isn''t set up'; end if;
  if coalesce((s->>'live')::boolean, false) then raise exception 'Season 2 is already live'; end if;

  insert into card_odds (key, grp, label, sort, value, default_value)
  select l.key, l.value->>'grp', l.value->>'label', (l.value->>'sort')::int, (s->'odds'->>l.key)::numeric, (s->'odds'->>l.key)::numeric
    from jsonb_each(s->'labels') l
  on conflict (key) do nothing;
  update card_odds o set value = (s->'odds'->>o.key)::numeric where s->'odds' ? o.key;

  update card_catalogue set active = true where not active and info->>'season' = '2';
  get diagnostics n = row_count;
  update card_settings set value = jsonb_set(value, '{live}', 'true'::jsonb) where key = 'season2';
  return jsonb_build_object('cards', n);
end $$;

revoke all on function card_launch_season2() from public, anon;
grant execute on function card_launch_season2() to authenticated;

-- The drop rates page (super admins) shows whether Season 2 is waiting, with
-- the button that launches it.
do $$
declare d text := pg_get_functiondef('card_get_odds()'::regprocedure);
begin
  if position($a$    'counts', ($a$ in d) = 0 then raise exception 'card_get_odds has changed: patch not applied'; end if;
  d := replace(d, $a$    'counts', ($a$, $b$    'season2', (select jsonb_build_object('live', coalesce((value->>'live')::boolean, false), 'cards', (select count(*) from card_catalogue where info->>'season' = '2')) from card_settings where key = 'season2'),
    'counts', ($b$);
  execute d;
end $$;
