-- Jack McKnight gets his Base, Foil and Holo cards (live, like everyone
-- else's) and his nickname on his profile. Oliver Pratt joins the Big
-- Drinkers, switched off and Season 3 like the rest of that set.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('base:jack-mcknight', 'base', 'jack-mcknight', 'Jack McKnight', '{}'::jsonb, null, true),
  ('foil:jack-mcknight', 'foil', 'jack-mcknight', 'Jack McKnight', '{}'::jsonb, null, true),
  ('holo:jack-mcknight', 'holo', 'jack-mcknight', 'Jack McKnight', '{}'::jsonb, null, true),
  ('drinker:oliver-pratt', 'drinker', 'oliver-pratt', 'Oliver Pratt', '{"season": 3}'::jsonb, null, false);

update players set nickname = 'McTight' where slug = 'jack-mcknight' and nickname is null;
