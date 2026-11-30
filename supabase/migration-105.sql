-- People can score matches they've bet on. Drops the trigger that stopped
-- someone with a bet on a match claiming it to score. Betting on a match
-- you're already scoring is still refused by the bet-placing functions.

drop trigger if exists matches_no_scoring_own_bets on public.matches;
drop function if exists public.no_scoring_own_bets();
