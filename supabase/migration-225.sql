-- Profile pictures of accounts linked to a player, so the site can show a
-- player's own picture everywhere except trading cards (which only use a
-- photo a super admin has approved). Public, read-only.
create or replace function public.player_avatars()
returns table(slug text, path text) language sql stable security definer set search_path to 'public' as $$
  select p.slug, ap.avatar_path
    from accounts a
    join players p on p.id = a.player_id
    join account_profiles ap on ap.user_id = a.user_id
   where ap.avatar_path is not null and not coalesce(a.banned, false);
$$;
revoke all on function public.player_avatars() from public;
grant execute on function public.player_avatars() to anon, authenticated;
