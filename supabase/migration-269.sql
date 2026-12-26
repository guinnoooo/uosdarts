-- Chopmaster: a drinking knockout run by Sam Wilkins. Each round has a
-- 12-hour window. The Chopmaster sends a video of a chop at some point in
-- it, and the first so many to reply go through. The first reply is the
-- next round's Chopmaster. Windows are 4 hours apart. Everyone can see it;
-- Sam and super admins run it.
--
-- The Chopmaster is through automatically and takes one of the places: they
-- get a reply row with no order (ord null), so they can't be the first
-- reply unless Sam makes them it.

create table if not exists chop_config (
  id int primary key default 1 check (id = 1),
  schedule int[] not null,            -- how many go through in each round
  window_hours int not null default 12,
  break_hours int not null default 4,
  drink text not null
);

create table if not exists chop_managers (user_id uuid primary key);

create table if not exists chop_people (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 60),
  player_id uuid references players (id) on delete set null,
  out_round int,                      -- the round they went out in, or null
  created_at timestamptz not null default now()
);

create table if not exists chop_rounds (
  n int primary key,
  places int not null check (places > 0),
  entrants int not null,              -- how many were in at the start
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  chopmaster bigint references chop_people (id),
  closed_at timestamptz
);

create table if not exists chop_replies (
  round int not null references chop_rounds (n) on delete cascade,
  person bigint not null references chop_people (id) on delete cascade,
  ord int,                            -- 1 is the first reply; null if not known
  at timestamptz not null default now(),
  primary key (round, person)
);

alter table chop_config enable row level security;
alter table chop_managers enable row level security;
alter table chop_people enable row level security;
alter table chop_rounds enable row level security;
alter table chop_replies enable row level security;

create or replace function _chop_can() returns boolean
language sql stable security definer set search_path = public as $$
  select is_super() or exists (select 1 from chop_managers where user_id = auth.uid());
$$;

create or replace function _chop_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not _chop_can() then raise exception 'Only Sam Wilkins and super admins can run Chopmaster'; end if;
end $$;

-- The round being played: the latest one not closed.
create or replace function _chop_round() returns chop_rounds
language sql stable security definer set search_path = public as $$
  select * from chop_rounds where closed_at is null order by n desc limit 1;
$$;

-- Everything the page shows.
create or replace function chop_state() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'now', now(),
    'can_manage', _chop_can(),
    'config', (select to_jsonb(c) - 'id' from chop_config c),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pl.name, p.name), 'slug', pl.slug, 'out', p.out_round) order by coalesce(pl.name, p.name)), '[]')
                 from chop_people p left join players pl on pl.id = p.player_id),
    'rounds', (select coalesce(jsonb_agg(to_jsonb(r) order by r.n), '[]') from chop_rounds r),
    'replies', (select coalesce(jsonb_agg(jsonb_build_object('round', x.round, 'person', x.person, 'ord', x.ord, 'at', x.at) order by x.round, x.ord nulls last, x.at), '[]') from chop_replies x),
    'players', case when _chop_can() then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from players where not coalesce(is_team, false)) end
  );
$$;

-- Record a reply in the current round. The first one recorded is the next
-- Chopmaster.
create or replace function chop_reply(p_person bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r chop_rounds; got int;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  perform pg_advisory_xact_lock(hashtext('chop:' || r.n));
  if not exists (select 1 from chop_people where id = p_person and out_round is null) then raise exception 'They''re not still in'; end if;
  if exists (select 1 from chop_replies where round = r.n and person = p_person) then raise exception 'They''ve already replied'; end if;
  select count(*) into got from chop_replies where round = r.n;
  if got >= r.places then raise exception 'All % places are taken', r.places; end if;
  insert into chop_replies (round, person, ord)
  values (r.n, p_person, coalesce((select max(ord) from chop_replies where round = r.n), 0) + 1);
end $$;

-- Take a reply back (tapped by mistake). The ones after it move up.
create or replace function chop_unreply(p_person bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r chop_rounds; o int;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  perform pg_advisory_xact_lock(hashtext('chop:' || r.n));
  delete from chop_replies where round = r.n and person = p_person returning ord into o;
  if o is not null then update chop_replies set ord = ord - 1 where round = r.n and ord > o; end if;
end $$;

-- Make someone the first reply (and so the next Chopmaster).
create or replace function chop_make_first(p_person bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r chop_rounds; o int;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  perform pg_advisory_xact_lock(hashtext('chop:' || r.n));
  select ord into o from chop_replies where round = r.n and person = p_person;
  if not found then raise exception 'They haven''t replied this round'; end if;
  if o = 1 then return; end if;
  update chop_replies set ord = ord + 1 where round = r.n and ord is not null and (o is null or ord < o);
  update chop_replies set ord = 1 where round = r.n and person = p_person;
end $$;

-- Add someone (missed off, or a late entry) as still in.
create or replace function chop_add_person(p_name text, p_player uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare id bigint; nm text := trim(coalesce(p_name, ''));
begin
  perform _chop_check();
  if p_player is not null then select name into nm from players where players.id = p_player; end if;
  if nm = '' then raise exception 'Give them a name'; end if;
  if exists (select 1 from chop_people p left join players pl on pl.id = p.player_id
              where lower(coalesce(pl.name, p.name)) = lower(nm) or (p_player is not null and p.player_id = p_player)) then
    raise exception '% is already in Chopmaster', nm;
  end if;
  insert into chop_people (name, player_id) values (nm, p_player) returning chop_people.id into id;
  return id;
end $$;

-- Take someone out of the current round by hand (dropped out), or put them
-- back in.
create or replace function chop_set_out(p_person bigint, p_out boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r chop_rounds;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  if p_out then
    perform chop_unreply(p_person);
    update chop_people set out_round = r.n where id = p_person and out_round is null;
  else
    update chop_people set out_round = null where id = p_person and out_round = r.n;
  end if;
end $$;

-- Change the current round's window, places or Chopmaster.
create or replace function chop_edit_round(p_starts timestamptz, p_places int, p_chopmaster bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r chop_rounds; c chop_config;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  select * into c from chop_config;
  if p_places is null or p_places < 1 then raise exception 'At least 1 has to go through'; end if;
  if p_places < (select count(*) from chop_replies where round = r.n) then raise exception 'More than % have already replied', p_places; end if;
  if p_chopmaster is distinct from r.chopmaster then
    if p_chopmaster is not null and not exists (select 1 from chop_people where id = p_chopmaster and out_round is null) then
      raise exception 'The Chopmaster has to be someone still in';
    end if;
    -- The old Chopmaster's automatic place goes, the new one gets one.
    delete from chop_replies where round = r.n and person = r.chopmaster and ord is null;
    if p_chopmaster is not null then
      insert into chop_replies (round, person, ord) values (r.n, p_chopmaster, null) on conflict do nothing;
    end if;
  end if;
  update chop_rounds set starts_at = coalesce(p_starts, starts_at),
                         ends_at = coalesce(p_starts, starts_at) + make_interval(hours => c.window_hours),
                         places = p_places, chopmaster = p_chopmaster
   where n = r.n;
end $$;

-- End the round: everyone still in who didn't reply is out, and the next
-- round starts 4 hours after this window, with the first reply as
-- Chopmaster. After the last round in the schedule it's over.
create or replace function chop_close_round() returns int
language plpgsql security definer set search_path = public as $$
declare r chop_rounds; c chop_config; nxt int; first bigint; left_in int;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  perform pg_advisory_xact_lock(hashtext('chop:' || r.n));
  select * into c from chop_config;
  update chop_people p set out_round = r.n
   where p.out_round is null and not exists (select 1 from chop_replies x where x.round = r.n and x.person = p.id);
  update chop_rounds set closed_at = now() where n = r.n;
  select person into first from chop_replies where round = r.n order by ord nulls last, at limit 1;
  select count(*) into left_in from chop_people where out_round is null;
  nxt := c.schedule[r.n + 1];
  if nxt is not null and left_in > 1 then
    insert into chop_rounds (n, places, entrants, starts_at, ends_at, chopmaster)
    values (r.n + 1, least(nxt, greatest(left_in - 1, 1)), left_in,
            r.ends_at + make_interval(hours => c.break_hours),
            r.ends_at + make_interval(hours => c.break_hours + c.window_hours), first);
    if first is not null then insert into chop_replies (round, person, ord) values (r.n + 1, first, null); end if;
  end if;
  return r.n;
end $$;

-- Undo the last close, as long as nobody has replied in the new round.
create or replace function chop_undo_close() returns void
language plpgsql security definer set search_path = public as $$
declare last chop_rounds;
begin
  perform _chop_check();
  select * into last from chop_rounds where closed_at is not null order by n desc limit 1;
  if last.n is null then raise exception 'No round has been closed yet'; end if;
  if exists (select 1 from chop_replies where round = last.n + 1 and ord is not null) then raise exception 'Someone has already replied in round %', last.n + 1; end if;
  delete from chop_rounds where n = last.n + 1;
  update chop_people set out_round = null where out_round = last.n;
  update chop_rounds set closed_at = null where n = last.n;
end $$;

revoke all on function _chop_can(), _chop_check(), _chop_round() from public, anon, authenticated;
revoke all on function chop_reply(bigint), chop_unreply(bigint), chop_make_first(bigint), chop_add_person(text, uuid),
  chop_set_out(bigint, boolean), chop_edit_round(timestamptz, int, bigint), chop_close_round(), chop_undo_close() from public, anon;
grant execute on function chop_reply(bigint), chop_unreply(bigint), chop_make_first(bigint), chop_add_person(text, uuid),
  chop_set_out(bigint, boolean), chop_edit_round(timestamptz, int, bigint), chop_close_round(), chop_undo_close() to authenticated;
grant execute on function chop_state() to anon, authenticated;

-- Set up: Sam runs it. Round 1 was 4pm Christmas Day to 4am on Boxing Day,
-- Aidan Wood's window, 45 in and 40 through. 38 had replied when this was
-- set up, Ruben Parker first; the order of the rest isn't known.
insert into chop_config (schedule, drink) values
  ('{40,30,25,20,15,10,7,5,4,3,2}', '440ml of beer or cider, or a large glass of wine')
  on conflict (id) do nothing;
insert into chop_managers values ('1f50ce61-cfbb-4bf5-bfc3-8a4b26219450') on conflict do nothing;

do $$
declare nm text; pid uuid; aw bigint;
begin
  if exists (select 1 from chop_rounds) then return; end if;
  foreach nm in array array['Adam Butcher', 'Aidan Garratt', 'Aidan Wood', 'Alfie Mortimer', 'Barney Chaudhry', 'Dan Campbell',
    'Dan Wells', 'Danny Hartland', 'Ed Browne', 'Evan Buxton', 'Harvey Richards', 'Henry Gascoigne', 'Iwan James', 'Jack McKnight',
    'Jaimes Adkins', 'James Beer', 'Joe Hopkins', 'Joseph D''Ambrosio', 'Jude Cockin', 'Lewis Forrest', 'Liam English', 'Louis Healy',
    'Luke Davies', 'Luke Egan', 'Luke Lavery', 'Matt Hawkins', 'Matt Duke', 'Matt Watts', 'Mikey Guinness', 'Oli Makin',
    'Oli Graham', 'Oliver Nunn', 'Ruben Parker', 'Sam Oddy', 'Sam Tookey', 'Sam Wilkins', 'Will Brice', 'Zack Sefton'] loop
    select id into pid from players where name = nm;
    insert into chop_people (name, player_id) values (nm, pid);
  end loop;
  select id into aw from chop_people where name = 'Aidan Wood';
  insert into chop_rounds (n, places, entrants, starts_at, ends_at, chopmaster)
  values (1, 40, 45, '2026-12-25 16:00+00', '2026-12-26 04:00+00', aw);
  insert into chop_replies (round, person, ord, at)
  select 1, id, case when name = 'Ruben Parker' then 1 end, '2026-12-26 00:16+00' from chop_people;
end $$;
