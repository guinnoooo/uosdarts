-- New cards, not live yet: Refractors, Precious Metal Gems, Big Drinkers and
-- Jack McKnight's "Tight" 1/1. They go in the catalogue switched off
-- (active = false), so no pack, market or collection shows them; super
-- admins see them in the Card Lab (card_lab below).
alter table card_catalogue drop constraint card_catalogue_kind_check;
alter table card_catalogue add constraint card_catalogue_kind_check check (kind = any (array['base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw', 'xmas', 'bauble', 'snowglobe', 'star', 'refractor', 'gem', 'drinker']));

-- Refractors: unnumbered, then Red, Blue and Green numbered to 20, then a
-- Superfractor 1/1.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'refractor:' || p.slug || '--' || t.tier, 'refractor', p.slug, p.name, jsonb_build_object('tier', t.tier, 'season', 2), t.run, false
  from players p
  cross join (values ('refractor', null::int, 1), ('red', 20, 2), ('blue', 20, 3), ('green', 20, 4), ('super', 1, 5)) t(tier, run, o)
 where p.slug in ('james-lauer', 'matt-hawkins', 'joseph-dambrosio', 'rory-peach', 'mikey-guinness', 'oliver-pratt', 'adam-khalil', 'oli-graham', 'matt-watts', 'aidan-wood', 'iwan-james')
on conflict (id) do nothing;

-- Precious Metal Gems: Ruby /100, Sapphire /50, Emerald /10, Diamond 1/1.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'gem:' || p.slug || '--' || t.tier, 'gem', p.slug, p.name, jsonb_build_object('tier', t.tier, 'season', 2), t.run, false
  from players p
  cross join (values ('ruby', 100), ('sapphire', 50), ('emerald', 10), ('diamond', 1)) t(tier, run)
 where p.slug in ('lewis-forrest', 'aidan-garratt', 'sam-wilkins', 'james-henderson', 'adam-butcher', 'sam-oddy', 'dan-campbell', 'luke-egan', 'cian-hughes')
on conflict (id) do nothing;

-- Big Drinkers, unnumbered.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'drinker:' || p.slug, 'drinker', p.slug, p.name, '{"season": 2}'::jsonb, null, false
  from players p
 where p.slug in ('aidan-garratt', 'james-lauer', 'matt-hawkins', 'aidan-wood', 'sam-oddy', 'louis-healy', 'sam-tookey', 'danny-hartland')
on conflict (id) do nothing;

-- Jack McTight, a 1/1 special.
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select 'special:jack-mcknight--tight', 'special', p.slug, p.name, '{"title": "Maximum Tightness", "design": "tight", "season": 2, "nickname": "Jack McTight"}'::jsonb, 1, false
  from players p where p.slug = 'jack-mcknight'
on conflict (id) do nothing;

-- The Card Lab's list: every refractor, gem, Big Drinker and Tight card,
-- live or not. Super admins only.
create or replace function public.card_lab()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Only super admins can open the Card Lab'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'print_run', c.print_run, 'active', c.active) order by c.kind, c.name, c.id), '[]'::jsonb)
            from card_catalogue c
           where c.kind in ('refractor', 'gem', 'drinker') or (c.kind = 'special' and c.info->>'design' = 'tight'));
end $function$;
revoke all on function public.card_lab() from public, anon;
grant execute on function public.card_lab() to authenticated;
