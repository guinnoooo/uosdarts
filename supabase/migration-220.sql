-- Every finished match your linked player has played, for picking a
-- favourite match on Edit Profile: when, what kind of event, who against,
-- the score and your average in it. Byes are left out. Read-only.
create or replace function public.profile_match_options()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with me as (select player_id as pid from accounts where user_id = auth.uid() and player_id is not null),
  ms as (
    select m.*, t.name as tname, t.season, t.is_pc, t.is_major, t.is_friendly, t.kind, t.is_doubles,
           coalesce(cardinality(t.bot_ids), 0) > 0 as vs_bot, t.starts_at,
           case when coalesce(m.player1_id, m.counted_p1_id) = me.pid then 1 else 2 end as side
      from me
      join matches m on m.status = 'complete'
       and me.pid in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id))
      join tournaments t on t.id = m.tournament_id and t.deleted_at is null
  )
  select coalesce(jsonb_agg(to_jsonb(x) - 'at' order by x.at desc nulls last), '[]'::jsonb) from (
    select ms.id, ms.tname as event, ms.season, coalesce(ms.finished_at, ms.started_at, ms.starts_at) as at,
           coalesce(ms.finished_at, ms.started_at, ms.starts_at)::date as day,
           case when ms.vs_bot then 'bot' when ms.is_doubles then 'doubles' when ms.kind is not null then 'team'
                when ms.is_friendly then 'friendly' when ms.is_pc then 'pc' when ms.is_major then 'major' else 'tournament' end as type,
           case when ms.side = 1 then coalesce(o2.name, ms.p2_name) else coalesce(o1.name, ms.p1_name) end as opponent,
           ms.stage,
           case when ms.stage = 'knockout' then (select max(m2.round) from matches m2
             where m2.tournament_id = ms.tournament_id and m2.stage = 'knockout') - ms.round end as from_final,
           case when coalesce(ms.sets_to_win, 0) > 0 then true else false end as sets,
           case when ms.side = 1 then case when coalesce(ms.sets_to_win, 0) > 0 then ms.p1_sets else ms.p1_legs end
                else case when coalesce(ms.sets_to_win, 0) > 0 then ms.p2_sets else ms.p2_legs end end as score_for,
           case when ms.side = 1 then case when coalesce(ms.sets_to_win, 0) > 0 then ms.p2_sets else ms.p2_legs end
                else case when coalesce(ms.sets_to_win, 0) > 0 then ms.p1_sets else ms.p1_legs end end as score_against,
           (select round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2)
              from visits v where v.match_id = ms.id and v.player = ms.side) as avg
      from ms
      left join players o1 on o1.id = coalesce(ms.player1_id, ms.counted_p1_id)
      left join players o2 on o2.id = coalesce(ms.player2_id, ms.counted_p2_id)
  ) x
  where x.opponent is not null;
$$;
revoke all on function public.profile_match_options() from public, anon;
grant execute on function public.profile_match_options() to authenticated;
