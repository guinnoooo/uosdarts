-- Futures: super admins can delete finished markets and whole categories.
--
-- A market nobody bet on is deleted outright. One with bets is archived
-- instead: it disappears from the Futures page and the super admin panel,
-- but its bets stay in everyone's bet history. Either way it has to have no
-- open bets left (settle or void them first). Deleting a category does the
-- same to every market in it, then removes the category.

alter table public.futures_markets add column if not exists archived_at timestamptz;

create or replace function public._future_market_remove(p_market bigint)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  n_open int;
  n_bets int;
begin
  select count(*) filter (where b.status = 'open'), count(*)
    into n_open, n_bets
    from bets b join futures_selections s on s.id = b.future_id
   where s.market_id = p_market;
  if n_open > 0 then
    raise exception '% bet% on "%" still open. Settle or void them first.',
      n_open, case when n_open = 1 then ' is' else 's are' end, (select title from futures_markets where id = p_market);
  end if;
  if n_bets > 0 then
    update futures_markets
       set archived_at = now(),
           status = case when status in ('open', 'suspended', 'draft') then 'closed' else status end
     where id = p_market;
    return 'archived';
  end if;
  delete from futures_selections where market_id = p_market;
  delete from futures_markets where id = p_market;
  return 'deleted';
end $function$;

revoke all on function public._future_market_remove(bigint) from public, anon, authenticated;

create or replace function public.super_future_delete(p_market bigint)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if not exists (select 1 from futures_markets where id = p_market and archived_at is null) then
    raise exception 'Market not found';
  end if;
  return _future_market_remove(p_market);
end $function$;

revoke all on function public.super_future_delete(bigint) from public, anon;
grant execute on function public.super_future_delete(bigint) to authenticated;

create or replace function public.super_future_category_delete(p_id bigint)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare m record;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  for m in select id from futures_markets where category_id = p_id and archived_at is null order by sort, id loop
    perform _future_market_remove(m.id);
  end loop;
  delete from futures_categories where id = p_id;
end $function$;

-- Archived markets are left out of the Futures page and the admin lists.
do $$
declare d text;
begin
  select pg_get_functiondef('public.futures_board'::regproc) into d;
  if position('where m.status != ''draft'';' in d) = 0 then raise exception 'futures_board has changed'; end if;
  execute replace(d, 'where m.status != ''draft'';', 'where m.status != ''draft'' and m.archived_at is null;');

  select pg_get_functiondef('public.super_futures'::regproc) into d;
  if position('from futures_markets m left join futures_categories c on c.id = m.category_id)' in d) = 0
     or position('select count(*) as n, sum(stake) as staked,' in d) = 0
     or position('''bets'', coalesce(b.n, 0),' in d) = 0 then
    raise exception 'super_futures has changed';
  end if;
  d := replace(d, 'from futures_markets m left join futures_categories c on c.id = m.category_id)',
                  'from futures_markets m left join futures_categories c on c.id = m.category_id where m.archived_at is null)');
  d := replace(d, 'select count(*) as n, sum(stake) as staked,',
                  'select count(*) as n, count(*) filter (where status = ''open'') as n_open, sum(stake) as staked,');
  d := replace(d, '''bets'', coalesce(b.n, 0),', '''bets'', coalesce(b.n, 0), ''open_bets'', coalesce(b.n_open, 0),');
  execute d;

  select pg_get_functiondef('public.super_future_categories'::regproc) into d;
  if position('where m.category_id = c.id)' in d) = 0 then raise exception 'super_future_categories has changed'; end if;
  execute replace(d, 'where m.category_id = c.id)', 'where m.category_id = c.id and m.archived_at is null)');

  select pg_get_functiondef('public.super_future_move'::regproc) into d;
  if position('from futures_markets where category_id is not distinct from cat;' in d) = 0 then raise exception 'super_future_move has changed'; end if;
  execute replace(d, 'from futures_markets where category_id is not distinct from cat;',
                     'from futures_markets where category_id is not distinct from cat and archived_at is null;');
end $$;
