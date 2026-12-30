-- Draft, UDUK format:
-- - a game is two trebles and two doubles (best of three, 701), then six singles
--   (best of three, 501). Level at 5-5, it's one leg of 1001 with the whole team;
-- - picks 1-3 and 4-6 are the trebles, 1-2 and 3-4 the doubles;
-- - each later pick has a 6% chance of all five cards being 91 or better, and an
--   18% chance of 83 or better. Captains are 84 or better, with a 12% chance of 91;
-- - the team rating and opponents are rescaled to suit, so 90 is possible but rare;
-- - Mikey's ratings for the twelve players with no record.

update draft_players d set manual = v.r
  from (values ('adam-warner', 95), ('ben-barwani', 65), ('james-streatfield', 87), ('salvador-luther-payne', 60), ('tom-jepson', 85),
               ('jack-kelly', 66), ('jack-mcknight', 67), ('jake-oneill', 64), ('seamus-grant', 74), ('toby-williams', 67),
               ('tommy-watson', 70), ('george-vincent', 64)) v(slug, r)
 where d.slug = v.slug;
select _draft_refresh();

alter table drafts add column if not exists tier text;

create or replace function _draft_team(p_ids text[]) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, least(100, round((avg(ovr) - 61) * 3)))::int from draft_cards where id = any (p_ids);
$$;

create or replace function _draft_offer(p_captain boolean, p_out text[], out tier text, out cards text[])
language plpgsql volatile security definer set search_path = public as $$
declare x float8 := random();
begin
  tier := case when x < case when p_captain then 0.12 else 0.06 end then 'elite' when x < 0.24 and not p_captain then 'gold' end;
  cards := _draft_draw(5, p_out, case when tier = 'elite' then 91 when tier = 'gold' then 83 when p_captain then 84 end);
end $$;

create or replace function _draft_leg(p_a numeric[], p_b numeric[], p_first int, p_start int) returns jsonb
language plpgsql volatile set search_path = public as $$
declare
  na int := cardinality(p_a); av numeric[] := p_a || p_b; q float8[]; d float8[]; size int[] := array[cardinality(p_a), cardinality(p_b)];
  turn int[] := array[0, 0]; rem int[] := array[p_start, p_start]; darts int[] := array[0, 0];
  who int := p_first; m int; k int; st int; s int; x float8; t int; left_ int; bust boolean; dbl boolean; visits int := 0;
  pt float8; ps float8; pd float8; pq float8;
begin
  for k in 1..cardinality(av) loop
    x := greatest(28, least(80, av[k]));
    q[k] := case when x < 34 then 0.281 + (x - 30) * 0.0308 when x < 50 then 0.404 + (x - 34) * 0.0111
                 when x < 66 then 0.582 + (x - 50) * 0.0099 else 0.741 + (x - 66) * 0.0093 end;
    d[k] := least(0.35, greatest(0.08, (0.54 * x - 10.7) / 100));
  end loop;
  loop
    m := turn[who] % size[who] + 1 + case when who = 2 then na else 0 end;
    turn[who] := turn[who] + 1;
    pq := q[m]; pd := d[m]; pt := 0.02 + 0.42 * pq * pq; ps := pt + 0.28 + 0.32 * pq;
    st := rem[who]; left_ := st; bust := false;
    for k in 1..3 loop
      dbl := left_ = 50 or (left_ <= 40 and left_ % 2 = 0);
      x := random();
      if left_ > 60 then
        if x < pt then s := 60;
        elsif x < ps then s := 20;
        else
          x := random();
          s := case when x < 0.38 then 5 when x < 0.76 then 1 when x < 0.80 then 15 when x < 0.84 then 3 when x < 0.92 then 12 else 0 end;
        end if;
      elsif dbl then
        if x < pd then s := left_;
        elsif random() < 0.45 then s := left_ / 2;
        else s := 0; end if;
      else
        t := case when left_ > 40 then 40 when left_ > 32 then 32 when left_ > 16 then 16 when left_ > 8 then 8 when left_ > 4 then 4 else 2 end;
        if x < 0.45 + 0.45 * pq then s := left_ - t;
        elsif random() < 0.15 then s := 0;
        else s := 1 + floor(random() * 20)::int; end if;
      end if;
      darts[who] := darts[who] + 1;
      left_ := left_ - s;
      exit when left_ = 0 and dbl;
      if left_ < 2 then bust := true; exit; end if;
    end loop;
    if bust then left_ := st; end if;
    rem[who] := left_;
    visits := visits + 1;
    exit when left_ = 0 or visits >= 300;
    who := 3 - who;
  end loop;
  if left_ != 0 then who := case when rem[1] <= rem[2] then 1 else 2 end; end if;
  return jsonb_build_object('w', who, 'd', darts[who], 'da', darts[1], 'db', darts[2], 'sa', p_start - rem[1], 'sb', p_start - rem[2]);
end $$;

create or replace function _draft_match(p_a numeric[], p_b numeric[], p_first int, p_start int) returns jsonb
language plpgsql volatile set search_path = public as $$
declare w int[] := array[0, 0]; legs jsonb := '[]'; l jsonb; da int := 0; db int := 0; sa int := 0; sb int := 0; f int := p_first;
begin
  while w[1] < 2 and w[2] < 2 loop
    l := _draft_leg(p_a, p_b, f, p_start);
    w[(l->>'w')::int] := w[(l->>'w')::int] + 1;
    da := da + (l->>'da')::int; db := db + (l->>'db')::int; sa := sa + (l->>'sa')::int; sb := sb + (l->>'sb')::int;
    legs := legs || jsonb_build_array(jsonb_build_object('w', l->'w', 'd', l->'d'));
    f := 3 - f;
  end loop;
  return jsonb_build_object('for', w[1], 'against', w[2], 'legs', legs, 'avg', jsonb_build_array(round(sa * 3.0 / da, 1), round(sb * 3.0 / db, 1)));
end $$;

create or replace function _draft_game(p_squad text[], p_no int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  opp text[]; ours numeric[]; theirs numeric[]; people text[]; ms jsonb := '[]'; k int := 0; m jsonb; w int := 0; dec jsonb;
  first_ int := 1 + floor(random() * 2)::int; f record;
begin
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (p_squad);
  opp := _draft_draw(6, people, null, (array[79, 83, 87, 90])[p_no]);
  select array_agg((c.ovr - 22) / 1.1 order by o) into ours from unnest(p_squad) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  select array_agg((c.ovr - 22) / 1.1 order by o) into theirs from unnest(opp) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  for f in select * from (values ('Trebles', 1, 3), ('Trebles', 4, 6), ('Doubles', 1, 2), ('Doubles', 3, 4),
                                 ('Singles', 1, 1), ('Singles', 2, 2), ('Singles', 3, 3), ('Singles', 4, 4), ('Singles', 5, 5), ('Singles', 6, 6)) v(kind, a, b) loop
    k := k + 1;
    m := _draft_match(ours[f.a:f.b], theirs[f.a:f.b], case when k % 2 = 1 then first_ else 3 - first_ end, case when f.kind = 'Singles' then 501 else 701 end);
    if (m->>'for')::int = 2 then w := w + 1; end if;
    ms := ms || jsonb_build_array(m || jsonb_build_object('kind', f.kind, 'from', f.a - 1, 'to', f.b));
  end loop;
  if w = 5 then
    dec := _draft_leg(ours, theirs, first_, 1001);
    dec := jsonb_build_object('w', dec->'w', 'd', dec->'d');
  end if;
  return jsonb_build_object('no', p_no, 'opp', to_jsonb(opp), 'opp_rating', _draft_team(opp), 'matches', ms, 'for', w, 'against', 10 - w,
                            'decider', dec, 'won', w > 5 or (w = 5 and dec->>'w' = '1'));
end $$;

create or replace function draft_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d drafts; res jsonb;
begin
  perform _draft_check();
  res := jsonb_build_object('live', _draft_live(), 'super', is_super(), 'entry', 250, 'rewards', _draft_rewards(),
    'tokens', (select tokens from accounts where user_id = auth.uid()),
    'past', (select coalesce(jsonb_agg(jsonb_build_object('wins', x.wins, 'rating', _draft_team(x.squad), 'at', x.finished_at) order by x.id desc), '[]')
               from (select * from drafts where user_id = auth.uid() and status = 'done' and ver = 3 order by id desc limit 8) x));
  select * into d from drafts where user_id = auth.uid() and ver = 3 order by id desc limit 1;
  if d.id is null then return res; end if;
  return res || jsonb_build_object('draft', jsonb_build_object(
    'id', d.id, 'test', d.test, 'status', d.status, 'wins', d.wins, 'reward', d.reward, 'tier', d.tier,
    'rating', case when cardinality(d.squad) = 6 then _draft_team(d.squad) end,
    'squad', (select coalesce(jsonb_agg(_draft_card(x.id) order by x.o), '[]') from unnest(d.squad) with ordinality x(id, o)),
    'offer', (select coalesce(jsonb_agg(_draft_card(x.id) order by x.o), '[]') from unnest(d.offer) with ordinality x(id, o)),
    'games', (select coalesce(jsonb_agg(g.v || jsonb_build_object('opp', (select jsonb_agg(_draft_card(y.id) order by y.o) from jsonb_array_elements_text(g.v->'opp') with ordinality y(id, o))) order by g.o), '[]')
                from jsonb_array_elements(d.games) with ordinality g(v, o))));
end $$;

create or replace function draft_start() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare live boolean := _draft_live(); o record;
begin
  perform _draft_check();
  perform pg_advisory_xact_lock(hashtext('draft:' || auth.uid()));
  update drafts set status = 'done', finished_at = now() where user_id = auth.uid() and status != 'done' and ver < 3;
  if exists (select 1 from drafts where user_id = auth.uid() and status != 'done') then raise exception 'You already have a draft on the go'; end if;
  if live then
    update accounts set tokens = tokens - 250 where user_id = auth.uid() and tokens >= 250;
    if not found then raise exception 'You need 250 tokens to enter a draft'; end if;
  end if;
  select * into o from _draft_offer(true, '{}');
  insert into drafts (user_id, test, offer, tier, ver) values (auth.uid(), not live, o.cards, o.tier, 3);
  return draft_state();
end $$;

create or replace function draft_pick(p_card text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d drafts; sq text[]; people text[]; o record;
begin
  perform _draft_check();
  select * into d from drafts where user_id = auth.uid() and status = 'picking' and ver = 3 for update;
  if d.id is null then raise exception 'There''s nothing to pick right now'; end if;
  if p_card is null or not p_card = any (d.offer) then raise exception 'That card isn''t one of your choices'; end if;
  sq := d.squad || p_card;
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (sq);
  if cardinality(sq) < 6 then
    select * into o from _draft_offer(false, people);
    update drafts set squad = sq, offer = o.cards, tier = o.tier where id = d.id;
  else
    update drafts set squad = sq, offer = '{}', tier = null, status = 'playing' where id = d.id;
  end if;
  return draft_state();
end $$;

revoke all on function _draft_offer(boolean, text[]), _draft_leg(numeric[], numeric[], int, int), _draft_match(numeric[], numeric[], int, int) from public, anon, authenticated;
