-- Flash sales, hidden packs, the Jumbo pack, and a log of every pack opened.
--
-- Flash sales: a super admin puts a pack on at a set price for a number of
-- packs, a number of minutes, or both, with an optional limit per person.
-- A pack bought in a sale is charged the sale price, and the sale counts it.
--
-- Hidden packs aren't shown in the shop and can only be bought while they're
-- on a flash sale. The Jumbo pack (two Standard packs and a Premium in one:
-- 14 normal cards and a Holo or better) starts hidden.
--
-- card_pack_log keeps a row for every pack opened, with what it cost and
-- which cards came out. Pulls can be sold back or prestiged away, so this is
-- the only full record of what packs have given.

alter table card_pulls drop constraint if exists card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check
  check (pack in ('standard', 'premium', 'mythical', 'jumbo', 'gift', 'prestige'));

insert into card_odds (key, grp, label, sort, value, default_value)
values ('price_jumbo', 'price', 'Jumbo pack', 4, 350, 350)
on conflict (key) do nothing;

insert into card_settings (key, value) values ('packs_hidden', '["jumbo"]')
on conflict (key) do nothing;

create table if not exists card_flash_sales (
  id bigint generated always as identity primary key,
  pack text not null,
  price integer not null check (price >= 0 and price <= 1000000),
  stock integer check (stock is null or stock > 0),
  per_user integer check (per_user is null or per_user > 0),
  sold integer not null default 0,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  ended_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (stock is not null or ends_at is not null)
);
alter table card_flash_sales enable row level security;
revoke all on card_flash_sales from anon, authenticated;

create table if not exists card_pack_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  pack text not null,
  price integer not null,
  sale_id bigint references card_flash_sales(id) on delete set null,
  cards text[] not null,
  opened_at timestamptz not null default now()
);
create index if not exists card_pack_log_sale on card_pack_log (sale_id, user_id);
alter table card_pack_log enable row level security;
revoke all on card_pack_log from anon, authenticated;

create or replace function public._card_sale_live(s card_flash_sales)
 returns boolean language sql stable set search_path to 'public'
as $$
  select s.ended_at is null and s.starts_at <= now() and (s.ends_at is null or s.ends_at > now())
     and (s.stock is null or s.sold < s.stock);
$$;

create or replace function public._card_pack_name(p text)
 returns text language sql immutable
as $$ select case p when 'mythical' then 'Gold' else initcap(p) end $$;

drop function if exists public.card_open_pack(text);
create or replace function public.card_open_pack(p_pack text, p_sale bigint default null)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare
  o jsonb;
  v_slots text[];
  v_slot text;
  v_kind text;
  c card_catalogue;
  s card_flash_sales;
  v_cid text;
  v_serial int;
  v_id bigint;
  v_out jsonb := '[]'::jsonb;
  v_used text[] := '{}';  -- people already in this pack
  v_ids text[] := '{}';
  v_price int;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  if not coalesce((select value = 'true'::jsonb from card_settings where key = 'packs_open'), false) then
    raise exception 'Packs aren''t on sale yet';
  end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into o from card_odds;
  v_slots := case p_pack
    when 'standard' then array['std', 'std', 'std', 'std', 'std']
    when 'premium' then array['std', 'std', 'std', 'std', 'hi']
    when 'mythical' then array['hi', 'hi', 'chase']
    when 'jumbo' then array_fill('std'::text, array[14]) || array['hi']
  end;
  if v_slots is null then raise exception 'Unknown pack'; end if;
  if exists (select 1 from accounts where user_id = auth.uid() and banned) then raise exception 'Your account is blocked'; end if;

  if p_sale is not null then
    select * into s from card_flash_sales where id = p_sale for update;
    if s.id is null or s.pack != p_pack then raise exception 'That sale is for a different pack'; end if;
    if s.stock is not null and s.sold >= s.stock then raise exception 'That flash sale has sold out'; end if;
    if not _card_sale_live(s) then raise exception 'That flash sale has ended'; end if;
    if s.per_user is not null and (select count(*) from card_pack_log where sale_id = s.id and user_id = auth.uid()) >= s.per_user then
      raise exception 'You''ve had the most packs you can in this sale (% each)', s.per_user;
    end if;
    v_price := s.price;
  else
    if coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb) ? p_pack then
      raise exception 'The % pack isn''t on sale right now', _card_pack_name(p_pack);
    end if;
    v_price := ceil(greatest(coalesce((o->>('price_' || p_pack))::numeric, 0), 0))::int;
  end if;

  if v_price > 0 then
    update accounts set tokens = tokens - v_price where user_id = auth.uid() and not banned and tokens >= v_price;
    if not found then
      raise exception 'You need % tokens to open a % pack', v_price, _card_pack_name(p_pack);
    end if;
  end if;
  if s.id is not null then update card_flash_sales set sold = sold + 1 where id = s.id; end if;

  foreach v_slot in array v_slots loop
    v_kind := case v_slot
      when 'std' then _card_pick(array['base', 'foil', 'holo', 'chase'],
        array[(o->>'std_base')::numeric, (o->>'std_foil')::numeric, (o->>'std_holo')::numeric, (o->>'std_chase')::numeric])
      when 'hi' then _card_pick(array['holo', 'chase'], array[(o->>'hi_holo')::numeric, (o->>'hi_chase')::numeric])
      else 'chase'
    end;
    c := null;
    v_cid := null;

    if v_kind = 'chase' then
      select x.id into v_cid from (
        select y.id, y.w, count(*) over (partition by y.grp) as n from (
          select cc.id, g.grp, coalesce((o->>('chase_' || g.grp))::numeric, 0) as w
            from card_catalogue cc,
                 lateral (select case when cc.kind = 'tribute' then 'one-of-one' else cc.kind end as grp) g
           where cc.active and cc.kind in ('legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location') and cc.player_slug != all (v_used)
             and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id and cp.pack != 'gift') < cc.print_run)
        ) y where y.w > 0
      ) x
      order by -ln(1 - random()) * x.n / x.w
      limit 1;
      if v_cid is null then v_kind := 'holo';
      else select * into c from card_catalogue where card_catalogue.id = v_cid; end if;
    end if;

    if c.id is null then
      select * into c from card_catalogue where active and kind = v_kind and player_slug != all (v_used) order by random() limit 1;
    end if;
    if c.id is null then
      select * into c from card_catalogue where active and kind = 'base' and player_slug != all (v_used) order by random() limit 1;
    end if;
    if c.id is null then raise exception 'There are no cards to pull yet'; end if;

    v_serial := null;
    if c.print_run is not null then
      perform pg_advisory_xact_lock(hashtext('card:' || c.id));
      select min(n) into v_serial from generate_series(1, c.print_run) n where not exists (select 1 from card_pulls cp where cp.card_id = c.id and cp.serial = n);
      if v_serial is null then
        select * into c from card_catalogue where active and kind = 'legend' and player_slug != all (v_used) order by random() limit 1;
      end if;
    end if;

    v_used := v_used || c.player_slug;
    v_ids := v_ids || c.id;
    insert into card_pulls (user_id, card_id, serial, pack) values (auth.uid(), c.id, v_serial, p_pack)
    returning id into v_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
      'info', c.info, 'serial', v_serial, 'print_run', c.print_run));
  end loop;
  insert into card_pack_log (user_id, pack, price, sale_id, cards) values (auth.uid(), p_pack, v_price, s.id, v_ids);
  return v_out;
end $$;

create or replace function public.card_shop()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  return jsonb_build_object(
    'packs_open', coalesce((select value = 'true'::jsonb from card_settings where key = 'packs_open'), false),
    'tokens', (select tokens from accounts where user_id = auth.uid()),
    'prices', (select coalesce(jsonb_object_agg(replace(key, 'price_', ''), ceil(value)::int), '{}'::jsonb) from card_odds where grp = 'price'),
    'quicksell', (select coalesce(jsonb_object_agg(replace(key, 'qs_', ''), floor(value)::int), '{}'::jsonb) from card_odds where grp = 'quicksell'),
    'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),
    'now', now(),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'pack', s.pack, 'price', s.price, 'stock', s.stock,
               'sold', s.sold, 'per_user', s.per_user, 'ends_at', s.ends_at,
               'mine', (select count(*) from card_pack_log l where l.sale_id = s.id and l.user_id = auth.uid())) order by s.id)
        from card_flash_sales s where _card_sale_live(s)), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------ super admin

create or replace function public.super_flash_start(p_pack text, p_price integer, p_stock integer default null,
                                                    p_minutes integer default null, p_per_user integer default null)
 returns bigint language plpgsql security definer set search_path to 'public'
as $$
declare sid bigint;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_pack not in ('standard', 'premium', 'mythical', 'jumbo') then raise exception 'Unknown pack'; end if;
  if p_price is null or p_price < 0 or p_price > 1000000 then raise exception 'The price has to be between 0 and 1,000,000 tokens'; end if;
  if p_stock is null and p_minutes is null then raise exception 'Set how many packs, how many minutes, or both'; end if;
  if p_stock is not null and (p_stock < 1 or p_stock > 100000) then raise exception 'Packs have to be between 1 and 100,000'; end if;
  if p_minutes is not null and (p_minutes < 1 or p_minutes > 10080) then raise exception 'Minutes have to be between 1 and 10,080 (a week)'; end if;
  if p_per_user is not null and p_per_user < 1 then raise exception 'The limit per person has to be at least 1'; end if;
  if exists (select 1 from card_flash_sales s where s.pack = p_pack and _card_sale_live(s)) then
    raise exception 'That pack already has a flash sale on. End it first';
  end if;
  insert into card_flash_sales (pack, price, stock, per_user, ends_at, created_by)
  values (p_pack, p_price, p_stock, p_per_user, case when p_minutes is not null then now() + make_interval(mins => p_minutes) end, auth.uid())
  returning id into sid;
  return sid;
end $$;

create or replace function public.super_flash_end(p_sale bigint)
 returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  update card_flash_sales set ended_at = now() where id = p_sale and ended_at is null;
end $$;

create or replace function public.super_flash_list()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return jsonb_build_object(
    'hidden', coalesce((select value from card_settings where key = 'packs_hidden'), '[]'::jsonb),
    'now', now(),
    'sales', coalesce((select jsonb_agg(x order by x.id desc) from (
      select s.id, s.pack, s.price, s.stock, s.sold, s.per_user, s.starts_at, s.ends_at, s.ended_at, _card_sale_live(s) as live,
             (select coalesce(sum(price), 0) from card_pack_log l where l.sale_id = s.id) as takings,
             (select count(distinct user_id) from card_pack_log l where l.sale_id = s.id) as buyers
        from card_flash_sales s order by s.id desc limit 20) x), '[]'::jsonb));
end $$;

create or replace function public.super_set_pack_hidden(p_pack text, p_hidden boolean)
 returns void language plpgsql security definer set search_path to 'public'
as $$
declare h jsonb;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_pack not in ('standard', 'premium', 'mythical', 'jumbo') then raise exception 'Unknown pack'; end if;
  select coalesce(value, '[]'::jsonb) into h from card_settings where key = 'packs_hidden';
  h := coalesce((select jsonb_agg(v) from jsonb_array_elements_text(coalesce(h, '[]')) v where v != p_pack), '[]'::jsonb);
  if p_hidden then h := h || to_jsonb(p_pack); end if;
  insert into card_settings (key, value) values ('packs_hidden', h) on conflict (key) do update set value = excluded.value;
end $$;

revoke all on function public._card_sale_live(card_flash_sales) from public, anon, authenticated;
revoke all on function public.card_open_pack(text, bigint), public.super_flash_start(text, integer, integer, integer, integer),
  public.super_flash_end(bigint), public.super_flash_list(), public.super_set_pack_hidden(text, boolean) from public, anon;
grant execute on function public.card_open_pack(text, bigint), public.super_flash_start(text, integer, integer, integer, integer),
  public.super_flash_end(bigint), public.super_flash_list(), public.super_set_pack_hidden(text, boolean) to authenticated;
