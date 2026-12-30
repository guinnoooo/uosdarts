-- A gift pack can hold a Christmas Star of any player they like: a slot of
-- {"pick": "star"}. They choose the player before opening it
-- (card_open_star_gift). card_shop lists these packs apart from the others
-- (star_gifts), so a page that can't ask doesn't offer them.

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('card_open_gift(bigint)'::regprocedure);
  n := replace(f, E'  for s in select * from jsonb_array_elements(g.slots) loop\n',
                  E'  if g.slots @> ''[{"pick": "star"}]'' then raise exception ''Choose your Christmas Star first. Refresh the page if you can''''t see how''; end if;\n  for s in select * from jsonb_array_elements(g.slots) loop\n');
  if n = f then raise exception 'card_open_gift not patched'; end if;
  execute n;
  f := pg_get_functiondef('card_shop()'::regprocedure);
  n := replace(f, 'where g.user_id = auth.uid() and g.what = ''pack'' and g.opened_at is null),',
                  'where g.user_id = auth.uid() and g.what = ''pack'' and g.opened_at is null and not g.slots @> ''[{"pick": "star"}]''),' || E'\n'
    || '    ''star_gifts'', (select jsonb_agg(jsonb_build_object(''id'', g.id, ''name'', g.name, ''count'', jsonb_array_length(g.slots), ''note'', g.note,' || E'\n'
    || '                 ''players'', (select jsonb_agg(jsonb_build_object(''slug'', p.slug, ''name'', p.name) order by p.name) from players p where p.slug is not null and not coalesce(p.is_team, false))) order by g.id)' || E'\n'
    || '      from card_gifts g where g.user_id = auth.uid() and g.what = ''pack'' and g.opened_at is null and g.slots @> ''[{"pick": "star"}]''),');
  if n = f then raise exception 'card_shop not patched'; end if;
  execute n;
end $$;

create or replace function card_open_star_gift(p_id bigint, p_player text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g card_gifts; pl players; cid text; r jsonb;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select * into g from card_gifts where id = p_id and user_id = auth.uid() and what = 'pack' and slots @> '[{"pick": "star"}]' for update;
  if g.id is null then raise exception 'That pack isn''t yours to open'; end if;
  if g.opened_at is not null then raise exception 'You''ve already opened that pack'; end if;
  select * into pl from players where slug = p_player and not coalesce(is_team, false);
  if pl.id is null then raise exception 'Pick a player for your Christmas Star'; end if;
  cid := 'star:' || pl.slug;
  insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
  values (cid, 'star', pl.slug, pl.name, '{"series": "christmas"}'::jsonb, null, true)
  on conflict (id) do update set active = true;
  update card_gifts set slots = (select jsonb_agg(case when s ? 'pick' then jsonb_build_object('card', cid) else s end order by o) from jsonb_array_elements(g.slots) with ordinality x(s, o))
   where id = g.id;
  r := card_open_gift(g.id);
  -- Their tree counts as finished, with this star on top.
  insert into card_tree (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update card_tree t set star = cid, claimed_at = now(),
         hung = array(select c.id from card_catalogue c where c.kind = 'bauble' and exists (select 1 from card_pulls p where p.user_id = t.user_id and p.card_id = c.id))
   where t.user_id = auth.uid() and t.star is null;
  return r;
end $$;

revoke all on function card_open_star_gift(bigint, text) from public, anon;
grant execute on function card_open_star_gift(bigint, text) to authenticated;
