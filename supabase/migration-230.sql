-- Away events with visit counts (Darts Atlas screenshots: tons, tons140,
-- max180, legs) now count towards 100+ / 140+ visits, 180s and legs, not
-- just averages. stats_table also returns legs_live and legs_won_live (live
-- legs only) for rates that only live scoring can give.
do $$ declare n text; a text; b text;
begin
  n := pg_get_functiondef('public.stats_table(int,text,text)'::regprocedure);
  a := 'sum(case when e.first9 is not null then (e.legs_won + e.legs_lost) * 3.0 * e.first9 end) as s9
      from external_events e cross join win';
  b := 'sum(case when e.first9 is not null then (e.legs_won + e.legs_lost) * 3.0 * e.first9 end) as s9,
           sum(e.tons) as t100, sum(e.tons140) as t140, sum(e.max180) as m180,
           sum(e.legs_won) filter (where e.tons is not null) as lw,
           sum(e.legs_won + e.legs_lost) filter (where e.tons is not null) as lp
      from external_events e cross join win';
  if position(a in n) = 0 then raise exception 'ext cte'; end if;
  n := replace(n, a, b);
  a := 'plg.legs, plg.legs_won, plg.held_of,';
  if position(a in n) = 0 then raise exception 'legs'; end if;
  n := replace(n, a, 'coalesce(plg.legs, 0) + coalesce(ext.lp, 0) as legs, coalesce(plg.legs_won, 0) + coalesce(ext.lw, 0) as legs_won,
           plg.legs as legs_live, plg.legs_won as legs_won_live, plg.held_of,');
  a := 'pv.c180, pv.c140, pv.c100,';
  if position(a in n) = 0 then raise exception 'counts'; end if;
  n := replace(n, a, 'coalesce(pv.c180, 0) + coalesce(ext.m180, 0) as c180, coalesce(pv.c140, 0) + coalesce(ext.t140, 0) as c140,
           coalesce(pv.c100, 0) + coalesce(ext.t100, 0) as c100,');
  execute n;

  n := pg_get_functiondef('public.player_stats(text)'::regprocedure);
  a := 'coalesce(s.hit_180s, 0)           + p.base_180s,';
  if position(a in n) = 0 then raise exception 'player_stats'; end if;
  n := replace(n, a, 'coalesce(s.hit_180s, 0)           + p.base_180s
      + coalesce((select sum(e.max180) from external_events e where e.player_id = p.id), 0)::int,');
  execute n;

  n := pg_get_functiondef('public.player_period(text,int,boolean)'::regprocedure);
  a := '''hit_180s'', (select count(*) from vis where score = 180),';
  if position(a in n) = 0 then raise exception 'player_period'; end if;
  n := replace(n, a, '''hit_180s'', (select count(*) from vis where score = 180)
            + (select coalesce(sum(e.max180), 0) from external_events e where e.player_id = p.id
                and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)),');
  execute n;
end $$;
