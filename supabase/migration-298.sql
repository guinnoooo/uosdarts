-- Luke Davies gets his Base, Foil and Holo cards, live in every pack, and in
-- Draft at the same time. (Legends don't get them from _card_sync_roster.)
insert into card_catalogue (id, kind, player_slug, name, info, print_run, active) values
  ('base:luke-davies', 'base', 'luke-davies', 'Luke Davies', '{}'::jsonb, null, true),
  ('foil:luke-davies', 'foil', 'luke-davies', 'Luke Davies', '{}'::jsonb, null, true),
  ('holo:luke-davies', 'holo', 'luke-davies', 'Luke Davies', '{}'::jsonb, null, true)
on conflict (id) do update set active = true;

insert into draft_cards (id, people, grp, ovr)
select c.id, array[c.player_slug], c.kind, least(99, coalesce(p.manual, p.ovr) + _draft_bonus(c.kind))
  from card_catalogue c join draft_players p on p.slug = c.player_slug
 where c.player_slug = 'luke-davies' and c.kind in ('base', 'foil', 'holo')
   and not exists (select 1 from draft_cards d where d.id = c.id);

-- Throwing Lab (super admins): every card that can play in Squad Battles,
-- with its rating there at each prestige level it can have.
create or replace function super_throw_cards() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return (select coalesce(jsonb_agg(_draft_card(d.id) || jsonb_build_object('ovr', case when b.lvl[1] = b.lvl[3] then jsonb_build_array(_squad_show(r.ovr + b.lvl[1]))
             else jsonb_build_array(_squad_show(r.ovr + b.lvl[1]), _squad_show(r.ovr + b.lvl[2]), _squad_show(r.ovr + b.lvl[3])) end) order by r.ovr + b.lvl[1] desc, d.id), '[]')
    from draft_cards d join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r
   where r.ovr is not null);
end $$;
revoke all on function super_throw_cards() from public, anon;
grant execute on function super_throw_cards() to authenticated;
