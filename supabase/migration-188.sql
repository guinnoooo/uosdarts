-- Season 2 launch tidies the drop rates page as well as switching the odds:
--   * the Season 2 numbers become the defaults too, so "Back to the
--     defaults" doesn't put the Season 1 weights back;
--   * special cards and quick sell prices are listed from most to least
--     common, with the new kinds in their places rather than at the bottom;
--   * the 1 of 1 share is labelled for the specials that now draw from it.

create or replace function public.card_launch_season2()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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
  update card_odds o
     set value = (s->'odds'->>o.key)::numeric,
         default_value = (s->'odds'->>o.key)::numeric
   where s->'odds' ? o.key;

  update card_odds o set sort = x.sort
    from (values
      ('chase_stage-winner', 1), ('chase_alt-art', 2), ('chase_full-art', 3), ('chase_committee', 4),
      ('chase_moments', 5), ('chase_location', 6), ('chase_signature', 7), ('chase_captain', 8),
      ('chase_rivalry', 9), ('chase_legend', 10), ('chase_one-of-one', 11),
      ('qs_base', 1), ('qs_foil', 2), ('qs_holo', 3), ('qs_stage-winner', 4), ('qs_alt-art', 5),
      ('qs_full-art', 6), ('qs_committee', 7), ('qs_moments', 8), ('qs_location', 9), ('qs_signature', 10),
      ('qs_captain', 11), ('qs_rivalry', 12), ('qs_legend', 13), ('qs_one-of-one', 14), ('qs_tribute', 15),
      ('qs_special', 16)
    ) as x(key, sort)
   where o.key = x.key;
  update card_odds set label = '1 of 1, Tribute and Special' where key = 'chase_one-of-one';

  update card_catalogue set active = true where not active and info->>'season' = '2';
  get diagnostics n = row_count;
  update card_settings set value = jsonb_set(value, '{live}', 'true'::jsonb) where key = 'season2';
  return jsonb_build_object('cards', n);
end $function$;
