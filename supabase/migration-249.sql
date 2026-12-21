-- Trade-ins: 10 Baubles for a Bauble, 3 Snow Globes for a Snow Globe, and now
-- 15 Baubles for a Snow Globe. Only spare copies can go: you always keep one
-- of every Bauble, and one of every Snow Globe on your shelf.
create or replace function public.card_tree_swap(p_pulls bigint[], p_target text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); test boolean := is_super() and not _xmas_live(); c card_catalogue; need int; ids bigint[]; give text;
begin
  if uid is null then raise exception 'Log in to trade in cards'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  if now() >= _xmas_ends() then raise exception 'The Christmas tree has come down for this year'; end if;
  select * into c from card_catalogue where id = p_target and kind in ('bauble', 'snowglobe');
  if c.id is null then raise exception 'Pick a Bauble or Snow Globe to get'; end if;
  if test then
    return jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'test', true);
  end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(p_pulls, '{}')) x;
  -- What's being handed in decides the rate: Baubles for a Snow Globe is 15.
  select min(k.kind) into give from card_pulls p join card_catalogue k on k.id = p.card_id where p.id = any (ids);
  if give is null or (select count(distinct k.kind) from card_pulls p join card_catalogue k on k.id = p.card_id where p.id = any (ids)) != 1 then
    raise exception 'Hand in only Baubles or only Snow Globes';
  end if;
  if give = 'snowglobe' and c.kind = 'bauble' then raise exception 'Snow Globes can only be traded for a Snow Globe'; end if;
  need := case when give = 'snowglobe' then 3 when c.kind = 'snowglobe' then 15 else 10 end;
  if cardinality(ids) != need then raise exception 'Hand in exactly % %', need, case give when 'bauble' then 'Baubles' else 'Snow Globes' end; end if;
  perform 1 from card_pulls where id = any (ids) for update;
  if (select count(*) from card_pulls p join card_catalogue k on k.id = p.card_id
       where p.id = any (ids) and p.user_id = uid and k.kind = give
         and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')) != need then
    raise exception 'Some of those cards aren''t yours to hand in (cards on the market can''t be)';
  end if;
  if exists (select 1 from card_trades t where t.status = 'open' and t.from_user = uid and t.give && ids) then
    raise exception 'Some of those cards are in a trade offer. Cancel it first';
  end if;
  -- Baubles: keep one of each. Snow Globes: keep one of each on the shelf.
  if exists (
       select 1 from card_pulls h
        where h.id = any (ids)
          and (give = 'bauble' or h.card_id = any (coalesce((select t.shelved from card_tree t where t.user_id = uid), '{}')))
          and not exists (select 1 from card_pulls p where p.user_id = uid and p.card_id = h.card_id and p.id != all (ids))) then
    raise exception '%', case give when 'bauble' then 'Only spare Baubles can be traded in. Keep one of each' else 'Snow Globes on your shelf can''t be traded in' end;
  end if;
  delete from card_pulls where id = any (ids);
  return _card_grant(uid, c.id, 'sbc');
end $function$;
