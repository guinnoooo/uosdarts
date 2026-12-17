-- Profiles: a banner picture, a bio and hometown, up to three pinned cards
-- and one pinned match for each account. Anyone can look at a profile
-- (profile_view); only the owner changes theirs. Banners go live without
-- approval, and super admins can take one down.

create table if not exists public.account_profiles (
  user_id uuid primary key references public.accounts(user_id) on delete cascade,
  bio text check (char_length(bio) <= 200),
  hometown text check (char_length(hometown) <= 40),
  banner_path text,
  pinned_cards text[] not null default '{}' check (cardinality(pinned_cards) <= 3),
  pinned_match uuid references public.matches(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.account_profiles enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-banners', 'profile-banners', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- A real (confirmed, unblocked) account, with fewer than 3 banner files.
create or replace function public._banner_upload_ok() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from accounts a where a.user_id = auth.uid() and not a.banned)
     and (select count(*) from storage.objects o where o.bucket_id = 'profile-banners' and (storage.foldername(o.name))[1] = auth.uid()::text) < 3;
$$;
revoke all on function public._banner_upload_ok() from public, anon;
grant execute on function public._banner_upload_ok() to authenticated;

drop policy if exists "send own banner" on storage.objects;
create policy "send own banner" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-banners' and (storage.foldername(name))[1] = auth.uid()::text and (select public._banner_upload_ok()));
drop policy if exists "clear own banner" on storage.objects;
create policy "clear own banner" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-banners' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "super clears banners" on storage.objects;
create policy "super clears banners" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-banners' and (select public.is_super()));

-- Everything a profile shows. p_name is the account's username; null means
-- your own.
create or replace function public.profile_view(p_name text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare a accounts; pr account_profiles;
begin
  if p_name is null then
    select * into a from accounts where user_id = auth.uid();
  else
    select * into a from accounts where lower(display_name) = lower(trim(p_name));
  end if;
  if a.user_id is null then return null; end if;
  select * into pr from account_profiles where user_id = a.user_id;
  return jsonb_build_object(
    'name', a.display_name,
    'joined', a.created_at,
    'me', a.user_id = auth.uid(),
    'bio', pr.bio,
    'hometown', pr.hometown,
    'banner', pr.banner_path,
    'player', (select jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'photo', ph.url)
                 from players p left join player_photos ph on ph.player_id = p.id where p.id = a.player_id),
    'cards_owned', (select count(distinct cp.card_id) from card_pulls cp join card_catalogue c on c.id = cp.card_id and c.active where cp.user_id = a.user_id),
    'cards_total', (select count(*) from card_catalogue where active),
    'cards', coalesce((select jsonb_agg(x order by array_position(pr.pinned_cards, x.id)) from (
        select c.id, c.kind, c.player_slug, c.name, c.info, c.print_run,
               (array_agg(cp.serial order by cp.serial) filter (where cp.serial is not null))[1] as serial,
               coalesce(max(cp.prestige), 0)::int as prestige
          from card_catalogue c join card_pulls cp on cp.card_id = c.id and cp.user_id = a.user_id
         where c.id = any (coalesce(pr.pinned_cards, '{}'))
         group by c.id) x), '[]'::jsonb),
    'match', (select jsonb_build_object(
                 'id', m.id, 'event', case when coalesce(t.is_friendly, false) then 'Friendly' else t.name end,
                 'round', m.round, 'at', coalesce(m.finished_at, m.updated_at),
                 'p1', coalesce(p1.name, m.p1_name), 'p2', coalesce(p2.name, m.p2_name),
                 'p1_slug', p1.slug, 'p2_slug', p2.slug,
                 'p1_legs', m.p1_legs, 'p2_legs', m.p2_legs, 'p1_sets', m.p1_sets, 'p2_sets', m.p2_sets, 'sets', coalesce(m.sets_to_win, 0) > 0,
                 'p1_avg', (select round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2) from visits v where v.match_id = m.id and v.player = 1),
                 'p2_avg', (select round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2) from visits v where v.match_id = m.id and v.player = 2),
                 'winner', match_winner_side(m))
                from matches m join tournaments t on t.id = m.tournament_id and t.deleted_at is null
                left join players p1 on p1.id = coalesce(m.player1_id, m.counted_p1_id)
                left join players p2 on p2.id = coalesce(m.player2_id, m.counted_p2_id)
               where m.id = pr.pinned_match and m.status = 'complete'));
end $$;
grant execute on function public.profile_view(text) to anon, authenticated;

create or replace function public.profile_save(p_bio text, p_hometown text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid();
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  insert into account_profiles (user_id, bio, hometown)
  values (uid, nullif(left(trim(p_bio), 200), ''), nullif(left(trim(p_hometown), 40), ''))
  on conflict (user_id) do update set bio = excluded.bio, hometown = excluded.hometown, updated_at = now();
end $$;

-- Sets (or with null, clears) the banner. Returns the old file so the page
-- can delete it.
create or replace function public.profile_set_banner(p_path text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); old text;
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  if p_path is not null and (p_path not like uid::text || '/%' or not exists (
       select 1 from storage.objects o where o.bucket_id = 'profile-banners' and o.name = p_path)) then
    raise exception 'Upload the picture first';
  end if;
  select banner_path into old from account_profiles where user_id = uid;
  insert into account_profiles (user_id, banner_path) values (uid, p_path)
  on conflict (user_id) do update set banner_path = excluded.banner_path, updated_at = now();
  return case when old is distinct from p_path then old end;
end $$;

create or replace function public.profile_pin_cards(p_cards text[]) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); ids text[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  select coalesce(array_agg(x order by o), '{}') into ids
    from (select distinct on (x) x, o from unnest(coalesce(p_cards, '{}')) with ordinality u(x, o) order by x, o) d;
  if cardinality(ids) > 3 then raise exception 'Pin up to 3 cards'; end if;
  if exists (select 1 from unnest(ids) x where not exists (select 1 from card_pulls cp where cp.user_id = uid and cp.card_id = x)) then
    raise exception 'You can only pin cards you own';
  end if;
  insert into account_profiles (user_id, pinned_cards) values (uid, ids)
  on conflict (user_id) do update set pinned_cards = excluded.pinned_cards, updated_at = now();
end $$;

create or replace function public.profile_pin_match(p_match uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid();
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  if p_match is not null and not exists (
       select 1 from matches m join tournaments t on t.id = m.tournament_id and t.deleted_at is null
        where m.id = p_match and m.status = 'complete') then
    raise exception 'That match isn''t finished, or doesn''t exist';
  end if;
  insert into account_profiles (user_id, pinned_match) values (uid, p_match)
  on conflict (user_id) do update set pinned_match = excluded.pinned_match, updated_at = now();
end $$;

-- Super admins can take a banner down. Returns the file to delete.
create or replace function public.super_clear_banner(p_name text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid; old text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select user_id into uid from accounts where lower(display_name) = lower(trim(p_name));
  select banner_path into old from account_profiles where user_id = uid;
  update account_profiles set banner_path = null, updated_at = now() where user_id = uid;
  return old;
end $$;

-- The username of the account linked to a player, for a link from the
-- player page to the profile.
create or replace function public.player_account_name(p_slug text) returns text
language sql stable security definer set search_path to 'public' as $$
  select a.display_name from accounts a join players p on p.id = a.player_id where p.slug = p_slug;
$$;
grant execute on function public.player_account_name(text) to anon, authenticated;

revoke all on function public.profile_save(text, text), public.profile_set_banner(text), public.profile_pin_cards(text[]),
  public.profile_pin_match(uuid), public.super_clear_banner(text) from public, anon;
grant execute on function public.profile_save(text, text), public.profile_set_banner(text), public.profile_pin_cards(text[]),
  public.profile_pin_match(uuid), public.super_clear_banner(text) to authenticated;
