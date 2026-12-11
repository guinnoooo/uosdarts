-- Collection page additions.
--
-- card_quicksell_dupes: quick sell every spare normal (not prestiged) Base,
-- Foil and Holo card, keeping one of each. Called with p_go = false it only
-- reports what would go; with true it sells them through card_quicksell, so
-- the same rules apply (no free copies, nothing on the market). The oldest
-- copy of each card is the one kept.
--
-- super_card_owners: who owns a card, how many and which numbers, for super
-- admins looking through every card.

create or replace function public.card_quicksell_dupes(p_go boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  ids bigint[];
  n_cards int;
  total int;
  r jsonb;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  with mine as (
    select p.id, p.card_id, c.kind, p.pulled_at,
           count(*) over (partition by p.card_id) as held,
           (t.id is not null) as sellable
      from card_pulls p
      join card_catalogue c on c.id = p.card_id
      left join _card_tradeable(uid) t on t.id = p.id
     where p.user_id = uid and p.prestige = 0 and c.kind in ('base', 'foil', 'holo')
  ), ranked as (
    select id, card_id, kind, held,
           row_number() over (partition by card_id order by pulled_at desc, id desc) as k
      from mine where sellable
  )
  select coalesce(array_agg(id), '{}'), count(distinct card_id), coalesce(sum(_card_qs_value(kind, 0)), 0)
    into ids, n_cards, total
    from ranked
   where k <= held - 1 and _card_qs_value(kind, 0) > 0;

  if not p_go then
    return jsonb_build_object('cards', n_cards, 'count', cardinality(ids), 'tokens', total);
  end if;
  if cardinality(ids) = 0 then raise exception 'No spare Base, Foil or Holo cards to sell'; end if;
  r := card_quicksell(ids);
  return r || jsonb_build_object('cards', n_cards);
end $function$;

revoke all on function public.card_quicksell_dupes(boolean) from public, anon;
grant execute on function public.card_quicksell_dupes(boolean) to authenticated;

create or replace function public.super_card_owners(p_card text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', a.user_id, 'name', coalesce(a.display_name, 'Unnamed'),
             'copies', x.copies, 'levels', x.levels, 'serials', x.serials)
           order by x.copies desc, a.display_name)
      from (
        select p.user_id, count(*)::int as copies,
               array[count(*) filter (where p.prestige = 0), count(*) filter (where p.prestige = 1), count(*) filter (where p.prestige = 2)]::int[] as levels,
               coalesce(array_agg(p.serial order by p.serial) filter (where p.serial is not null), '{}') as serials
          from card_pulls p
         where p.card_id = p_card and p.user_id is not null
         group by p.user_id
      ) x
      join accounts a on a.user_id = x.user_id), '[]'::jsonb);
end $function$;

revoke all on function public.super_card_owners(text) from public, anon;
grant execute on function public.super_card_owners(text) to authenticated;
