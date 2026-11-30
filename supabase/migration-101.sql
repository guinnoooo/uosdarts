-- Group stages: points by group finishing position, and PCs that run with
-- groups send everyone who doesn't qualify into their Europa.
--
-- tournament_players.group_pos is each player's final place in their group,
-- saved by the admin page when it draws the knockout from the groups (the
-- same table it uses to pick the qualifiers).
--
-- OoM points: anyone who never reached the knockout scores the schedule's
-- 'group_<place>' value if there is one, otherwise 'groups' as before.

alter table public.tournament_players add column if not exists group_pos integer;

create or replace function public.admin_award_points(p_tournament uuid, p_event_key text, p_event_name text DEFAULT NULL::text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  t tournaments;
  ko_rounds int;
  final_winner uuid;
  sched jsonb;
  n int := 0;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into t from tournaments where id = p_tournament;
  if not found then raise exception 'Tournament not found'; end if;
  if not t.counts_for_oom then
    delete from oom_points where tournament_id = p_tournament;
    return 0;
  end if;
  if p_event_key is null or btrim(p_event_key) = '' then
    raise exception 'Give the event a key, for example pc8';
  end if;

  sched := t.points_schedule;
  select coalesce(max(round), 0) into ko_rounds
    from matches where tournament_id = p_tournament and stage = 'knockout';
  select winner_id into final_winner
    from matches
   where tournament_id = p_tournament and stage = 'knockout' and round = ko_rounds
   limit 1;

  delete from oom_points where tournament_id = p_tournament;

  insert into oom_points (player_id, season, event_key, event_name, points, reached,
                          tournament_id, is_pc, is_major)
  select
    tp.player_id, t.season, btrim(p_event_key), coalesce(p_event_name, t.name),
    case when reach.key = 'groups'
         then coalesce((sched ->> ('group_' || tp.group_pos))::numeric, (sched ->> 'groups')::numeric, 0)
         else coalesce((sched ->> reach.key)::numeric, 0) end,
    reach.key,
    p_tournament, t.is_pc, t.is_major
  from tournament_players tp
  cross join lateral (
    select case
      when final_winner is not null and tp.player_id = final_winner then 'winner'
      else coalesce(
        round_key(
          (select max(m.round) from matches m
            where m.tournament_id = p_tournament and m.stage = 'knockout'
              and m.status = 'complete'
              and (m.player1_id = tp.player_id or m.player2_id = tp.player_id)),
          ko_rounds),
        'groups')
    end as key
  ) reach
  where tp.tournament_id = p_tournament;

  get diagnostics n = row_count;
  return n;
end $function$;

-- Saves everyone's group finishing place (p_places: [{player_id, pos}]) and,
-- for a PC, puts everyone who didn't qualify into its Europa, as long as the
-- Europa hasn't been drawn. Returns how many went into the Europa.
create or replace function public.admin_group_places(p_tournament uuid, p_places jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  t tournaments;
  eu uuid;
  n int := 0;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into t from tournaments where id = p_tournament;
  if not found then raise exception 'Tournament not found'; end if;

  update tournament_players tp set group_pos = (x->>'pos')::int
    from jsonb_array_elements(p_places) x
   where tp.tournament_id = p_tournament and tp.player_id = (x->>'player_id')::uuid;

  if not t.is_pc then return 0; end if;
  select id into eu from tournaments
   where parent_id = p_tournament and status = 'upcoming' and deleted_at is null;
  if eu is null or exists (select 1 from matches where tournament_id = eu) then return 0; end if;

  delete from tournament_players e
   using tournament_players tp
   where e.tournament_id = eu and tp.tournament_id = p_tournament and tp.player_id = e.player_id
     and tp.group_pos <= t.advance_per_group;
  insert into tournament_players (tournament_id, player_id)
  select eu, tp.player_id from tournament_players tp
   where tp.tournament_id = p_tournament and tp.group_pos > t.advance_per_group
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.admin_group_places(uuid, jsonb) from public, anon;
grant execute on function public.admin_group_places(uuid, jsonb) to authenticated;

-- A player with no knockout match (out in the groups) has no round. This
-- used to fall through to 'last_64', so group-stage exits were scored as
-- last 64 rather than by their group place.
create or replace function public.round_key(p_round integer, p_total integer)
 returns text
 language sql
 immutable
as $function$
  select case when p_round is null then null else case p_total - p_round
    when 0 then 'final'
    when 1 then 'semi'
    when 2 then 'quarter'
    when 3 then 'last_16'
    when 4 then 'last_32'
    else 'last_64'
  end end
$function$;
