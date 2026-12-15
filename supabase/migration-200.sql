-- Seeds on comps, and the UoS Premier League.
--
-- 1. tournament_seeds: the seed shown after a name on match cards, brackets
--    and the match page. On a PC it's the player's rank on the PC order of
--    merit. Anywhere else it's only the seed an admin typed in, if any.
--
-- 2. The Premier League. Players sit in groups and play everyone else in
--    their group once, best of 8 (so a draw is possible): 2 points a win, 1 a
--    draw. Each game is given a week as a guide, but people play them when
--    it suits. Then 4th v 5th in each group play off, and the top 3 plus the
--    play-off winners go to a finals night. Only admins see a league until
--    it's made public; everyone else gets a "coming soon" page. All changes
--    go through the functions below.

create or replace function public.tournament_seeds(p_tournament uuid default null, p_match uuid default null)
returns table(player_id uuid, seed int, source text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare t tournaments;
begin
  select * into t from tournaments where id = coalesce(p_tournament, (select m.tournament_id from matches m where m.id = p_match));
  if t.id is null then return; end if;
  if t.is_pc then
    return query
      select p.id, o.rank, 'pc-oom'::text
        from oom_table(coalesce(t.season, '2026/27'), true, true) o
        join players p on p.slug = o.player_slug
       where o.total_points > 0
         and p.id in (select tp.player_id from tournament_players tp where tp.tournament_id = t.id);
  else
    return query
      select tp.player_id, tp.seed, 'manual'::text
        from tournament_players tp
       where tp.tournament_id = t.id and tp.seed is not null;
  end if;
end $function$;
grant execute on function public.tournament_seeds(uuid, uuid) to anon, authenticated;

create table public.pl_leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  season text not null default '2026/27',
  starts_on date,
  group_count int not null default 4 check (group_count between 1 and 8),
  is_public boolean not null default false,
  finals_at timestamptz,
  finals_venue text,
  created_at timestamptz not null default now()
);

create table public.pl_entries (
  league_id uuid not null references public.pl_leagues (id) on delete cascade,
  player_id uuid not null references public.players (id),
  group_label text not null,
  added_at timestamptz not null default now(),
  primary key (league_id, player_id)
);

create table public.pl_fixtures (
  id bigint generated always as identity primary key,
  league_id uuid not null references public.pl_leagues (id) on delete cascade,
  stage text not null default 'group' check (stage in ('group', 'playoff')),
  group_label text not null,
  week int,
  home_id uuid not null references public.players (id),
  away_id uuid not null references public.players (id),
  home_legs int check (home_legs between 0 and 8),
  away_legs int check (away_legs between 0 and 8),
  home_avg numeric(5, 2),
  away_avg numeric(5, 2),
  played_on date,
  updated_at timestamptz not null default now(),
  check (home_id != away_id),
  check ((home_legs is null) = (away_legs is null))
);
create unique index pl_fixtures_pair on public.pl_fixtures (league_id, stage, least(home_id, away_id), greatest(home_id, away_id));
create index pl_fixtures_league on public.pl_fixtures (league_id);

alter table public.pl_leagues enable row level security;
alter table public.pl_entries enable row level security;
alter table public.pl_fixtures enable row level security;

create or replace function public._pl_admin()
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
end $function$;

-- A group's letter must be one of the league's groups.
create or replace function public._pl_group_ok(p_league uuid, p_group text)
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare n int;
begin
  select group_count into n from pl_leagues where id = p_league;
  if n is null then raise exception 'That league has gone'; end if;
  if p_group is null or length(p_group) != 1 or ascii(p_group) < 65 or ascii(p_group) >= 65 + n then
    raise exception 'Pick a group from A to %', chr(64 + n);
  end if;
end $function$;

-- Leagues this person can see: every one for admins, public ones otherwise.
create or replace function public.pl_list()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'season', season, 'starts_on', starts_on,
           'is_public', is_public) order by created_at desc), '[]')
    from pl_leagues where is_public or is_admin();
$function$;

create or replace function public.pl_view(p_league uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare l pl_leagues;
begin
  select * into l from pl_leagues where id = p_league;
  if l.id is null or not (l.is_public or is_admin()) then return null; end if;
  return jsonb_build_object(
    'league', to_jsonb(l),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('player_id', e.player_id, 'name', p.name, 'slug', p.slug, 'group_label', e.group_label)
                          order by e.group_label, p.name)
                           from pl_entries e join players p on p.id = e.player_id where e.league_id = l.id), '[]'),
    'fixtures', coalesce((select jsonb_agg(to_jsonb(f) - 'league_id' order by f.stage, f.group_label, f.week nulls last, f.id)
                            from pl_fixtures f where f.league_id = l.id), '[]'));
end $function$;

create or replace function public.pl_admin_create(p_name text, p_season text, p_starts_on date, p_group_count int)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v uuid;
begin
  perform _pl_admin();
  if coalesce(trim(p_name), '') = '' then raise exception 'Give it a name'; end if;
  insert into pl_leagues (name, season, starts_on, group_count)
  values (trim(p_name), coalesce(nullif(trim(p_season), ''), '2026/27'), p_starts_on, coalesce(p_group_count, 4))
  returning id into v;
  return v;
end $function$;

-- Change any of: name, season, starts_on, group_count, is_public,
-- finals_at, finals_venue. Fewer groups is refused while anyone is in a
-- group that would go.
create or replace function public.pl_admin_update(p_league uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n int;
begin
  perform _pl_admin();
  if not exists (select 1 from pl_leagues where id = p_league) then raise exception 'That league has gone'; end if;
  if p_patch ? 'group_count' then
    n := (p_patch->>'group_count')::int;
    if n is null or n < 1 or n > 8 then raise exception 'Between 1 and 8 groups'; end if;
    if exists (select 1 from pl_entries where league_id = p_league and ascii(group_label) >= 65 + n) then
      raise exception 'Move everyone out of the groups that would go first';
    end if;
  end if;
  update pl_leagues set
    name = case when p_patch ? 'name' then coalesce(nullif(trim(p_patch->>'name'), ''), name) else name end,
    season = case when p_patch ? 'season' then coalesce(nullif(trim(p_patch->>'season'), ''), season) else season end,
    starts_on = case when p_patch ? 'starts_on' then (p_patch->>'starts_on')::date else starts_on end,
    group_count = case when p_patch ? 'group_count' then n else group_count end,
    is_public = case when p_patch ? 'is_public' then (p_patch->>'is_public')::boolean else is_public end,
    finals_at = case when p_patch ? 'finals_at' then (p_patch->>'finals_at')::timestamptz else finals_at end,
    finals_venue = case when p_patch ? 'finals_venue' then nullif(trim(p_patch->>'finals_venue'), '') else finals_venue end
  where id = p_league;
end $function$;

-- Deleting a league with results in it is for super admins only.
create or replace function public.pl_admin_delete(p_league uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform _pl_admin();
  if exists (select 1 from pl_fixtures where league_id = p_league and home_legs is not null) and not is_super() then
    raise exception 'This league has results in it, so only a super admin can delete it';
  end if;
  delete from pl_leagues where id = p_league;
end $function$;

-- Joining a group that already has its games gives the new player a game
-- against everyone there, with no week set.
create or replace function public.pl_admin_add_player(p_league uuid, p_player uuid, p_group text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform _pl_admin();
  perform _pl_group_ok(p_league, p_group);
  if exists (select 1 from pl_entries where league_id = p_league and player_id = p_player) then raise exception 'They''re already in'; end if;
  insert into pl_entries (league_id, player_id, group_label) values (p_league, p_player, p_group);
  if exists (select 1 from pl_fixtures where league_id = p_league and stage = 'group' and group_label = p_group) then
    insert into pl_fixtures (league_id, group_label, home_id, away_id)
    select p_league, p_group, p_player, e.player_id from pl_entries e
     where e.league_id = p_league and e.group_label = p_group and e.player_id != p_player;
  end if;
end $function$;

-- Moving group only before the player has any games.
create or replace function public.pl_admin_set_group(p_league uuid, p_player uuid, p_group text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform _pl_admin();
  perform _pl_group_ok(p_league, p_group);
  if exists (select 1 from pl_fixtures where league_id = p_league and p_player in (home_id, away_id)) then
    raise exception 'They already have games in their group. Remove them and add them again, or remake the schedule';
  end if;
  update pl_entries set group_label = p_group where league_id = p_league and player_id = p_player;
  if not found then raise exception 'They''re not in this league'; end if;
end $function$;

-- Removing or replacing a player only works until they've played.
create or replace function public.pl_admin_remove_player(p_league uuid, p_player uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform _pl_admin();
  if exists (select 1 from pl_fixtures where league_id = p_league and p_player in (home_id, away_id) and home_legs is not null) then
    raise exception 'They''ve played a game, so they can''t be removed';
  end if;
  delete from pl_fixtures where league_id = p_league and p_player in (home_id, away_id);
  delete from pl_entries where league_id = p_league and player_id = p_player;
end $function$;

create or replace function public.pl_admin_replace_player(p_league uuid, p_old uuid, p_new uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform _pl_admin();
  if exists (select 1 from pl_fixtures where league_id = p_league and p_old in (home_id, away_id) and home_legs is not null) then
    raise exception 'They''ve played a game, so they can''t be replaced';
  end if;
  if exists (select 1 from pl_entries where league_id = p_league and player_id = p_new) then raise exception 'The new player is already in'; end if;
  update pl_entries set player_id = p_new, added_at = now() where league_id = p_league and player_id = p_old;
  if not found then raise exception 'They''re not in this league'; end if;
  update pl_fixtures set home_id = p_new, updated_at = now() where league_id = p_league and home_id = p_old;
  update pl_fixtures set away_id = p_new, updated_at = now() where league_id = p_league and away_id = p_old;
end $function$;

-- Every group plays a round robin, one game a week, drawn at random. Only
-- while no group game has a result: it replaces the whole group schedule.
create or replace function public.pl_admin_schedule(p_league uuid)
returns int
language plpgsql
security definer
set search_path to 'public'
as $function$
declare g text; ids uuid[]; n int; r int; i int; a uuid; b uuid; made int := 0;
begin
  perform _pl_admin();
  if exists (select 1 from pl_fixtures where league_id = p_league and stage = 'group' and home_legs is not null) then
    raise exception 'Some games have results, so the schedule can''t be remade';
  end if;
  delete from pl_fixtures where league_id = p_league and stage = 'group';
  for g in select distinct group_label from pl_entries where league_id = p_league order by 1 loop
    select array_agg(player_id order by random()) into ids from pl_entries where league_id = p_league and group_label = g;
    if cardinality(ids) % 2 = 1 then ids := ids || null::uuid; end if;
    n := cardinality(ids);
    for r in 0 .. n - 2 loop
      for i in 1 .. n / 2 loop
        a := ids[i]; b := ids[n + 1 - i];
        if a is not null and b is not null then
          -- Swap home and away round to round so nobody is always first.
          if (r + i) % 2 = 0 then
            insert into pl_fixtures (league_id, group_label, week, home_id, away_id) values (p_league, g, r + 1, a, b);
          else
            insert into pl_fixtures (league_id, group_label, week, home_id, away_id) values (p_league, g, r + 1, b, a);
          end if;
          made := made + 1;
        end if;
      end loop;
      -- Rotate everyone but the first.
      ids := ids[1:1] || ids[n:n] || ids[2:n - 1];
    end loop;
  end loop;
  return made;
end $function$;

-- A group game is best of 8, so its legs add up to 8 and a draw is fine. A
-- play-off needs a winner. Null legs clears the result.
create or replace function public.pl_admin_set_result(p_fixture bigint, p_home_legs int, p_away_legs int,
  p_home_avg numeric default null, p_away_avg numeric default null, p_played_on date default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare f pl_fixtures;
begin
  perform _pl_admin();
  select * into f from pl_fixtures where id = p_fixture;
  if f.id is null then raise exception 'That game has gone'; end if;
  if (p_home_legs is null) != (p_away_legs is null) then raise exception 'Give both scores, or neither to clear it'; end if;
  if p_home_legs is not null then
    if p_home_legs < 0 or p_away_legs < 0 or p_home_legs > 8 or p_away_legs > 8 then raise exception 'Scores run from 0 to 8'; end if;
    if f.stage = 'group' and p_home_legs + p_away_legs != 8 then raise exception 'A best of 8 has 8 legs, so the scores add up to 8'; end if;
    if f.stage = 'playoff' and p_home_legs = p_away_legs then raise exception 'A play-off needs a winner'; end if;
  end if;
  update pl_fixtures set home_legs = p_home_legs, away_legs = p_away_legs,
         home_avg = case when p_home_legs is null then null else p_home_avg end,
         away_avg = case when p_home_legs is null then null else p_away_avg end,
         played_on = case when p_home_legs is null then null else coalesce(p_played_on, current_date) end,
         updated_at = now()
   where id = p_fixture;
end $function$;

-- Sets a group's 4th v 5th play-off. The page works out who from the
-- table, so it matches what everyone sees.
create or replace function public.pl_admin_set_playoff(p_league uuid, p_group text, p_home uuid, p_away uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform _pl_admin();
  perform _pl_group_ok(p_league, p_group);
  if (select count(*) from pl_entries where league_id = p_league and group_label = p_group and player_id in (p_home, p_away)) != 2 then
    raise exception 'Both players have to be in Group %', p_group;
  end if;
  if exists (select 1 from pl_fixtures where league_id = p_league and stage = 'playoff' and group_label = p_group and home_legs is not null) then
    raise exception 'That play-off has a result already. Clear it first';
  end if;
  delete from pl_fixtures where league_id = p_league and stage = 'playoff' and group_label = p_group;
  insert into pl_fixtures (league_id, stage, group_label, home_id, away_id) values (p_league, 'playoff', p_group, p_home, p_away);
end $function$;

revoke all on function public._pl_admin(), public._pl_group_ok(uuid, text) from public, anon;
grant execute on function public.pl_list(), public.pl_view(uuid) to anon, authenticated;
revoke all on function public.pl_admin_create(text, text, date, int), public.pl_admin_update(uuid, jsonb), public.pl_admin_delete(uuid),
  public.pl_admin_add_player(uuid, uuid, text), public.pl_admin_set_group(uuid, uuid, text), public.pl_admin_remove_player(uuid, uuid),
  public.pl_admin_replace_player(uuid, uuid, uuid), public.pl_admin_schedule(uuid),
  public.pl_admin_set_result(bigint, int, int, numeric, numeric, date), public.pl_admin_set_playoff(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.pl_admin_create(text, text, date, int), public.pl_admin_update(uuid, jsonb), public.pl_admin_delete(uuid),
  public.pl_admin_add_player(uuid, uuid, text), public.pl_admin_set_group(uuid, uuid, text), public.pl_admin_remove_player(uuid, uuid),
  public.pl_admin_replace_player(uuid, uuid, uuid), public.pl_admin_schedule(uuid),
  public.pl_admin_set_result(bigint, int, int, numeric, numeric, date), public.pl_admin_set_playoff(uuid, text, uuid, uuid) to authenticated;
