-- Team of the Week cards.
--
-- When a PC finishes, its four semi-finalists (or better) get a Team of the
-- Week card each: the winner, the runner-up and the two beaten semi-
-- finalists. The cards are unnumbered and only drop in packs from the PC
-- until the end of that Sunday (UK time); after that they stay in people's
-- collections but stop dropping. info holds the PC number, how far they got,
-- and the window (from, to).
--
-- Making the cards can never get in the way of finishing a PC: the trigger
-- catches any error and only logs a warning.

alter table public.card_catalogue drop constraint card_catalogue_kind_check;
alter table public.card_catalogue add constraint card_catalogue_kind_check check (kind = any (array[
  'base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location',
  'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw']));

-- Weight and quick sell price, editable on the drop rates page.
insert into public.card_odds (key, grp, label, sort, value, default_value) values
  ('chase_totw', 'chase', 'Team of the Week', 4, 16, 16),
  ('qs_totw', 'quicksell', 'Team of the Week', 7, 200, 200)
on conflict (key) do nothing;
update public.card_odds o set sort = x.sort
  from (values
    ('chase_stage-winner', 1), ('chase_alt-art', 2), ('chase_full-art', 3), ('chase_totw', 4), ('chase_committee', 5),
    ('chase_moments', 6), ('chase_location', 7), ('chase_signature', 8), ('chase_captain', 9),
    ('chase_rivalry', 10), ('chase_legend', 11), ('chase_one-of-one', 12),
    ('qs_base', 1), ('qs_foil', 2), ('qs_holo', 3), ('qs_stage-winner', 4), ('qs_alt-art', 5),
    ('qs_full-art', 6), ('qs_totw', 7), ('qs_committee', 8), ('qs_moments', 9), ('qs_location', 10), ('qs_signature', 11),
    ('qs_captain', 12), ('qs_rivalry', 13), ('qs_legend', 14), ('qs_one-of-one', 15), ('qs_tribute', 16),
    ('qs_special', 17)
  ) as x(key, sort)
 where o.key = x.key;

create or replace function public.card_totw_create(p_tournament uuid)
returns int
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  t tournaments;
  fin int;
  v_to timestamptz;
  n int;
begin
  select * into t from tournaments where id = p_tournament;
  if t.id is null or not t.is_pc or t.status != 'complete' or t.deleted_at is not null or t.is_doubles then return 0; end if;
  select max(round) into fin from matches where tournament_id = t.id and stage = 'knockout';
  if fin is null or fin < 2 then return 0; end if;
  -- The end of the Sunday of the PC's week, UK time.
  v_to := ((date_trunc('week', t.starts_at at time zone 'Europe/London') + interval '7 days') - interval '1 second') at time zone 'Europe/London';
  with last4 as (
    select m.round, m.winner_id, p.id as player_id
      from matches m
      cross join lateral (values (m.player1_id), (m.player2_id)) p(id)
     where m.tournament_id = t.id and m.stage = 'knockout' and m.round in (fin, fin - 1) and p.id is not null
  ), placed as (
    select distinct on (player_id) player_id,
           case when round = fin and winner_id = player_id then 'winner'
                when round = fin then 'runner-up'
                else 'semi-final' end as result
      from last4
     order by player_id, round desc
  )
  insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
  select 'totw:' || pl.slug || '--pc' || t.pc_number, 'totw', pl.slug, pl.name,
         jsonb_build_object('season', 2, 'pc', t.pc_number, 'result', x.result, 'from', t.starts_at, 'to', v_to),
         null, true
    from placed x join players pl on pl.id = x.player_id
   where not coalesce(pl.is_team, false) and pl.slug is not null
  on conflict (id) do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.card_totw_create(uuid) from public, anon, authenticated;

create or replace function public.tournaments_totw()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.is_pc and new.status = 'complete' and old.status is distinct from 'complete' then
    begin
      perform card_totw_create(new.id);
    exception when others then
      raise warning 'Team of the Week cards not made for %: %', new.name, sqlerrm;
    end;
  end if;
  return new;
end $function$;

drop trigger if exists tournaments_totw on public.tournaments;
create trigger tournaments_totw after update of status on public.tournaments
  for each row execute function public.tournaments_totw();

-- Packs: Team of the Week cards only drop inside their week, and the drop
-- rates page only counts the ones dropping now.
do $$
declare d text;
begin
  select pg_get_functiondef('public.card_open_pack'::regproc) into d;
  if position('''full-art'', ''alt-art'', ''special'') and cc.player_slug != all (v_used)' in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(d, '''full-art'', ''alt-art'', ''special'') and cc.player_slug != all (v_used)',
    '''full-art'', ''alt-art'', ''special'', ''totw'') and cc.player_slug != all (v_used)
             and (cc.kind != ''totw'' or now() between (cc.info->>''from'')::timestamptz and (cc.info->>''to'')::timestamptz)');

  select pg_get_functiondef('public.card_get_odds'::regproc) into d;
  if position('where active and (print_run is null' in d) = 0 then raise exception 'card_get_odds has changed'; end if;
  execute replace(d, 'where active and (print_run is null',
    'where active and (kind != ''totw'' or now() between (info->>''from'')::timestamptz and (info->>''to'')::timestamptz) and (print_run is null');
end $$;

-- This week's: PC 11.
select public.card_totw_create(id) from public.tournaments where is_pc and pc_number = 11 and deleted_at is null and status = 'complete';
