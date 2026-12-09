-- Season 2 preview for super admins: every card that isn't live yet, in the
-- same shape as card_collection, so the collection page can show their faces
-- before launch. Nobody owns any, so the counts are all zero.

create or replace function public.super_card_preview()
returns table(id text, kind text, player_slug text, name text, info jsonb, print_run integer, copies integer, serials integer[], first_pulled timestamp with time zone, pulled_total integer, levels integer[], spare integer[], prestige integer)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return query
    select c.id, c.kind, c.player_slug, c.name, c.info, c.print_run,
           0, '{}'::int[], null::timestamptz, 0, array[0, 0, 0]::int[], array[0, 0, 0]::int[], 0
      from card_catalogue c
     where not c.active;
end $function$;

revoke all on function public.super_card_preview() from public, anon;
grant execute on function public.super_card_preview() to authenticated;
