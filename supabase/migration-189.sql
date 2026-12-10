-- Five new Season 2 location cards. Inactive until Season 2 launches, like
-- the rest of the drop. Pictures go in images/cards/location/<slug>.jpg.

insert into public.card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('location:springvale-tavern', 'location', 'springvale-tavern', 'Springvale Tavern',
   '{"season": 2, "street": "1 Commonside, Crookesmoor", "town": "Sheffield", "postcode": "S10 1GA"}'::jsonb, null, false),
  ('location:the-fortress', 'location', 'the-fortress', 'The Fortress',
   '{"season": 2, "street": "Woodhouse St, Woodhouse", "town": "Leeds", "postcode": "LS6 2PW"}'::jsonb, null, false),
  ('location:bradgate-wmc', 'location', 'bradgate-wmc', 'Bradgate WMC',
   '{"season": 2, "street": "27 Bradgate Ln, Bradgate", "town": "Rotherham", "postcode": "S61 1QJ"}'::jsonb, null, false),
  ('location:university-arms', 'location', 'university-arms', 'University Arms',
   '{"season": 2, "street": "197 Brook Hill, Broomhall", "town": "Sheffield", "postcode": "S3 7HG"}'::jsonb, null, false),
  ('location:cosy-joes', 'location', 'cosy-joes', 'Cosy Joes',
   '{"season": 2, "street": "173-179 West St, City Centre", "town": "Sheffield", "postcode": "S1 4EW"}'::jsonb, null, false)
on conflict (id) do nothing;
