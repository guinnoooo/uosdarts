-- Quick selling a card whose kind is priced at 0 tokens is refused, so a
-- super admin can switch quick selling off for a kind.
create or replace function public.card_quicksell(p_pulls bigint[])
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); ids bigint[]; total int; bal bigint;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(p_pulls, '{}')) x;
  if cardinality(ids) = 0 then raise exception 'Pick a card to sell'; end if;
  perform card_market_settle();
  perform 1 from accounts where user_id = uid for update;
  perform 1 from card_pulls where id = any (ids) order by id for update;
  if (select count(*) from _card_tradeable(uid) where id = any (ids)) != cardinality(ids) then
    raise exception 'Only cards you own outright can be sold (not free copies, and not ones on the market)';
  end if;
  if exists (select 1 from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = any (ids) and _card_qs_value(c.kind, p.prestige) <= 0) then
    raise exception 'Some of these cards can''t be quick sold right now';
  end if;
  select coalesce(sum(_card_qs_value(c.kind, p.prestige)), 0) into total
    from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = any (ids);
  perform _card_trades_void(ids);
  delete from card_pulls where id = any (ids);
  update accounts set tokens = tokens + total where user_id = uid returning tokens into bal;
  return jsonb_build_object('sold', cardinality(ids), 'tokens', total, 'balance', bal);
end $$;
revoke all on function public.card_quicksell(bigint[]) from public, anon;
grant execute on function public.card_quicksell(bigint[]) to authenticated;
