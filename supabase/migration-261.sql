-- Matt Duke joins the Precious Metal Gems (Season 3, switched on at launch
-- with the rest of the set).
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('gem:matt-duke--ruby', 'gem', 'matt-duke', 'Matt Duke', '{"tier": "ruby", "season": 3}'::jsonb, 100, false),
  ('gem:matt-duke--sapphire', 'gem', 'matt-duke', 'Matt Duke', '{"tier": "sapphire", "season": 3}'::jsonb, 50, false),
  ('gem:matt-duke--emerald', 'gem', 'matt-duke', 'Matt Duke', '{"tier": "emerald", "season": 3}'::jsonb, 10, false),
  ('gem:matt-duke--diamond', 'gem', 'matt-duke', 'Matt Duke', '{"tier": "diamond", "season": 3}'::jsonb, 1, false);
