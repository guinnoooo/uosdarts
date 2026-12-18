-- More badges: legs won in 15 darts or fewer, PCs won, PCs played and chat
-- messages sent. All tiered. Counts go in account_stats alongside the rest.

alter table public.account_stats add column if not exists messages int not null default 0;
alter table public.account_stats add column if not exists quick_legs int not null default 0;
alter table public.account_stats add column if not exists pcs_played int not null default 0;
alter table public.account_stats add column if not exists pc_wins int not null default 0;

insert into public.badge_defs (key, family, label, icon, goal, stacks, tier, sort) values
  ('quick-1',  'quick', 'Win a leg in 15 darts or fewer',      '🔥', 1,  false, 1, 350),
  ('quick-3',  'quick', 'Win 3 legs in 15 darts or fewer',     '🔥', 3,  false, 2, 351),
  ('quick-5',  'quick', 'Win 5 legs in 15 darts or fewer',     '🔥', 5,  false, 3, 352),
  ('quick-10', 'quick', 'Win 10 legs in 15 darts or fewer',    '🔥', 10, false, 4, 353),
  ('quick-25', 'quick', 'Win 25 legs in 15 darts or fewer',    '🔥', 25, false, 5, 354),
  ('pcwin-1',  'pcwin', 'Win a PC',     '🏆', 1,  false, 2, 360),
  ('pcwin-3',  'pcwin', 'Win 3 PCs',    '🏆', 3,  false, 3, 361),
  ('pcwin-5',  'pcwin', 'Win 5 PCs',    '🏆', 5,  false, 4, 362),
  ('pcwin-10', 'pcwin', 'Win 10 PCs',   '🏆', 10, false, 5, 363),
  ('pcplay-1',  'pcplay', 'Play a PC',     '🎟️', 1,  false, 1, 370),
  ('pcplay-5',  'pcplay', 'Play 5 PCs',    '🎟️', 5,  false, 2, 371),
  ('pcplay-10', 'pcplay', 'Play 10 PCs',   '🎟️', 10, false, 3, 372),
  ('pcplay-20', 'pcplay', 'Play 20 PCs',   '🎟️', 20, false, 4, 373),
  ('pcplay-50', 'pcplay', 'Play 50 PCs',   '🎟️', 50, false, 5, 374),
  ('msg-1',     'msg', 'Send a chat message',      '💬', 1,     false, 1, 600),
  ('msg-50',    'msg', 'Send 50 chat messages',    '💬', 50,    false, 2, 601),
  ('msg-250',   'msg', 'Send 250 chat messages',   '💬', 250,   false, 3, 602),
  ('msg-1000',  'msg', 'Send 1,000 chat messages', '💬', 1000,  false, 4, 603),
  ('msg-10000', 'msg', 'Send 10,000 chat messages','💬', 10000, false, 5, 604)
on conflict (key) do update set family = excluded.family, label = excluded.label, icon = excluded.icon,
  goal = excluded.goal, stacks = excluded.stacks, tier = excluded.tier, sort = excluded.sort;

create or replace function public.refresh_badges(p_user uuid default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  with accts as (
    select a.user_id, a.player_id from accounts a where p_user is null or a.user_id = p_user
  ),
  ps as (select p.id, s.hit_180s, s.sheet_legs from player_stats() s join players p on p.slug = s.player_slug),
  laughs as (
    select c.user_id, count(*)::int as n
      from chat_reactions r join match_chat c on c.id = r.message_id
     where r.emoji = '😆' and r.user_id is distinct from c.user_id and c.user_id is not null
       and (p_user is null or c.user_id = p_user)
     group by c.user_id
  ),
  won as (
    select b.user_id, count(*)::int as n from bets b
     where b.status = 'won' and (p_user is null or b.user_id = p_user) group by b.user_id
  ),
  msgs as (
    select c.user_id, count(*)::int as n from match_chat c
     where c.user_id is not null and not coalesce(c.is_bot, false) and (p_user is null or c.user_id = p_user)
     group by c.user_id
  ),
  -- Legs won in 15 darts or fewer, live-scored.
  quick as (
    select pid, count(*)::int as n from (
      select stat_pid(m.tournament_id, case when l.winner = 1 then coalesce(m.player1_id, m.counted_p1_id) else coalesce(m.player2_id, m.counted_p2_id) end) as pid,
             sum(v.darts) as darts
        from legs l
        join matches m on m.id = l.match_id
        join tournaments t on t.id = m.tournament_id and t.deleted_at is null
        join visits v on v.leg_id = l.id and v.player = l.winner
       where l.winner is not null and not l.bull_off and m.start_score = 501
       group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner) x
     where darts <= 15 and pid is not null group by pid
  ),
  -- PCs played and won, every season: from the order of merit (which has
  -- everyone who entered, points or not) and from live-scored PCs.
  pcs as (
    select player_id, count(distinct k)::int as played, count(distinct k) filter (where won)::int as wins from (
      select o.player_id, coalesce(o.tournament_id::text, o.event_name || '|' || o.played_on) as k, o.reached = 'winner' as won
        from oom_points o
       where o.is_pc and not exists (select 1 from tournaments t where t.id = o.tournament_id and t.deleted_at is not null)
      union all
      select p.pid, t.id::text, false
        from tournaments t
        join matches m on m.tournament_id = t.id and m.status = 'complete'
        cross join lateral (values (coalesce(m.player1_id, m.counted_p1_id)), (coalesce(m.player2_id, m.counted_p2_id))) p(pid)
       where t.is_pc and t.deleted_at is null and p.pid is not null) x
     group by player_id
  )
  insert into account_stats (user_id, laughies, bets_won, hit_180s, sheet_legs, messages, quick_legs, pcs_played, pc_wins, updated_at)
  select a.user_id, coalesce(l.n, 0), coalesce(w.n, 0), coalesce(ps.hit_180s, 0), coalesce(ps.sheet_legs, 0),
         coalesce(mg.n, 0), coalesce(q.n, 0), coalesce(pc.played, 0), coalesce(pc.wins, 0), now()
    from accts a
    left join laughs l on l.user_id = a.user_id
    left join won w on w.user_id = a.user_id
    left join msgs mg on mg.user_id = a.user_id
    left join ps on ps.id = a.player_id
    left join quick q on q.pid = a.player_id
    left join pcs pc on pc.player_id = a.player_id
  on conflict (user_id) do update set laughies = excluded.laughies, bets_won = excluded.bets_won,
    hit_180s = excluded.hit_180s, sheet_legs = excluded.sheet_legs, messages = excluded.messages,
    quick_legs = excluded.quick_legs, pcs_played = excluded.pcs_played, pc_wins = excluded.pc_wins, updated_at = now();

  create temp table if not exists _earned (user_id uuid, badge text, count int) on commit drop;
  truncate _earned;

  insert into _earned
  select s.user_id, d.key, 1
    from account_stats s join badge_defs d on not d.stacks
   where (p_user is null or s.user_id = p_user)
     and case d.family when '180' then s.hit_180s when 'sheet' then s.sheet_legs
                       when 'bet' then s.bets_won when 'laugh' then s.laughies
                       when 'quick' then s.quick_legs when 'pcwin' then s.pc_wins
                       when 'pcplay' then s.pcs_played when 'msg' then s.messages end >= d.goal;

  -- Match averages: every finished, live-scored match the linked player
  -- played, at their average for that match.
  insert into _earned
  with sides as (
    select a.user_id, m.id as match_id, case when coalesce(m.player1_id, m.counted_p1_id) = a.player_id then 1 else 2 end as side
      from accounts a
      join matches m on a.player_id in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id))
      join tournaments t on t.id = m.tournament_id and t.deleted_at is null
     where a.player_id is not null and m.status = 'complete' and (p_user is null or a.user_id = p_user)
       and stat_pid(m.tournament_id, a.player_id) is not null
  ),
  avgs as (
    select s.user_id, sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3 as avg
      from sides s join visits v on v.match_id = s.match_id and v.player = s.side
     group by s.user_id, s.match_id
  )
  select g.user_id, d.key, count(*)::int
    from avgs g join badge_defs d on d.family = 'avg' and g.avg >= d.goal
   group by g.user_id, d.key;

  delete from account_badges b
   where (p_user is null or b.user_id = p_user)
     and not exists (select 1 from _earned e where e.user_id = b.user_id and e.badge = b.badge);
  insert into account_badges (user_id, badge, count)
  select user_id, badge, count from _earned
  on conflict (user_id, badge) do update set count = excluded.count
   where account_badges.count is distinct from excluded.count;
end $$;

select public.refresh_badges();
