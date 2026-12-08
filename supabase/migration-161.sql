-- Quick selling cards back for tokens, and trading cards between accounts.
--
-- Quick sell: any card you own outright (not a free copy, not on the market)
-- can be sold straight back for a fixed number of tokens. Super admins set
-- the price for each kind on the Drop rates tab. A Prestige I is worth three
-- normal copies and a Prestige II nine, as that's what went into them.
-- A numbered card that's sold back goes back into the packs with its number,
-- so a 1 of 1 can be pulled again.
--
-- Trades: offer some of your cards, ask for some of theirs, and add tokens if
-- you like. Nothing is held while the offer is open; it's all checked again
-- when they accept, and an offer that can no longer go through is voided.

-- ------------------------------------------------------------ quick sell prices

insert into card_odds (key, grp, label, sort, value, default_value) values
  ('qs_base', 'quicksell', 'Base', 1, 2, 2),
  ('qs_foil', 'quicksell', 'Foil', 2, 5, 5),
  ('qs_holo', 'quicksell', 'Holo', 3, 10, 10),
  ('qs_location', 'quicksell', 'Location', 4, 40, 40),
  ('qs_stage-winner', 'quicksell', 'Stage Winner', 5, 40, 40),
  ('qs_moments', 'quicksell', 'Moments', 6, 60, 60),
  ('qs_legend', 'quicksell', 'Legend', 7, 80, 80),
  ('qs_signature', 'quicksell', 'Signature', 8, 100, 100),
  ('qs_one-of-one', 'quicksell', '1 of 1', 9, 500, 500),
  ('qs_tribute', 'quicksell', 'Tribute', 10, 500, 500)
on conflict (key) do nothing;

create or replace function public.card_set_odds(p_odds jsonb)
 returns void language plpgsql security definer set search_path to 'public'
as $$
declare g text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if jsonb_typeof(p_odds) != 'object' then raise exception 'Expected an object of weights'; end if;
  if exists (select 1 from jsonb_each(p_odds) e join card_odds k on k.key = e.key
              where jsonb_typeof(e.value) != 'number' or (e.value)::text::numeric < 0) then
    raise exception 'Weights must be numbers of zero or more';
  end if;
  if exists (select 1 from jsonb_each(p_odds) e join card_odds k on k.key = e.key
              where k.grp in ('price', 'quicksell') and ((e.value)::text::numeric != trunc((e.value)::text::numeric) or (e.value)::text::numeric > 1000000)) then
    raise exception 'Prices must be whole numbers of tokens, up to a million';
  end if;
  update card_odds k set value = (p_odds->>k.key)::numeric where p_odds ? k.key;
  for g in select distinct grp from card_odds where grp not in ('price', 'quicksell') loop
    if not exists (select 1 from card_odds where grp = g and value > 0) then
      raise exception 'Each group needs at least one weight above zero';
    end if;
  end loop;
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
    'quicksell', (select coalesce(jsonb_object_agg(replace(key, 'qs_', ''), floor(value)::int), '{}'::jsonb) from card_odds where grp = 'quicksell'));
end $$;

-- What one copy sells back for.
create or replace function public._card_qs_value(p_kind text, p_prestige int)
 returns int language sql stable security definer set search_path to 'public'
as $$
  select coalesce(floor((select value from card_odds where key = 'qs_' || p_kind))::int, 0) * (array[1, 3, 9])[coalesce(p_prestige, 0) + 1];
$$;

-- Copies someone owns outright: pulled or traded for, not free, not on the market.
create or replace function public._card_tradeable(p_user uuid)
 returns setof card_pulls language sql stable security definer set search_path to 'public'
as $$
  select p.* from card_pulls p
   where p.user_id = p_user and p.pack != 'gift'
     and not exists (select 1 from card_listings l where l.pull_id = p.id and l.status = 'open');
$$;

-- ------------------------------------------------------------ trades

create table if not exists card_trades (
  id bigint generated always as identity primary key,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  give bigint[] not null default '{}',
  want bigint[] not null default '{}',
  tokens integer not null default 0 check (tokens >= 0 and tokens <= 10000000),
  cards jsonb not null default '[]',
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'cancelled', 'void')),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists card_trades_from on card_trades (from_user, status);
create index if not exists card_trades_to on card_trades (to_user, status);
alter table card_trades enable row level security;
revoke all on card_trades from anon, authenticated;

-- Open trades that include any of these copies can't happen any more.
create or replace function public._card_trades_void(p_pulls bigint[])
 returns void language sql security definer set search_path to 'public'
as $$
  update card_trades set status = 'void', closed_at = now()
   where status = 'open' and (give && p_pulls or want && p_pulls);
$$;

-- People you can trade with.
create or replace function public.card_trade_people()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.user_id, 'name', a.display_name,
           'cards', (select count(*) from _card_tradeable(a.user_id))) order by lower(a.display_name))
    from accounts a
   where a.user_id != auth.uid() and not a.banned and coalesce(a.display_name, '') != ''), '[]'::jsonb);
end $$;

-- Someone's tradeable copies (yours if p_user is null).
create or replace function public.card_trade_cards(p_user uuid default null)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare u uuid := coalesce(p_user, auth.uid());
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  if exists (select 1 from accounts where user_id = u and banned) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('pull', p.id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug,
           'name', c.name, 'info', c.info, 'print_run', c.print_run, 'serial', p.serial, 'prestige', p.prestige)
           order by c.kind, c.name, p.prestige desc, p.serial)
    from _card_tradeable(u) p join card_catalogue c on c.id = p.card_id), '[]'::jsonb);
end $$;

create or replace function public.card_trade_offer(p_to uuid, p_give bigint[], p_want bigint[], p_tokens integer default 0)
 returns bigint language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); g bigint[]; w bigint[]; t int := coalesce(p_tokens, 0); snap jsonb; tid bigint;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  if p_to is null or p_to = uid then raise exception 'Pick someone else to trade with'; end if;
  if not exists (select 1 from accounts where user_id = p_to and not banned) then raise exception 'That account can''t trade'; end if;
  select coalesce(array_agg(distinct x), '{}') into g from unnest(coalesce(p_give, '{}')) x;
  select coalesce(array_agg(distinct x), '{}') into w from unnest(coalesce(p_want, '{}')) x;
  if cardinality(g) + cardinality(w) = 0 then raise exception 'Add at least one card to the trade'; end if;
  if cardinality(g) + cardinality(w) > 40 then raise exception 'A trade can have up to 40 cards'; end if;
  if t < 0 or t > 10000000 then raise exception 'Tokens have to be between 0 and 10,000,000'; end if;
  if t > (select tokens from accounts where user_id = uid) then raise exception 'You only have % tokens', (select tokens from accounts where user_id = uid); end if;
  if (select count(*) from _card_tradeable(uid) where id = any (g)) != cardinality(g) then
    raise exception 'Some of the cards you''re offering aren''t yours to trade (free copies and cards on the market can''t be traded)';
  end if;
  if (select count(*) from _card_tradeable(p_to) where id = any (w)) != cardinality(w) then
    raise exception 'Some of the cards you asked for can''t be traded any more';
  end if;
  if (select count(*) from card_trades where from_user = uid and status = 'open') >= 20 then
    raise exception 'You can have up to 20 open offers. Cancel one first';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('side', case when p.id = any (g) then 'give' else 'want' end, 'pull', p.id,
           'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info,
           'print_run', c.print_run, 'serial', p.serial, 'prestige', p.prestige)), '[]')
    into snap
    from card_pulls p join card_catalogue c on c.id = p.card_id
   where p.id = any (g || w);
  insert into card_trades (from_user, to_user, give, want, tokens, cards) values (uid, p_to, g, w, t, snap)
  returning id into tid;
  return tid;
end $$;

create or replace function public.card_trade_respond(p_trade bigint, p_accept boolean)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); tr card_trades; why text;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select * into tr from card_trades where id = p_trade for update;
  if tr.id is null or tr.to_user != uid then raise exception 'That offer isn''t yours to answer'; end if;
  if tr.status != 'open' then raise exception 'That offer has already been closed'; end if;
  if not p_accept then
    update card_trades set status = 'declined', closed_at = now() where id = tr.id;
    return jsonb_build_object('ok', true, 'status', 'declined');
  end if;

  perform card_market_settle();
  -- Lock both accounts and every card in the trade, always in the same order.
  perform 1 from accounts where user_id in (tr.from_user, tr.to_user) order by user_id for update;
  perform 1 from card_pulls where id = any (tr.give || tr.want) order by id for update;
  if exists (select 1 from accounts where user_id = tr.from_user and banned) then
    why := 'Their account can''t trade any more';
  elsif (select count(*) from _card_tradeable(tr.from_user) where id = any (tr.give)) != cardinality(tr.give) then
    why := 'Some of the cards they offered aren''t theirs to trade any more';
  elsif (select count(*) from _card_tradeable(tr.to_user) where id = any (tr.want)) != cardinality(tr.want) then
    why := 'Some of the cards they asked for aren''t yours to trade any more';
  elsif tr.tokens > (select tokens from accounts where user_id = tr.from_user) then
    why := 'They don''t have the tokens they offered any more';
  end if;
  if why is not null then
    update card_trades set status = 'void', closed_at = now() where id = tr.id;
    return jsonb_build_object('ok', false, 'status', 'void', 'message', why || ', so the offer has been cancelled');
  end if;

  update card_pulls set user_id = tr.to_user where id = any (tr.give);
  update card_pulls set user_id = tr.from_user where id = any (tr.want);
  if tr.tokens > 0 then
    update accounts set tokens = tokens - tr.tokens where user_id = tr.from_user;
    update accounts set tokens = tokens + tr.tokens where user_id = tr.to_user;
  end if;
  update card_trades set status = 'accepted', closed_at = now() where id = tr.id;
  perform _card_trades_void(tr.give || tr.want);
  return jsonb_build_object('ok', true, 'status', 'accepted');
end $$;

create or replace function public.card_trade_cancel(p_trade bigint)
 returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  update card_trades set status = 'cancelled', closed_at = now()
   where id = p_trade and from_user = auth.uid() and status = 'open';
  if not found then raise exception 'That offer is already closed'; end if;
end $$;

-- Your open offers both ways, and the last 20 closed ones.
create or replace function public.card_trades()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid();
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  return jsonb_build_object('trades', coalesce((select jsonb_agg(x order by x.open desc, x.at desc) from (
    select t.id, t.status, t.status = 'open' as open, t.tokens, t.cards, t.created_at, t.closed_at,
           coalesce(t.closed_at, t.created_at) as at, t.from_user = uid as mine,
           (select display_name from accounts where user_id = t.from_user) as from_name,
           (select display_name from accounts where user_id = t.to_user) as to_name,
           t.status = 'open'
             and (select count(*) from _card_tradeable(t.from_user) where id = any (t.give)) = cardinality(t.give)
             and (select count(*) from _card_tradeable(t.to_user) where id = any (t.want)) = cardinality(t.want)
             and t.tokens <= (select tokens from accounts where user_id = t.from_user) as valid
      from card_trades t
     where (t.from_user = uid or t.to_user = uid)
       and (t.status = 'open' or t.id in (select id from card_trades where (from_user = uid or to_user = uid) and status != 'open'
                                            order by closed_at desc nulls last limit 20))) x), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------ quick sell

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
  select coalesce(sum(_card_qs_value(c.kind, p.prestige)), 0) into total
    from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = any (ids);
  perform _card_trades_void(ids);
  delete from card_pulls where id = any (ids);
  update accounts set tokens = tokens + total where user_id = uid returning tokens into bal;
  return jsonb_build_object('sold', cardinality(ids), 'tokens', total, 'balance', bal);
end $$;

-- ------------------------------------------------------------ numbers go back in

-- A numbered card sold back leaves a gap in its numbers, so a new pull takes
-- the lowest free number instead of one past the highest.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.card_open_pack'::regproc);
  if position('select coalesce(max(serial), 0) + 1 into v_serial from card_pulls where card_id = c.id;' in d) = 0
     or position('if v_serial > c.print_run then' in d) = 0 then
    raise exception 'card_open_pack has changed: update the serial step by hand';
  end if;
  d := replace(d, 'select coalesce(max(serial), 0) + 1 into v_serial from card_pulls where card_id = c.id;',
    'select min(s) into v_serial from generate_series(1, c.print_run) s where not exists (select 1 from card_pulls cp where cp.card_id = c.id and cp.serial = s);');
  d := replace(d, 'if v_serial > c.print_run then', 'if v_serial is null then');
  execute d;
end $$;

revoke all on function public._card_qs_value(text, int), public._card_tradeable(uuid), public._card_trades_void(bigint[]) from public, anon, authenticated;
revoke all on function public.card_trade_people(), public.card_trade_cards(uuid), public.card_trade_offer(uuid, bigint[], bigint[], integer),
  public.card_trade_respond(bigint, boolean), public.card_trade_cancel(bigint), public.card_trades(), public.card_quicksell(bigint[]) from public, anon;
grant execute on function public.card_trade_people(), public.card_trade_cards(uuid), public.card_trade_offer(uuid, bigint[], bigint[], integer),
  public.card_trade_respond(bigint, boolean), public.card_trade_cancel(bigint), public.card_trades(), public.card_quicksell(bigint[]) to authenticated;
