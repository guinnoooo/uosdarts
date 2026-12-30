-- Draft: how good the player is counts for more, and how rare the card is for
-- less (the biggest bonus is 11, down from 18). Captain cut-offs and opponents
-- come down to match, and the team rating is rescaled: a typical team from
-- someone who knows the players is about 80, and about 1 in 20 is 90 or more.

create or replace function _draft_bonus(p_grp text) returns int
language sql immutable as $$
  select coalesce((jsonb_build_object(
    'base', 0, 'xmas', 1, 'foil', 1, 'holo', 2, 'refractor', 4, 'drinker', 4, 'full-art', 4, 'alt-art', 4, 'stage-winner', 4,
    'committee', 4, 'totw', 4, 'moments', 5, 'gem-ruby', 5, 'captain', 5, 'refractor-colour', 6, 'gem-sapphire', 6,
    'signature', 7, 'legend', 7, 'gem-emerald', 8, 'superfractor', 11, 'gem-diamond', 11, 'one-of-one', 11)->>p_grp)::int, 0);
$$;
select _draft_refresh();

create or replace function _draft_team(p_ids text[]) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, least(100, round((avg(ovr) - 45.5) * 2.1)))::int from draft_cards where id = any (p_ids);
$$;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('_draft_five(boolean,text[])'::regprocedure);
  n := replace(f, 'then 91 else 84', 'then 89 else 82');
  if n = f then raise exception '_draft_five not patched'; end if;
  execute n;
  f := pg_get_functiondef('_draft_game(text[],integer)'::regprocedure);
  n := replace(f, 'array[79, 83, 87, 90]', 'array[77, 81, 85, 88]');
  if n = f then raise exception '_draft_game not patched'; end if;
  execute n;
end $$;
