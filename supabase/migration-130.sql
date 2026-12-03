-- migration-130: per-player stat exclusions for a tournament.
-- A row in stats_excluded means that player's visits, legs and results from that
-- tournament are left out of career and form stats. The matches themselves stay as they are.

create table if not exists stats_excluded (
  tournament_id uuid not null references tournaments(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tournament_id, player_id)
);
alter table stats_excluded enable row level security;

create or replace function stat_pid(p_tournament uuid, p_player uuid)
 returns uuid
 language sql
 stable security definer
 set search_path to 'public'
as $$
  select case when exists (select 1 from stats_excluded e where e.tournament_id = p_tournament and e.player_id = p_player)
              then null else p_player end;
$$;

create or replace view player_visits with (security_invoker = true) as
 select stat_pid(m.tournament_id, case when v.player = 1 then m.player1_id else m.player2_id end) as player_id,
        m.tournament_id, v.leg_id, v.score, v.darts, v.remaining, v.is_bust, v.darts_at_double
   from visits v
   join matches m on m.id = v.match_id
   join tournaments t on t.id = m.tournament_id and t.deleted_at is null;

do $mig$
declare
  r record;
  def text;
  n int;
  edits jsonb := jsonb_build_array(
    jsonb_build_array('player_averages', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_averages', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_averages_at', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_averages_at', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_averages_for', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_averages_for', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_form', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_form', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_form_at', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_form_at', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_form_for', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_form_for', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_sd_at', 'coalesce(m.player1_id, m.counted_p1_id)', 'stat_pid(m.tournament_id, coalesce(m.player1_id, m.counted_p1_id))'),
    jsonb_build_array('player_sd_at', 'coalesce(m.player2_id, m.counted_p2_id)', 'stat_pid(m.tournament_id, coalesce(m.player2_id, m.counted_p2_id))'),
    jsonb_build_array('player_stats', 'case when l.winner = 1 then m.player1_id else m.player2_id end as player_id',
                                      'stat_pid(m.tournament_id, case when l.winner = 1 then m.player1_id else m.player2_id end) as player_id'),
    jsonb_build_array('player_stats', 'group by l.id, m.player1_id, m.player2_id, l.winner',
                                      'group by l.id, m.tournament_id, m.player1_id, m.player2_id, l.winner'),
    jsonb_build_array('dartbot_players', 'case v.player when 1 then m.player1_id else m.player2_id end as pid',
                                         'stat_pid(m.tournament_id, case v.player when 1 then m.player1_id else m.player2_id end) as pid'),
    jsonb_build_array('features_at', 'where x.status = ''complete'' and m.player1_id in (x.player1_id, x.player2_id)',
                                     'where x.status = ''complete'' and m.player1_id in (x.player1_id, x.player2_id) and stat_pid(x.tournament_id, m.player1_id) is not null'),
    jsonb_build_array('features_at', 'where x.status = ''complete'' and m.player2_id in (x.player1_id, x.player2_id)',
                                     'where x.status = ''complete'' and m.player2_id in (x.player1_id, x.player2_id) and stat_pid(x.tournament_id, m.player2_id) is not null'),
    jsonb_build_array('features_at', 'where x.status = ''complete'' and x.winner_id = m.player1_id',
                                     'where x.status = ''complete'' and x.winner_id = m.player1_id and stat_pid(x.tournament_id, m.player1_id) is not null'),
    jsonb_build_array('features_at', 'where x.status = ''complete'' and x.winner_id = m.player2_id',
                                     'where x.status = ''complete'' and x.winner_id = m.player2_id and stat_pid(x.tournament_id, m.player2_id) is not null')
  );
  e jsonb;
  fns text[] := array['player_averages','player_averages_at','player_averages_for','player_form','player_form_at',
                      'player_form_for','player_sd_at','player_stats','dartbot_players','features_at'];
  f text;
begin
  foreach f in array fns loop
    select pg_get_functiondef(p.oid) into def
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = f;
    if def is null then raise exception 'missing function %', f; end if;
    for e in select * from jsonb_array_elements(edits) loop
      continue when e->>0 != f;
      n := (length(def) - length(replace(def, e->>1, ''))) / length(e->>1);
      if n = 0 then raise exception 'anchor not found in %: %', f, e->>1; end if;
      if position(e->>2 in def) > 0 then raise exception 'already edited %', f; end if;
      def := replace(def, e->>1, e->>2);
    end loop;
    execute def;
  end loop;
end $mig$;

-- The Molton Brown Cup: only Mike Britland's stats count.
insert into stats_excluded (tournament_id, player_id)
select t.id, x.pid
  from tournaments t
  cross join lateral (select m.player1_id as pid from matches m where m.tournament_id = t.id
                      union select m.player2_id from matches m where m.tournament_id = t.id) x
 where t.id = '0bc3b2ee-0cc4-422a-8c58-5836f33a08ec'
   and x.pid is not null
   and x.pid != (select id from players where name = 'Mike Britland')
on conflict do nothing;

select refresh_model_cache(true);
