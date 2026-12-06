-- Six more Moments cards, numbered to 25 like the others. Each has a key, so
-- a picture saved as static/images/cards/moments/<slug>--<key>.jpg is used
-- for that card; until then they show the player's main photo or initials.

insert into public.card_catalogue (id, kind, player_slug, name, info, print_run) values
  ('moments:james-streatfield--prem-champion', 'moments', 'james-streatfield', 'James Streatfield',
    '{"key": "prem-champion", "title": "Prem Champion"}', 25),
  ('moments:harvey-richards--uduk-derby', 'moments', 'harvey-richards', 'Harvey Richards',
    '{"key": "uduk-derby", "title": "Undefeated", "sub": "UDUK vs Derby"}', 25),
  ('moments:ruben-parker--the-villain', 'moments', 'ruben-parker', 'Ruben Parker',
    '{"key": "the-villain", "title": "The Villain", "sub": "Qualifiers 2026"}', 25),
  ('moments:tom-jepson--stage-180', 'moments', 'tom-jepson', 'Tom Jepson',
    '{"key": "stage-180", "title": "180 on Stage", "sub": "Dartsity 2023"}', 25),
  ('moments:matt-watts--beats-brom', 'moments', 'matt-watts', 'Matt Watts',
    '{"key": "beats-brom", "title": "Beats Brom", "sub": "Dartsity 2024"}', 25),
  ('moments:tommy-watson--franny-14', 'moments', 'tommy-watson', 'Tommy Watson',
    '{"key": "franny-14", "title": "Hits a 14", "sub": "Franny"}', 25)
on conflict (id) do nothing;
