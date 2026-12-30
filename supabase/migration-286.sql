-- The Bet Lab (super admins): what a made-up match between two real players is
-- priced from, in the same shape as match_preview and market_figures give for
-- a real one. Either player can be left out for one invented on the page.
-- Reads only: no match is made.

create or replace function super_lab_match(p_p1 uuid, p_p2 uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mc jsonb; a jsonb; b jsonb; figs jsonb;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_p1 = p_p2 then raise exception 'Pick two different players'; end if;
  select coalesce(jsonb_object_agg(x.player_id, to_jsonb(x)), '{}') into mc from model_now(array_remove(array[p_p1, p_p2], null)) x;
  a := coalesce(mc->(p_p1::text), '{}'); b := coalesce(mc->(p_p2::text), '{}');
  with v as (
    select case when vi.player = 1 then coalesce(x.player1_id, x.counted_p1_id) else coalesce(x.player2_id, x.counted_p2_id) end pid, vi.score
      from matches x
      join tournaments t on t.id = x.tournament_id and t.deleted_at is null
      join visits vi on vi.match_id = x.id
     where coalesce(x.start_score, 501) = 501
       and (p_p1 in (x.player1_id, x.player2_id, x.counted_p1_id, x.counted_p2_id) or p_p2 in (x.player1_id, x.player2_id, x.counted_p1_id, x.counted_p2_id)))
  select jsonb_build_object(
    'p1', (select jsonb_build_object('v', count(*), 'tons', count(*) filter (where score >= 100), 'm180', count(*) filter (where score = 180)) from v where pid = p_p1),
    'p2', (select jsonb_build_object('v', count(*), 'tons', count(*) filter (where score >= 100), 'm180', count(*) filter (where score = 180)) from v where pid = p_p2)) into figs;
  return jsonb_build_object('figs', figs, 'oom', (select jsonb_agg(to_jsonb(o)) from oom_table() o), 'preview', jsonb_build_object(
    'p1', a->'career', 'p2', b->'career',
    'p1_prov', (select provisional_avg from players where id = p_p1), 'p2_prov', (select provisional_avg from players where id = p_p2),
    'p1_form', a->'form', 'p2_form', b->'form',
    'p1_played', coalesce((a->>'played')::bigint, 0), 'p2_played', coalesce((b->>'played')::bigint, 0),
    'p1_won', coalesce((a->>'won')::bigint, 0), 'p2_won', coalesce((b->>'won')::bigint, 0),
    'h2h', coalesce((
      select jsonb_agg(jsonb_build_object('date', coalesce(x.finished_at, t.starts_at),
               'p1_legs', case when x.player1_id = p_p1 then x.p1_legs else x.p2_legs end,
               'p2_legs', case when x.player1_id = p_p1 then x.p2_legs else x.p1_legs end))
        from matches x join tournaments t on t.id = x.tournament_id and t.deleted_at is null
       where x.status = 'complete' and ((x.player1_id = p_p1 and x.player2_id = p_p2) or (x.player1_id = p_p2 and x.player2_id = p_p1))), '[]'::jsonb)
      || coalesce(ext_h2h(p_p1, p_p2), '[]'::jsonb),
    'p1_rating', a->'rating', 'p1_rd', a->'rd', 'p2_rating', b->'rating', 'p2_rd', b->'rd', 'p1_sd', a->'sd', 'p2_sd', b->'sd'));
end $$;

revoke all on function super_lab_match(uuid, uuid) from public, anon;
grant execute on function super_lab_match(uuid, uuid) to authenticated;
