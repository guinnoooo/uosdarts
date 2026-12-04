-- Stage Winner cards for everyone who won their game on stage at the last
-- three Dartsities (2024, 2025 and 2026), from data/history.
--
-- Players with more than one stage win get one card per win. Each card has a
-- key (dartsity-2024 and so on), so a picture saved as
-- static/images/cards/stage-winner/<slug>--dartsity-2025.jpg is used for
-- that card only. Without one, the card uses the player's plain
-- stage-winner/<slug> picture, then their main photo, then their initials.
--
-- Matt Watts's 2024 card already exists, so it keeps its id and only gains
-- its key.

update public.card_catalogue
   set info = info || '{"key": "dartsity-2024"}'::jsonb
 where id = 'stage-winner:matt-watts';

insert into public.card_catalogue (id, kind, player_slug, name, info) values
  ('stage-winner:jack-quinn--dartsity-2024', 'stage-winner', 'jack-quinn', 'Jack Quinn',
    '{"key": "dartsity-2024", "event": "Dartsity 2024", "score": "3–2", "opponent": "Oliver Pearce-Burgess", "result": "UoS won 7–0"}'),
  ('stage-winner:zack-sefton--dartsity-2024', 'stage-winner', 'zack-sefton', 'Zack Sefton',
    '{"key": "dartsity-2024", "event": "Dartsity 2024", "score": "3–2", "opponent": "Jack Clucas", "result": "UoS won 7–0"}'),
  ('stage-winner:tom-halliday--dartsity-2024', 'stage-winner', 'tom-halliday', 'Tom Halliday',
    '{"key": "dartsity-2024", "event": "Dartsity 2024", "score": "3–2", "opponent": "Oliver Wilson", "result": "UoS won 7–0"}'),
  ('stage-winner:luke-davies--dartsity-2024', 'stage-winner', 'luke-davies', 'Luke Davies',
    '{"key": "dartsity-2024", "event": "Dartsity 2024", "score": "3–1", "opponent": "James Buckby", "result": "UoS won 7–0"}'),
  ('stage-winner:tom-jepson--dartsity-2024', 'stage-winner', 'tom-jepson', 'Tom Jepson',
    '{"key": "dartsity-2024", "event": "Dartsity 2024", "score": "3–1", "opponent": "Morgan Shillito", "result": "UoS won 7–0"}'),
  ('stage-winner:lewis-forrest--dartsity-2024', 'stage-winner', 'lewis-forrest', 'Lewis Forrest',
    '{"key": "dartsity-2024", "event": "Dartsity 2024", "score": "3–1", "opponent": "Dom Tofts", "result": "UoS won 7–0"}'),
  ('stage-winner:ben-ocallaghan--dartsity-2025', 'stage-winner', 'ben-ocallaghan', 'Ben O''Callaghan',
    '{"key": "dartsity-2025", "event": "Dartsity 2025", "score": "3–0", "opponent": "Joe Ellett", "result": "UoS lost 2–5"}'),
  ('stage-winner:oli-graham--dartsity-2025', 'stage-winner', 'oli-graham', 'Oli Graham',
    '{"key": "dartsity-2025", "event": "Dartsity 2025", "score": "3–1", "opponent": "Dom Tofts", "result": "UoS lost 2–5"}'),
  ('stage-winner:mikey-guinness--dartsity-2026', 'stage-winner', 'mikey-guinness', 'Mikey Guinness',
    '{"key": "dartsity-2026", "event": "Dartsity 2026", "score": "3–0", "opponent": "Oliver Wilson", "result": "UoS won 4–3"}'),
  ('stage-winner:matt-duke--dartsity-2026', 'stage-winner', 'matt-duke', 'Matt Duke',
    '{"key": "dartsity-2026", "event": "Dartsity 2026", "score": "3–2", "opponent": "Harry Taylor", "result": "UoS won 4–3"}'),
  ('stage-winner:ben-ocallaghan--dartsity-2026', 'stage-winner', 'ben-ocallaghan', 'Ben O''Callaghan',
    '{"key": "dartsity-2026", "event": "Dartsity 2026", "score": "3–2", "opponent": "Hedley-Paul Keegan", "result": "UoS won 4–3"}'),
  ('stage-winner:lewis-forrest--dartsity-2026', 'stage-winner', 'lewis-forrest', 'Lewis Forrest',
    '{"key": "dartsity-2026", "event": "Dartsity 2026", "score": "3–1", "opponent": "Will Ellis", "result": "UoS won 4–3"}')
on conflict (id) do nothing;
