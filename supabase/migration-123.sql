-- The chat password is gone: chat has needed an account instead for a while,
-- and nothing checks the password any more. This removes what was left:
-- the super admin setter, the unlock and check functions, the record of who
-- had unlocked chat, and the stored password.
drop function if exists public.super_set_chat_password(text);
drop function if exists public.chat_unlock(text);
drop function if exists public.chat_ok();
drop table if exists public.chat_access;
delete from settings where key in ('chat_pw', 'chat_pw_version');
