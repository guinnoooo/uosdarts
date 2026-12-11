-- Speed.
--
-- 1. Every public table had an "admin write" policy covering ALL actions,
--    reads included, so each row anyone read (and each live-score change
--    sent out over realtime) also ran is_admin(). It's split into insert,
--    update and delete, with is_admin() worked out once per query. Admins
--    still see deleted tournaments, and provisional draws, through the read
--    policies, so nothing anyone can see or do changes.
-- 2. Indexes on foreign keys the market and pack history look up by.
-- 3. player_averages() read every visit ever thrown each time it was asked
--    (about a quarter of a second). The answer is now kept in a table and
--    rebuilt by the model cache job, which already runs every 30 seconds
--    and only rebuilds when a visit or match has changed (or every 10
--    minutes). The live version is still there for that rebuild.

do $$
declare t text;
begin
  foreach t in array array['legs', 'matches', 'oom_points', 'players', 'tournament_players', 'tournaments', 'visits'] loop
    execute format('drop policy "admin write" on public.%I', t);
    execute format('create policy "admin insert" on public.%I for insert with check ((select is_admin()))', t);
    execute format('create policy "admin update" on public.%I for update using ((select is_admin())) with check ((select is_admin()))', t);
    execute format('create policy "admin delete" on public.%I for delete using ((select is_admin()))', t);
  end loop;
end $$;

-- Admins could see deleted tournaments through "admin write"; keep that.
drop policy "public read" on public.tournaments;
create policy "public read" on public.tournaments for select using ((select is_admin()) or deleted_at is null);

create index if not exists card_listings_seller on public.card_listings (seller);
create index if not exists card_listings_bidder on public.card_listings (bidder);
create index if not exists card_listings_buyer on public.card_listings (buyer);
create index if not exists card_pack_log_user on public.card_pack_log (user_id);
create index if not exists futures_markets_category on public.futures_markets (category_id);
create index if not exists chat_reactions_user on public.chat_reactions (user_id);

create table public.player_averages_cache (
  player_id uuid primary key,
  player_slug text,
  darts int,
  avg text,
  first9 text,
  dbl_pct text
);
alter table public.player_averages_cache enable row level security;

alter function public.player_averages() rename to _player_averages_live;
revoke all on function public._player_averages_live() from public, anon, authenticated;

create or replace function public._player_averages_refresh()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  delete from player_averages_cache;
  insert into player_averages_cache select * from _player_averages_live();
end $function$;
revoke all on function public._player_averages_refresh() from public, anon, authenticated;

create or replace function public.player_averages()
returns table(player_id uuid, player_slug text, darts integer, avg text, first9 text, dbl_pct text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if exists (select 1 from player_averages_cache) then
    return query select c.player_id, c.player_slug, c.darts, c.avg, c.first9, c.dbl_pct from player_averages_cache c;
  else
    return query select * from _player_averages_live();
  end if;
end $function$;
grant execute on function public.player_averages() to anon, authenticated;

create or replace function public.refresh_model_cache(p_force boolean default false)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare vm bigint; mm timestamptz; meta model_cache_meta;
begin
  select max(id) into vm from visits;
  select max(updated_at) into mm from matches;
  select * into meta from model_cache_meta where id = 1;
  if not p_force and meta.refreshed_at > now() - interval '10 minutes'
     and meta.visit_mark is not distinct from vm and meta.match_mark is not distinct from mm then return; end if;
  if not pg_try_advisory_xact_lock(hashtext('model_cache')) then return; end if;
  delete from model_cache;
  insert into model_cache select * from model_live((select array_agg(id) from players));
  -- The averages ride along. If they fail, the model still refreshes.
  begin
    perform _player_averages_refresh();
  exception when others then
    raise warning 'player averages not refreshed: %', sqlerrm;
  end;
  insert into model_cache_meta (id, refreshed_at, visit_mark, match_mark) values (1, now(), vm, mm)
  on conflict (id) do update set refreshed_at = excluded.refreshed_at, visit_mark = excluded.visit_mark, match_mark = excluded.match_mark;
end $function$;

select public._player_averages_refresh();
