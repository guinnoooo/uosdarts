-- Pro cards: a pink card of any player, always 90 overall in Squad Battles,
-- from the Pro Card SBC (one each). They're never in packs or Draft, and
-- can't be traded, sold or handed in (they stay inactive in the catalogue).

-- A card type can have a fixed rating instead of the player's plus a bonus.
-- 102.2 shows as 90 (see _squad_show).
alter table squad_bonus add column if not exists fixed numeric;
insert into squad_bonus (grp, lvl, fixed) values ('pro', array[0, 0, 0], 102.2)
on conflict (grp) do update set lvl = excluded.lvl, fixed = excluded.fixed;

alter table card_catalogue drop constraint if exists card_catalogue_kind_check;
alter table card_catalogue add constraint card_catalogue_kind_check check (kind = any (array['base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw', 'xmas', 'bauble', 'snowglobe', 'star', 'refractor', 'gem', 'drinker', 'pro']));

-- One Pro card for every player with a Base card.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'pro:' || c.player_slug, 'pro', c.player_slug, c.name, '{"ovr": 90}'::jsonb, null, false
  from card_catalogue c join draft_players d on d.slug = c.player_slug
 where c.kind = 'base' and c.active
on conflict (id) do nothing;

insert into draft_cards (id, people, grp, ovr)
select c.id, array[c.player_slug], 'pro', 90 from card_catalogue c
 where c.kind = 'pro' and not exists (select 1 from draft_cards d where d.id = c.id);

create or replace function _squad_owned(p_user uuid)
returns table (pull bigint, card text, people text[], grp text, prestige integer, serial integer, raw numeric)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.card_id, d.people, d.grp, p.prestige::int, p.serial, coalesce(b.fixed, r.ovr + b.lvl[p.prestige + 1])
    from card_pulls p join draft_cards d on d.id = p.card_id join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.squad, dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r
   where p.user_id = p_user and r.ovr is not null;
$$;

create or replace function card_overalls() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not card_player() then raise exception 'Log in to see your cards'; end if;
  return (select coalesce(jsonb_object_agg(d.id, jsonb_build_array(_squad_show(coalesce(b.fixed, r.ovr + b.lvl[1])), _squad_show(coalesce(b.fixed, r.ovr + b.lvl[2])), _squad_show(coalesce(b.fixed, r.ovr + b.lvl[3])))), '{}')
    from draft_cards d join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.squad, dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r
   where r.ovr is not null);
end $$;

create or replace function _squad_trial_team(p jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare t jsonb; n int;
begin
  if p->>'user' is not null then
    t := _squad_any((p->>'user')::uuid);
    if t is null then raise exception 'They don''t have six different players yet'; end if;
    return t;
  end if;
  select count(*), jsonb_agg(jsonb_build_object('card', d.id, 'prestige', z.lvl, 'serial', null, 'raw', coalesce(b.fixed, r.ovr + b.lvl[z.lvl + 1]), 'tags', _squad_tags(d.people, d.grp)) order by z.o) into n, t
    from (select x->>'id' as id, least(2, greatest(0, coalesce((x->>'lvl')::int, 0))) as lvl, o from jsonb_array_elements(p->'cards') with ordinality y(x, o)) z
    join draft_cards d on d.id = z.id join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.squad, dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r where r.ovr is not null;
  if n != 6 then raise exception 'Pick six cards for each custom team'; end if;
  return jsonb_build_object('cards', t, 'lineup', _squad_lineup(null),
    'venue', (select jsonb_build_object('card', v.card_id, 'prestige', least(2, greatest(0, coalesce((p->'venue'->>'lvl')::int, 0)))) from squad_venues v where v.card_id = p->'venue'->>'id'));
end $$;

create or replace function super_throw_cards() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return (select coalesce(jsonb_agg(_draft_card(d.id) || jsonb_build_object('ovr', case when b.fixed is not null then jsonb_build_array(_squad_show(b.fixed))
             when b.lvl[1] = b.lvl[3] then jsonb_build_array(_squad_show(r.ovr + b.lvl[1]))
             else jsonb_build_array(_squad_show(r.ovr + b.lvl[1]), _squad_show(r.ovr + b.lvl[2]), _squad_show(r.ovr + b.lvl[3])) end) order by coalesce(b.fixed, r.ovr + b.lvl[1]) desc, d.id), '[]')
    from draft_cards d join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.squad, dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r
   where r.ovr is not null);
end $$;

-- Draft never offers a Pro card.
create or replace function _draft_draw(p_n integer, p_out text[], p_min numeric default null, p_near numeric default null) returns text[]
language plpgsql security definer set search_path to 'public' as $$
declare used text[] := p_out; got text[] := '{}'; r record;
begin
  for r in
    select c.id, c.people from (
      select d.*, count(*) over (partition by d.grp) as cnt from draft_cards d
       where not d.people && p_out and d.grp != 'pro' and (p_min is null or d.ovr >= p_min)) c
     order by -ln(1 - random()) / (_draft_weight(c.grp) / c.cnt * case when p_near is null then 1 else exp(-power((c.ovr - p_near) / 3, 2)) + 1e-9 end)
  loop
    continue when r.people && used;
    got := got || r.id; used := used || r.people;
    exit when cardinality(got) >= p_n;
  end loop;
  return got;
end $$;

-- The weekly refresh keeps the Pro cards (inactive, so it would drop them).
create or replace function _draft_refresh() returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  insert into draft_players (slug, name, ovr, parts)
  select z.slug, z.name, round(greatest(45, least(92, 22 + 1.1 * z.s)), 1),
         jsonb_build_object('avg', round(z.a, 1), 'darts', z.d, 'avg_used', round(z.avg_s, 1), 'results', round(z.g, 1), 'finishing', round(z.co, 1))
    from (
      select y.*, 0.75 * y.avg_s + 0.25 * case when y.rated then y.g else y.avg_s end + y.co as s from (
        select x.*, (coalesce(x.a, 0) * x.d + coalesce(x.prov, x.g) * 400) / (x.d + 400) as avg_s,
               case when x.dbl is null or x.a is null then 0
                    else greatest(-2, least(2, (x.dbl - greatest(8, least(35, 0.54 * x.a - 10.7))) * 0.2 * x.d / (x.d + 1000))) end as co
          from (
            select p.slug, p.name, p.provisional_avg as prov,
                   coalesce((m.career->>'darts')::numeric, 0) as d,
                   0.6 * (m.career->>'avg')::numeric + 0.4 * coalesce((m.form->>'avg')::numeric, (m.career->>'avg')::numeric) as a,
                   nullif(replace(m.career->>'dbl_pct', '%', ''), '')::numeric as dbl,
                   38 + (coalesce(42 + (m.rating - 1600) * 0.03, 38) - 38) * greatest(0, 1 - power(coalesce(m.rd, 350) / 350, 2)) as g, m.rating is not null as rated
              from players p left join model_cache m on m.player_id = p.id
             where not coalesce(p.is_team, false)
               and exists (select 1 from card_catalogue c where c.player_slug = p.slug or c.info->'a'->>'slug' = p.slug or c.info->'b'->>'slug' = p.slug)
          ) x) y) z
  on conflict (slug) do update set name = excluded.name, ovr = excluded.ovr, parts = excluded.parts;

  delete from draft_cards where true;
  insert into draft_cards (id, people, grp, ovr)
  select c.id, c.people, c.grp, least(99, r.ovr + _draft_bonus(c.grp))
    from (
      select cc.id,
             case when cc.kind = 'rivalry' then array[cc.info->'a'->>'slug', cc.info->'b'->>'slug'] else array[cc.player_slug] end as people,
             _card_chase_grp(cc.kind, cc.info) as grp
        from card_catalogue cc
       where cc.active and cc.kind not in ('location', 'star', 'bauble', 'snowglobe', 'rivalry')) c
    cross join lateral (select max(coalesce(dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (c.people)) r
   where r.ovr is not null and _draft_weight(c.grp) > 0;
  get diagnostics n = row_count;
  insert into draft_cards (id, people, grp, ovr)
  select c.id, array[c.player_slug], 'pro', 90 from card_catalogue c where c.kind = 'pro';

  delete from draft_links where true;
  insert into draft_links
  select x.player_slug, y.player_slug, (x.info->>'year') || ' committee', 2
    from card_catalogue x join card_catalogue y on y.kind = 'committee' and y.info->>'year' = x.info->>'year' and x.player_slug < y.player_slug
   where x.kind = 'committee' on conflict do nothing;
  insert into draft_links
  select x.player_slug, y.player_slug, 'A Team captains', 2
    from card_catalogue x join card_catalogue y on y.kind = 'captain' and x.player_slug < y.player_slug
   where x.kind = 'captain' on conflict do nothing;
  insert into draft_links
  select least(info->'a'->>'slug', info->'b'->>'slug'), greatest(info->'a'->>'slug', info->'b'->>'slug'), 'Rivals', -2
    from card_catalogue where kind = 'rivalry' on conflict do nothing;
  insert into draft_links
  select distinct least(p.slug, q.slug), greatest(p.slug, q.slug), 'Played each other', 1
    from matches m join players p on p.id = m.player1_id join players q on q.id = m.player2_id
   where m.status = 'complete' and p.slug != q.slug
     and not exists (select 1 from draft_links l where l.label = 'Rivals' and l.a = least(p.slug, q.slug) and l.b = greatest(p.slug, q.slug))
  on conflict do nothing;
  return n;
end $$;

-- The Card Lab shows the Pro cards too.
create or replace function card_lab() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Only super admins can open the Card Lab'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'print_run', c.print_run, 'active', c.active) order by c.kind, c.name, c.id), '[]'::jsonb)
            from card_catalogue c
           where c.kind in ('refractor', 'gem', 'drinker', 'pro') or (c.kind = 'special' and c.info->>'design' = 'tight'));
end $$;

-- The SBC: a week, one go each, any player.
insert into card_sbcs (id, title, blurb, starts_at, ends_at)
values ('5bc0f0a0-0000-4000-8000-000000000324', 'Pro Card', 'Hand in a set and pick any player. Their Pro card is 90 overall in Squad Battles, whoever it is. One each, and it can''t be traded.',
        '2027-01-03 18:00+00', '2027-01-10 18:00+00')
on conflict (id) do nothing;
insert into card_sbc_tiers (sbc_id, tier, title, blurb, requirements, reward)
select '5bc0f0a0-0000-4000-8000-000000000324', 1, 'Pro', 'Any player you like, at 90 overall.',
  '[{"count": 5, "kinds": ["refractor"], "label": "5 Refractors"},
    {"count": 2, "kinds": ["gem"], "label": "2 Precious Metal Gems"},
    {"count": 3, "kinds": ["stage-winner", "moments", "location"], "label": "3 Stage Winners, Moments or Locations"},
    {"count": 20, "kinds": ["holo"], "label": "20 Holos"}]'::jsonb,
  jsonb_build_object('choose', jsonb_build_object('count', 1, 'from', (select jsonb_agg(id order by name) from card_catalogue where kind = 'pro')))
on conflict do nothing;
