-- Squad Battles: 1/1s and the rarer numbered cards are worth more, a
-- Prestige II Adam Warner goes to 100, and everyone has a team without
-- setting one: their best six, until they set their own. A place they leave
-- empty (or whose card they've since sold) is filled with their best spare
-- player when the team is played.

update squad_bonus b set lvl = v.lvl from (values
  ('legend', '{10,15,19}'::numeric[]), ('drinker', '{6,6,6}'), ('alt-art', '{6,6,6}'), ('committee', '{7,7,7}'), ('totw', '{7,7,7}'),
  ('moments', '{8,8,8}'), ('captain', '{8,8,8}'), ('gem-ruby', '{9,9,9}'), ('refractor-colour', '{10,10,10}'), ('gem-sapphire', '{11,11,11}'),
  ('signature', '{12,12,12}'), ('gem-emerald', '{15,15,15}'), ('superfractor', '{22,22,22}'), ('gem-diamond', '{22,22,22}'), ('one-of-one', '{22,22,22}')) v(grp, lvl)
 where b.grp = v.grp;

create or replace function _squad_show(p_raw numeric) returns int
language sql immutable as $$ select greatest(1, least(100, round(50 + (p_raw - 55) * 50 / 59)))::int $$;

-- Who plays in each place: the card set there, or for an empty one the best
-- player who isn't already in. set says which were chosen.
create or replace function _squad_places(p_user uuid) returns table (i int, pull bigint, card text, prestige int, serial int, raw numeric, chosen boolean)
language sql stable security definer set search_path to 'public' as $$
  with owned as materialized (select * from _squad_owned(p_user)),
  places as (select g.i, o.pull, o.card, o.prestige, o.serial, o.raw, o.people
               from generate_series(1, 6) g(i) left join squad_teams t on t.user_id = p_user left join owned o on o.pull = t.slots[g.i]),
  spare as (select x.*, row_number() over (order by x.raw desc, x.pull) as n from (
              select distinct on (o.people) o.* from owned o
               where not exists (select 1 from places p where p.people && o.people) order by o.people, o.raw desc, o.pull) x),
  gaps as (select p.i, row_number() over (order by p.i) as n from places p where p.pull is null)
  select p.i, p.pull, p.card, p.prestige, p.serial, p.raw, true from places p where p.pull is not null
  union all select g.i, s.pull, s.card, s.prestige, s.serial, s.raw, false from gaps g join spare s on s.n = g.n;
$$;

-- The team someone plays with, or null if they don't have six players. Until
-- they've set one they also get their best venue; after that it's what they
-- chose, or none.
create or replace function _squad_any(p_user uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when count(*) = 6 then jsonb_build_object(
      'cards', jsonb_agg(jsonb_build_object('card', s.card, 'prestige', s.prestige, 'serial', s.serial, 'raw', s.raw) order by s.i),
      'venue', (select jsonb_build_object('card', p.card_id, 'prestige', p.prestige) from card_pulls p join squad_venues v on v.card_id = p.card_id
                 where p.user_id = p_user and p.id = case when exists (select 1 from squad_teams where user_id = p_user)
                   then (select venue from squad_teams where user_id = p_user) else _squad_best_venue(p_user) end)) end
    from _squad_places(p_user) s;
$$;

create or replace function squad_state() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare own boolean; team jsonb; v bigint;
begin
  perform _squad_check();
  own := exists (select 1 from squad_teams where user_id = auth.uid());
  team := _squad_any(auth.uid());
  v := case when own then (select venue from squad_teams where user_id = auth.uid()) else _squad_best_venue(auth.uid()) end;
  return jsonb_build_object('live', _squad_live(), 'super', is_super(), 'own', own,
    'slots', (select jsonb_agg(case when s.pull is not null then _squad_card(s.card, s.prestige, s.serial) || jsonb_build_object('pull', s.pull, 'ovr', _squad_show(s.raw), 'auto', own and not s.chosen) end order by g.i)
                from generate_series(1, 6) g(i) left join _squad_places(auth.uid()) s on s.i = g.i),
    'venue', (select _squad_card(p.card_id, p.prestige, null) || jsonb_build_object('pull', p.id) from card_pulls p join squad_venues q on q.card_id = p.card_id where p.id = v and p.user_id = auth.uid()),
    'rating', case when team is not null then _squad_rating(team) end,
    'venues', (select jsonb_object_agg(card_id, jsonb_build_object('title', title, 'blurb', blurb)) from squad_venues));
end $$;

-- Ratings are shown here and on your own team, for picking it. They don't go
-- with anyone else's team (_squad_view).
create or replace function squad_cards() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform _squad_check();
  return jsonb_build_object(
    'cards', (select coalesce(jsonb_agg(_squad_card(o.card, o.prestige, o.serial) || jsonb_build_object('pull', o.pull, 'ovr', _squad_show(o.raw)) order by o.raw desc, o.card), '[]')
                from (select distinct on (card, prestige) * from _squad_owned(auth.uid()) order by card, prestige, serial nulls last, pull) o),
    'venues', (select coalesce(jsonb_agg(_squad_card(v.card_id, v.prestige, null) || jsonb_build_object('pull', v.id) order by v.card_id), '[]')
                 from (select distinct on (p.card_id) p.* from card_pulls p join squad_venues q on q.card_id = p.card_id where p.user_id = auth.uid() order by p.card_id, p.prestige desc, p.id) v));
end $$;

-- Back to the default: their best six, which changes as they get better cards.
create or replace function squad_auto() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
begin
  perform _squad_check();
  delete from squad_teams where user_id = auth.uid();
  return squad_state();
end $$;

create or replace function super_squad_people() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'name', x.name, 'rating', _squad_rating(x.team), 'set', x.own, 'venue', x.team->'venue'->>'card') order by _squad_rating(x.team) desc, x.name), '[]')
    from (select a.user_id, coalesce(nullif(a.display_name, ''), split_part(a.email, '@', 1)) as name, _squad_any(a.user_id) as team, exists (select 1 from squad_teams t where t.user_id = a.user_id) as own
            from accounts a where not a.banned) x where x.team is not null);
end $$;

drop function if exists _squad_saved(uuid);
drop function if exists _squad_best(uuid);
revoke all on function _squad_places(uuid) from public, anon, authenticated;
