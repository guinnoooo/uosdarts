-- Draft: rarity bonuses between those of 277 and 280 (the biggest is 15), with
-- the captain cut-offs, opponents and team rating moved up a point to match.

create or replace function _draft_bonus(p_grp text) returns int
language sql immutable as $$
  select coalesce((jsonb_build_object(
    'base', 0, 'xmas', 1, 'foil', 2, 'holo', 3, 'refractor', 5, 'drinker', 5, 'full-art', 5, 'alt-art', 5, 'stage-winner', 5,
    'committee', 6, 'totw', 6, 'moments', 7, 'gem-ruby', 7, 'captain', 7, 'refractor-colour', 8, 'gem-sapphire', 8,
    'signature', 9, 'legend', 9, 'gem-emerald', 11, 'superfractor', 15, 'gem-diamond', 15, 'one-of-one', 15)->>p_grp)::int, 0);
$$;
select _draft_refresh();

create or replace function _draft_team(p_ids text[]) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, least(100, round((avg(ovr) - 46.5) * 2.1)))::int from draft_cards where id = any (p_ids);
$$;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('_draft_five(boolean,text[])'::regprocedure);
  n := replace(f, 'then 89 else 82', 'then 90 else 83');
  if n = f then raise exception '_draft_five not patched'; end if;
  execute n;
  f := pg_get_functiondef('_draft_game(text[],integer)'::regprocedure);
  n := replace(f, 'array[77, 81, 85, 88]', 'array[78, 82, 86, 89]');
  if n = f then raise exception '_draft_game not patched'; end if;
  execute n;
end $$;
