-- Export for checking bet builder prices (tools/builder-eval.mjs): every
-- finished 501 match with a snapshot, with what was known before it (f, figs)
-- and every visit thrown, as legs of [starter, winner, "player:score:darts:left ..."].
-- Save the d column as builder-data.json.
with s as (select s.match_id, s.taken_at t, s.features f, coalesce(m.player1_id, m.counted_p1_id) a, coalesce(m.player2_id, m.counted_p2_id) b,
                  m.p1_legs, m.p2_legs, m.legs_to_win
             from model_snapshots s join matches m on m.id = s.match_id
            where m.status = 'complete' and coalesce(m.start_score, 501) = 501 and m.sets_to_win is null),
pv as (select vi.created_at, vi.score, case when vi.player = 1 then coalesce(m.player1_id, m.counted_p1_id) else coalesce(m.player2_id, m.counted_p2_id) end pid
         from visits vi join matches m on m.id = vi.match_id join tournaments t on t.id = m.tournament_id and t.deleted_at is null
        where coalesce(m.start_score, 501) = 501),
fg as (select s.match_id, x.n, jsonb_build_object('v', count(*), 'tons', count(*) filter (where pv.score >= 100), 'm180', count(*) filter (where pv.score = 180)) j
         from s cross join lateral (values (1, s.a), (2, s.b)) x(n, pid) join pv on pv.pid = x.pid and pv.created_at < s.t group by 1, 2),
lg as (select l.match_id, jsonb_agg(jsonb_build_array(l.starter, l.winner,
              (select string_agg(concat_ws(':', vi.player, vi.score, vi.darts, vi.remaining), ' ' order by vi.id) from visits vi where vi.leg_id = l.id)) order by l.leg_no) j
         from legs l where l.match_id in (select match_id from s) and l.winner is not null and not coalesce(l.bull_off, false) group by 1)
select jsonb_agg(jsonb_build_object('t', s.t, 'l1', p1_legs, 'l2', p2_legs, 'L', legs_to_win, 'f', f, 'legs', lg.j,
         'figs', jsonb_build_object('p1', (select j from fg where fg.match_id = s.match_id and n = 1), 'p2', (select j from fg where fg.match_id = s.match_id and n = 2))) order by s.t) d
  from s left join lg using (match_id);
