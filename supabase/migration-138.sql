-- Doubles tournaments.
--
-- A doubles team is a player row of its own (players.is_team), with its two
-- members in team_members. The same pair keeps the same team row from one
-- event to the next. Because a team is a player, everything that already
-- works for singles works for doubles without a second code path: the draw,
-- groups, the knockout, scoring, the bracket, match odds, winner odds and
-- betting. The darts a team throws count for the team, never for either
-- member, so doubles leaves everyone's own averages and stats alone.
--
-- A team's provisional average is the mean of its members' averages (their
-- site average once they have 300 darts, otherwise their provisional one),
-- so a new pair is priced from day one. It's refreshed each time the pair is
-- entered.
--
-- Doubles events never count for the order of merit, the PC order of merit
-- or fantasy (a check on tournaments), and teams are kept out of the
-- trading card roster.

alter table public.players add column if not exists is_team boolean not null default false;
alter table public.players add column if not exists team_members uuid[];
create unique index if not exists players_team_members_key on public.players (team_members) where is_team;

alter table public.tournaments add column if not exists is_doubles boolean not null default false;
alter table public.tournaments drop constraint if exists tournaments_doubles_no_oom;
alter table public.tournaments add constraint tournaments_doubles_no_oom
  check (not is_doubles or (not counts_for_oom and not is_pc and not is_major));

-- Makes (or finds) the team for two players and returns its player id.
create or replace function public.admin_make_team(p_a uuid, p_b uuid)
returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare
  a players;
  b players;
  ids uuid[];
  tid uuid;
  strength numeric;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if p_a is null or p_b is null or p_a = p_b then raise exception 'A team needs two different players'; end if;
  select * into a from players where id = p_a;
  select * into b from players where id = p_b;
  if a.id is null or b.id is null then raise exception 'Player not found'; end if;
  if a.is_team or b.is_team then raise exception 'A team can''t be part of another team'; end if;
  ids := case when p_a < p_b then array[p_a, p_b] else array[p_b, p_a] end;

  select avg(s) into strength from (
    select case when coalesce(x.darts, 0) >= 300 and x.avg ~ '^[0-9.]+$' then x.avg::numeric
                when p.provisional_avg is not null then p.provisional_avg
                when coalesce(x.darts, 0) > 0 and x.avg ~ '^[0-9.]+$' then x.avg::numeric
           end as s
      from players p left join player_averages_for(ids) x on x.player_id = p.id
     where p.id = any (ids)) z;

  select id into tid from players where is_team and team_members = ids;
  if tid is null then
    insert into players (name, is_team, team_members, provisional_avg)
    values (least(a.name, b.name) || ' & ' || greatest(a.name, b.name), true, ids, round(strength, 2))
    returning id into tid;
  else
    update players set provisional_avg = coalesce(round(strength, 2), provisional_avg) where id = tid;
  end if;
  return tid;
end $function$;
revoke all on function public.admin_make_team(uuid, uuid) from public, anon;
grant execute on function public.admin_make_team(uuid, uuid) to authenticated;

-- Teams don't get trading cards.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public._card_sync_roster'::regproc);
  if position('where p.slug is not null' in d) = 0 then raise exception '_card_sync_roster has changed; update this migration'; end if;
  execute replace(d, 'where p.slug is not null', 'where p.slug is not null and not p.is_team');
end $do$;
