-- Lewis Forrest and Matt Watts get their Base, Foil and Holo cards, live in
-- every pack, and in Draft at the same time. (Legends don't get them from
-- _card_sync_roster.)
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select k || ':' || p.slug, k, p.slug, p.name, '{}'::jsonb, null, true
  from draft_players p cross join unnest(array['base', 'foil', 'holo']) k where p.slug in ('lewis-forrest', 'matt-watts')
on conflict (id) do update set active = true;

insert into draft_cards (id, people, grp, ovr)
select c.id, array[c.player_slug], c.kind, least(99, coalesce(p.manual, p.ovr) + _draft_bonus(c.kind))
  from card_catalogue c join draft_players p on p.slug = c.player_slug
 where c.player_slug in ('lewis-forrest', 'matt-watts') and c.kind in ('base', 'foil', 'holo')
   and not exists (select 1 from draft_cards d where d.id = c.id);
