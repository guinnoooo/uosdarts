-- The Christmas tree: a room on the cards site with shelves for Snow Globes
-- and a tree for Baubles. Hang every Bauble and the star on top unlocks: pick
-- one of three Christmas Star cards. Nothing is handed in; the cards stay
-- yours. It runs from launch to the end of 27 December (UK time), along
-- with the Christmas pack. Until launch only super admins see it, and for
-- them every Bauble and Snow Globe counts as owned so the room can be tried
-- out; a test claim shows the star card but keeps nothing.

alter table card_catalogue drop constraint card_catalogue_kind_check;
alter table card_catalogue add constraint card_catalogue_kind_check check (kind = any (array['base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw', 'xmas', 'bauble', 'snowglobe', 'star']));

insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'star:' || p.slug, 'star', p.slug, p.name, '{"series": "christmas"}'::jsonb, null, false
  from players p where p.slug in ('lewis-forrest', 'sam-tookey', 'max-halder')
on conflict (id) do nothing;

insert into card_odds (key, grp, label, sort, value, default_value) values ('qs_star', 'quicksell', 'Christmas Star', 23, 500, 500)
on conflict (key) do nothing;

update card_settings set value = value || '["star"]'::jsonb where key = 'cards_testing' and not value ? 'star';
insert into card_settings (key, value) values ('christmas', '{"live": false, "ends": "2026-12-28T00:00:00Z"}')
on conflict (key) do nothing;

create table if not exists card_tree (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hung text[] not null default '{}',
  shelved text[] not null default '{}',
  star text references card_catalogue (id),
  claimed_at timestamptz
);
alter table card_tree enable row level security;
revoke all on card_tree from anon, authenticated;

create or replace function public._xmas_ends() returns timestamptz language sql stable security definer set search_path to 'public'
as $f$ select coalesce((select (value->>'ends')::timestamptz from card_settings where key = 'christmas'), '2026-12-28T00:00:00Z') $f$;

create or replace function public._xmas_live() returns boolean language sql stable security definer set search_path to 'public'
as $f$ select coalesce((select (value->>'live')::boolean from card_settings where key = 'christmas'), false) and now() < _xmas_ends() $f$;

-- Who can see the tree: everyone while the event is live, super admins always.
create or replace function public._xmas_tree_open() returns boolean language sql stable security definer set search_path to 'public'
as $f$ select _xmas_live() or is_super() $f$;

create or replace function public.card_tree() returns jsonb language plpgsql stable security definer set search_path to 'public'
as $f$
declare uid uuid := auth.uid(); t card_tree; test boolean := is_super() and not _xmas_live();
begin
  if uid is null then raise exception 'Log in to see the Christmas tree'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  select * into t from card_tree where user_id = uid;
  return jsonb_build_object(
    'ends', _xmas_ends(), 'testing', test, 'open', now() < _xmas_ends(),
    'baubles', (select coalesce(jsonb_agg(to_jsonb(z) order by z.name), '[]'::jsonb) from (
      select c.id, c.kind, c.player_slug, c.name, c.info, o.owned, o.owned and c.id = any (coalesce(t.hung, '{}')) as placed
        from card_catalogue c, lateral (select test or exists (select 1 from card_pulls p where p.user_id = uid and p.card_id = c.id) as owned) o
       where c.kind = 'bauble') z),
    'globes', (select coalesce(jsonb_agg(to_jsonb(z) order by z.name), '[]'::jsonb) from (
      select c.id, c.kind, c.player_slug, c.name, c.info, o.owned, o.owned and c.id = any (coalesce(t.shelved, '{}')) as placed
        from card_catalogue c, lateral (select test or exists (select 1 from card_pulls p where p.user_id = uid and p.card_id = c.id) as owned) o
       where c.kind = 'snowglobe') z),
    'stars', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info) order by c.name), '[]'::jsonb)
                from card_catalogue c where c.kind = 'star'),
    'star', t.star);
end $f$;

-- Hang a Bauble on the tree or put a Snow Globe on a shelf (p_on), or take
-- it down. Only cards you own go up.
create or replace function public.card_tree_place(p_card text, p_on boolean) returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare uid uuid := auth.uid(); k text; test boolean := is_super() and not _xmas_live();
begin
  if uid is null then raise exception 'Log in to decorate the tree'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  if now() >= _xmas_ends() then raise exception 'The Christmas tree has come down for this year'; end if;
  select kind into k from card_catalogue where id = p_card;
  if k is null or k not in ('bauble', 'snowglobe') then raise exception 'Only Baubles and Snow Globes go in the room'; end if;
  if p_on and not test and not exists (select 1 from card_pulls where user_id = uid and card_id = p_card) then
    raise exception 'You need that card before you can put it up';
  end if;
  insert into card_tree (user_id) values (uid) on conflict (user_id) do nothing;
  if k = 'bauble' then
    update card_tree set hung = case when p_on then array(select distinct x from unnest(hung || p_card) x) else array_remove(hung, p_card) end where user_id = uid;
  else
    update card_tree set shelved = case when p_on then array(select distinct x from unnest(shelved || p_card) x) else array_remove(shelved, p_card) end where user_id = uid;
  end if;
  return card_tree();
end $f$;

-- With every Bauble hung, claim the star: one of the Christmas Star cards.
create or replace function public.card_tree_claim(p_star text) returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare uid uuid := auth.uid(); t card_tree; test boolean := is_super() and not _xmas_live(); need int; have int; c card_catalogue; r jsonb;
begin
  if uid is null then raise exception 'Log in to decorate the tree'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  if now() >= _xmas_ends() then raise exception 'The Christmas tree has come down for this year'; end if;
  select * into c from card_catalogue where id = p_star and kind = 'star';
  if c.id is null then raise exception 'Pick one of the Christmas Star cards'; end if;
  insert into card_tree (user_id) values (uid) on conflict (user_id) do nothing;
  select * into t from card_tree where user_id = uid for update;
  if t.star is not null then raise exception 'You''ve already claimed your star'; end if;
  select count(*) into need from card_catalogue where kind = 'bauble';
  select count(*) into have from card_catalogue b
   where b.kind = 'bauble' and b.id = any (t.hung)
     and (test or exists (select 1 from card_pulls p where p.user_id = uid and p.card_id = b.id));
  if have < need then raise exception 'Hang all % Baubles first (% up so far)', need, have; end if;
  if test then
    return jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'test', true);
  end if;
  r := _card_grant(uid, c.id, 'sbc');
  update card_tree set star = c.id, claimed_at = now() where user_id = uid;
  return r;
end $f$;

-- A super admin starting their own tree again while testing.
create or replace function public.super_tree_reset() returns void language plpgsql security definer set search_path to 'public'
as $f$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  delete from card_tree where user_id = auth.uid();
end $f$;

-- Puts the Christmas cards, pack and tree live for everyone.
create or replace function public.super_christmas_launch() returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare n int;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  update card_catalogue set active = true where kind in ('xmas', 'bauble', 'snowglobe', 'star') and not active;
  get diagnostics n = row_count;
  update card_settings set value = coalesce((select jsonb_agg(v) from jsonb_array_elements(value) v where v != '"christmas"'), '[]'::jsonb) where key = 'packs_hidden';
  update card_settings set value = value || '{"live": true}'::jsonb where key = 'christmas';
  return jsonb_build_object('cards', n, 'ends', _xmas_ends());
end $f$;

revoke all on function public.card_tree(), public.card_tree_place(text, boolean), public.card_tree_claim(text), public.super_tree_reset(), public.super_christmas_launch() from public, anon;
grant execute on function public.card_tree(), public.card_tree_place(text, boolean), public.card_tree_claim(text), public.super_tree_reset(), public.super_christmas_launch() to authenticated;

-- The shop says whether to show the tree, and the Christmas pack stops
-- selling when the event ends.
do $p$
declare d text := pg_get_functiondef('public.card_shop()'::regprocedure);
begin
  if position($o$    'testing', case when is_super()$o$ in d) = 0 then raise exception 'shop'; end if;
  d := replace(d, $o$    'testing', case when is_super()$o$, $o$    'tree', _xmas_tree_open(),
    'testing', case when is_super()$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.card_open_pack(text,bigint,boolean)'::regprocedure);
begin
  if position($o$    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack$o$ in d) = 0 then raise exception 'open'; end if;
  d := replace(d, $o$    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack$o$,
                  $o$    if p_pack = 'christmas' and now() >= _xmas_ends() then raise exception 'The Christmas pack has finished for this year'; end if;
    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack$o$);
  execute d;
end $p$;
