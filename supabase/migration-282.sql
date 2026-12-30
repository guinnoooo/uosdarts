-- Draft: three doubles, not two, so all six play a treble, a double and a
-- single. Eleven matches can't finish level, so the team decider goes.

create or replace function _draft_game(p_squad text[], p_no int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  opp text[]; ours numeric[]; theirs numeric[]; people text[]; ms jsonb := '[]'; k int := 0; m jsonb; w int := 0;
  first_ int := 1 + floor(random() * 2)::int; f record;
begin
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (p_squad);
  opp := _draft_draw(6, people, null, (array[78, 82, 86, 89])[p_no]);
  select array_agg((c.ovr - 22) / 1.1 order by o) into ours from unnest(p_squad) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  select array_agg((c.ovr - 22) / 1.1 order by o) into theirs from unnest(opp) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  for f in select * from (values ('Trebles', 1, 3), ('Trebles', 4, 6), ('Doubles', 1, 2), ('Doubles', 3, 4), ('Doubles', 5, 6),
                                 ('Singles', 1, 1), ('Singles', 2, 2), ('Singles', 3, 3), ('Singles', 4, 4), ('Singles', 5, 5), ('Singles', 6, 6)) v(kind, a, b) loop
    k := k + 1;
    m := _draft_match(ours[f.a:f.b], theirs[f.a:f.b], case when k % 2 = 1 then first_ else 3 - first_ end, case when f.kind = 'Singles' then 501 else 701 end);
    if (m->>'for')::int = 2 then w := w + 1; end if;
    ms := ms || jsonb_build_array(m || jsonb_build_object('kind', f.kind, 'from', f.a - 1, 'to', f.b));
  end loop;
  return jsonb_build_object('no', p_no, 'opp', to_jsonb(opp), 'opp_rating', _draft_team(opp), 'matches', ms, 'for', w, 'against', 11 - w, 'won', w >= 6);
end $$;
