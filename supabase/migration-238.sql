-- New players for the Christmas specials (none had been pulled yet).
delete from card_catalogue c where c.kind in ('bauble', 'snowglobe')
   and not exists (select 1 from card_pulls p where p.card_id = c.id);
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active)
select k || ':' || p.slug, k, p.slug, p.name, '{"series": "christmas"}'::jsonb, null, false
  from (values
    ('snowglobe', 'adam-khalil'), ('snowglobe', 'henry-gascoigne'), ('snowglobe', 'jack-newton'), ('snowglobe', 'tom-sibley'), ('snowglobe', 'oliver-pratt'),
    ('bauble', 'harry-beale'), ('bauble', 'rory-peach'), ('bauble', 'dan-buckley'), ('bauble', 'harvey-richards'), ('bauble', 'dan-campbell'),
    ('bauble', 'james-henderson'), ('bauble', 'jack-warby'), ('bauble', 'james-beer'), ('bauble', 'mike-britland'), ('bauble', 'adam-butcher')) v(k, slug)
  join players p on p.slug = v.slug
on conflict (id) do nothing;
