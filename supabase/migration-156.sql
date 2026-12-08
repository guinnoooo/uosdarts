-- Pack prices: Standard 100, Premium 500, Gold 2,500 tokens. Kept with the drop
-- rates so super admins can change them on the Drop rates tab. Opening a pack
-- takes the price in the same step that checks the balance, so two packs
-- opened at once can't spend the same tokens, and a pack that fails to open
-- costs nothing.

insert into card_odds (key, grp, label, sort, value, default_value) values
  ('price_standard', 'price', 'Standard pack', 1, 100, 100),
  ('price_premium', 'price', 'Premium pack', 2, 500, 500),
  ('price_mythical', 'price', 'Gold pack', 3, 2500, 2500)
on conflict (key) do update set value = excluded.value, default_value = excluded.default_value, grp = excluded.grp, label = excluded.label, sort = excluded.sort;

-- Prices must be whole numbers of tokens; weights can be anything zero or more.
create or replace function public.card_set_odds(p_odds jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare g text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if jsonb_typeof(p_odds) != 'object' then raise exception 'Expected an object of weights'; end if;
  if exists (select 1 from jsonb_each(p_odds) e join card_odds k on k.key = e.key
              where jsonb_typeof(e.value) != 'number' or (e.value)::text::numeric < 0) then
    raise exception 'Weights must be numbers of zero or more';
  end if;
  if exists (select 1 from jsonb_each(p_odds) e join card_odds k on k.key = e.key
              where k.grp = 'price' and ((e.value)::text::numeric != trunc((e.value)::text::numeric) or (e.value)::text::numeric > 1000000)) then
    raise exception 'Pack prices must be whole numbers of tokens, up to a million';
  end if;
  update card_odds k set value = (p_odds->>k.key)::numeric where p_odds ? k.key;
  for g in select distinct grp from card_odds where grp != 'price' loop
    if not exists (select 1 from card_odds where grp = g and value > 0) then
      raise exception 'Each group needs at least one weight above zero';
    end if;
  end loop;
end $function$;

-- Charge for the pack as it opens.
do $$
declare d text; anchor text := '  if v_slots is null then raise exception ''Unknown pack''; end if;';
begin
  select pg_get_functiondef('public.card_open_pack'::regproc) into d;
  if position(anchor in d) = 0 or position('v_used text[]' in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  d := replace(d, 'v_used text[] := ''{}'';', 'v_used text[] := ''{}'';
  v_price int;');
  d := replace(d, anchor, anchor || '
  v_price := ceil(greatest(coalesce((o->>(''price_'' || p_pack))::numeric, 0), 0))::int;
  if v_price > 0 then
    update accounts set tokens = tokens - v_price where user_id = auth.uid() and not banned and tokens >= v_price;
    if not found then
      raise exception ''You need % tokens to open a % pack'', v_price, case p_pack when ''mythical'' then ''Gold'' else initcap(p_pack) end;
    end if;
  end if;');
  execute d;
end $$;

-- What the shop needs: each pack's price and your balance.
create or replace function public.card_shop()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  return jsonb_build_object(
    'tokens', (select tokens from accounts where user_id = auth.uid()),
    'prices', (select coalesce(jsonb_object_agg(replace(key, 'price_', ''), ceil(value)::int), '{}'::jsonb) from card_odds where grp = 'price'));
end $function$;
revoke execute on function public.card_shop() from public, anon;
grant execute on function public.card_shop() to authenticated;
