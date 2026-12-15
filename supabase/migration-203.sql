-- Tighter photo uploads.
--
-- Anonymous sessions (the scoring pages make one for anyone) count as
-- "authenticated" to storage, so the upload rule let any visitor put files
-- in their own folder, of any size or type, as many as they liked. Now:
-- * only a logged-in account that's linked to a player and not blocked can
--   upload, and only while it has fewer than 3 files there;
-- * both buckets take JPEG, PNG or WebP only, up to 5MB (the page shrinks
--   photos to about 300KB before sending).

update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id in ('photo-submissions', 'player-photos');

create or replace function public._photo_upload_ok()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (select 1 from accounts a where a.user_id = auth.uid() and a.player_id is not null and not a.banned)
     and (select count(*) from storage.objects o
           where o.bucket_id = 'photo-submissions' and (storage.foldername(o.name))[1] = auth.uid()::text) < 3;
$function$;
revoke all on function public._photo_upload_ok() from public, anon;
grant execute on function public._photo_upload_ok() to authenticated;

drop policy "send own photo" on storage.objects;
create policy "send own photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'photo-submissions' and (storage.foldername(name))[1] = auth.uid()::text and (select public._photo_upload_ok()));
