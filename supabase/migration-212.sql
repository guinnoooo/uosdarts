-- Profiles: badges, laughies received, up to 5 pinned cards and up to 3
-- favourite players.
--
-- Badges come from what's already recorded (live-scored matches, player
-- stats, settled bets, chat reactions), so every account gets the ones it has
-- earned already. refresh_badges() works them out again for everyone every
-- five minutes, and for one account when its profile is opened.
--
-- Two kinds: a tier badge (hit 10 180s) is held once; a stacking badge (a 70+
-- match average) counts how many times it's been done.

create table if not exists public.badge_defs (
  key text primary key,
  family text not null,
  label text not null,
  icon text not null,
  goal int not null,
  stacks boolean not null default false,
  tier int not null,
  sort int not null
);
alter table public.badge_defs enable row level security;
drop policy if exists "anyone reads badges" on public.badge_defs;
create policy "anyone reads badges" on public.badge_defs for select using (true);

insert into public.badge_defs (key, family, label, icon, goal, stacks, tier, sort) values
  ('avg-60',  'avg', '60+ average in a match',  '60',  60,  true, 1, 100),
  ('avg-70',  'avg', '70+ average in a match',  '70',  70,  true, 2, 101),
  ('avg-80',  'avg', '80+ average in a match',  '80',  80,  true, 3, 102),
  ('avg-90',  'avg', '90+ average in a match',  '90',  90,  true, 4, 103),
  ('avg-100', 'avg', '100+ average in a match', '100', 100, true, 5, 104),
  ('180-1',   '180', 'Hit a 180',      '🎯', 1,   false, 1, 200),
  ('180-5',   '180', 'Hit 5 180s',     '🎯', 5,   false, 2, 201),
  ('180-10',  '180', 'Hit 10 180s',    '🎯', 10,  false, 3, 202),
  ('180-25',  '180', 'Hit 25 180s',    '🎯', 25,  false, 4, 203),
  ('180-100', '180', 'Hit 100 180s',   '🎯', 100, false, 5, 204),
  ('sheet-1',    'sheet', 'Win a leg in 21 darts or fewer',    '⚡', 1,    false, 1, 300),
  ('sheet-10',   'sheet', 'Win 10 legs in 21 darts or fewer',  '⚡', 10,   false, 2, 301),
  ('sheet-50',   'sheet', 'Win 50 legs in 21 darts or fewer',  '⚡', 50,   false, 3, 302),
  ('sheet-250',  'sheet', 'Win 250 legs in 21 darts or fewer', '⚡', 250,  false, 4, 303),
  ('sheet-1000', 'sheet', 'Win 1,000 legs in 21 darts or fewer', '⚡', 1000, false, 5, 304),
  ('bet-1',    'bet', 'Win a bet',       '💸', 1,    false, 1, 400),
  ('bet-5',    'bet', 'Win 5 bets',      '💸', 5,    false, 2, 401),
  ('bet-25',   'bet', 'Win 25 bets',     '💸', 25,   false, 3, 402),
  ('bet-100',  'bet', 'Win 100 bets',    '💸', 100,  false, 4, 403),
  ('bet-500',  'bet', 'Win 500 bets',    '💸', 500,  false, 5, 404),
  ('bet-1000', 'bet', 'Win 1,000 bets',  '💸', 1000, false, 6, 405),
  ('laugh-1',     'laugh', 'Get a laughie',          '😆', 1,     false, 1, 500),
  ('laugh-10',    'laugh', 'Get 10 laughies',        '😆', 10,    false, 2, 501),
  ('laugh-100',   'laugh', 'Get 100 laughies',       '😆', 100,   false, 3, 502),
  ('laugh-1000',  'laugh', 'Get 1,000 laughies',     '😆', 1000,  false, 4, 503),
  ('laugh-10000', 'laugh', 'Get 10,000 laughies',    '😆', 10000, false, 5, 504)
on conflict (key) do update set family = excluded.family, label = excluded.label, icon = excluded.icon,
  goal = excluded.goal, stacks = excluded.stacks, tier = excluded.tier, sort = excluded.sort;

-- The numbers badges are worked out from, kept per account. Laughies are
-- stored here but not shown anywhere.
create table if not exists public.account_stats (
  user_id uuid primary key references public.accounts(user_id) on delete cascade,
  laughies int not null default 0,
  bets_won int not null default 0,
  hit_180s int not null default 0,
  sheet_legs int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.account_stats enable row level security;

create table if not exists public.account_badges (
  user_id uuid not null references public.accounts(user_id) on delete cascade,
  badge text not null references public.badge_defs(key) on delete cascade,
  count int not null default 1,
  earned_at timestamptz not null default now(),
  primary key (user_id, badge)
);
alter table public.account_badges enable row level security;

alter table public.account_profiles drop constraint if exists account_profiles_pinned_cards_check;
alter table public.account_profiles add constraint account_profiles_pinned_cards_check check (cardinality(pinned_cards) <= 5);
alter table public.account_profiles add column if not exists pinned_badges text[] not null default '{}' check (cardinality(pinned_badges) <= 3);
alter table public.account_profiles add column if not exists pinned_players uuid[] not null default '{}' check (cardinality(pinned_players) <= 3);
alter table public.account_profiles drop constraint if exists account_profiles_sections_check;
alter table public.account_profiles add constraint account_profiles_sections_check
  check (sections <@ array['cards','match','fantasy','badges','players'] and cardinality(sections) <= 5);

-- Works out stats and badges again for one account, or everyone (null).
create or replace function public.refresh_badges(p_user uuid default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  with accts as (
    select a.user_id, a.player_id from accounts a where p_user is null or a.user_id = p_user
  ),
  ps as (select p.id, s.hit_180s, s.sheet_legs from player_stats() s join players p on p.slug = s.player_slug),
  laughs as (
    select c.user_id, count(*)::int as n
      from chat_reactions r join match_chat c on c.id = r.message_id
     where r.emoji = '😆' and r.user_id is distinct from c.user_id and c.user_id is not null
       and (p_user is null or c.user_id = p_user)
     group by c.user_id
  ),
  won as (
    select b.user_id, count(*)::int as n from bets b
     where b.status = 'won' and (p_user is null or b.user_id = p_user) group by b.user_id
  )
  insert into account_stats (user_id, laughies, bets_won, hit_180s, sheet_legs, updated_at)
  select a.user_id, coalesce(l.n, 0), coalesce(w.n, 0), coalesce(ps.hit_180s, 0), coalesce(ps.sheet_legs, 0), now()
    from accts a
    left join laughs l on l.user_id = a.user_id
    left join won w on w.user_id = a.user_id
    left join ps on ps.id = a.player_id
  on conflict (user_id) do update set laughies = excluded.laughies, bets_won = excluded.bets_won,
    hit_180s = excluded.hit_180s, sheet_legs = excluded.sheet_legs, updated_at = now();

  create temp table if not exists _earned (user_id uuid, badge text, count int) on commit drop;
  truncate _earned;

  insert into _earned
  select s.user_id, d.key, 1
    from account_stats s join badge_defs d on not d.stacks
   where (p_user is null or s.user_id = p_user)
     and case d.family when '180' then s.hit_180s when 'sheet' then s.sheet_legs
                       when 'bet' then s.bets_won when 'laugh' then s.laughies end >= d.goal;

  -- Match averages: every finished, live-scored match the linked player
  -- played, at their average for that match.
  insert into _earned
  with sides as (
    select a.user_id, m.id as match_id, case when coalesce(m.player1_id, m.counted_p1_id) = a.player_id then 1 else 2 end as side
      from accounts a
      join matches m on a.player_id in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id))
      join tournaments t on t.id = m.tournament_id and t.deleted_at is null
     where a.player_id is not null and m.status = 'complete' and (p_user is null or a.user_id = p_user)
       and stat_pid(m.tournament_id, a.player_id) is not null
  ),
  avgs as (
    select s.user_id, sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3 as avg
      from sides s join visits v on v.match_id = s.match_id and v.player = s.side
     group by s.user_id, s.match_id
  )
  select g.user_id, d.key, count(*)::int
    from avgs g join badge_defs d on d.family = 'avg' and g.avg >= d.goal
   group by g.user_id, d.key;

  delete from account_badges b
   where (p_user is null or b.user_id = p_user)
     and not exists (select 1 from _earned e where e.user_id = b.user_id and e.badge = b.badge);
  insert into account_badges (user_id, badge, count)
  select user_id, badge, count from _earned
  on conflict (user_id, badge) do update set count = excluded.count
   where account_badges.count is distinct from excluded.count;
end $$;
revoke all on function public.refresh_badges(uuid) from public, anon, authenticated;

-- Every badge, with whether this account has it (and how many times), and
-- the share of accounts that do.
create or replace function public.profile_badges(p_name text default null, p_slug text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare uid uuid; total numeric;
begin
  if p_slug is not null then
    select a.user_id into uid from accounts a join players p on p.id = a.player_id where p.slug = p_slug;
  elsif p_name is null then uid := auth.uid();
  else select user_id into uid from accounts where lower(display_name) = lower(trim(p_name));
  end if;
  select count(*) into total from accounts where not banned;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'key', d.key, 'family', d.family, 'label', d.label, 'icon', d.icon, 'goal', d.goal,
      'stacks', d.stacks, 'tier', d.tier, 'count', b.count, 'earned_at', b.earned_at,
      'pct', round(100.0 * (select count(*) from account_badges x join accounts a on a.user_id = x.user_id and not a.banned where x.badge = d.key) / nullif(total, 0), 1))
      order by d.sort)
    from badge_defs d left join account_badges b on b.badge = d.key and b.user_id = uid), '[]'::jsonb);
end $$;
grant execute on function public.profile_badges(text, text) to anon, authenticated;

create or replace function public.profile_pin_cards(p_cards text[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); ids text[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  select coalesce(array_agg(x order by o), '{}') into ids
    from (select distinct on (x) x, o from unnest(coalesce(p_cards, '{}')) with ordinality u(x, o) order by x, o) d;
  if cardinality(ids) > 5 then raise exception 'Pin up to 5 cards'; end if;
  if exists (select 1 from unnest(ids) x where not exists (select 1 from card_pulls cp where cp.user_id = uid and cp.card_id = x)) then
    raise exception 'You can only pin cards you own';
  end if;
  insert into account_profiles (user_id, pinned_cards) values (uid, ids)
  on conflict (user_id) do update set pinned_cards = excluded.pinned_cards, updated_at = now();
end $$;

create or replace function public.profile_pin_badges(p_badges text[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); ids text[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  select coalesce(array_agg(x order by o), '{}') into ids
    from (select distinct on (x) x, o from unnest(coalesce(p_badges, '{}')) with ordinality u(x, o) order by x, o) d;
  if cardinality(ids) > 3 then raise exception 'Show up to 3 badges'; end if;
  if exists (select 1 from unnest(ids) x where not exists (select 1 from account_badges b where b.user_id = uid and b.badge = x)) then
    raise exception 'You can only show badges you have';
  end if;
  insert into account_profiles (user_id, pinned_badges) values (uid, ids)
  on conflict (user_id) do update set pinned_badges = excluded.pinned_badges, updated_at = now();
end $$;

create or replace function public.profile_pin_players(p_players uuid[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); ids uuid[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  select coalesce(array_agg(x order by o), '{}') into ids
    from (select distinct on (x) x, o from unnest(coalesce(p_players, '{}')) with ordinality u(x, o) order by x, o) d;
  if cardinality(ids) > 3 then raise exception 'Pick up to 3 players'; end if;
  if exists (select 1 from unnest(ids) x where not exists (select 1 from players p where p.id = x)) then
    raise exception 'Unknown player';
  end if;
  insert into account_profiles (user_id, pinned_players) values (uid, ids)
  on conflict (user_id) do update set pinned_players = excluded.pinned_players, updated_at = now();
end $$;

revoke all on function public.profile_pin_badges(text[]), public.profile_pin_players(uuid[]) from public, anon;
grant execute on function public.profile_pin_badges(text[]), public.profile_pin_players(uuid[]) to authenticated;

-- profile_save accepts the new sections.
create or replace function public.profile_save(p_bio text, p_hometown text, p_title text default null, p_sections text[] default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); secs text[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  if p_sections is not null then
    select coalesce(array_agg(x order by o), '{}') into secs
      from (select distinct on (x) x, o from unnest(p_sections) with ordinality u(x, o)
             where x in ('cards', 'match', 'fantasy', 'badges', 'players') order by x, o) d;
  end if;
  insert into account_profiles (user_id, bio, hometown, title, sections)
  values (uid, nullif(left(trim(p_bio), 200), ''), nullif(left(trim(p_hometown), 40), ''),
          nullif(left(trim(p_title), 40), ''), coalesce(secs, '{}'))
  on conflict (user_id) do update set
    bio = excluded.bio, hometown = excluded.hometown,
    title = case when p_title is null then account_profiles.title else excluded.title end,
    sections = coalesce(secs, account_profiles.sections),
    updated_at = now();
end $$;

-- profile_view gains badge count, pinned badges and favourite players.
do $t$
declare d text; n text;
begin
  d := pg_get_functiondef('public.profile_view(text,text)'::regprocedure);
  n := replace(d, $$'banner', pr.banner_path,$$, $$'banner', pr.banner_path,
    'badge_count', (select count(*) from account_badges where user_id = a.user_id),
    'badges', coalesce((select jsonb_agg(jsonb_build_object('key', d.key, 'family', d.family, 'label', d.label, 'icon', d.icon,
                 'goal', d.goal, 'stacks', d.stacks, 'tier', d.tier, 'count', b.count) order by array_position(pr.pinned_badges, d.key))
               from badge_defs d join account_badges b on b.badge = d.key and b.user_id = a.user_id
              where d.key = any (coalesce(pr.pinned_badges, '{}'))), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'photo', ph.url)
                 order by array_position(pr.pinned_players, p.id))
               from players p left join player_photos ph on ph.player_id = p.id
              where p.id = any (coalesce(pr.pinned_players, '{}'))), '[]'::jsonb),$$);
  if n = d then raise exception 'pattern not found'; end if;
  execute n;
end $t$;

-- Opening your own profile brings your badges up to date.
create or replace function public.refresh_my_badges() returns void
language sql security definer set search_path to 'public' as $$
  select refresh_badges(auth.uid()) where auth.uid() is not null and exists (select 1 from accounts where user_id = auth.uid());
$$;
revoke all on function public.refresh_my_badges() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;

select public.refresh_badges();
select cron.schedule('refresh-badges', '*/5 * * * *', 'select public.refresh_badges()');
