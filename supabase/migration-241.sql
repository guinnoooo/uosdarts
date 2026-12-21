-- The Christmas Star can be of any player: the winner picks when they claim
-- it, and that player's star card is made then. The three made in advance
-- go (none had been claimed).
delete from card_catalogue c where c.kind = 'star' and not exists (select 1 from card_pulls p where p.card_id = c.id);

do $p$
declare d text := pg_get_functiondef('public.card_tree()'::regprocedure);
begin
  if position($o$    'stars', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info) order by c.name), '[]'::jsonb)
                from card_catalogue c where c.kind = 'star'),$o$ in d) = 0 then raise exception 'tree'; end if;
  d := replace(d, $o$    'stars', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info) order by c.name), '[]'::jsonb)
                from card_catalogue c where c.kind = 'star'),$o$,
                  $o$    'players', (select coalesce(jsonb_agg(jsonb_build_object('slug', p.slug, 'name', p.name) order by p.name), '[]'::jsonb)
                  from players p where p.slug is not null and not coalesce(p.is_team, false)),
    'star_card', (select jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info) from card_catalogue c where c.id = t.star),$o$);
  execute d;
end $p$;

drop function if exists public.card_tree_claim(text);
create function public.card_tree_claim(p_player text) returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare uid uuid := auth.uid(); t card_tree; test boolean := is_super() and not _xmas_live(); need int; have int; pl players; cid text;
begin
  if uid is null then raise exception 'Log in to decorate the tree'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  if now() >= _xmas_ends() then raise exception 'The Christmas tree has come down for this year'; end if;
  select * into pl from players where slug = p_player and not coalesce(is_team, false);
  if pl.id is null then raise exception 'Pick a player for your Christmas Star'; end if;
  insert into card_tree (user_id) values (uid) on conflict (user_id) do nothing;
  select * into t from card_tree where user_id = uid for update;
  if t.star is not null then raise exception 'You''ve already claimed your star'; end if;
  select count(*) into need from card_catalogue where kind = 'bauble';
  select count(*) into have from card_catalogue b
   where b.kind = 'bauble' and b.id = any (t.hung)
     and (test or exists (select 1 from card_pulls p where p.user_id = uid and p.card_id = b.id));
  if have < need then raise exception 'Hang all % Baubles first (% up so far)', need, have; end if;
  cid := 'star:' || pl.slug;
  if test then
    return jsonb_build_object('id', cid, 'kind', 'star', 'player_slug', pl.slug, 'name', pl.name, 'info', '{"series": "christmas"}'::jsonb, 'test', true);
  end if;
  insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
  values (cid, 'star', pl.slug, pl.name, '{"series": "christmas"}'::jsonb, null, true)
  on conflict (id) do update set active = true;
  update card_tree set star = cid, claimed_at = now() where user_id = uid;
  return _card_grant(uid, cid, 'sbc');
end $f$;
revoke all on function public.card_tree_claim(text) from public, anon;
grant execute on function public.card_tree_claim(text) to authenticated;
