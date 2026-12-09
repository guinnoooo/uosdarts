-- Higher or Lower pays a little less: 20, 40, 75, 125 and 200 in total after
-- each correct guess (was 25, 50, 100, 150, 250).
create or replace function public._daily_hl_paid(score integer)
 returns integer language sql immutable
as $$ select (array[0, 20, 40, 75, 125, 200])[least(greatest(score, 0), 5) + 1] $$;
