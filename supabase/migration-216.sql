-- Bets won drops the 500 tier, so every badge set has five tiers (PC wins
-- has four). 1,000 bets becomes the purple top tier.
delete from public.badge_defs where key = 'bet-500';
update public.badge_defs set tier = 5, sort = 404 where key = 'bet-1000';
update public.account_profiles set pinned_badges = array_remove(pinned_badges, 'bet-500') where 'bet-500' = any (pinned_badges);
