create table if not exists public.external_legs (
  id uuid primary key default gen_random_uuid(),
  ext_event_id bigint not null references public.external_events(id) on delete cascade,
  match_ref text not null,
  match_key uuid not null,
  opponent text,
  leg_no int not null,
  won boolean not null,
  started boolean,
  darts int not null,
  opp_darts int,
  unique (ext_event_id, match_ref, leg_no)
);
create table if not exists public.external_visits (
  id bigserial primary key,
  ext_leg_id uuid not null references public.external_legs(id) on delete cascade,
  visit_no int not null,
  darts int not null,
  score int not null,
  remaining int not null,
  unique (ext_leg_id, visit_no)
);
create index if not exists external_legs_event_idx on public.external_legs (ext_event_id);
alter table public.external_legs enable row level security;
alter table public.external_visits enable row level security;
with src(ev, ref, opp, leg, won, started, last_darts, opp_darts, scores) as (values
(451,'Bfc4bnNN25xw','Liam Hartigan',1,true,true,3,18,'{58,81,54,75,87,58,88}'),
(451,'Bfc4bnNN25xw','Liam Hartigan',2,false,false,3,21,'{96,21,45,43,55,60}'),
(451,'Bfc4bnNN25xw','Liam Hartigan',3,false,true,3,30,'{100,60,85,33,29,48,72,64,6,0}'),
(454,'Wl34U9gJaRzj','Kieran Lascelles',1,false,false,3,35,'{21,41,62,41,22,60,48,41,50,32,23}'),
(454,'Wl34U9gJaRzj','Kieran Lascelles',2,true,true,3,30,'{83,81,45,21,45,26,60,76,56,0,8}'),
(454,'Wl34U9gJaRzj','Kieran Lascelles',3,true,false,1,39,'{26,27,43,96,22,22,17,66,43,26,51,46,16}'),
(451,'Gh2uJUiJz9ef','Kieran Lascelles',1,true,true,2,21,'{60,100,28,45,135,23,101,9}'),
(451,'Gh2uJUiJz9ef','Kieran Lascelles',2,true,false,2,27,'{139,96,32,41,39,27,95,0,32}'),
(454,'MMOViTZ55dEo','Matt Pryor',1,true,false,3,39,'{29,55,75,24,3,40,75,45,66,26,13,40,10}'),
(454,'MMOViTZ55dEo','Matt Pryor',2,false,true,3,22,'{24,60,41,30,55,100,128,27}'),
(454,'MMOViTZ55dEo','Matt Pryor',3,true,false,2,33,'{52,41,81,70,40,26,40,60,35,16,40}'),
(451,'7I3xjw6YZREj','Daniel Matthews',1,true,true,1,21,'{45,60,60,100,76,84,60,16}'),
(451,'7I3xjw6YZREj','Daniel Matthews',2,false,false,3,20,'{42,26,70,43,60,60}'),
(451,'7I3xjw6YZREj','Daniel Matthews',3,true,true,3,27,'{61,43,30,100,26,81,41,87,20,12}'),
(454,'xG731x9keTdi','Liam Hartigan',1,true,false,3,27,'{43,60,81,60,60,28,59,42,68}'),
(454,'xG731x9keTdi','Liam Hartigan',2,false,true,3,27,'{41,43,121,58,26,22,40,57,47}'),
(454,'xG731x9keTdi','Liam Hartigan',3,false,false,3,34,'{43,15,80,60,43,20,60,35,49,32,23}'),
(451,'uMhUvm3t1mcm','Mike Britland',1,true,false,1,30,'{81,15,43,68,60,58,152,0,0,24}'),
(451,'uMhUvm3t1mcm','Mike Britland',2,true,true,2,21,'{70,58,100,60,80,26,83,24}'),
(454,'uMhUvm3t1mcm','Daniel Campbell',1,false,true,3,28,'{45,43,44,41,81,22,41,60,102,0}'),
(454,'uMhUvm3t1mcm','Daniel Campbell',2,false,false,3,23,'{40,85,58,100,28,27,31}'),
(451,'UdLUTR25J0q7','Matt Pryor',1,false,true,3,33,'{45,41,60,45,46,45,59,85,39,18,14}'),
(451,'UdLUTR25J0q7','Matt Pryor',2,false,false,3,24,'{27,60,60,40,35,75,41}'),
(454,'zExQDqNCcN4T','Daniel Matthews',1,true,false,1,30,'{9,41,80,45,50,22,60,125,49,20}'),
(454,'zExQDqNCcN4T','Daniel Matthews',2,false,true,3,32,'{43,41,85,24,20,58,31,33,66,60,0}'),
(454,'zExQDqNCcN4T','Daniel Matthews',3,true,false,1,27,'{64,60,45,30,81,60,41,80,40}'),
(453,'O6VvAzTZVWLR','Ben Nuttall',1,true,false,2,27,'{45,100,11,66,83,9,83,72,32}'),
(453,'O6VvAzTZVWLR','Ben Nuttall',2,false,true,3,26,'{60,43,45,81,140,63,31,6,16}'),
(453,'O6VvAzTZVWLR','Ben Nuttall',3,true,false,1,27,'{60,41,45,45,140,60,45,33,32}'),
(455,'FUGOWN8Ju40K','Cooper Magann',1,false,true,3,27,'{60,59,60,5,97,58,50,38,34}'),
(455,'FUGOWN8Ju40K','Cooper Magann',2,true,false,2,33,'{57,63,42,30,100,47,27,77,18,30,10}'),
(455,'FUGOWN8Ju40K','Cooper Magann',3,false,true,3,30,'{135,57,44,137,45,38,13,0,24,0}'),
(453,'EMjsmzskAtiF','Adam Khalil',1,false,false,3,28,'{5,45,22,45,45,26,22,81,24}'),
(453,'EMjsmzskAtiF','Adam Khalil',2,true,true,3,24,'{45,60,43,85,62,45,83,28,50}'),
(453,'EMjsmzskAtiF','Adam Khalil',3,false,false,3,20,'{60,36,100,38,41,7}'),
(455,'EMjsmzskAtiF','Harvey Richards',1,true,true,1,27,'{25,100,140,45,28,56,67,30,6,4}'),
(455,'EMjsmzskAtiF','Harvey Richards',2,false,false,3,27,'{81,21,59,45,45,24,125,81}'),
(455,'EMjsmzskAtiF','Harvey Richards',3,true,true,2,18,'{60,85,84,85,26,119,42}'),
(453,'OWI8V0FFP87Q','joe ellett',1,false,false,3,38,'{55,7,41,17,58,45,41,26,21,11,21,69}'),
(453,'OWI8V0FFP87Q','joe ellett',2,true,true,3,33,'{24,79,68,41,24,46,26,18,66,22,46,41}'),
(453,'OWI8V0FFP87Q','joe ellett',3,true,false,3,30,'{41,92,81,45,60,45,57,41,0,39}'),
(455,'tdTsCIHs3790','Ben Nuttall',1,true,true,2,27,'{85,59,66,60,50,60,90,7,12,12}'),
(455,'tdTsCIHs3790','Ben Nuttall',2,false,false,3,22,'{41,22,140,60,100,58,40}'),
(455,'tdTsCIHs3790','Ben Nuttall',3,true,true,2,21,'{81,59,45,60,58,60,114,24}'),
(453,'sCDCkN3yIBkW','Jefferson Hall-Nolan',1,false,false,3,26,'{76,92,22,43,39,3,25,11}'),
(453,'sCDCkN3yIBkW','Jefferson Hall-Nolan',2,false,true,3,28,'{17,41,36,64,9,24,41,85,21,22}'),
(455,'vhaIksys3cmg','joe ellett',1,true,true,2,24,'{60,43,58,43,26,100,82,73,16}'),
(455,'vhaIksys3cmg','joe ellett',2,true,false,2,24,'{121,46,59,85,60,74,16,40}'),
(455,'cIVv4vNVJ2tO','Jefferson Hall-Nolan',1,false,true,3,22,'{60,85,59,38,60,60,43,56}'),
(455,'cIVv4vNVJ2tO','Jefferson Hall-Nolan',2,true,false,1,18,'{180,41,60,121,83,16}'),
(455,'cIVv4vNVJ2tO','Jefferson Hall-Nolan',3,true,true,2,24,'{45,81,125,100,27,87,0,0,36}'),
(453,'ciQoWS2aYIne','Cooper Magann',1,false,true,3,26,'{37,39,83,11,45,41,45,81,44}'),
(453,'ciQoWS2aYIne','Cooper Magann',2,false,false,3,39,'{26,41,36,81,61,30,56,65,40,45,0,0}'),
(455,'9Gc8F6cvw1KW','mark thompson',1,true,false,3,24,'{96,85,60,180,0,40,20,20}'),
(455,'9Gc8F6cvw1KW','mark thompson',2,true,true,3,30,'{65,43,45,81,121,52,26,36,24,0,8}'),
(455,'9Gc8F6cvw1KW','mark thompson',3,true,false,1,27,'{42,85,26,57,100,60,45,46,40}'),
(455,'mcacdTD1ddTb','Steve Thompson',1,false,true,3,24,'{70,9,96,96,60,40,45,33}'),
(455,'mcacdTD1ddTb','Steve Thompson',2,false,false,3,32,'{45,57,96,42,100,93,28,30,0,6}'),
(455,'mcacdTD1ddTb','Steve Thompson',3,false,true,3,35,'{43,60,42,95,96,26,87,32,0,0,0,15}'),
(456,'leMarGnaMHwD','Connor Bragg',1,false,true,3,21,'{30,134,60,41,96,92,8}'),
(456,'leMarGnaMHwD','Connor Bragg',2,false,false,3,25,'{80,58,7,180,100,56,10,0}'),
(452,'tRyaEpEUIpDh','Daniel Crampton',1,false,false,3,38,'{100,33,11,45,41,32,30,15,22,21,69,28}'),
(452,'tRyaEpEUIpDh','Daniel Crampton',2,false,true,3,20,'{45,68,26,60,26,18,79}'),
(456,'DIUqRj58GyUt','Steve Thompson',1,true,true,1,21,'{100,28,123,100,85,33,0,32}'),
(456,'DIUqRj58GyUt','Steve Thompson',2,false,false,3,25,'{85,19,45,70,58,26,44,58}'),
(456,'DIUqRj58GyUt','Steve Thompson',3,false,true,3,27,'{140,5,46,1,45,30,64,45,91}'),
(452,'tHcNupdjVozu','Connor Bragg',1,false,true,3,30,'{28,22,22,43,81,26,24,39,41,119}'),
(452,'tHcNupdjVozu','Connor Bragg',2,false,false,3,28,'{22,50,41,41,39,25,41,41,39}'),
(456,'GE3ZjTBRqlmj','Gaz Hannan',1,true,false,2,18,'{139,125,59,140,33,5}'),
(456,'GE3ZjTBRqlmj','Gaz Hannan',2,true,true,2,24,'{81,85,98,80,41,60,52,2,2}'),
(452,'N9V14haZuOx2','Steve Thompson',1,false,true,3,37,'{47,11,41,48,33,33,98,20,42,36,39,31,11}'),
(452,'N9V14haZuOx2','Steve Thompson',2,false,false,3,23,'{43,60,7,41,84,45,53}'),
(456,'eJWC4ptO5A6N','Daniel Crampton',1,false,false,3,21,'{45,139,87,9,137,30}'),
(456,'eJWC4ptO5A6N','Daniel Crampton',2,true,true,2,21,'{60,60,15,100,119,65,50,32}'),
(456,'eJWC4ptO5A6N','Daniel Crampton',3,false,false,3,17,'{58,41,45,97,140}'),
(452,'m6bqA2nipHR5','Gaz Hannan',1,false,false,3,24,'{45,26,103,100,27,81,23}'),
(452,'m6bqA2nipHR5','Gaz Hannan',2,false,true,3,22,'{85,45,66,81,60,13,30,24}'),
(452,'vyKn4vjyKo8M','Michael Guinness',1,true,true,3,15,'{100,140,46,60,83,72}'),
(452,'vyKn4vjyKo8M','Michael Guinness',2,false,false,3,18,'{81,81,26,45,26}'),
(452,'vyKn4vjyKo8M','Michael Guinness',3,false,true,3,22,'{17,62,33,91,129,36,88,28}'),
(456,'vyKn4vjyKo8M','Joseph D''Ambrosio',1,false,false,3,18,'{60,78,60,46,99}'),
(456,'vyKn4vjyKo8M','Joseph D''Ambrosio',2,true,true,3,15,'{45,85,140,61,122,48}'),
(456,'vyKn4vjyKo8M','Joseph D''Ambrosio',3,true,false,1,24,'{81,180,60,132,0,36,0,12}')
), ins as (
  insert into external_legs (ext_event_id, match_ref, match_key, opponent, leg_no, won, started, darts, opp_darts)
  select ev, ref, md5('dartsatlas:' || ref)::uuid, opp, leg, won, started,
         3 * (cardinality(scores::int[]) - 1) + last_darts, opp_darts
    from src
  returning id, ext_event_id, match_ref, leg_no
)
insert into external_visits (ext_leg_id, visit_no, darts, score, remaining)
select ins.id, u.n, case when u.n = cardinality(src.scores::int[]) then src.last_darts else 3 end, u.sc,
       501 - sum(u.sc) over (partition by ins.id order by u.n)
  from ins join src on src.ev = ins.ext_event_id and src.ref = ins.match_ref and src.leg = ins.leg_no
  cross join lateral unnest(src.scores::int[]) with ordinality u(sc, n);
do $p$
declare d text := pg_get_functiondef('public.stats_table(integer,text,text)'::regprocedure);
begin
  if position($o$(coalesce(p_kind, 'all') = 'all' or (p_kind = 'competitive' and e.show_as_event)) and e.serious and e.avg > 0
       and (win.since is null or e.played_on >= win.since::date)
       and (win.season_start is null or e.played_on >= win.season_start)
     group by e.player_id$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$(coalesce(p_kind, 'all') = 'all' or (p_kind = 'competitive' and e.show_as_event)) and e.serious and e.avg > 0
       and (win.since is null or e.played_on >= win.since::date)
       and (win.season_start is null or e.played_on >= win.season_start)
     group by e.player_id$o$, $o$(coalesce(p_kind, 'all') = 'all' or (p_kind = 'competitive' and e.show_as_event)) and e.serious and e.avg > 0
       and (win.since is null or e.played_on >= win.since::date)
       and (win.season_start is null or e.played_on >= win.season_start)
       and not exists (select 1 from external_legs xl where xl.ext_event_id = e.id)
     group by e.player_id$o$);
  if position($o$  vis as (
    select sd.pid, sd.direct, sd.id as match_id, sd.side, v.leg_id, v.score, v.darts, v.remaining,
           coalesce(v.is_bust, false) as bust, coalesce(v.darts_at_double, 0) as dad,
           row_number() over (partition by v.leg_id, v.player order by v.id) as n
      from sd join visits v on v.match_id = sd.id and v.player = sd.side
  ),$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$  vis as (
    select sd.pid, sd.direct, sd.id as match_id, sd.side, v.leg_id, v.score, v.darts, v.remaining,
           coalesce(v.is_bust, false) as bust, coalesce(v.darts_at_double, 0) as dad,
           row_number() over (partition by v.leg_id, v.player order by v.id) as n
      from sd join visits v on v.match_id = sd.id and v.player = sd.side
  ),$o$, $o$  xe as (
    select e.id, e.player_id as pid
      from external_events e cross join win
     where (coalesce(p_kind, 'all') = 'all' or (p_kind = 'competitive' and e.show_as_event)) and e.serious and e.avg > 0
       and (win.since is null or e.played_on >= win.since::date)
       and (win.season_start is null or e.played_on >= win.season_start)
  ),
  xleg as (
    select xe.pid, xl.* from xe join external_legs xl on xl.ext_event_id = xe.id
  ),
  vis as (
    select sd.pid, sd.direct, sd.id as match_id, sd.side, v.leg_id, v.score, v.darts, v.remaining,
           coalesce(v.is_bust, false) as bust, coalesce(v.darts_at_double, 0) as dad,
           row_number() over (partition by v.leg_id, v.player order by v.id) as n, false as ext
      from sd join visits v on v.match_id = sd.id and v.player = sd.side
    union all
    select xg.pid, false, xg.match_key, 0, xg.id, xv.score, xv.darts, xv.remaining, false, 0, xv.visit_no, true
      from xleg xg join external_visits xv on xv.ext_leg_id = xg.id
  ),$o$);
  if position($o$    select vl.*, l.winner = sd.side as won, l.winner is not null as decided, l.starter = sd.side as started, sd.start_score
      from vleg vl
      join legs l on l.id = vl.leg_id and not l.bull_off
      join sd on sd.id = l.match_id and sd.pid = vl.pid
  ),$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$    select vl.*, l.winner = sd.side as won, l.winner is not null as decided, l.starter = sd.side as started, sd.start_score
      from vleg vl
      join legs l on l.id = vl.leg_id and not l.bull_off
      join sd on sd.id = l.match_id and sd.pid = vl.pid
  ),$o$, $o$    select vl.*, l.winner = sd.side as won, l.winner is not null as decided, l.starter = sd.side as started, sd.start_score, false as ext
      from vleg vl
      join legs l on l.id = vl.leg_id and not l.bull_off
      join sd on sd.id = l.match_id and sd.pid = vl.pid
    union all
    select vl.*, xg.won, true, xg.started, 501, true
      from vleg vl join xleg xg on xg.id = vl.leg_id and xg.pid = vl.pid
  ),$o$);
  if position($o$           count(*) as visits,
$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$           count(*) as visits,
$o$, $o$           count(*) filter (where not ext) as visits,
$o$);
  if position($o$           count(*) filter (where won) as legs_won,
$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$           count(*) filter (where won) as legs_won,
$o$, $o$           count(*) filter (where won) as legs_won,
           count(*) filter (where won and not ext) as legs_won_dad,
$o$);
  if position($o$plg.legs_won::numeric / nullif(pv.dad, 0)$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$plg.legs_won::numeric / nullif(pv.dad, 0)$o$, $o$plg.legs_won_dad::numeric / nullif(pv.dad, 0)$o$);
  if position($o$pv.dad::numeric / nullif(plg.legs_won, 0)$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$pv.dad::numeric / nullif(plg.legs_won, 0)$o$, $o$pv.dad::numeric / nullif(plg.legs_won_dad, 0)$o$);
  if position($o$pv.darts::int as darts,$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$pv.darts::int as darts,$o$, $o$pv.darts_live::int as darts,$o$);
  if position($o$           sum(darts)::numeric as darts, sum(score)::numeric as scored,
$o$ in d) = 0 then raise exception 'missing in stats_table(integer,text,text)'; end if;
  d := replace(d, $o$           sum(darts)::numeric as darts, sum(score)::numeric as scored,
$o$, $o$           sum(darts)::numeric as darts, sum(score)::numeric as scored, sum(darts) filter (where not ext) as darts_live,
$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.player_period(text,integer,boolean)'::regprocedure);
begin
  if position($o$       where e.player_id = p.id and e.serious and e.avg > 0 and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)
    ),
    tot as$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$       where e.player_id = p.id and e.serious and e.avg > 0 and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)
    ),
    tot as$o$, $o$       where e.player_id = p.id and e.serious and e.avg > 0 and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)
         and not exists (select 1 from external_legs xl where xl.ext_event_id = e.id)
    ),
    tot as$o$);
  if position($o$        from counted c
        join visits v on v.match_id = c.id and v.player = c.side
        left join legs l on l.id = v.leg_id
    ),$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$        from counted c
        join visits v on v.match_id = c.id and v.player = c.side
        left join legs l on l.id = v.leg_id
    ),$o$, $o$        from counted c
        join visits v on v.match_id = c.id and v.player = c.side
        left join legs l on l.id = v.leg_id
      union all
      select xl.id, xv.score, xv.darts, xv.remaining, false, 0, 501, xl.won, true, false, false, xv.visit_no, true, xl.opp_darts
        from external_events e
        join external_legs xl on xl.ext_event_id = e.id
        join external_visits xv on xv.ext_leg_id = xl.id
       where e.player_id = p.id and e.serious and e.avg > 0 and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)
    ),$o$);
  if position($o$             row_number() over (partition by v.leg_id order by v.id) as n
$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$             row_number() over (partition by v.leg_id order by v.id) as n
$o$, $o$             row_number() over (partition by v.leg_id order by v.id) as n, false as ext, null::int as opp_darts
$o$);
  if position($o$             bool_and(direct) as direct
        from vis$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$             bool_and(direct) as direct
        from vis$o$, $o$             bool_and(direct) as direct, bool_or(ext) as ext, max(opp_darts) as opp_darts
        from vis$o$);
  if position($o$(select count(*) from per_leg where won)::numeric / tot.dbl_at$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$(select count(*) from per_leg where won)::numeric / tot.dbl_at$o$, $o$(select count(*) from per_leg where won and not ext)::numeric / tot.dbl_at$o$);
  if position($o$          'hit_180s', (select count(*) from vis where score = 180)
            + (select coalesce(sum(e.max180), 0) from external_events e where e.player_id = p.id
                and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)),$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$          'hit_180s', (select count(*) from vis where score = 180)
            + (select coalesce(sum(e.max180), 0) from external_events e where e.player_id = p.id
                and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)),$o$, $o$          'hit_180s', (select count(*) from vis where score = 180)
            + (select coalesce(sum(e.max180), 0) from external_events e where e.player_id = p.id
                and (since is null or e.played_on >= since::date) and (p_friendlies or e.show_as_event)
                and not (e.serious and e.avg > 0 and exists (select 1 from external_legs xl where xl.ext_event_id = e.id))),$o$);
  if position($o$(select darts, count(*)::int as n from (select (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner) as darts from per_leg pl$o$ in d) = 0 then raise exception 'missing in player_period(text,integer,boolean)'; end if;
  d := replace(d, $o$(select darts, count(*)::int as n from (select (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner) as darts from per_leg pl$o$, $o$(select darts, count(*)::int as n from (select coalesce(pl.opp_darts, (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner)) as darts from per_leg pl$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.player_advanced(text)'::regprocedure);
begin
  if position($o$      join legs l on l.id = v.leg_id and not l.bull_off
  ),$o$ in d) = 0 then raise exception 'missing in player_advanced(text)'; end if;
  d := replace(d, $o$      join legs l on l.id = v.leg_id and not l.bull_off
  ),$o$, $o$      join legs l on l.id = v.leg_id and not l.bull_off
    union all
    select xl.id, xv.score, xv.darts,
           xv.remaining >= 51 or (xv.score >= 100 and xv.remaining > 0),
           501, xl.won, true, xl.opp_darts
      from p
      join external_events e on e.player_id = p.id and e.serious and e.avg > 0
      join external_legs xl on xl.ext_event_id = e.id
      join external_visits xv on xv.ext_leg_id = xl.id
  ),$o$);
  if position($o$           mi.start_score, l.winner = mi.side as won, l.winner is not null as decided
$o$ in d) = 0 then raise exception 'missing in player_advanced(text)'; end if;
  d := replace(d, $o$           mi.start_score, l.winner = mi.side as won, l.winner is not null as decided
$o$, $o$           mi.start_score, l.winner = mi.side as won, l.winner is not null as decided, null::int as opp_darts
$o$);
  if position($o$max(start_score) as start_score, sum(darts)::int as darts
      from vis group by leg_id$o$ in d) = 0 then raise exception 'missing in player_advanced(text)'; end if;
  d := replace(d, $o$max(start_score) as start_score, sum(darts)::int as darts
      from vis group by leg_id$o$, $o$max(start_score) as start_score, sum(darts)::int as darts, max(opp_darts) as opp_darts
      from vis group by leg_id$o$);
  if position($o$(select darts, count(*)::int as n from (select (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner) as darts from per_leg pl$o$ in d) = 0 then raise exception 'missing in player_advanced(text)'; end if;
  d := replace(d, $o$(select darts, count(*)::int as n from (select (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner) as darts from per_leg pl$o$, $o$(select darts, count(*)::int as n from (select coalesce(pl.opp_darts, (select sum(v2.darts)::int from visits v2 join legs l2 on l2.id = v2.leg_id where v2.leg_id = pl.leg_id and v2.player = l2.winner)) as darts from per_leg pl$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.player_stats(text)'::regprocedure);
begin
  if position($o$    from player_visits pv
    group by pv.player_id
  ),$o$ in d) = 0 then raise exception 'missing in player_stats(text)'; end if;
  d := replace(d, $o$    from player_visits pv
    group by pv.player_id
  ),$o$, $o$    from (
      select pv.player_id, pv.score, pv.remaining from player_visits pv
      union all
      select e.player_id, xv.score, xv.remaining
        from external_events e
        join external_legs xl on xl.ext_event_id = e.id
        join external_visits xv on xv.ext_leg_id = xl.id
       where xv.remaining = 0
    ) pv
    group by pv.player_id
  ),$o$);
  if position($o$    where l.winner is not null and not l.bull_off
    group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner
  ),$o$ in d) = 0 then raise exception 'missing in player_stats(text)'; end if;
  d := replace(d, $o$    where l.winner is not null and not l.bull_off
    group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner
  ),$o$, $o$    where l.winner is not null and not l.bull_off
    group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner
    union all
    select e.player_id, xl.darts
      from external_events e join external_legs xl on xl.ext_event_id = e.id
     where xl.won
  ),$o$);
  execute d;
end $p$;

do $p$
declare d text := pg_get_functiondef('public.refresh_badges(uuid)'::regprocedure);
begin
  if position($o$       group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner) x
     where darts <= 15$o$ in d) = 0 then raise exception 'missing in refresh_badges(uuid)'; end if;
  d := replace(d, $o$       group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner) x
     where darts <= 15$o$, $o$       group by l.id, m.tournament_id, m.player1_id, m.player2_id, m.counted_p1_id, m.counted_p2_id, l.winner
      union all
      select e.player_id, xl.darts
        from external_events e join external_legs xl on xl.ext_event_id = e.id
       where xl.won) x
     where darts <= 15$o$);
  if position($o$      from sides s join visits v on v.match_id = s.match_id and v.player = s.side
     group by s.user_id, s.match_id
  ),$o$ in d) = 0 then raise exception 'missing in refresh_badges(uuid)'; end if;
  d := replace(d, $o$      from sides s join visits v on v.match_id = s.match_id and v.player = s.side
     group by s.user_id, s.match_id
  ),$o$, $o$      from sides s join visits v on v.match_id = s.match_id and v.player = s.side
     group by s.user_id, s.match_id
    union all
    select a.user_id, sum(xv.score)::numeric / nullif(sum(xv.darts), 0) * 3
      from accounts a
      join external_events e on e.player_id = a.player_id
      join external_legs xl on xl.ext_event_id = e.id
      join external_visits xv on xv.ext_leg_id = xl.id
     where p_user is null or a.user_id = p_user
     group by a.user_id, xl.match_key
  ),$o$);
  execute d;
end $p$;

do $$
begin
  perform stats_table(null, '2026/27', 'competitive');
  perform stats_table(null, null, 'all');
  perform stats_table(30, null, 'pc');
  perform player_period('mikey-guinness', null, true);
  perform player_period('adam-khalil', 30, false);
  perform player_advanced('adam-khalil');
  perform count(*) from player_stats();
  if (select count(*) from external_legs) != 83 or (select count(*) from external_visits) != 730 then
    raise exception 'row counts wrong';
  end if;
  if exists (select 1 from external_legs xl where xl.won and (select remaining from external_visits xv where xv.ext_leg_id = xl.id order by visit_no desc limit 1) != 0) then
    raise exception 'won leg not finished';
  end if;
end $$;
