-- The Christmas event (pack, tree and presents) now ends at 5pm UK time on
-- 28 December. Presents not opened by then go with the tree.
update card_settings set value = value || '{"ends": "2026-12-28T17:00:00Z"}'::jsonb where key = 'christmas';
create or replace function public._xmas_ends() returns timestamptz language sql stable security definer set search_path to 'public'
as $f$ select coalesce((select (value->>'ends')::timestamptz from card_settings where key = 'christmas'), '2026-12-28T17:00:00Z') $f$;
