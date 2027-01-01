-- Luke Davies is better than his record here says: rated 86 by hand (was
-- 78.7) for Draft, Squad Battles and the Throwing Lab.
update draft_players set manual = 86 where slug = 'luke-davies';
update draft_cards set ovr = least(99, 86 + _draft_bonus(grp)) where people = array['luke-davies'];
