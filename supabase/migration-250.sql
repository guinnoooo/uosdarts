-- Daily login: day 28 gives 1,500 tokens instead of a Gold pack.
create or replace function public._daily_login_reward(n integer)
 returns integer language sql immutable
as $function$
  select case when n % 7 = 0 then (array[500, 750, 1000, 1500])[n / 7]
              else (array[25, 50, 75, 100, 150, 200])[((n - 1) % 7) + 1] * (case when n > 14 then 2 else 1 end) end
$function$;
create or replace function public._daily_login_pack(n integer)
 returns text language sql immutable
as $function$ select null::text $function$;
