-- Wheel order: slices are now drawn the same size, so the good ones are
-- spread round the wheel. The holo slices (Gold pack, 500) and the gold ones
-- (100, Premium) each sit across the wheel from each other. Chances are
-- unchanged. Higher or Lower now pays 25, 50, 100, 150 and 250 in total
-- after each correct guess.

update card_odds set sort = case key
    when 'wheel_gold' then 1 when 'wheel_50_a' then 2 when 'wheel_100' then 3 when 'wheel_std_a' then 4
    when 'wheel_75' then 5 when 'wheel_500' then 6 when 'wheel_50_b' then 7 when 'wheel_premium' then 8 when 'wheel_std_b' then 9 end
 where grp = 'wheel';

create or replace function public._daily_hl_paid(score integer)
 returns integer language sql immutable
as $$ select (array[0, 25, 50, 100, 150, 250])[least(greatest(score, 0), 5) + 1] $$;
