-- Season 2 Moments cards. Inactive until Season 2 launches, like the rest
-- of the drop. Pictures go in images/cards/moments/<player>--<key>.jpg.

insert into public.card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('moments:aidan-wood--pumberclart', 'moments', 'aidan-wood', 'Aidan Wood',
   '{"season": 2, "key": "pumberclart", "title": "Pumberclart", "sub": "Halloween Special"}'::jsonb, 25, false),
  ('moments:adam-butcher-v-james-beer--the-game', 'moments', 'adam-butcher-v-james-beer', 'Butcher vs Beer',
   '{"season": 2, "key": "the-game", "title": "The Game", "sub": "Wet Wednesday"}'::jsonb, 25, false),
  ('moments:henry-lupton--116-darter', 'moments', 'henry-lupton', 'Henry Lupton',
   '{"season": 2, "key": "116-darter", "title": "Lost a 116 Darter", "sub": "UDUK vs Hull"}'::jsonb, 25, false),
  ('moments:sheffield-a--national-champions', 'moments', 'sheffield-a', 'Sheffield A''s',
   '{"season": 2, "key": "national-champions", "title": "UDUK National Champions", "sub": "Nationals 2026"}'::jsonb, 25, false),
  ('moments:jack-newton--burger', 'moments', 'jack-newton', 'Jack Newton',
   '{"season": 2, "key": "burger", "title": "Eats a Burger", "sub": "Nationals 2023"}'::jsonb, 25, false)
on conflict (id) do nothing;
