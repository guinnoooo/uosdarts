-- Daily games, round two.
--
-- Login bonus: 25, 50, 75, 100, 150, 200, 500 through week 1, then double in
-- week 2, three times in week 3 and four times in week 4 (11,000 tokens over
-- the full 28 days).
--
-- Wheel: nine slices, each as big on the wheel as its chance of coming up.
-- Prizes can be tokens or a free pack. A free pack is kept as a voucher and
-- opened from the cards page at no cost, even if that pack is hidden.
-- Weights are set on the Drop rates tab (group 'wheel').
--
-- Testing: while daily games aren't open to everyone, accounts on the tester
-- list can replay every game as often as they like.

-- ------------------------------------------------------------ free packs

create table if not exists card_pack_vouchers (
  user_id uuid not null references auth.users(id) on delete cascade,
  pack text not null,
  qty integer not null default 0 check (qty >= 0),
  primary key (user_id, pack)
);
alter table card_pack_vouchers enable row level security;
revoke all on card_pack_vouchers from anon, authenticated;

-- card_open_pack takes p_free: open one of your free packs instead of paying.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.card_open_pack(text, bigint)'::regprocedure);
  if position('p_sale bigint DEFAULT NULL::bigint)' in d) = 0 or position(E'  if p_sale is not null then\n    select * into s' in d) = 0 then
    raise exception 'card_open_pack has changed: add free packs by hand';
  end if;
  d := replace(d, 'p_sale bigint DEFAULT NULL::bigint)', 'p_sale bigint DEFAULT NULL::bigint, p_free boolean DEFAULT false)');
  d := replace(d, E'  if p_sale is not null then\n    select * into s', E'  if p_free then\n'
    || E'    update card_pack_vouchers set qty = qty - 1 where user_id = auth.uid() and pack = p_pack and qty > 0;\n'
    || E'    if not found then raise exception ''You don''''t have a free % to open'', _card_pack_name(p_pack); end if;\n'
    || E'    v_price := 0;\n'
    || E'  elsif p_sale is not null then\n    select * into s');
  drop function public.card_open_pack(text, bigint);
  execute d;
end $$;
revoke all on function public.card_open_pack(text, bigint, boolean) from public, anon;
grant execute on function public.card_open_pack(text, bigint, boolean) to authenticated;

-- The shop lists your free packs.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.card_shop()'::regprocedure);
  if position($q$'now', now(),$q$ in d) = 0 then raise exception 'card_shop has changed'; end if;
  d := replace(d, $q$'now', now(),$q$, $q$'vouchers', (select coalesce(jsonb_object_agg(pack, qty), '{}'::jsonb) from card_pack_vouchers where user_id = auth.uid() and qty > 0),
    'now', now(),$q$);
  execute d;
end $$;

-- ------------------------------------------------------------ wheel slices

delete from card_odds where grp = 'wheel';
insert into card_odds (key, grp, label, sort, value, default_value) values
  ('wheel_std_a', 'wheel', 'Standard pack', 1, 15, 15),
  ('wheel_50_a', 'wheel', '50 tokens', 2, 18, 18),
  ('wheel_std_b', 'wheel', 'Standard pack', 3, 15, 15),
  ('wheel_50_b', 'wheel', '50 tokens', 4, 18, 18),
  ('wheel_75', 'wheel', '75 tokens', 5, 14, 14),
  ('wheel_100', 'wheel', '100 tokens', 6, 11, 11),
  ('wheel_premium', 'wheel', 'Premium pack', 7, 6, 6),
  ('wheel_500', 'wheel', '500 tokens', 8, 2, 2),
  ('wheel_gold', 'wheel', 'Gold pack', 9, 1, 1);

-- tier picks the slice's colour: low (black), mid (gold), top (holo).
create or replace function public._daily_wheel_slices()
 returns jsonb language sql stable set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', o.key, 'label', o.label, 'weight', o.value,
           'tokens', p.tokens, 'pack', p.pack, 'tier', p.tier) order by o.sort), '[]'::jsonb)
    from card_odds o
    join (values ('wheel_std_a', 0, 'standard', 'low'), ('wheel_50_a', 50, null, 'low'), ('wheel_std_b', 0, 'standard', 'low'),
                 ('wheel_50_b', 50, null, 'low'), ('wheel_75', 75, null, 'low'), ('wheel_100', 100, null, 'mid'),
                 ('wheel_premium', 0, 'premium', 'mid'), ('wheel_500', 500, null, 'top'), ('wheel_gold', 0, 'mythical', 'top'))
         p(key, tokens, pack, tier) on p.key = o.key
   where o.grp = 'wheel';
$$;

alter table card_daily_wheel add column if not exists pack text;

-- ------------------------------------------------------------ helpers

create or replace function public._daily_login_reward(n integer)
 returns integer language sql immutable
as $$ select (array[25, 50, 75, 100, 150, 200, 500])[((n - 1) % 7) + 1] * ((n - 1) / 7 + 1) $$;

-- Testers can replay everything, but only while the games aren't open to all.
create or replace function public._daily_replay()
 returns boolean language sql stable security definer set search_path to 'public'
as $$
  select not coalesce((select value = 'true'::jsonb from card_settings where key = 'daily_open'), false)
     and coalesce((select value from card_settings where key = 'daily_testers'), '[]'::jsonb) ? auth.uid()::text;
$$;
revoke all on function public._daily_replay() from public, anon, authenticated;

-- ------------------------------------------------------------ the games

create or replace function public.card_daily()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); st card_daily_streak; w card_daily_wheel; g card_daily_hl; nxt int;
begin
  if not _daily_allowed() then raise exception 'Daily games aren''t open yet'; end if;
  select * into st from card_daily_streak where user_id = uid;
  select * into w from card_daily_wheel where user_id = uid and day = d;
  select * into g from card_daily_hl where user_id = uid and day = d;
  nxt := case when st.user_id is null or st.last_day < d - 1 or st.streak >= 28 then 1
              when st.last_day = d then st.streak else st.streak + 1 end;
  return jsonb_build_object(
    'tokens', (select tokens from accounts where user_id = uid),
    'resets_at', ((d + 1)::timestamp at time zone 'Europe/London'),
    'now', now(),
    'replay', _daily_replay(),
    'login', jsonb_build_object('claimed', coalesce(st.last_day = d, false), 'day', nxt, 'best', coalesce(st.best, 0),
                                'rewards', (select jsonb_agg(_daily_login_reward(n) order by n) from generate_series(1, 28) n)),
    'wheel', jsonb_build_object('slices', _daily_wheel_slices(), 'spun', w.user_id is not null, 'slice', w.slice, 'tokens', w.tokens, 'pack', w.pack),
    'hl', case when g.user_id is null then null else _daily_hl_view(g) end,
    'hl_pays', (select jsonb_agg(_daily_hl_paid(n) order by n) from generate_series(1, 5) n));
end $$;

create or replace function public.card_daily_claim()
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); st card_daily_streak; n int; t int; bal bigint;
begin
  if not _daily_allowed() then raise exception 'Daily games aren''t open yet'; end if;
  perform 1 from accounts where user_id = uid for update;
  select * into st from card_daily_streak where user_id = uid for update;
  if st.last_day = d and not _daily_replay() then raise exception 'You''ve already claimed today''s bonus'; end if;
  -- A tester claiming again the same day moves on a day, to try the streak.
  n := case when st.user_id is null or st.last_day < d - 1 or st.streak >= 28 then 1 else st.streak + 1 end;
  t := _daily_login_reward(n);
  insert into card_daily_streak (user_id, last_day, streak, best) values (uid, d, n, n)
  on conflict (user_id) do update set last_day = d, streak = n, best = greatest(card_daily_streak.best, n);
  update accounts set tokens = tokens + t where user_id = uid returning tokens into bal;
  return jsonb_build_object('day', n, 'tokens', t, 'balance', bal);
end $$;

create or replace function public.card_wheel_spin()
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); sl jsonb; total numeric; r numeric; pick int; t int; pk text; bal bigint;
begin
  if not _daily_allowed() then raise exception 'Daily games aren''t open yet'; end if;
  perform 1 from accounts where user_id = uid for update;
  if exists (select 1 from card_daily_wheel where user_id = uid and day = d) then
    if not _daily_replay() then raise exception 'You''ve already spun today'; end if;
    delete from card_daily_wheel where user_id = uid and day = d;
  end if;
  sl := _daily_wheel_slices();
  select sum((e->>'weight')::numeric) into total from jsonb_array_elements(sl) e;
  if coalesce(total, 0) <= 0 then raise exception 'The wheel isn''t set up'; end if;
  r := random() * total;
  select x.i - 1 into pick from (
    select i, sum((e->>'weight')::numeric) over (order by i) as upto
      from jsonb_array_elements(sl) with ordinality y(e, i)) x
   where x.upto > r order by x.i limit 1;
  pick := coalesce(pick, jsonb_array_length(sl) - 1);
  t := coalesce((sl->pick->>'tokens')::int, 0);
  pk := sl->pick->>'pack';
  insert into card_daily_wheel (user_id, day, slice, tokens, pack) values (uid, d, pick, t, pk);
  if t > 0 then update accounts set tokens = tokens + t where user_id = uid; end if;
  if pk is not null then
    insert into card_pack_vouchers (user_id, pack, qty) values (uid, pk, 1)
    on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + 1;
  end if;
  select tokens into bal from accounts where user_id = uid;
  return jsonb_build_object('slice', pick, 'tokens', t, 'pack', pk, 'label', sl->pick->>'label', 'balance', bal);
end $$;

create or replace function public.card_hl_start()
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); g card_daily_hl; s text; ps jsonb;
begin
  if not _daily_allowed() then raise exception 'Daily games aren''t open yet'; end if;
  select * into g from card_daily_hl where user_id = uid and day = d;
  if g.user_id is not null then
    -- Testers start a fresh game once the last one is over.
    if not (g.done and _daily_replay()) then return _daily_hl_view(g); end if;
    delete from card_daily_hl where user_id = uid and day = d;
  end if;
  s := (array['3-dart average', 'First 9 average', 'Highest checkout'])[1 + floor(random() * 3)::int];
  with v as (
    select a.player_slug as slug, (a.avg)::numeric as val from player_averages() a where s = '3-dart average' and a.darts >= 90 and a.avg ~ '^[0-9.]+$'
    union all
    select a.player_slug, (a.first9)::numeric from player_averages() a where s = 'First 9 average' and a.darts >= 90 and a.first9 ~ '^[0-9.]+$'
    union all
    select t.player_slug, t.high_checkout from player_stats() t where s = 'Highest checkout' and t.high_checkout > 0
  ), one as (
    select distinct on (v.val) v.slug, v.val from v where v.slug is not null and v.val > 0 order by v.val, random()
  )
  select jsonb_agg(jsonb_build_object('slug', o.slug, 'name', coalesce(p.name, o.slug), 'value', o.val))
    into ps
    from (select * from one order by random() limit 6) o left join players p on p.slug = o.slug;
  if jsonb_array_length(coalesce(ps, '[]')) < 6 then raise exception 'There aren''t enough stats for today''s game yet'; end if;
  insert into card_daily_hl (user_id, day, stat, players) values (uid, d, s, ps)
  on conflict (user_id, day) do nothing;
  select * into g from card_daily_hl where user_id = uid and day = d;
  return _daily_hl_view(g);
end $$;
