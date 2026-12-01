-- Fixing who threw first. Before anything's been scored in the current leg,
-- the scorer can swap who throws first in it. Later legs follow on from it as
-- normal. If scores have gone in already, undo them first.

create or replace function public.swap_leg_starter(p_match uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m matches;
  l legs;
begin
  select * into m from matches where id = p_match for update;
  if not found then raise exception 'Match not found'; end if;
  if m.scorer_id is distinct from auth.uid() and not is_admin() then
    raise exception 'You are not the scorer for this match';
  end if;
  if m.status != 'live' then raise exception 'The match isn''t being played'; end if;
  select * into l from legs where match_id = p_match and winner is null order by leg_no desc limit 1 for update;
  if not found then raise exception 'There''s no leg in play'; end if;
  if exists (select 1 from visits where leg_id = l.id) then
    raise exception 'Scores are already in for this leg. Undo them first, then swap';
  end if;
  update legs set starter = 3 - starter where id = l.id;
  perform refresh_match_state(p_match);
end $$;
grant execute on function public.swap_leg_starter(uuid) to authenticated;
