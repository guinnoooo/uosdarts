-- Draft, second version:
-- - squads of six, playing six singles like a UDUK league match. Each single
--   is best of five. Level at 3-3, it goes to UDUK's decider: one leg of 1001
--   with the whole team throwing;
-- - the rounds are Round of 16, Quarter-final, Semi-final and Final;
-- - no chemistry for now (_draft_chem and _draft_boost are left, unused);
-- - rarer cards add much more to a player's rating;
-- - Rivalry cards aren't offered: two people can't play one single;
-- - a squad gets a team rating out of 100 once all six are picked. Each
--   card's own rating still never leaves the database.

alter table drafts add column if not exists ver int not null default 1;

create or replace function _draft_bonus(p_grp text) returns int
language sql immutable as $$
  select coalesce((jsonb_build_object(
    'base', 0, 'xmas', 1, 'foil', 2, 'holo', 4, 'refractor', 6, 'drinker', 6, 'full-art', 6, 'alt-art', 6, 'stage-winner', 6,
    'committee', 7, 'totw', 7, 'moments', 8, 'gem-ruby', 8, 'captain', 9, 'refractor-colour', 10, 'gem-sapphire', 10,
    'signature', 11, 'legend', 11, 'gem-emerald', 13, 'superfractor', 18, 'gem-diamond', 18, 'one-of-one', 18)->>p_grp)::int, 0);
$$;

do $$
declare d text := pg_get_functiondef('_draft_refresh()'::regprocedure);
  a text := $a$cc.kind not in ('location', 'star', 'bauble', 'snowglobe')$a$;
begin
  if position(a in d) > 0 then
    execute replace(d, a, $b$cc.kind not in ('location', 'star', 'bauble', 'snowglobe', 'rivalry')$b$);
  elsif position('rivalry'')' in d) = 0 then raise exception '_draft_refresh has changed'; end if;
end $$;

-- A squad's rating out of 100: 0 is six 50s, 100 is six 98s.
create or replace function _draft_team(p_ids text[]) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, least(100, round((avg(ovr) - 50) / 0.48)))::int from draft_cards where id = any (p_ids);
$$;

-- One leg from any start, dart by dart (see migration-276 for how it's
-- tuned). Only says who won, in how many darts, and what each side scored.
create or replace function _draft_leg(p_a numeric, p_b numeric, p_first int, p_start int) returns jsonb
language plpgsql volatile set search_path = public as $$
declare
  av float8[] := array[greatest(28, least(80, p_a)), greatest(28, least(80, p_b))];
  q float8[]; d float8[]; rem int[] := array[p_start, p_start]; darts int[] := array[0, 0];
  who int := p_first; k int; st int; s int; x float8; t int; left_ int; bust boolean; dbl boolean; visits int := 0;
  pt float8; ps float8; pd float8; pq float8;
begin
  for k in 1..2 loop
    x := av[k];
    q[k] := case when x < 34 then 0.281 + (x - 30) * 0.0308 when x < 50 then 0.404 + (x - 34) * 0.0111
                 when x < 66 then 0.582 + (x - 50) * 0.0099 else 0.741 + (x - 66) * 0.0093 end;
    d[k] := least(0.35, greatest(0.08, (0.54 * x - 10.7) / 100));
  end loop;
  loop
    pq := q[who]; pd := d[who]; pt := 0.02 + 0.42 * pq * pq; ps := pt + 0.28 + 0.32 * pq;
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
    exit when left_ = 0 or visits >= 240;
    who := 3 - who;
  end loop;
  if left_ != 0 then who := case when rem[1] <= rem[2] then 1 else 2 end; end if;
  return jsonb_build_object('w', who, 'd', darts[who], 'da', darts[1], 'db', darts[2], 'sa', p_start - rem[1], 'sb', p_start - rem[2]);
end $$;

-- A best of five between two standards of play. Whoever's on second throws
-- first in the second leg, and so on.
create or replace function _draft_single(p_a numeric, p_b numeric, p_first int) returns jsonb
language plpgsql volatile set search_path = public as $$
declare w int[] := array[0, 0]; legs jsonb := '[]'; l jsonb; da int := 0; db int := 0; sa int := 0; sb int := 0; f int := p_first;
begin
  while w[1] < 3 and w[2] < 3 loop
    l := _draft_leg(p_a, p_b, f, 501);
    w[(l->>'w')::int] := w[(l->>'w')::int] + 1;
    da := da + (l->>'da')::int; db := db + (l->>'db')::int; sa := sa + (l->>'sa')::int; sb := sb + (l->>'sb')::int;
    legs := legs || jsonb_build_array(jsonb_build_object('w', l->'w', 'd', l->'d'));
    f := 3 - f;
  end loop;
  return jsonb_build_object('for', w[1], 'against', w[2], 'legs', legs, 'avg', jsonb_build_array(round(sa * 3.0 / da, 1), round(sb * 3.0 / db, 1)));
end $$;

create or replace function _draft_game(p_squad text[], p_no int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare opp text[]; ours numeric[]; theirs numeric[]; people text[]; ms jsonb := '[]'; k int; m jsonb; w int := 0; dec jsonb; first_ int := 1 + floor(random() * 2)::int;
begin
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (p_squad);
  opp := _draft_draw(6, people, null, (array[77, 82, 86, 89])[p_no]);
  select array_agg((c.ovr - 22) / 1.1 order by o) into ours from unnest(p_squad) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  select array_agg((c.ovr - 22) / 1.1 order by o) into theirs from unnest(opp) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  for k in 1..6 loop
    -- The bull off winners throw first in the odd games.
    m := _draft_single(ours[k], theirs[k], case when k % 2 = 1 then first_ else 3 - first_ end);
    if (m->>'for')::int = 3 then w := w + 1; end if;
    ms := ms || jsonb_build_array(m);
  end loop;
  if w = 3 then
    dec := _draft_leg((select avg(x) from unnest(ours) x), (select avg(x) from unnest(theirs) x), first_, 1001);
    dec := jsonb_build_object('w', dec->'w', 'd', dec->'d');
  end if;
  return jsonb_build_object('no', p_no, 'opp', to_jsonb(opp), 'opp_rating', _draft_team(opp), 'matches', ms, 'for', w, 'against', 6 - w,
                            'decider', dec, 'won', w > 3 or (w = 3 and dec->>'w' = '1'));
end $$;

create or replace function draft_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d drafts; res jsonb;
begin
  perform _draft_check();
  res := jsonb_build_object('live', _draft_live(), 'super', is_super(), 'entry', 250, 'rewards', _draft_rewards(),
    'tokens', (select tokens from accounts where user_id = auth.uid()),
    'past', (select coalesce(jsonb_agg(jsonb_build_object('wins', x.wins, 'rating', _draft_team(x.squad), 'at', x.finished_at) order by x.id desc), '[]')
               from (select * from drafts where user_id = auth.uid() and status = 'done' and ver = 2 order by id desc limit 8) x));
  select * into d from drafts where user_id = auth.uid() and ver = 2 order by id desc limit 1;
  if d.id is null then return res; end if;
  return res || jsonb_build_object('draft', jsonb_build_object(
    'id', d.id, 'test', d.test, 'status', d.status, 'wins', d.wins, 'reward', d.reward,
    'rating', case when cardinality(d.squad) = 6 then _draft_team(d.squad) end,
    'squad', (select coalesce(jsonb_agg(_draft_card(x.id) order by x.o), '[]') from unnest(d.squad) with ordinality x(id, o)),
    'offer', (select coalesce(jsonb_agg(_draft_card(x.id) order by x.o), '[]') from unnest(d.offer) with ordinality x(id, o)),
    'games', (select coalesce(jsonb_agg(g.v || jsonb_build_object('opp', (select jsonb_agg(_draft_card(y.id) order by y.o) from jsonb_array_elements_text(g.v->'opp') with ordinality y(id, o))) order by g.o), '[]')
                from jsonb_array_elements(d.games) with ordinality g(v, o))));
end $$;

create or replace function draft_start() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare live boolean := _draft_live();
begin
  perform _draft_check();
  perform pg_advisory_xact_lock(hashtext('draft:' || auth.uid()));
  -- A test draft left open from the first version can't be finished.
  update drafts set status = 'done', finished_at = now() where user_id = auth.uid() and status != 'done' and ver = 1;
  if exists (select 1 from drafts where user_id = auth.uid() and status != 'done') then raise exception 'You already have a draft on the go'; end if;
  if live then
    update accounts set tokens = tokens - 250 where user_id = auth.uid() and tokens >= 250;
    if not found then raise exception 'You need 250 tokens to enter a draft'; end if;
  end if;
  insert into drafts (user_id, test, offer, ver) values (auth.uid(), not live, _draft_draw(5, '{}', 84), 2);
  return draft_state();
end $$;

create or replace function draft_pick(p_card text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d drafts; sq text[]; people text[];
begin
  perform _draft_check();
  select * into d from drafts where user_id = auth.uid() and status = 'picking' and ver = 2 for update;
  if d.id is null then raise exception 'There''s nothing to pick right now'; end if;
  if p_card is null or not p_card = any (d.offer) then raise exception 'That card isn''t one of your choices'; end if;
  sq := d.squad || p_card;
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (sq);
  update drafts set squad = sq, offer = case when cardinality(sq) < 6 then _draft_draw(5, people) else '{}' end,
                    status = case when cardinality(sq) < 6 then 'picking' else 'playing' end
   where id = d.id;
  return draft_state();
end $$;

-- A rating set by hand for someone with no record (null goes back to the
-- worked-out one). Shows on their cards at the next refresh, done here too.
create or replace function draft_set_rating(p_slug text, p_rating numeric) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_rating is not null and (p_rating < 40 or p_rating > 99) then raise exception 'A rating has to be between 40 and 99'; end if;
  update draft_players set manual = p_rating where slug = p_slug;
  if not found then raise exception 'No player %', p_slug; end if;
  perform _draft_refresh();
end $$;

revoke all on function _draft_team(text[]), _draft_leg(numeric, numeric, int, int), _draft_single(numeric, numeric, int) from public, anon, authenticated;
revoke all on function draft_set_rating(text, numeric) from public, anon;
grant execute on function draft_set_rating(text, numeric) to authenticated;

select _draft_refresh();
