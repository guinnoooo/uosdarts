-- Moments cards get a small line under the title, like the Ham Cup card.
-- Plus Signature cards for Liam English and Joel Keaney, and a 1 of 1 for
-- Danny Hartland. Super admins get a copy of the new cards automatically
-- (migration-142).

update public.card_catalogue c set info = c.info || v.info::jsonb
from (values
  ('moments:james-streatfield--prem-champion', '{"title": "Prem Champions", "sub": "Premier League 25/26"}'),
  ('moments:matt-watts--beats-brom', '{"title": "Wins Dartsity", "sub": "Beats Brom 3–1"}'),
  ('moments:mikey-guinness--92ave', '{"title": "92 Average", "sub": "Franchise League 25/26"}'),
  ('moments:tommy-watson--franny-14', '{"title": "14 Darter", "sub": "Franchise League 25/26"}'),
  ('moments:tom-jepson--stage-180', '{"title": "Deciding Leg 180", "sub": "Dartsity 2023"}')
) v(id, info)
where c.id = v.id;

insert into public.card_catalogue (id, kind, player_slug, name, print_run)
select 'signature:' || slug, 'signature', slug, name, 10 from public.players
 where slug in ('liam-english', 'joel-keaney') and not is_team
on conflict (id) do nothing;

insert into public.card_catalogue (id, kind, player_slug, name, print_run)
select 'one-of-one:' || slug, 'one-of-one', slug, name, 1 from public.players
 where slug = 'danny-hartland' and not is_team
on conflict (id) do nothing;
