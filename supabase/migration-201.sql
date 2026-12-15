-- Account profiles: link requests and photo submissions.
--
-- Someone whose account isn't linked to a player can ask to be linked to
-- one, and someone who is linked can send in a photo for their order of
-- merit profile and cards. Both wait for a super admin.
--
-- Photos go into the private photo-submissions bucket, in a folder named
-- after the account. On approval the super admin page copies the file into
-- the public player-photos bucket and records it in player_photos, which the
-- site reads to swap in the new photo.

create table public.account_link_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index account_link_requests_one on public.account_link_requests (user_id) where status = 'pending';

create table public.photo_submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index photo_submissions_one on public.photo_submissions (user_id) where status = 'pending';

create table public.player_photos (
  player_id uuid primary key references public.players (id) on delete cascade,
  url text not null,
  updated_at timestamptz not null default now()
);

alter table public.account_link_requests enable row level security;
alter table public.photo_submissions enable row level security;
alter table public.player_photos enable row level security;
create policy "public read" on public.player_photos for select using (true);

-- Storage: submissions are private (the sender and super admins can read
-- them), approved photos are public.
insert into storage.buckets (id, name, public) values ('photo-submissions', 'photo-submissions', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('player-photos', 'player-photos', true) on conflict (id) do nothing;

create policy "send own photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'photo-submissions' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read own or super" on storage.objects for select to authenticated
  using (bucket_id = 'photo-submissions' and ((storage.foldername(name))[1] = auth.uid()::text or (select public.is_super())));
create policy "super clears submissions" on storage.objects for delete to authenticated
  using (bucket_id = 'photo-submissions' and (select public.is_super()));
create policy "super adds player photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'player-photos' and (select public.is_super()));
create policy "super changes player photos" on storage.objects for update to authenticated
  using (bucket_id = 'player-photos' and (select public.is_super()));
create policy "super removes player photos" on storage.objects for delete to authenticated
  using (bucket_id = 'player-photos' and (select public.is_super()));

-- The account's player, and anything it has waiting.
create or replace function public.my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); pid uuid;
begin
  if uid is null then return null; end if;
  select player_id into pid from accounts where user_id = uid;
  return jsonb_build_object(
    'player', (select jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'photo', ph.url)
                 from players p left join player_photos ph on ph.player_id = p.id where p.id = pid),
    'link_request', (select jsonb_build_object('id', r.id, 'player_id', r.player_id, 'name', p.name, 'created_at', r.created_at)
                       from account_link_requests r join players p on p.id = r.player_id
                      where r.user_id = uid and r.status = 'pending'),
    'last_link', (select jsonb_build_object('status', r.status, 'name', p.name, 'decided_at', r.decided_at)
                    from account_link_requests r join players p on p.id = r.player_id
                   where r.user_id = uid and r.status != 'pending' order by r.decided_at desc limit 1),
    'photo_request', (select jsonb_build_object('id', s.id, 'path', s.path, 'created_at', s.created_at)
                        from photo_submissions s where s.user_id = uid and s.status = 'pending'),
    'last_photo', (select jsonb_build_object('status', s.status, 'decided_at', s.decided_at)
                     from photo_submissions s where s.user_id = uid and s.status != 'pending' order by s.decided_at desc limit 1));
end $function$;

-- Players no account is linked to, for the request list.
create or replace function public.unlinked_players()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]')
    from players p
   where not coalesce(p.is_team, false)
     and not exists (select 1 from accounts a where a.player_id = p.id);
$function$;

create or replace function public.account_request_link(p_player uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from accounts where user_id = uid) then raise exception 'Log in first'; end if;
  if exists (select 1 from accounts where user_id = uid and player_id is not null) then raise exception 'Your account is already linked to a player'; end if;
  if not exists (select 1 from players where id = p_player and not coalesce(is_team, false)) then raise exception 'That player isn''t on the list'; end if;
  if exists (select 1 from accounts where player_id = p_player) then raise exception 'Another account is already linked to that player'; end if;
  delete from account_link_requests where user_id = uid and status = 'pending';
  insert into account_link_requests (user_id, player_id) values (uid, p_player);
end $function$;

create or replace function public.account_cancel_link()
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from account_link_requests where user_id = auth.uid() and status = 'pending';
$function$;

-- Called once the file is uploaded. A new photo replaces one still waiting;
-- the page deletes the old file.
create or replace function public.account_submit_photo(p_path text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); pid uuid;
begin
  if uid is null then raise exception 'Log in first'; end if;
  select player_id into pid from accounts where user_id = uid;
  if pid is null then raise exception 'Link your account to a player first'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) != uid::text then raise exception 'That photo isn''t yours'; end if;
  delete from photo_submissions where user_id = uid and status = 'pending';
  insert into photo_submissions (user_id, player_id, path) values (uid, pid, p_path);
end $function$;

create or replace function public.account_cancel_photo()
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v text;
begin
  delete from photo_submissions where user_id = auth.uid() and status = 'pending' returning path into v;
  return v;
end $function$;

-- Super admins: what's waiting, and deciding it.
create or replace function public.super_profile_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return jsonb_build_object(
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'user_id', r.user_id, 'account', a.display_name, 'email', a.email,
               'player_id', r.player_id, 'player', p.name, 'slug', p.slug, 'created_at', r.created_at) order by r.created_at)
               from account_link_requests r join accounts a on a.user_id = r.user_id join players p on p.id = r.player_id
              where r.status = 'pending'), '[]'),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'account', a.display_name, 'player_id', s.player_id,
               'player', p.name, 'slug', p.slug, 'path', s.path, 'current', ph.url, 'created_at', s.created_at) order by s.created_at)
               from photo_submissions s join accounts a on a.user_id = s.user_id join players p on p.id = s.player_id
               left join player_photos ph on ph.player_id = s.player_id
              where s.status = 'pending'), '[]'));
end $function$;

create or replace function public.super_decide_link(p_id bigint, p_approve boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r account_link_requests;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select * into r from account_link_requests where id = p_id and status = 'pending' for update;
  if r.id is null then raise exception 'That request has gone'; end if;
  if p_approve then
    if exists (select 1 from accounts where player_id = r.player_id and user_id != r.user_id) then
      raise exception 'Another account is already linked to that player';
    end if;
    update accounts set player_id = r.player_id where user_id = r.user_id;
  end if;
  update account_link_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now() where id = p_id;
end $function$;

-- p_url is the public address of the copy the page made in player-photos.
create or replace function public.super_decide_photo(p_id bigint, p_approve boolean, p_url text default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare s photo_submissions;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select * into s from photo_submissions where id = p_id and status = 'pending' for update;
  if s.id is null then raise exception 'That photo has gone'; end if;
  if p_approve then
    if coalesce(p_url, '') = '' then raise exception 'No photo to use'; end if;
    insert into player_photos (player_id, url) values (s.player_id, p_url)
    on conflict (player_id) do update set url = excluded.url, updated_at = now();
  end if;
  update photo_submissions set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now() where id = p_id;
  return s.path;
end $function$;

-- Super admins can also take an uploaded photo off a player, which puts the
-- site's own photo back.
create or replace function public.super_remove_player_photo(p_player uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  delete from player_photos where player_id = p_player;
end $function$;

revoke all on function public.my_profile(), public.unlinked_players(), public.account_request_link(uuid), public.account_cancel_link(),
  public.account_submit_photo(text), public.account_cancel_photo(), public.super_profile_requests(),
  public.super_decide_link(bigint, boolean), public.super_decide_photo(bigint, boolean, text), public.super_remove_player_photo(uuid) from public, anon;
grant execute on function public.my_profile(), public.unlinked_players(), public.account_request_link(uuid), public.account_cancel_link(),
  public.account_submit_photo(text), public.account_cancel_photo(), public.super_profile_requests(),
  public.super_decide_link(bigint, boolean), public.super_decide_photo(bigint, boolean, text), public.super_remove_player_photo(uuid) to authenticated;
