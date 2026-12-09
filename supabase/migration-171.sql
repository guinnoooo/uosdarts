-- Wheel: a second 100 token slice between the first Standard pack and 75.
-- The 100 token chance is split across both slices, so the odds of winning
-- 100 tokens are unchanged (11%).
--
-- card_daily_log: every token and free pack paid by the daily games, so a
-- tester's winnings can be taken back before the games open to everyone.
-- Free packs opened show in card_pack_log with price 0 and no sale.

insert into card_odds (key, grp, label, sort, value, default_value)
values ('wheel_100_b', 'wheel', '100 tokens', 5, 5.5, 5.5)
on conflict (key) do nothing;
update card_odds set value = 5.5, default_value = 5.5 where key = 'wheel_100';
update card_odds set sort = case key
    when 'wheel_gold' then 1 when 'wheel_50_a' then 2 when 'wheel_100' then 3 when 'wheel_std_a' then 4 when 'wheel_100_b' then 5
    when 'wheel_75' then 6 when 'wheel_500' then 7 when 'wheel_50_b' then 8 when 'wheel_premium' then 9 when 'wheel_std_b' then 10 end
 where grp = 'wheel';

create or replace function public._daily_wheel_slices()
 returns jsonb language sql stable set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', o.key, 'label', o.label, 'weight', o.value,
           'tokens', p.tokens, 'pack', p.pack, 'tier', p.tier) order by o.sort), '[]'::jsonb)
    from card_odds o
    join (values ('wheel_std_a', 0, 'standard', 'low'), ('wheel_50_a', 50, null, 'low'), ('wheel_std_b', 0, 'standard', 'low'),
                 ('wheel_50_b', 50, null, 'low'), ('wheel_75', 75, null, 'low'), ('wheel_100', 100, null, 'mid'), ('wheel_100_b', 100, null, 'mid'),
                 ('wheel_premium', 0, 'premium', 'mid'), ('wheel_500', 500, null, 'top'), ('wheel_gold', 0, 'mythical', 'top'))
         p(key, tokens, pack, tier) on p.key = o.key
   where o.grp = 'wheel';
$$;

create table if not exists card_daily_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  game text not null,
  tokens integer not null default 0,
  pack text,
  at timestamptz not null default now()
);
create index if not exists card_daily_log_user on card_daily_log (user_id);
alter table card_daily_log enable row level security;
revoke all on card_daily_log from anon, authenticated;

do $$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('public.card_daily_claim()'::regprocedure);
  a := $q$  return jsonb_build_object('day', n, 'tokens', t, 'pack', _daily_login_pack(n), 'balance', bal);$q$;
  if position(a in d) = 0 then raise exception 'card_daily_claim has changed'; end if;
  execute replace(d, a, $q$  insert into card_daily_log (user_id, game, tokens, pack) values (uid, 'login', t, _daily_login_pack(n));
$q$ || a);

  d := pg_get_functiondef('public.card_wheel_spin()'::regprocedure);
  a := $q$  select tokens into bal from accounts where user_id = uid;$q$;
  if position(a in d) = 0 then raise exception 'card_wheel_spin has changed'; end if;
  execute replace(d, a, $q$  insert into card_daily_log (user_id, game, tokens, pack) values (uid, 'wheel', t, pk);
$q$ || a);

  d := pg_get_functiondef('public.card_hl_guess(boolean)'::regprocedure);
  a := $q$    update accounts set tokens = tokens + pay where user_id = uid;$q$;
  if position(a in d) = 0 then raise exception 'card_hl_guess has changed'; end if;
  execute replace(d, a, a || $q$
    insert into card_daily_log (user_id, game, tokens) values (uid, 'higher-lower', pay);$q$);
end $$;
