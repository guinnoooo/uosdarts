-- Daily games: ways to earn tokens once a day.
--
--   Login bonus: claim once a day. Days in a row build a 28-day streak with
--   bigger rewards at the end of each week; miss a day and it starts again,
--   and after day 28 it goes back to day 1.
--   Wheel spin: one spin a day. Super admins set how likely each slice is on
--   the Drop rates tab (group 'wheel').
--   Higher or Lower: one game a day. Two players and a stat (3-dart average,
--   first 9 average or highest checkout); guess whether the next player's is
--   higher or lower. Up to 5 correct guesses, paid as you go.
--
-- A day runs midnight to midnight UK time. Everything is decided and paid on
-- the server; the page only shows it. Nothing here touches tournaments or
-- matches: the game only reads the same stats the player pages show.

-- ------------------------------------------------------------ wheel slices

insert into card_odds (key, grp, label, sort, value, default_value) values
  ('wheel_10', 'wheel', '10 tokens', 1, 30, 30),
  ('wheel_20', 'wheel', '20 tokens', 2, 25, 25),
  ('wheel_30', 'wheel', '30 tokens', 3, 18, 18),
  ('wheel_50', 'wheel', '50 tokens', 4, 12, 12),
  ('wheel_75', 'wheel', '75 tokens', 5, 7, 7),
  ('wheel_100', 'wheel', '100 tokens', 6, 5, 5),
  ('wheel_250', 'wheel', '250 tokens', 7, 2.5, 2.5),
  ('wheel_500', 'wheel', '500 tokens (jackpot)', 8, 0.5, 0.5)
on conflict (key) do nothing;

-- ------------------------------------------------------------ tables

create table if not exists card_daily_streak (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_day date not null,
  streak integer not null,
  best integer not null default 0
);

create table if not exists card_daily_wheel (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  slice integer not null,
  tokens integer not null,
  spun_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- players: the six players for the day's game, with their values. Only the
-- ones already reached are ever sent to the page.
create table if not exists card_daily_hl (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  stat text not null,
  players jsonb not null,
  score integer not null default 0,
  earned integer not null default 0,
  done boolean not null default false,
  started_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table card_daily_streak enable row level security;
alter table card_daily_wheel enable row level security;
alter table card_daily_hl enable row level security;
revoke all on card_daily_streak, card_daily_wheel, card_daily_hl from anon, authenticated;

-- ------------------------------------------------------------ helpers

create or replace function public._daily_today()
 returns date language sql stable
as $$ select (now() at time zone 'Europe/London')::date $$;

-- Tokens for day n of the streak: 10 up to 40 through each week, and the
-- 7th, 14th, 21st and 28th days pay 100, 200, 300 and 500.
create or replace function public._daily_login_reward(n integer)
 returns integer language sql immutable
as $$ select case when n % 7 = 0 then (array[100, 200, 300, 500])[n / 7] else 10 + 5 * ((n - 1) % 7) end $$;

-- Running total paid after each correct guess in Higher or Lower.
create or replace function public._daily_hl_paid(score integer)
 returns integer language sql immutable
as $$ select (array[0, 10, 25, 50, 100, 250])[least(greatest(score, 0), 5) + 1] $$;

create or replace function public._daily_wheel_slices()
 returns jsonb language sql stable set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('tokens', replace(key, 'wheel_', '')::int, 'label', label, 'weight', value) order by sort), '[]'::jsonb)
    from card_odds where grp = 'wheel';
$$;

-- What the page shows of a Higher or Lower game: every player reached so far
-- with their value, and the next one without.
create or replace function public._daily_hl_view(g card_daily_hl)
 returns jsonb language sql stable
as $$
  select jsonb_build_object(
    'stat', g.stat, 'score', g.score, 'earned', g.earned, 'done', g.done,
    'next_pays', case when g.done then null else public._daily_hl_paid(g.score + 1) - public._daily_hl_paid(g.score) end,
    'shown', (select jsonb_agg(p order by i) from jsonb_array_elements(g.players) with ordinality x(p, i) where i <= g.score + 1),
    'next', case when g.done then null else (select jsonb_build_object('slug', p->>'slug', 'name', p->>'name') from jsonb_array_elements(g.players) with ordinality x(p, i) where i = g.score + 2) end,
    -- When the game's over, show the player you got wrong too.
    'last', case when g.done and g.score < 5 then (select p from jsonb_array_elements(g.players) with ordinality x(p, i) where i = g.score + 2) end);
$$;

-- ------------------------------------------------------------ the page

create or replace function public.card_daily()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); st card_daily_streak; w card_daily_wheel; g card_daily_hl; nxt int;
begin
  if not card_player() then raise exception 'Log in to play'; end if;
  select * into st from card_daily_streak where user_id = uid;
  select * into w from card_daily_wheel where user_id = uid and day = d;
  select * into g from card_daily_hl where user_id = uid and day = d;
  -- The day you'd be on if you claimed now.
  nxt := case when st.user_id is null or st.last_day < d - 1 or st.streak >= 28 then 1
              when st.last_day = d then st.streak else st.streak + 1 end;
  return jsonb_build_object(
    'tokens', (select tokens from accounts where user_id = uid),
    'resets_at', ((d + 1)::timestamp at time zone 'Europe/London'),
    'now', now(),
    'login', jsonb_build_object('claimed', st.last_day = d, 'day', nxt, 'best', coalesce(st.best, 0),
                                'rewards', (select jsonb_agg(_daily_login_reward(n) order by n) from generate_series(1, 28) n)),
    'wheel', jsonb_build_object('slices', _daily_wheel_slices(), 'spun', w.user_id is not null, 'slice', w.slice, 'tokens', w.tokens),
    'hl', case when g.user_id is null then null else _daily_hl_view(g) end,
    'hl_pays', (select jsonb_agg(_daily_hl_paid(n) order by n) from generate_series(1, 5) n));
end $$;

create or replace function public.card_daily_claim()
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); st card_daily_streak; n int; t int; bal bigint;
begin
  if not card_player() then raise exception 'Log in to play'; end if;
  perform 1 from accounts where user_id = uid for update;
  select * into st from card_daily_streak where user_id = uid for update;
  if st.last_day = d then raise exception 'You''ve already claimed today''s bonus'; end if;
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
declare uid uuid := auth.uid(); d date := _daily_today(); sl jsonb; total numeric; r numeric; pick int; t int; bal bigint;
begin
  if not card_player() then raise exception 'Log in to play'; end if;
  perform 1 from accounts where user_id = uid for update;
  if exists (select 1 from card_daily_wheel where user_id = uid and day = d) then raise exception 'You''ve already spun today'; end if;
  sl := _daily_wheel_slices();
  select sum((e->>'weight')::numeric) into total from jsonb_array_elements(sl) e;
  if coalesce(total, 0) <= 0 then raise exception 'The wheel isn''t set up'; end if;
  r := random() * total;
  -- The first slice whose running total of weights passes r.
  select x.i - 1 into pick from (
    select i, sum((e->>'weight')::numeric) over (order by i) as upto
      from jsonb_array_elements(sl) with ordinality y(e, i)) x
   where x.upto > r order by x.i limit 1;
  pick := coalesce(pick, jsonb_array_length(sl) - 1);
  t := (sl->pick->>'tokens')::int;
  insert into card_daily_wheel (user_id, day, slice, tokens) values (uid, d, pick, t);
  update accounts set tokens = tokens + t where user_id = uid returning tokens into bal;
  return jsonb_build_object('slice', pick, 'tokens', t, 'balance', bal);
end $$;

create or replace function public.card_hl_start()
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); g card_daily_hl; s text; ps jsonb;
begin
  if not card_player() then raise exception 'Log in to play'; end if;
  select * into g from card_daily_hl where user_id = uid and day = d;
  if g.user_id is not null then return _daily_hl_view(g); end if;
  s := (array['3-dart average', 'First 9 average', 'Highest checkout'])[1 + floor(random() * 3)::int];
  -- Six players with six different values, so no guess is ever a tie.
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

create or replace function public.card_hl_guess(p_higher boolean)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); d date := _daily_today(); g card_daily_hl; a numeric; b numeric; ok boolean; pay int; bal bigint;
begin
  if not card_player() then raise exception 'Log in to play'; end if;
  perform 1 from accounts where user_id = uid for update;
  select * into g from card_daily_hl where user_id = uid and day = d for update;
  if g.user_id is null then raise exception 'Start today''s game first'; end if;
  if g.done then raise exception 'Today''s game is over. Come back tomorrow'; end if;
  a := (g.players->g.score->>'value')::numeric;
  b := (g.players->(g.score + 1)->>'value')::numeric;
  ok := case when p_higher then b > a else b < a end;
  if ok then
    pay := _daily_hl_paid(g.score + 1) - _daily_hl_paid(g.score);
    update card_daily_hl set score = score + 1, earned = earned + pay, done = score + 1 >= 5 where user_id = uid and day = d returning * into g;
    update accounts set tokens = tokens + pay where user_id = uid;
  else
    update card_daily_hl set done = true where user_id = uid and day = d returning * into g;
  end if;
  select tokens into bal from accounts where user_id = uid;
  return _daily_hl_view(g) || jsonb_build_object('correct', ok, 'paid', coalesce(pay, 0), 'balance', bal);
end $$;

revoke all on function public._daily_hl_view(card_daily_hl), public._daily_wheel_slices() from public, anon, authenticated;
revoke all on function public.card_daily(), public.card_daily_claim(), public.card_wheel_spin(), public.card_hl_start(), public.card_hl_guess(boolean) from public, anon;
grant execute on function public.card_daily(), public.card_daily_claim(), public.card_wheel_spin(), public.card_hl_start(), public.card_hl_guess(boolean) to authenticated;
