-- Player Pick pack: four cards, each with the odds of a Premium pack's last
-- card (Holo or better). You keep one and the other three go back.
--
-- The four cards are made straight away but belong to nobody (user_id is
-- null) until one is chosen, so nothing can trade, sell or prestige them, and
-- a numbered card keeps its number while you decide. If you leave without
-- choosing, the shop asks you to choose next time, and you can't open another
-- Player Pick until you have. It starts hidden, for flash sales.

alter table card_pulls alter column user_id drop not null;
alter table card_pulls drop constraint if exists card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check
  check (pack in ('standard', 'premium', 'mythical', 'jumbo', 'pick', 'gift', 'prestige'));

insert into card_odds (key, grp, label, sort, value, default_value)
values ('price_pick', 'price', 'Player Pick', 5, 300, 300)
on conflict (key) do nothing;

update card_settings set value = value || '["pick"]'::jsonb
 where key = 'packs_hidden' and not value ? 'pick';

create table if not exists card_picks (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pulls bigint[] not null,
  chosen bigint,
  created_at timestamptz not null default now(),
  chosen_at timestamptz
);
create index if not exists card_picks_open on card_picks (user_id) where chosen is null;
alter table card_picks enable row level security;
revoke all on card_picks from anon, authenticated;

create or replace function public._card_pack_name(p text)
 returns text language sql immutable
as $$ select case p when 'mythical' then 'Gold' when 'pick' then 'Player Pick' else initcap(p) end $$;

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
  v_pick boolean := p_pack = 'pick';
  v_pulls bigint[] := '{}';
  v_pickid bigint;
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
    when 'pick' then array['hi', 'hi', 'hi', 'hi']
  end;
  if v_slots is null then raise exception 'Unknown pack'; end if;
  if exists (select 1 from accounts where user_id = auth.uid() and banned) then raise exception 'Your account is blocked'; end if;
  if v_pick and exists (select 1 from card_picks where user_id = auth.uid() and chosen is null) then
    raise exception 'Choose your card from your last Player Pick first';
  end if;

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
    -- A Player Pick's cards belong to nobody until one is chosen, but they
    -- exist, so a numbered card's number is held for it meanwhile.
    insert into card_pulls (user_id, card_id, serial, pack) values (case when v_pick then null else auth.uid() end, c.id, v_serial, p_pack)
    returning id into v_id;
    v_pulls := v_pulls || v_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
      'info', c.info, 'serial', v_serial, 'print_run', c.print_run));
  end loop;
  insert into card_pack_log (user_id, pack, price, sale_id, cards) values (auth.uid(), p_pack, v_price, s.id, v_ids);
  if v_pick then
    insert into card_picks (user_id, pulls) values (auth.uid(), v_pulls) returning id into v_pickid;
    select jsonb_agg(e || jsonb_build_object('pick_id', v_pickid)) into v_out from jsonb_array_elements(v_out) e;
  end if;
  return v_out;
end $$;


create or replace function public.card_pick_choose(p_pick bigint, p_pull bigint)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare k card_picks; r jsonb;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select * into k from card_picks where id = p_pick for update;
  if k.id is null or k.user_id != auth.uid() then raise exception 'That pick isn''t yours'; end if;
  if k.chosen is not null then raise exception 'You''ve already chosen from that pick'; end if;
  if not (p_pull = any (k.pulls)) then raise exception 'That card isn''t in the pick'; end if;
  update card_pulls set user_id = auth.uid() where id = p_pull and user_id is null;
  delete from card_pulls where id = any (k.pulls) and id != p_pull and user_id is null;
  update card_picks set chosen = p_pull, chosen_at = now() where id = k.id;
  select jsonb_build_object('pull_id', p.id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
         'info', c.info, 'serial', p.serial, 'print_run', c.print_run)
    into r from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = p_pull;
  return r;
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
        from card_flash_sales s where _card_sale_live(s)), '[]'::jsonb),
    -- A Player Pick you opened but haven't chosen from yet.
    'pick', (select jsonb_build_object('id', k.id, 'cards', (select jsonb_agg(jsonb_build_object('pull_id', p.id, 'id', c.id, 'kind', c.kind,
               'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'serial', p.serial, 'print_run', c.print_run, 'pick_id', k.id) order by p.id)
               from card_pulls p join card_catalogue c on c.id = p.card_id where p.id = any (k.pulls)))
        from card_picks k where k.user_id = auth.uid() and k.chosen is null order by k.id limit 1));
end $$;

do $$
declare f text; d text;
begin
  -- Let super admins sell and show the new pack.
  foreach f in array array['super_flash_start', 'super_set_pack_hidden'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f;
    if position($q$('standard', 'premium', 'mythical', 'jumbo')$q$ in d) = 0 then raise exception '% has changed', f; end if;
    execute replace(d, $q$('standard', 'premium', 'mythical', 'jumbo')$q$, $q$('standard', 'premium', 'mythical', 'jumbo', 'pick')$q$);
  end loop;
end $$;

revoke all on function public.card_pick_choose(bigint, bigint) from public, anon;
grant execute on function public.card_pick_choose(bigint, bigint) to authenticated;
