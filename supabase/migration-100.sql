-- Win probability charts on finished matches are drawn from what the model
-- knew when the match started, not from today's figures.
--
-- Matches between two linked players already get that in model_snapshots
-- (snapshot_model, taken as the match goes live). This adds the same for
-- matches between typed-in names (friendlies, doubles, UDUK and Franny
-- games): the names_preview figures and the OoM list as they were.
-- Finished matches with no snapshot get one now, marked backfilled: they
-- can't be wound back, but they stop changing from here on.

create table if not exists public.preview_snapshots (
  match_id uuid primary key references public.matches(id) on delete cascade,
  taken_at timestamptz not null default now(),
  names jsonb,
  oom jsonb,
  backfilled boolean not null default false
);
alter table public.preview_snapshots enable row level security;
drop policy if exists "preview snapshots readable" on public.preview_snapshots;
create policy "preview snapshots readable" on public.preview_snapshots for select using (true);
grant select on public.preview_snapshots to anon, authenticated;

-- The OoM rows the page scores from (only players with points count).
create or replace function public.oom_pointed()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('player_name', o.player_name, 'rank', o.rank, 'total_points', o.total_points)), '[]'::jsonb)
    from oom_table() o where o.total_points > 0;
$function$;

create or replace function public.snapshot_names()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.status <> 'live' or old.status = 'live' then return null; end if;
  if exists (select 1 from model_snapshots where match_id = new.id) then return null; end if;   -- linked players: snapshot_model took one
  insert into preview_snapshots (match_id, names, oom) values (new.id, names_preview(new.id), oom_pointed())
  on conflict do nothing;
  return null;
exception when others then
  return null;   -- a failed snapshot must never stop a match starting
end $function$;

drop trigger if exists matches_names_snapshot on public.matches;
create trigger matches_names_snapshot after update of status on public.matches
  for each row execute function snapshot_names();

-- Backfill finished, scored matches with no snapshot of either kind. Kept out
-- of model_snapshots so the model's own checks only ever see real ones.
insert into public.preview_snapshots (match_id, names, oom, backfilled)
select m.id, names_preview(m.id), oom_pointed(), true
  from matches m
 where m.status = 'complete'
   and exists (select 1 from visits v where v.match_id = m.id)
   and not exists (select 1 from model_snapshots s where s.match_id = m.id)
on conflict do nothing;
