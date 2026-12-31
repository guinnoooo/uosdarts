-- Draft, ready to open: a switch for super admins (super_draft_live), the
-- shop telling the pages whether to show it, and ratings worked out again
-- every Monday at 5am. If it's closed again, anyone who has paid to enter can
-- still finish their draft; nobody can start one.

create or replace function _draft_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not card_player() then raise exception 'Log in to play Draft'; end if;
  if not _draft_live() and not is_super() and not exists (select 1 from drafts where user_id = auth.uid() and not test) then
    raise exception 'Draft isn''t open yet';
  end if;
  if exists (select 1 from accounts where user_id = auth.uid() and banned) then raise exception 'Your account is blocked'; end if;
end $$;

create or replace function super_draft_live(p_live boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  insert into card_settings (key, value) values ('draft', jsonb_build_object('live', coalesce(p_live, false)))
  on conflict (key) do update set value = excluded.value;
  return _draft_live();
end $$;
revoke all on function super_draft_live(boolean) from public, anon;
grant execute on function super_draft_live(boolean) to authenticated;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('draft_start()'::regprocedure);
  n := replace(f, E'  perform _draft_check();\n', E'  perform _draft_check();\n  if not live and not is_super() then raise exception ''Draft is closed for now''; end if;\n');
  if n = f then raise exception 'draft_start not patched'; end if;
  execute n;
  f := pg_get_functiondef('card_shop()'::regprocedure);
  n := replace(f, E'    ''tree'', _xmas_tree_open(),\n', E'    ''tree'', _xmas_tree_open(),\n    ''draft'', case when _draft_live() then ''live'' when is_super() then ''test'' end,\n');
  if n = f then raise exception 'card_shop not patched'; end if;
  execute n;
end $$;

select cron.schedule('draft-ratings', '0 5 * * 1', 'select _draft_refresh()');
