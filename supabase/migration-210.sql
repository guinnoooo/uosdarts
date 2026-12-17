-- A profile picture of your own, separate from your player's photo. It goes
-- live straight away on your profile; the same picture also goes to a super
-- admin (photo_submissions, as before) to become your player photo on cards
-- and the order of merit.

alter table public.account_profiles add column if not exists avatar_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public._avatar_upload_ok() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from accounts a where a.user_id = auth.uid() and not a.banned)
     and (select count(*) from storage.objects o where o.bucket_id = 'profile-avatars' and (storage.foldername(o.name))[1] = auth.uid()::text) < 3;
$$;
revoke all on function public._avatar_upload_ok() from public, anon;
grant execute on function public._avatar_upload_ok() to authenticated;

drop policy if exists "send own avatar" on storage.objects;
create policy "send own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text and (select public._avatar_upload_ok()));
drop policy if exists "clear own avatar" on storage.objects;
create policy "clear own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "super clears avatars" on storage.objects;
create policy "super clears avatars" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-avatars' and (select public.is_super()));

-- Sets (or with null, clears) your profile picture. Returns the old file.
create or replace function public.profile_set_avatar(p_path text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); old text;
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  if p_path is not null and (p_path not like uid::text || '/%' or not exists (
       select 1 from storage.objects o where o.bucket_id = 'profile-avatars' and o.name = p_path)) then
    raise exception 'Upload the picture first';
  end if;
  select avatar_path into old from account_profiles where user_id = uid;
  insert into account_profiles (user_id, avatar_path) values (uid, p_path)
  on conflict (user_id) do update set avatar_path = excluded.avatar_path, updated_at = now();
  return case when old is distinct from p_path then old end;
end $$;

create or replace function public.super_clear_avatar(p_name text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid; old text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select user_id into uid from accounts where lower(display_name) = lower(trim(p_name));
  select avatar_path into old from account_profiles where user_id = uid;
  update account_profiles set avatar_path = null, updated_at = now() where user_id = uid;
  return old;
end $$;

revoke all on function public.profile_set_avatar(text), public.super_clear_avatar(text) from public, anon;
grant execute on function public.profile_set_avatar(text), public.super_clear_avatar(text) to authenticated;

-- profile_view gains the picture.
do $t$
declare d text; n text;
begin
  d := pg_get_functiondef('public.profile_view(text,text)'::regprocedure);
  n := replace(d, $$'banner', pr.banner_path,$$, $$'banner', pr.banner_path,
    'avatar', pr.avatar_path,$$);
  if n = d then raise exception 'pattern not found'; end if;
  execute n;
end $t$;
