-- Super admins own a copy of every trading card by default.
--
-- These copies are marked pack = 'gift' and carry no number. They don't use
-- up a print run, so a 1 of 1, Signature or Moments card is still there to
-- be pulled from a pack by someone else. Every new card added to the
-- catalogue gives each super admin a copy too, and Reset my collection
-- keeps them.

alter table public.card_pulls drop constraint if exists card_pulls_pack_check;
alter table public.card_pulls add constraint card_pulls_pack_check check (pack in ('standard', 'premium', 'mythical', 'gift'));

do $do$
declare d text;
begin
  -- Stock counts leave the gift copies out.
  d := pg_get_functiondef('public.card_open_pack'::regproc);
  if position('where cp.card_id = cc.id) < cc.print_run' in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(d, 'where cp.card_id = cc.id) < cc.print_run', 'where cp.card_id = cc.id and cp.pack != ''gift'') < cc.print_run');

  d := pg_get_functiondef('public.card_get_odds'::regproc);
  if position('where cp.card_id = cc.id) < print_run' in d) = 0 then raise exception 'card_get_odds has changed'; end if;
  execute replace(d, 'where cp.card_id = cc.id) < print_run', 'where cp.card_id = cc.id and cp.pack != ''gift'') < print_run');

  d := pg_get_functiondef('public.card_collection'::regproc);
  if position('from card_pulls a where a.card_id = c.id)' in d) = 0 then raise exception 'card_collection has changed'; end if;
  execute replace(d, 'from card_pulls a where a.card_id = c.id)', 'from card_pulls a where a.card_id = c.id and a.pack != ''gift'')');

  -- Resetting a collection keeps the gift copies.
  d := pg_get_functiondef('public.card_reset_trial'::regproc);
  if position('delete from card_pulls where user_id = auth.uid();' in d) = 0 then raise exception 'card_reset_trial has changed'; end if;
  execute replace(d, 'delete from card_pulls where user_id = auth.uid();', 'delete from card_pulls where user_id = auth.uid() and pack != ''gift'';');
end $do$;

create or replace function public.card_gift_to_supers()
returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  insert into card_pulls (user_id, card_id, serial, pack)
  select a.user_id, new.id, null, 'gift' from admins a
   where a.role = 'super' and exists (select 1 from auth.users u where u.id = a.user_id);
  return new;
end $function$;
drop trigger if exists card_catalogue_gift on public.card_catalogue;
create trigger card_catalogue_gift after insert on public.card_catalogue
  for each row execute function public.card_gift_to_supers();

-- Every card that exists now, for every super admin who doesn't have one.
insert into public.card_pulls (user_id, card_id, serial, pack)
select a.user_id, c.id, null, 'gift'
  from public.admins a cross join public.card_catalogue c
 where a.role = 'super' and c.active
   and exists (select 1 from auth.users u where u.id = a.user_id)
   and not exists (select 1 from public.card_pulls p where p.user_id = a.user_id and p.card_id = c.id);
