-- Trading cards: drop rates that super admins can change from the site, and
-- Salvador Luther-Payne's Tribute card.
--
-- card_odds holds every drop rate as a weight. Weights in a group are shared
-- out in proportion, so they don't have to add up to 100. The groups are:
--   std_*    each normal card in a pack: Base, Foil, Holo or a rare card
--   hi_*     the Holo-or-better card (last card of Premium, two in Mythical)
--   chase_*  which kind of rare card, once a rare card is drawn. A kind's
--            weight is shared between every card of that kind with stock
--            left. Tribute cards share the 1 of 1 weight, so each one drops
--            exactly as often as a single 1 of 1.
-- card_get_odds and card_set_odds are for the Drop rates tab on /cards/.

alter table public.card_catalogue drop constraint if exists card_catalogue_kind_check;
alter table public.card_catalogue add constraint card_catalogue_kind_check
  check (kind in ('base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute'));

create table if not exists public.card_odds (
  key text primary key,
  grp text not null,
  label text not null,
  sort integer not null,
  value numeric not null check (value >= 0),
  default_value numeric not null
);
alter table public.card_odds enable row level security;

insert into public.card_odds (key, grp, label, sort, value, default_value) values
  ('std_base', 'std', 'Base', 1, 70, 70),
  ('std_foil', 'std', 'Foil', 2, 20, 20),
  ('std_holo', 'std', 'Holo', 3, 8, 8),
  ('std_chase', 'std', 'Rare card', 4, 2, 2),
  ('hi_holo', 'hi', 'Holo', 5, 75, 75),
  ('hi_chase', 'hi', 'Rare card', 6, 25, 25),
  ('chase_legend', 'chase', 'Legend', 7, 30, 30),
  ('chase_stage-winner', 'chase', 'Stage Winner', 8, 25, 25),
  ('chase_moments', 'chase', 'Moments', 9, 20, 20),
  ('chase_signature', 'chase', 'Signature', 10, 17, 17),
  ('chase_one-of-one', 'chase', '1 of 1 and Tribute', 11, 8, 8)
on conflict (key) do nothing;

-- Picks one of p_items, in proportion to p_weights.
create or replace function public._card_pick(p_items text[], p_weights numeric[])
returns text
language plpgsql volatile set search_path to 'public' as $function$
declare
  total numeric := 0;
  r numeric;
  i int;
begin
  for i in 1 .. array_length(p_items, 1) loop total := total + greatest(coalesce(p_weights[i], 0), 0); end loop;
  if total <= 0 then return p_items[1]; end if;
  r := random()::numeric * total;
  for i in 1 .. array_length(p_items, 1) loop
    r := r - greatest(coalesce(p_weights[i], 0), 0);
    if r < 0 then return p_items[i]; end if;
  end loop;
  return p_items[array_length(p_items, 1)];
end $function$;
revoke all on function public._card_pick(text[], numeric[]) from public, anon, authenticated;

create or replace function public.card_open_pack(p_pack text)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  o jsonb;
  v_slots text[];
  v_slot text;
  v_kind text;
  c card_catalogue;
  v_cid text;
  v_serial int;
  v_id bigint;
  v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not is_super() then raise exception 'Trading cards are in a closed trial'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into o from card_odds;
  v_slots := case p_pack
    when 'standard' then array['std', 'std', 'std', 'std', 'std']
    when 'premium' then array['std', 'std', 'std', 'std', 'hi']
    when 'mythical' then array['hi', 'hi', 'chase']
  end;
  if v_slots is null then raise exception 'Unknown pack'; end if;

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
           where cc.active and cc.kind in ('legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute')
             and (cc.print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id) < cc.print_run)
        ) y where y.w > 0
      ) x
      order by -ln(1 - random()) * x.n / x.w
      limit 1;
      if v_cid is null then v_kind := 'holo';
      else select * into c from card_catalogue where card_catalogue.id = v_cid; end if;
    end if;

    if c.id is null then
      select * into c from card_catalogue where active and kind = v_kind order by random() limit 1;
    end if;
    if c.id is null then
      select * into c from card_catalogue where active and kind = 'base' order by random() limit 1;
    end if;
    if c.id is null then raise exception 'There are no cards to pull yet'; end if;

    v_serial := null;
    if c.print_run is not null then
      -- One pull at a time per numbered card, so two packs can't share a number.
      perform pg_advisory_xact_lock(hashtext('card:' || c.id));
      select coalesce(max(serial), 0) + 1 into v_serial from card_pulls where card_id = c.id;
      if v_serial > c.print_run then
        select * into c from card_catalogue where active and kind = 'legend' order by random() limit 1;
        v_serial := null;
      end if;
    end if;

    insert into card_pulls (user_id, card_id, serial, pack) values (auth.uid(), c.id, v_serial, p_pack)
    returning id into v_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'pull_id', v_id, 'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name,
      'info', c.info, 'serial', v_serial, 'print_run', c.print_run));
  end loop;
  return v_out;
end $function$;

-- The drop rates, plus how many cards of each kind still have stock, so the
-- tab can show the chance of each single card.
create or replace function public.card_get_odds()
returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return jsonb_build_object(
    'odds', (select jsonb_agg(to_jsonb(x) order by x.sort) from card_odds x),
    'counts', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
      select case when kind = 'tribute' then 'one-of-one' else kind end as k, count(*) as n
        from card_catalogue cc
       where active and (print_run is null or (select count(*) from card_pulls cp where cp.card_id = cc.id) < print_run)
       group by 1) z));
end $function$;

-- Saves new weights: p_odds is {"std_base": 70, ...}. Unknown keys are
-- ignored. Each group needs at least one weight above zero.
create or replace function public.card_set_odds(p_odds jsonb)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare g text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if jsonb_typeof(p_odds) != 'object' then raise exception 'Expected an object of weights'; end if;
  if exists (select 1 from jsonb_each(p_odds) e join card_odds k on k.key = e.key
              where jsonb_typeof(e.value) != 'number' or (e.value)::text::numeric < 0) then
    raise exception 'Weights must be numbers of zero or more';
  end if;
  update card_odds k set value = (p_odds->>k.key)::numeric where p_odds ? k.key;
  for g in select distinct grp from card_odds loop
    if not exists (select 1 from card_odds where grp = g and value > 0) then
      raise exception 'Each group needs at least one weight above zero';
    end if;
  end loop;
end $function$;

revoke all on function public.card_get_odds() from public, anon;
revoke all on function public.card_set_odds(jsonb) from public, anon;
grant execute on function public.card_get_odds() to authenticated;
grant execute on function public.card_set_odds(jsonb) to authenticated;

-- The card_collection listing already covers every active kind, Tribute
-- included.

insert into public.card_catalogue (id, kind, player_slug, name, print_run)
values ('tribute:salvador-luther-payne', 'tribute', 'salvador-luther-payne', 'Salvador Luther-Payne', 1)
on conflict (id) do nothing;
