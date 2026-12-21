with src(ev, ref, opp, leg, won, started, last_darts, opp_darts, scores) as (values
(448,'KMTmv92JwuJe','Liam Kent',1,false,true,3,17,'{85,60,96,67,35,60}'),
(448,'KMTmv92JwuJe','Liam Kent',2,false,false,3,20,'{96,45,28,45,95,45}'),
(448,'DKYq1caIK4KQ','Jono Downing',1,true,false,2,18,'{100,95,139,66,45,56}'),
(448,'DKYq1caIK4KQ','Jono Downing',2,true,true,3,21,'{59,100,83,83,77,63,28,8}'),
(447,'WK3AWA2k8rN0','joe ellett',1,true,true,2,42,'{24,70,26,46,24,60,41,22,60,23,40,26,31,0,8}'),
(447,'WK3AWA2k8rN0','joe ellett',2,false,false,3,32,'{60,45,43,26,26,85,22,81,7,28}'),
(447,'WK3AWA2k8rN0','joe ellett',3,false,true,3,48,'{41,60,26,11,41,5,66,26,43,66,57,51,6,0,0,0}'),
(448,'gPQxBB2IH7uw','Daniel Crampton',1,true,false,3,24,'{55,58,42,96,29,95,46,80}'),
(448,'gPQxBB2IH7uw','Daniel Crampton',2,false,true,3,27,'{40,60,98,45,125,43,21,33,27}'),
(448,'gPQxBB2IH7uw','Daniel Crampton',3,true,false,3,27,'{81,100,60,60,96,47,37,12,8}'),
(448,'gPQxBB2IH7uw','Daniel Crampton',4,true,true,2,24,'{46,100,95,41,99,100,16,2,2}'),
(448,'baEOhFwA9tee','Liam Kent',1,false,true,3,20,'{41,86,45,59,59,77,54}'),
(448,'baEOhFwA9tee','Liam Kent',2,true,false,1,18,'{140,99,76,56,94,36}'),
(448,'baEOhFwA9tee','Liam Kent',3,true,true,1,15,'{140,84,85,140,20,32}'),
(448,'baEOhFwA9tee','Liam Kent',4,false,false,3,17,'{27,47,100,100,137}'),
(448,'baEOhFwA9tee','Liam Kent',5,true,true,1,21,'{96,58,60,80,37,98,40,32}'),
(447,'lDWnTFFsTNxs','Will Ellis',1,false,true,3,22,'{135,30,60,45,43,37,9,60}'),
(447,'lDWnTFFsTNxs','Will Ellis',2,false,false,3,26,'{56,40,60,47,100,58,33,45}'),
(448,'gIYdxOgnm6Y9','Thomas Palmer',1,true,true,3,12,'{100,137,94,60,110}'),
(448,'gIYdxOgnm6Y9','Thomas Palmer',2,true,false,1,30,'{85,125,41,40,58,136,0,0,0,16}'),
(448,'gIYdxOgnm6Y9','Thomas Palmer',3,true,true,2,15,'{85,81,100,180,19,36}'),
(448,'74GYCvRIkn7D','Bilal Baroo',1,true,true,2,21,'{80,94,51,58,26,45,99,48}'),
(448,'74GYCvRIkn7D','Bilal Baroo',2,false,false,3,25,'{45,22,43,55,60,60,84,54}'),
(448,'74GYCvRIkn7D','Bilal Baroo',3,true,true,3,21,'{97,64,100,41,39,60,52,48}'),
(447,'Rrcq8YvZfvni','Dylan Tunstall',1,true,true,1,24,'{26,100,30,121,45,41,24,74,40}'),
(447,'Rrcq8YvZfvni','Dylan Tunstall',2,true,false,2,30,'{43,45,26,45,60,52,81,44,55,50}')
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

do $$
begin
  if (select count(*) from external_legs where ext_event_id in (447, 448)) != 26 then
    raise exception 'leg count wrong';
  end if;
  if exists (select 1 from external_legs xl where xl.won and (select remaining from external_visits xv where xv.ext_leg_id = xl.id order by visit_no desc limit 1) != 0) then
    raise exception 'won leg not finished';
  end if;
end $$;
