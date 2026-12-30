-- Bet builders: several picks from one match in a bet, priced together
-- (static/js/builder.js, through the place-bet function), and new markets:
-- highest checkout, fastest leg, higher average, most 100+ visits, first 100+
-- visit and a 140+.
--
-- A builder's picks share a group (grp) and carry its price (builder,
-- builder_price). A bet is made of groups: a pick by itself, or a builder.
-- They all have to win. Existing bets have no groups and settle as before.

alter table bet_selections add column if not exists grp smallint,
  add column if not exists builder numeric check (builder > 1),
  add column if not exists builder_price text;

-- What the new markets settle on, from the visits: 140+ visits, each player's
-- highest checkout, the fewest darts in a won leg, and who threw the first
-- 100+ (0 for nobody). full is false when a leg's checkout wasn't recorded.
create or replace function match_facts(p_match uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with v as (select vi.*, vi.remaining = 0 and not coalesce(vi.is_bust, false) as checkout from visits vi where vi.match_id = p_match),
  won as (select v.player, v.score, (select sum(d.darts) from v d where d.leg_id = v.leg_id and d.player = v.player) as darts from v where v.checkout)
  select jsonb_build_object(
    'visits', (select count(*) from v),
    'x140', (select count(*) from v where score >= 140),
    'out1', coalesce((select max(score) from won where player = 1), 0),
    'out2', coalesce((select max(score) from won where player = 2), 0),
    'best', (select min(darts) from won),
    'ton1', coalesce((select player from v where score >= 100 order by id limit 1), 0),
    'full', (select count(*) from won) = (select coalesce(p1_legs, 0) + coalesce(p2_legs, 0) from matches where id = p_match));
$$;

-- How a pick in one of the new markets came out (cameIn in builder.js).
create or replace function new_market_outcome(s bet_selections, f jsonb, t1 int, t2 int, a1 numeric, a2 numeric) returns text
language sql immutable set search_path = public as $$
  with x as (select (f->>'out1')::int o1, (f->>'out2')::int o2, (f->>'best')::int best, (f->>'ton1')::int ton1)
  select case
    when (f->>'visits')::int = 0 then 'void'
    when s.market in ('hc', 'co', 'best') and not (f->>'full')::boolean then 'void'
    when s.market = 'hc' then case when s.pick = case when o1 > o2 then 'a' when o2 > o1 then 'b' else 'x' end then 'won' else 'lost' end
    when s.market = 'co' then case when (greatest(o1, o2) > s.line) = (s.pick = 'a') then 'won' else 'lost' end
    when s.market = 'best' then case when (best > s.line) = (s.pick = 'a') then 'won' else 'lost' end
    when s.market = 'hiavg' then case when a1 is null or a2 is null or a1 = a2 then 'void' when (a1 > a2) = (s.pick = 'a') then 'won' else 'lost' end
    when s.market = 'most' then case when s.pick = case when t1 > t2 then 'a' when t2 > t1 then 'b' else 'x' end then 'won' else 'lost' end
    when s.market = 'ton1' then case when s.pick = case ton1 when 1 then 'a' when 2 then 'b' else 'x' end then 'won' else 'lost' end
    when s.market = 'x140' then case when ((f->>'x140')::int > 0) = (s.pick = 'a') then 'won' else 'lost' end
    else 'void' end from x;
$$;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('settle_match_selections(uuid)'::regprocedure);
  n := replace(f, '  ids bigint[];' || E'\n' || 'begin', '  ids bigint[]; facts jsonb;' || E'\n' || 'begin');
  n := replace(n, E'      from visits where match_id = p_match;\n', E'      from visits where match_id = p_match;\n    facts := match_facts(p_match);\n');
  n := replace(n, 'select s2.id, selection_outcome(s2, w, coalesce(m.p1_legs, 0), coalesce(m.p2_legs, 0), f,',
                  'select s2.id, case when s2.market in (''hc'', ''co'', ''best'', ''hiavg'', ''most'', ''ton1'', ''x140'') then new_market_outcome(s2, facts, t1, t2, a1, a2)' || E'\n'
                  || '                                 else selection_outcome(s2, w, coalesce(m.p1_legs, 0), coalesce(m.p2_legs, 0), f,');
  n := replace(n, 't1, t2, x1, x2, a1, a2, nv) as st', 't1, t2, x1, x2, a1, a2, nv) end as st');
  if position('facts jsonb' in n) = 0 or position('facts := ' in n) = 0 or position('new_market_outcome' in n) = 0 or position('nv) end as st' in n) = 0 then
    raise exception 'settle_match_selections not patched';
  end if;
  execute n;
end $$;

-- A bet settles group by group. A void pick voids its whole builder, since the
-- price was for all of it; the rest of an acca carries on without it.
create or replace function settle_bet_from_selections(p_bet bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bets;
  n_lost int; n_open int; n_won int; n_void int; prod numeric;
  new_status text; new_payout bigint; old_credit bigint; new_credit bigint;
begin
  select * into b from bets where id = p_bet for update;
  if not found or b.kind not in ('market', 'acca') or b.status in ('cancelled', 'cashed_out') then return; end if;
  select count(*) filter (where st = 'lost'), count(*) filter (where st = 'open'), count(*) filter (where st = 'won'),
         count(*) filter (where st = 'void'),
         round(coalesce(exp(sum(ln(dec)) filter (where st = 'won')), 1), 4)
    into n_lost, n_open, n_won, n_void, prod
    from (select case when bool_or(status = 'lost') then 'lost' when bool_or(status = 'open') then 'open'
                      when bool_or(status = 'void') then 'void' else 'won' end as st,
                 max(coalesce(builder, decimal_odds)) as dec
            from bet_selections where bet_id = p_bet group by coalesce(grp, -id)) g;
  if n_lost > 0 then new_status := 'lost'; new_payout := 0;
  elsif n_open > 0 then new_status := 'open'; new_payout := 0;
  elsif n_won = 0 then new_status := 'void'; new_payout := 0;
  elsif n_void = 0 then new_status := 'won'; new_payout := floor(b.stake * b.decimal_odds)::bigint;
  elsif b.kind = 'acca' and n_won > 1 then new_status := 'won'; new_payout := floor(b.stake * nice_decimal(prod))::bigint;
  else new_status := 'won'; new_payout := floor(b.stake * prod)::bigint;
  end if;
  old_credit := case b.status when 'won' then b.payout when 'void' then b.stake else 0 end;
  new_credit := case new_status when 'won' then new_payout when 'void' then b.stake else 0 end;
  if new_status is distinct from b.status or new_payout is distinct from b.payout then
    update bets set status = new_status, payout = new_payout,
                    settled_at = case when new_status = 'open' then null else now() end
     where id = p_bet;
  end if;
  if new_credit != old_credit then
    update accounts set tokens = tokens + (new_credit - old_credit) where user_id = b.user_id;
  end if;
end $$;

create or replace function place_selections_internal(p_user uuid, p_stake integer, p_sels jsonb, p_version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a accounts;
  n int; groups int;
  why text;
  s record;
  prod numeric;
  dec numeric;
  shown text;
  bid bigint;
begin
  perform apply_topups(p_user);
  select * into a from accounts where user_id = p_user for update;
  if not found then raise exception 'Confirm your email to start betting'; end if;
  if a.banned then raise exception 'Your account can''t place bets'; end if;
  if not a.can_bet then raise exception 'Admin logins can''t bet. Sign up with your email to bet.'; end if;
  if p_stake is null or p_stake < 10 then raise exception 'The smallest bet is 10 tokens'; end if;
  if p_stake > a.tokens then raise exception 'You only have % tokens', a.tokens; end if;
  n := jsonb_array_length(coalesce(p_sels, '[]'::jsonb));
  if n < 1 then raise exception 'Nothing to bet on'; end if;
  -- One match at a time: open, not theirs, and priced as a builder if it has more than one pick.
  for s in select x->>'match_id' as match_id, min(x->>'title') as title, min(x->>'label') as label, count(*) as picks, count(distinct x->>'market') as markets,
                  min((x->>'decimal')::numeric) as low, count((x->>'builder')::numeric) as priced, count(distinct (x->>'builder')::numeric) as builders,
                  min((x->>'builder')::numeric) as builder
             from jsonb_array_elements(p_sels) x group by 1 loop
    why := match_bet_block(s.match_id::uuid);
    if why is not null then raise exception '%: %', s.title, why; end if;
    if exists (select 1 from matches where id = s.match_id::uuid and p_user in (scorer_id, scorer2_id)) then
      raise exception 'You can''t bet on a match you''re scoring';
    end if;
    if own_match(a.player_id, s.match_id::uuid) then raise exception 'You can''t bet on your own match'; end if;
    if s.low is null or s.low <= 1 then raise exception 'No price for %', s.label; end if;
    if s.picks = 1 and s.priced > 0 or s.picks > 1 and (s.priced != s.picks or s.builders != 1 or s.builder <= 1 or s.markets != s.picks) then
      raise exception 'No bet builder price for %', s.title;
    end if;
  end loop;
  select count(*), round(exp(sum(ln(d))), 4) into groups, prod
    from (select max(coalesce((x->>'builder')::numeric, (x->>'decimal')::numeric)) d from jsonb_array_elements(p_sels) x group by x->>'match_id') g;
  if groups = 1 then
    dec := (select max(coalesce((x->>'builder')::numeric, (x->>'decimal')::numeric)) from jsonb_array_elements(p_sels) x);
    shown := coalesce(p_sels->0->>'builder_price', p_sels->0->>'price');
  else
    dec := nice_decimal(prod);
    shown := nice_price(prod);
  end if;

  update accounts set tokens = tokens - p_stake where user_id = p_user;
  insert into bets (user_id, kind, selection, market, price, decimal_odds, stake, model_version)
  values (p_user, case when n = 1 then 'market' else 'acca' end,
          (select string_agg(x->>'label', ' + ') from jsonb_array_elements(p_sels) x),
          case when n = 1 then p_sels->0->>'title' when groups = 1 then 'Bet builder' else groups || '-fold acca' end,
          shown, dec, p_stake, p_version)
  returning id into bid;
  insert into bet_selections (bet_id, match_id, market, pick, line, fav, title, label, price, decimal_odds, grp, builder, builder_price)
  select bid, (x->>'match_id')::uuid, x->>'market', x->>'pick', (x->>'line')::numeric, (x->>'fav')::smallint,
         x->>'title', x->>'label', x->>'price', (x->>'decimal')::numeric,
         dense_rank() over (order by x->>'match_id'), (x->>'builder')::numeric, x->>'builder_price'
    from jsonb_array_elements(p_sels) with ordinality t(x, o) order by o;
  return jsonb_build_object('id', bid, 'tokens', a.tokens - p_stake, 'decimal', dec, 'price', shown);
end $$;

create or replace function bet_legs_json(p_bet bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('match_id', s.match_id, 'title', s.title, 'label', s.label,
                                               'price', s.price, 'status', s.status, 'grp', s.grp, 'builder', s.builder_price) order by s.id), '[]'::jsonb)
    from bet_selections s where s.bet_id = p_bet;
$$;

revoke all on function match_facts(uuid), new_market_outcome(bet_selections, jsonb, int, int, numeric, numeric) from public, anon, authenticated;
