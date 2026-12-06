-- Super admins can delete a blocked account for good: the login, the
-- account, its bets, fantasy team and trading cards all go. Only blocked
-- accounts, never an admin's, and never your own.

create or replace function public.super_delete_account(p_user uuid)
returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_user = auth.uid() then raise exception 'You can''t delete your own account'; end if;
  if exists (select 1 from admins where user_id = p_user) then raise exception 'That account is an admin. Remove it as an admin first.'; end if;
  if not exists (select 1 from accounts where user_id = p_user and banned) then raise exception 'Only blocked accounts can be deleted. Block it first.'; end if;
  delete from auth.users where id = p_user;
end $function$;
revoke all on function public.super_delete_account(uuid) from public, anon;
grant execute on function public.super_delete_account(uuid) to authenticated;
