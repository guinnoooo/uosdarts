-- Trading in at the Christmas tree: hand in any 10 Baubles for one Bauble of
-- your choosing, or any 5 Snow Globes for one Snow Globe of your choosing.
-- card_tree lists the Baubles and Snow Globes you can hand in; super admins
-- testing before launch get the card back without anything changing.
do $p$
declare d text := pg_get_functiondef('public.card_tree()'::regprocedure);
begin
  if position($o$    'star', t.star,$o$ in d) = 0 then raise exception 'tree'; end if;
  d := replace(d, $o$    'star', t.star,$o$, $o$    'star', t.star,
    'spares', (select coalesce(jsonb_agg(jsonb_build_object('pull', p.id, 'id', p.card_id, 'kind', c.kind) order by p.pulled_at), '[]'::jsonb)
                 from card_pulls p join card_catalogue c on c.id = p.card_id
                where p.user_id = uid and c.kind in ('bauble', 'snowglobe')
                  and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')),$o$);
  execute d;
end $p$;

create or replace function public.card_tree_swap(p_pulls bigint[], p_target text) returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare uid uuid := auth.uid(); test boolean := is_super() and not _xmas_live(); c card_catalogue; need int; ids bigint[];
begin
  if uid is null then raise exception 'Log in to trade in cards'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  if now() >= _xmas_ends() then raise exception 'The Christmas tree has come down for this year'; end if;
  select * into c from card_catalogue where id = p_target and kind in ('bauble', 'snowglobe');
  if c.id is null then raise exception 'Pick a Bauble or Snow Globe to get'; end if;
  need := case c.kind when 'bauble' then 10 else 5 end;
  if test then
    return jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'test', true);
  end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(p_pulls, '{}')) x;
  if cardinality(ids) != need then raise exception 'Hand in exactly % %', need, case c.kind when 'bauble' then 'Baubles' else 'Snow Globes' end; end if;
  perform 1 from card_pulls where id = any (ids) for update;
  if (select count(*) from card_pulls p join card_catalogue k on k.id = p.card_id
       where p.id = any (ids) and p.user_id = uid and k.kind = c.kind
         and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open')) != need then
    raise exception 'Some of those cards aren''t yours to hand in (cards on the market can''t be)';
  end if;
  if exists (select 1 from card_trades t where t.status = 'open' and t.from_user = uid and t.give && ids) then
    raise exception 'Some of those cards are in a trade offer. Cancel it first';
  end if;
  delete from card_pulls where id = any (ids);
  return _card_grant(uid, c.id, 'sbc');
end $f$;
revoke all on function public.card_tree_swap(bigint[], text) from public, anon;
grant execute on function public.card_tree_swap(bigint[], text) to authenticated;
