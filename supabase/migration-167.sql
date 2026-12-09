-- Daily games are only open to the accounts listed in card_settings
-- 'daily_testers' while they're being tried out. To open them to everyone,
-- set 'daily_open' to true. Starts with Mikey's personal account (mikeyg999@outlook.com).

insert into card_settings (key, value) values
  ('daily_testers', '["b200eb76-d392-4c02-b814-47960527c1b7"]'),
  ('daily_open', 'false')
on conflict (key) do nothing;

create or replace function public._daily_allowed()
 returns boolean language sql stable security definer set search_path to 'public'
as $$
  select card_player() and (
    coalesce((select value = 'true'::jsonb from card_settings where key = 'daily_open'), false)
    or coalesce((select value from card_settings where key = 'daily_testers'), '[]'::jsonb) ? auth.uid()::text);
$$;

do $$
declare f text; d text;
begin
  foreach f in array array['card_daily', 'card_daily_claim', 'card_wheel_spin', 'card_hl_start', 'card_hl_guess'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f;
    if position($q$if not card_player() then raise exception 'Log in to play'; end if;$q$ in d) = 0 then raise exception '% has changed', f; end if;
    execute replace(d, $q$if not card_player() then raise exception 'Log in to play'; end if;$q$,
                       $q$if not _daily_allowed() then raise exception 'Daily games aren''t open yet'; end if;$q$);
  end loop;
end $$;

revoke all on function public._daily_allowed() from public, anon, authenticated;

-- Already applied with the other account first, so switch it over.
update card_settings set value = '["b200eb76-d392-4c02-b814-47960527c1b7"]' where key = 'daily_testers';
