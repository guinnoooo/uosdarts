-- A super admin's test opening: the pack is opened exactly as normal (even
-- a hidden one), then everything it did (tokens, pulls, the pack log) is
-- undone, so nothing is kept. The cards come back without pull ids.
create or replace function public.card_test_open(p_pack text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare r jsonb;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  begin
    update accounts set tokens = tokens + 1000000 where user_id = auth.uid();
    insert into card_settings (key, value) values ('packs_testing', jsonb_build_array(p_pack))
    on conflict (key) do update set value = card_settings.value || jsonb_build_array(p_pack);
    r := card_open_pack(p_pack);
    raise exception using errcode = 'P0099', message = 'test', detail = r::text;
  exception when sqlstate 'P0099' then
    get stacked diagnostics r = pg_exception_detail;
  end;
  return (select coalesce(jsonb_agg(e - 'pull_id' - 'pick_id'), '[]'::jsonb) from jsonb_array_elements(r) e);
end $f$;
revoke all on function public.card_test_open(text) from public, anon;
grant execute on function public.card_test_open(text) to authenticated;
