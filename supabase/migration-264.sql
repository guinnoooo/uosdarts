-- Gifts from super admins: a custom pack, particular cards, free shop packs
-- or tokens for any account, for putting things right when something goes
-- wrong (or a one-off treat). Every gift is logged in card_gifts.
--
-- A custom pack is a list of slots, each either a particular card or a pool
-- to draw from ("gem", "refractor-colour", "any-special", "holo" and so on).
-- The player opens it in the shop like any other pack; the pool cards are
-- drawn when it's opened, with the same weights as packs. Gift cards come
-- from the print run like pulled ones and are the player's to keep, trade
-- or sell (pack 'admin', not 'gift', which is for free copies).

alter table card_pulls drop constraint card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check check (pack = any (array['standard', 'premium', 'mythical', 'jumbo', 'pick', 'gift', 'prestige', 'sbc', 'christmas', 'present0', 'present1', 'present2', 'present3', 'present4', 'present5', 'xmasday', 'xmasjumbo', 'admin']));

create table if not exists card_gifts (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  what text not null check (what in ('pack', 'cards', 'packs', 'tokens')),
  name text,
  slots jsonb,
  detail jsonb not null default '{}'::jsonb,
  note text,
  given_by uuid,
  given_at timestamptz not null default now(),
  opened_at timestamptz,
  cards jsonb
);
alter table card_gifts enable row level security;
create index if not exists card_gifts_user on card_gifts (user_id) where opened_at is null and what = 'pack';

-- One card into someone's collection, numbered from its print run if it has
-- one (a sold out card can't be given).
create or replace function _card_grant(p_user uuid, p_card text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare c card_catalogue; v_serial int; v_id bigint;
begin
  select * into c from card_catalogue where id = p_card;
  if c.id is null then raise exception 'There''s no card %', p_card; end if;
  if c.print_run is not null then
    perform pg_advisory_xact_lock(hashtext('card:' || c.id));
    select min(n) into v_serial from generate_series(1, c.print_run) n where not exists (select 1 from card_pulls cp where cp.card_id = c.id and cp.serial = n);
    if v_serial is null then raise exception '% (%) is sold out: all % have been pulled', c.name, c.kind, c.print_run; end if;
  elsif coalesce((c.info->>'numbered')::boolean, false) then
    perform pg_advisory_xact_lock(hashtext('card:' || c.id));
    select coalesce(max(cp.serial), 0) + 1 into v_serial from card_pulls cp where cp.card_id = c.id;
  end if;
  insert into card_pulls (user_id, card_id, serial, pack) values (p_user, c.id, v_serial, 'admin') returning id into v_id;
  return jsonb_build_object('pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
    'info', c.info, 'serial', v_serial, 'print_run', c.print_run);
end $$;
revoke all on function _card_grant(uuid, text) from public, anon, authenticated;

-- A card drawn from a pool, weighted as packs weight specials (cards without
-- a special weight count equally). A pool is a special group
-- (_card_chase_grp, e.g. "gem-emerald"), a card type ("gem", "holo"), or
-- "any-special". Cards in p_used, inactive cards and sold out ones are left
-- out. Null if nothing is left.
create or replace function _card_gift_draw(p_pool text, p_used text[]) returns text
language sql volatile security definer set search_path to 'public' as $$
  select x.id from (
    select cc.id, g.grp,
           coalesce((select value from card_odds where key = 'chase_' || g.grp), 1) as w,
           count(*) over (partition by g.grp) as n
      from card_catalogue cc, lateral (select _card_chase_grp(cc.kind, cc.info) as grp) g
     where cc.active and cc.id != all (p_used)
       and (p_pool = g.grp or p_pool = cc.kind
            or (p_pool = 'any-special' and cc.kind in ('legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw', 'refractor', 'gem', 'drinker')))
       and (cc.kind != 'totw' or now() between (cc.info->>'from')::timestamptz and (cc.info->>'to')::timestamptz)
       and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id and cp.pack != 'gift') < cc.print_run)
  ) x where x.w > 0
  order by -ln(1 - random()) * x.n / x.w
  limit 1
$$;
revoke all on function _card_gift_draw(text, text[]) from public, anon, authenticated;

-- The pools a custom pack can draw from, for the give page and for checking.
create or replace function _card_gift_pools() returns text[]
language sql stable security definer set search_path to 'public' as $$
  select array['any-special'] || array(select distinct k from (
    select _card_chase_grp(kind, info) k from card_catalogue where active
    union select kind from card_catalogue where active) z order by 1)
$$;

create or replace function _card_gift_check(p_user uuid) returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if not exists (select 1 from accounts where user_id = p_user) then raise exception 'There''s no account like that'; end if;
end $$;

-- A custom pack. p_slots: [{"card": "<id>"} or {"pool": "<pool>", "n": 3}, ...].
create or replace function super_give_pack(p_user uuid, p_name text, p_slots jsonb, p_note text default null) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare s jsonb; out jsonb := '[]'::jsonb; n int; nid bigint; pools text[] := _card_gift_pools();
begin
  perform _card_gift_check(p_user);
  if jsonb_typeof(p_slots) != 'array' then raise exception 'Expected a list of slots'; end if;
  for s in select * from jsonb_array_elements(p_slots) loop
    n := greatest(1, coalesce((s->>'n')::int, 1));
    if s ? 'card' then
      if not exists (select 1 from card_catalogue where id = s->>'card') then raise exception 'There''s no card %', s->>'card'; end if;
      out := out || (select jsonb_agg(jsonb_build_object('card', s->>'card')) from generate_series(1, n));
    elsif s ? 'pool' then
      if not (s->>'pool' = any (pools)) then raise exception 'There''s no pool called %', s->>'pool'; end if;
      out := out || (select jsonb_agg(jsonb_build_object('pool', s->>'pool')) from generate_series(1, n));
    else raise exception 'Each slot needs a card or a pool';
    end if;
  end loop;
  if jsonb_array_length(out) not between 1 and 40 then raise exception 'A pack has 1 to 40 cards'; end if;
  insert into card_gifts (user_id, what, name, slots, note, given_by)
  values (p_user, 'pack', coalesce(nullif(trim(p_name), ''), 'Special Delivery'), out, nullif(trim(p_note), ''), auth.uid())
  returning id into nid;
  return nid;
end $$;

-- Opening a custom pack: the player's own, once.
create or replace function card_open_gift(p_id bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare g card_gifts; s jsonb; v_cid text; v_used text[] := '{}'; v_out jsonb := '[]'::jsonb; r jsonb;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select * into g from card_gifts where id = p_id and user_id = auth.uid() and what = 'pack' for update;
  if g.id is null then raise exception 'That pack isn''t yours to open'; end if;
  if g.opened_at is not null then raise exception 'You''ve already opened that pack'; end if;
  for s in select * from jsonb_array_elements(g.slots) loop
    if s ? 'card' then v_cid := s->>'card';
    else
      v_cid := coalesce(_card_gift_draw(s->>'pool', v_used), _card_gift_draw(s->>'pool', '{}'), _card_gift_draw('any-special', v_used), _card_gift_draw('holo', v_used));
    end if;
    r := _card_grant(auth.uid(), v_cid);
    v_used := v_used || v_cid;
    v_out := v_out || jsonb_build_array(r);
  end loop;
  update card_gifts set opened_at = now(), cards = v_out where id = g.id;
  insert into card_pack_log (user_id, pack, price, cards) values (auth.uid(), 'admin', 0, v_used);
  return v_out;
end $$;
revoke execute on function card_open_gift(bigint) from anon;

-- Particular cards, straight into a collection.
create or replace function super_give_cards(p_user uuid, p_cards text[], p_note text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare cid text; out jsonb := '[]'::jsonb;
begin
  perform _card_gift_check(p_user);
  if coalesce(cardinality(p_cards), 0) not between 1 and 40 then raise exception 'Give 1 to 40 cards at a time'; end if;
  foreach cid in array p_cards loop out := out || jsonb_build_array(_card_grant(p_user, cid)); end loop;
  insert into card_gifts (user_id, what, cards, note, given_by, opened_at) values (p_user, 'cards', out, nullif(trim(p_note), ''), auth.uid(), now());
  return out;
end $$;

-- Free shop packs, opened from the shop like the daily wheel's.
create or replace function super_give_packs(p_user uuid, p_pack text, p_qty int, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  perform _card_gift_check(p_user);
  if p_pack not in ('standard', 'premium', 'mythical', 'jumbo', 'christmas', 'xmasday', 'xmasjumbo') then raise exception 'That pack can''t be given'; end if;
  if p_qty not between 1 and 50 then raise exception 'Give 1 to 50 packs at a time'; end if;
  insert into card_pack_vouchers (user_id, pack, qty) values (p_user, p_pack, p_qty)
  on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + excluded.qty;
  insert into card_gifts (user_id, what, detail, note, given_by, opened_at) values (p_user, 'packs', jsonb_build_object('pack', p_pack, 'qty', p_qty), nullif(trim(p_note), ''), auth.uid(), now());
end $$;

-- Tokens: a positive amount gives, a negative one takes back (never below 0).
create or replace function super_give_tokens(p_user uuid, p_tokens int, p_note text default null) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare bal bigint;
begin
  perform _card_gift_check(p_user);
  if p_tokens = 0 or abs(p_tokens) > 100000 then raise exception 'Give or take 1 to 100,000 tokens'; end if;
  update accounts set tokens = tokens + p_tokens where user_id = p_user and tokens + p_tokens >= 0 returning tokens into bal;
  if bal is null then raise exception 'They don''t have that many tokens to take'; end if;
  insert into card_gifts (user_id, what, detail, note, given_by, opened_at) values (p_user, 'tokens', jsonb_build_object('tokens', p_tokens), nullif(trim(p_note), ''), auth.uid(), now());
  return bal;
end $$;

-- For the give page: everyone, every card, the pools, and what's been given.
create or replace function super_gift_info() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', coalesce(nullif(a.display_name, ''), split_part(a.email, '@', 1)), 'tokens', a.tokens) order by lower(coalesce(nullif(a.display_name, ''), a.email))), '[]') from accounts a where not a.banned),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'info', c.info, 'print_run', c.print_run,
                'left', case when c.print_run is null then null else c.print_run - (select count(*) from card_pulls p where p.card_id = c.id and p.pack != 'gift') end) order by c.name, c.kind), '[]')
              from card_catalogue c where c.active),
    'pools', to_jsonb(_card_gift_pools()),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'who', coalesce(nullif(a.display_name, ''), split_part(a.email, '@', 1)), 'what', g.what, 'name', g.name,
                'slots', g.slots, 'detail', g.detail, 'cards', g.cards, 'note', g.note, 'given_at', g.given_at, 'opened_at', g.opened_at) order by g.id desc), '[]')
              from (select * from card_gifts order by id desc limit 40) g join accounts a on a.user_id = g.user_id));
end $$;
revoke execute on function super_give_pack(uuid, text, jsonb, text), super_give_cards(uuid, text[], text), super_give_packs(uuid, text, int, text), super_give_tokens(uuid, int, text), super_gift_info() from anon;

-- The shop lists any custom packs waiting to be opened.
do $$
declare f text;
  a text := $a$    'vouchers', (select coalesce(jsonb_object_agg(pack, qty), '{}'::jsonb) from card_pack_vouchers where user_id = auth.uid() and qty > 0),$a$;
  b text := $a$    'vouchers', (select coalesce(jsonb_object_agg(pack, qty), '{}'::jsonb) from card_pack_vouchers where user_id = auth.uid() and qty > 0),
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'count', jsonb_array_length(g.slots), 'note', g.note) order by g.id), '[]'::jsonb) from card_gifts g where g.user_id = auth.uid() and g.what = 'pack' and g.opened_at is null),$a$;
begin
  f := pg_get_functiondef('card_shop'::regproc);
  if position(a in f) = 0 then raise exception 'card_shop: vouchers not found'; end if;
  execute replace(f, a, b);
end $$;
