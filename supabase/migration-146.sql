-- Signature cards get their own autograph and their own handwriting font.
-- info.sig is the autograph text and info.font one of the fonts in cards.js
-- (SIG_FONTS). A Signature card without them shows the player's name in a
-- font picked from their slug.

update public.card_catalogue c set info = c.info || v.info::jsonb
from (values
  ('signature:ben-ocallaghan', '{"sig": "Bocal", "font": "kristi"}'),
  ('signature:dan-wells', '{"sig": "Wells", "font": "delafield"}'),
  ('signature:ed-browne', '{"sig": "Ed Browne", "font": "herr"}'),
  ('signature:jack-newton', '{"sig": "Tsunami", "font": "yellowtail"}'),
  ('signature:james-henderson', '{"sig": "Hendo", "font": "dafoe"}'),
  ('signature:joel-keaney', '{"sig": "Keaney", "font": "doulaise"}'),
  ('signature:liam-english', '{"sig": "Linglish", "font": "aurore"}'),
  ('signature:luke-egan', '{"sig": "Luke Egan", "font": "dawning"}'),
  ('signature:max-halder', '{"sig": "The General", "font": "apple"}')
) v(id, info)
where c.id = v.id;
