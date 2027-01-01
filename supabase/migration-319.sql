-- Every player card's Squad Battles overall at each prestige level, for the
-- collection and trades pages: { card id: [normal, Prestige I, Prestige II] }.
create or replace function card_overalls() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not card_player() then raise exception 'Log in to see your cards'; end if;
  return (select coalesce(jsonb_object_agg(d.id, jsonb_build_array(_squad_show(r.ovr + b.lvl[1]), _squad_show(r.ovr + b.lvl[2]), _squad_show(r.ovr + b.lvl[3]))), '{}')
    from draft_cards d join squad_bonus b on b.grp = d.grp
    cross join lateral (select max(coalesce(dp.squad, dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (d.people)) r
   where r.ovr is not null);
end $$;
revoke all on function card_overalls() from public, anon;
grant execute on function card_overalls() to authenticated;
