-- Career mode: a UoS darts career, from fresher to alumni. The game runs in
-- the browser; this keeps each account's save, the real players to play
-- against, and whether it's open yet (super admins only until it is).
insert into card_settings (key, value) values ('career', '{"live": false}') on conflict (key) do nothing;

create table if not exists career_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table career_saves enable row level security;

create or replace function _career_live() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select (value->>'live')::boolean from card_settings where key = 'career'), false)
$$;
revoke all on function _career_live() from public, anon, authenticated;

create or replace function _career_check() returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not card_player() then raise exception 'Log in to play career mode'; end if;
  if not _career_live() and not is_super() then raise exception 'Career mode isn''t open yet'; end if;
end $$;
revoke all on function _career_check() from public, anon, authenticated;

-- The save, how the throwing game feels, and (with p_pool) everyone to play
-- against: each real player's career average and checkout rate, as DartBot
-- uses them. Pairs and players with under 300 darts on record are left out.
create or replace function career_load(p_pool boolean default false) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform _career_check();
  return jsonb_build_object('save', (select state from career_saves where user_id = auth.uid()), 'feel', _throw_feel(), 'super', is_super(),
    'name', (select coalesce(nullif(display_name, ''), split_part(email, '@', 1)) from accounts where user_id = auth.uid()),
    'pool', case when p_pool then (select coalesce(jsonb_agg(jsonb_build_object('slug', d.slug, 'name', d.name, 'career', d.career, 'prov', d.provisional_avg, 'dd', d.dbl_darts) order by d.name), '[]')
      from dartbot_players() d where d.name not like '% & %' and d.slug is not null and coalesce((d.career->>'darts')::int, 0) >= 300) end);
end $$;
revoke all on function career_load(boolean) from public, anon;
grant execute on function career_load(boolean) to authenticated;

create or replace function career_save(p_state jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  perform _career_check();
  if jsonb_typeof(p_state) != 'object' then raise exception 'That save doesn''t look right'; end if;
  if pg_column_size(p_state) > 400000 then raise exception 'That save is too big'; end if;
  insert into career_saves (user_id, state, updated_at) values (auth.uid(), p_state, now())
  on conflict (user_id) do update set state = excluded.state, updated_at = now();
end $$;
revoke all on function career_save(jsonb) from public, anon;
grant execute on function career_save(jsonb) to authenticated;

create or replace function career_delete() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  perform _career_check();
  delete from career_saves where user_id = auth.uid();
end $$;
revoke all on function career_delete() from public, anon;
grant execute on function career_delete() to authenticated;

-- The cards menu shows Career to super admins, and to everyone once it's open.
do $do$
declare f text := pg_get_functiondef('card_shop'::regproc); n text;
begin
  n := replace(f, $a$'squads', case when _squad_live() then 'live' when is_super() then 'test' end,$a$,
                  $a$'squads', case when _squad_live() then 'live' when is_super() then 'test' end,
    'career', case when _career_live() then 'live' when is_super() then 'test' end,$a$);
  if n = f then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;
