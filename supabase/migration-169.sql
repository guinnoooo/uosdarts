-- Login bonus, round three. Days 1 to 6 of weeks 1 and 2 pay 25, 50, 75,
-- 100, 150, 200; weeks 3 and 4 pay double. The last day of each week pays
-- 500, 750 and 1,000 tokens, and day 28 a free Gold pack.

create or replace function public._daily_login_reward(n integer)
 returns integer language sql immutable
as $$
  select case when n % 7 = 0 then (array[500, 750, 1000, 0])[n / 7]
              else (array[25, 50, 75, 100, 150, 200])[((n - 1) % 7) + 1] * (case when n > 14 then 2 else 1 end) end
$$;

-- The pack a day pays, if any.
create or replace function public._daily_login_pack(n integer)
 returns text language sql immutable
as $$ select case when n = 28 then 'mythical' end $$;

do $$
declare d text;
begin
  -- The page gets each day as {tokens, pack}.
  d := pg_get_functiondef('public.card_daily()'::regprocedure);
  if position($q$(select jsonb_agg(_daily_login_reward(n) order by n) from generate_series(1, 28) n)$q$ in d) = 0 then raise exception 'card_daily has changed'; end if;
  execute replace(d, $q$(select jsonb_agg(_daily_login_reward(n) order by n) from generate_series(1, 28) n)$q$,
    $q$(select jsonb_agg(jsonb_build_object('tokens', _daily_login_reward(n), 'pack', _daily_login_pack(n)) order by n) from generate_series(1, 28) n)$q$);

  -- Claiming day 28 gives the pack as a free pack to open from the shop.
  d := pg_get_functiondef('public.card_daily_claim()'::regprocedure);
  if position($q$  return jsonb_build_object('day', n, 'tokens', t, 'balance', bal);$q$ in d) = 0 then raise exception 'card_daily_claim has changed'; end if;
  execute replace(d, $q$  return jsonb_build_object('day', n, 'tokens', t, 'balance', bal);$q$,
    $q$  if _daily_login_pack(n) is not null then
    insert into card_pack_vouchers (user_id, pack, qty) values (uid, _daily_login_pack(n), 1)
    on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + 1;
  end if;
  return jsonb_build_object('day', n, 'tokens', t, 'pack', _daily_login_pack(n), 'balance', bal);$q$);
end $$;
