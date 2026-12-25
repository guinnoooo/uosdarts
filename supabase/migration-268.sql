-- Messages from a super admin, shown once as a popup on the cards pages.
create table if not exists card_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  body text not null check (length(body) between 1 and 1000),
  created_by uuid,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists card_messages_unseen on card_messages (user_id) where seen_at is null;
alter table card_messages enable row level security;
drop policy if exists card_messages_own on card_messages;
create policy card_messages_own on card_messages for select using (user_id = auth.uid());

-- The oldest message you haven't read, or null.
create or replace function card_message() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'body', body) from card_messages
   where user_id = auth.uid() and seen_at is null order by id limit 1;
$$;

create or replace function card_message_seen(p_id bigint) returns void
language sql security definer set search_path = public as $$
  update card_messages set seen_at = now() where id = p_id and user_id = auth.uid() and seen_at is null;
$$;

-- Send a message to these people, or to everyone when p_users is null.
-- p_except leaves people out (to send them something else).
create or replace function super_send_message(p_body text, p_users uuid[] default null, p_except uuid[] default '{}')
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Write a message'; end if;
  insert into card_messages (user_id, body, created_by)
  select a.user_id, trim(p_body), auth.uid() from accounts a
   where not a.banned and (p_users is null or a.user_id = any (p_users)) and not a.user_id = any (coalesce(p_except, '{}'));
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function super_send_message(text, uuid[], uuid[]) from public, anon;
revoke all on function card_message() from public, anon;
revoke all on function card_message_seen(bigint) from public, anon;
grant execute on function super_send_message(text, uuid[], uuid[]) to authenticated;
grant execute on function card_message() to authenticated;
grant execute on function card_message_seen(bigint) to authenticated;
