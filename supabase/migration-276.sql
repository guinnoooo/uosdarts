-- Draft: pick a captain from five high-rated cards, fill a squad of five from
-- offers of five, then play up to four games against computer squads. A game
-- is five singles, one leg each; lose a game and the run is over.
--
-- Everything here is in its own tables and functions. Nothing existing is
-- changed, and ratings are only worked out by draft_refresh(), never on a
-- timer, so the rest of the site does no extra work.
--
-- Ratings are for drafts only. They stay in draft_cards and draft_players,
-- which nobody can read, and no function returns them except to super admins.
--
-- While card_settings 'draft' isn't {"live": true}, only super admins can
-- play, nothing is charged and nothing is won.

create table if not exists draft_players (
  slug text primary key,
  name text not null,
  ovr numeric not null,          -- the player's rating before the card's bonus
  parts jsonb not null,          -- what it was worked out from
  manual numeric                 -- a rating set by hand, for people with no record here
);
create table if not exists draft_cards (
  id text primary key references card_catalogue (id) on delete cascade,
  people text[] not null,
  grp text not null,
  ovr numeric not null
);
create table if not exists draft_links (
  a text not null, b text not null, label text not null, pts int not null,
  primary key (a, b, label), check (a < b)
);
create table if not exists drafts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  test boolean not null,
  status text not null default 'picking' check (status in ('picking', 'playing', 'done')),
  squad text[] not null default '{}',
  offer text[] not null default '{}',
  games jsonb not null default '[]',
  wins int not null default 0,
  reward jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index if not exists drafts_one_open on drafts (user_id) where status != 'done';
create index if not exists drafts_user on drafts (user_id, id desc);
alter table draft_players enable row level security;
alter table draft_cards enable row level security;
alter table draft_links enable row level security;
alter table drafts enable row level security;
revoke all on draft_players, draft_cards, draft_links, drafts from anon, authenticated;

create or replace function _draft_live() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'live')::boolean from card_settings where key = 'draft'), false);
$$;

create or replace function _draft_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not card_player() then raise exception 'Log in to play Draft'; end if;
  if not _draft_live() and not is_super() then raise exception 'Draft isn''t open yet'; end if;
  if exists (select 1 from accounts where user_id = auth.uid() and banned) then raise exception 'Your account is blocked'; end if;
end $$;

-- What a card's type adds to its player's rating.
create or replace function _draft_bonus(p_grp text) returns int
language sql immutable as $$
  select coalesce((jsonb_build_object(
    'base', 0, 'xmas', 0, 'foil', 1, 'holo', 2, 'refractor', 3, 'drinker', 3, 'full-art', 3, 'alt-art', 3, 'stage-winner', 3,
    'committee', 3, 'totw', 4, 'moments', 4, 'captain', 4, 'rivalry', 4, 'gem-ruby', 4, 'refractor-colour', 5, 'gem-sapphire', 5,
    'signature', 5, 'legend', 5, 'gem-emerald', 6, 'superfractor', 8, 'gem-diamond', 8, 'one-of-one', 8)->>p_grp)::int, 0);
$$;

-- How often each type is offered. Shared evenly between the cards in it.
create or replace function _draft_weight(p_grp text) returns numeric
language sql immutable as $$
  select coalesce((jsonb_build_object(
    'base', 78, 'foil', 44, 'holo', 32, 'xmas', 5, 'refractor', 6, 'drinker', 6, 'full-art', 4, 'alt-art', 4, 'stage-winner', 4,
    'committee', 4, 'totw', 4, 'moments', 3, 'captain', 1.5, 'rivalry', 1.5, 'gem-ruby', 3, 'refractor-colour', 2, 'gem-sapphire', 2,
    'signature', 2, 'legend', 1.5, 'gem-emerald', 1, 'superfractor', 0.3, 'gem-diamond', 0.3, 'one-of-one', 0.5)->>p_grp)::numeric, 0);
$$;

-- Works out every rating and every chemistry link. Run by hand (a season's
-- ratings stay put until it's run again).
create or replace function _draft_refresh() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- Players: three-dart average (career 60%, recent form 40%), pulled towards
  -- what's expected of them until they've thrown plenty of darts; then
  -- results against the opponents they've had (a quarter of the total); then
  -- a small nudge for finishing better or worse than their average suggests.
  insert into draft_players (slug, name, ovr, parts)
  select z.slug, z.name, round(greatest(45, least(92, 22 + 1.1 * z.s)), 1),
         jsonb_build_object('avg', round(z.a, 1), 'darts', z.d, 'avg_used', round(z.avg_s, 1), 'results', round(z.g, 1), 'finishing', round(z.co, 1))
    from (
      select y.*, 0.75 * y.avg_s + 0.25 * case when y.rated then y.g else y.avg_s end + y.co as s from (
        select x.*, (coalesce(x.a, 0) * x.d + coalesce(x.prov, x.g) * 400) / (x.d + 400) as avg_s,
               case when x.dbl is null or x.a is null then 0
                    else greatest(-2, least(2, (x.dbl - greatest(8, least(35, 0.54 * x.a - 10.7))) * 0.2 * x.d / (x.d + 1000))) end as co
          from (
            select p.slug, p.name, p.provisional_avg as prov,
                   coalesce((m.career->>'darts')::numeric, 0) as d,
                   0.6 * (m.career->>'avg')::numeric + 0.4 * coalesce((m.form->>'avg')::numeric, (m.career->>'avg')::numeric) as a,
                   nullif(replace(m.career->>'dbl_pct', '%', ''), '')::numeric as dbl,
                   38 + (coalesce(42 + (m.rating - 1600) * 0.03, 38) - 38) * greatest(0, 1 - power(coalesce(m.rd, 350) / 350, 2)) as g, m.rating is not null as rated
              from players p left join model_cache m on m.player_id = p.id
             where not coalesce(p.is_team, false)
               and exists (select 1 from card_catalogue c where c.player_slug = p.slug or c.info->'a'->>'slug' = p.slug or c.info->'b'->>'slug' = p.slug)
          ) x) y) z
  on conflict (slug) do update set name = excluded.name, ovr = excluded.ovr, parts = excluded.parts;

  -- Everyone on a card. A Rivalry has two people and is rated on the better.
  -- Ornaments, places and cards of a whole team aren't in Draft.
  delete from draft_cards where true;
  insert into draft_cards (id, people, grp, ovr)
  select c.id, c.people, c.grp, least(99, r.ovr + _draft_bonus(c.grp))
    from (
      select cc.id,
             case when cc.kind = 'rivalry' then array[cc.info->'a'->>'slug', cc.info->'b'->>'slug'] else array[cc.player_slug] end as people,
             _card_chase_grp(cc.kind, cc.info) as grp
        from card_catalogue cc
       where cc.active and cc.kind not in ('location', 'star', 'bauble', 'snowglobe')) c
    cross join lateral (select max(coalesce(dp.manual, dp.ovr)) as ovr from draft_players dp where dp.slug = any (c.people)) r
   where r.ovr is not null and _draft_weight(c.grp) > 0;
  get diagnostics n = row_count;

  delete from draft_links where true;
  insert into draft_links
  select x.player_slug, y.player_slug, (x.info->>'year') || ' committee', 2
    from card_catalogue x join card_catalogue y on y.kind = 'committee' and y.info->>'year' = x.info->>'year' and x.player_slug < y.player_slug
   where x.kind = 'committee' on conflict do nothing;
  insert into draft_links
  select x.player_slug, y.player_slug, 'A Team captains', 2
    from card_catalogue x join card_catalogue y on y.kind = 'captain' and x.player_slug < y.player_slug
   where x.kind = 'captain' on conflict do nothing;
  insert into draft_links
  select least(info->'a'->>'slug', info->'b'->>'slug'), greatest(info->'a'->>'slug', info->'b'->>'slug'), 'Rivals', -2
    from card_catalogue where kind = 'rivalry' on conflict do nothing;
  insert into draft_links
  select distinct least(p.slug, q.slug), greatest(p.slug, q.slug), 'Played each other', 1
    from matches m join players p on p.id = m.player1_id join players q on q.id = m.player2_id
   where m.status = 'complete' and p.slug != q.slug
     and not exists (select 1 from draft_links l where l.label = 'Rivals' and l.a = least(p.slug, q.slug) and l.b = greatest(p.slug, q.slug))
  on conflict do nothing;
  return n;
end $$;

-- The chemistry between the cards in a list: who's linked, why and for what.
create or replace function _draft_chem(p_ids text[]) returns table (i int, j int, label text, pts int)
language sql stable security definer set search_path = public as $$
  with s as (select x.o::int as o, c.people, c.grp,
                    case when c.grp in ('refractor', 'refractor-colour', 'superfractor') then 'refractor' when c.grp like 'gem-%' then 'gem' else c.grp end as fam
               from unnest(p_ids) with ordinality x(id, o) join draft_cards c on c.id = x.id),
  pr as (select a.o as i, b.o as j, a.people as pa, b.people as pb, a.fam as fa, b.fam as fb from s a join s b on a.o < b.o)
  select distinct pr.i, pr.j, l.label, l.pts from pr
    join draft_links l on (l.a = any (pr.pa) and l.b = any (pr.pb)) or (l.b = any (pr.pa) and l.a = any (pr.pb))
  union all
  select pr.i, pr.j, 'Same set', 1 from pr
   where pr.fa != 'base' and pr.fa = pr.fb;
$$;

-- Each card's chemistry: its links added up (links to the captain count
-- double), between -3 and 5. A point is worth a point of rating.
create or replace function _draft_boost(p_ids text[]) returns int[]
language sql stable security definer set search_path = public as $$
  with l as materialized (select * from _draft_chem(p_ids))
  select array_agg(greatest(-3, least(5, coalesce((select sum(l.pts * case when l.i = 1 then 2 else 1 end) from l where l.i = o or l.j = o), 0)))::int order by o)
    from generate_series(1, cardinality(p_ids)) o;
$$;

-- p_n random cards of different people, leaving out p_out. p_min: only cards
-- rated at least this. p_near: favour cards rated around this.
create or replace function _draft_draw(p_n int, p_out text[], p_min numeric default null, p_near numeric default null) returns text[]
language plpgsql volatile security definer set search_path = public as $$
declare used text[] := p_out; got text[] := '{}'; r record;
begin
  for r in
    select c.id, c.people from (
      select d.*, count(*) over (partition by d.grp) as cnt from draft_cards d
       where not d.people && p_out and (p_min is null or d.ovr >= p_min)) c
     order by -ln(1 - random()) / (_draft_weight(c.grp) / c.cnt * case when p_near is null then 1 else exp(-power((c.ovr - p_near) / 3, 2)) + 1e-9 end)
  loop
    continue when r.people && used;
    got := got || r.id; used := used || r.people;
    exit when cardinality(got) >= p_n;
  end loop;
  return got;
end $$;

-- One leg of 501 between two standards of play (three-dart averages), dart by
-- dart. Scores each visit and says who won. Finishing follows Dartbot's own
-- rule for how often each standard hits a double, and the scoring darts were
-- tuned so whole legs come out at the average asked for.
create or replace function _draft_leg(p_a numeric, p_b numeric, p_first int) returns jsonb
language plpgsql volatile set search_path = public as $$
declare
  av float8[] := array[greatest(28, least(80, p_a)), greatest(28, least(80, p_b))];
  q float8[]; d float8[]; rem int[] := array[501, 501]; darts int[] := array[0, 0];
  va int[] := '{}'; vb int[] := '{}';
  who int := p_first; k int; st int; s int; x float8; t int; left_ int; bust boolean; dbl boolean; visits int := 0;
begin
  for k in 1..2 loop
    x := av[k];
    q[k] := case when x < 34 then 0.281 + (x - 30) * 0.0308 when x < 50 then 0.404 + (x - 34) * 0.0111
                 when x < 66 then 0.582 + (x - 50) * 0.0099 else 0.741 + (x - 66) * 0.0093 end;
    d[k] := least(0.35, greatest(0.08, (0.54 * x - 10.7) / 100));
  end loop;
  loop
    st := rem[who]; left_ := st; bust := false;
    for k in 1..3 loop
      dbl := left_ = 50 or (left_ <= 40 and left_ % 2 = 0);
      x := random();
      if dbl then
        if x < d[who] then s := left_;
        elsif random() < 0.45 then s := left_ / 2;
        else s := 0; end if;
      elsif left_ <= 60 then
        t := case when left_ > 40 then 40 when left_ > 32 then 32 when left_ > 16 then 16 when left_ > 8 then 8 when left_ > 4 then 4 else 2 end;
        if x < 0.45 + 0.45 * q[who] then s := left_ - t;
        elsif random() < 0.15 then s := 0;
        else s := 1 + floor(random() * 20)::int; end if;
      else
        if x < 0.02 + 0.42 * q[who] * q[who] then s := 60;
        elsif x < 0.30 + 0.42 * q[who] * q[who] + 0.32 * q[who] then s := 20;
        else
          x := random();
          s := case when x < 0.38 then 5 when x < 0.76 then 1 when x < 0.80 then 15 when x < 0.84 then 3 when x < 0.92 then 12 else 0 end;
        end if;
      end if;
      darts[who] := darts[who] + 1;
      left_ := left_ - s;
      exit when left_ = 0 and dbl;
      if left_ < 2 then bust := true; exit; end if;
    end loop;
    if bust then left_ := st; end if;
    if who = 1 then va := va || (st - left_); else vb := vb || (st - left_); end if;
    rem[who] := left_;
    visits := visits + 1;
    exit when left_ = 0 or visits >= 160;
    who := 3 - who;
  end loop;
  -- Nobody out after 80 visits each: whoever has less left.
  if left_ != 0 then who := case when rem[1] <= rem[2] then 1 else 2 end; end if;
  return jsonb_build_object('first', p_first, 'won', who = 1, 'a', to_jsonb(va), 'b', to_jsonb(vb), 'darts', to_jsonb(darts));
end $$;

-- The next game for a squad: a computer squad to suit how far they've got,
-- and five legs against it. Returns the game.
create or replace function _draft_game(p_squad text[], p_no int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare opp text[]; ours numeric[]; theirs numeric[]; boost int[]; people text[]; legs jsonb := '[]'; k int; l jsonb; w int := 0;
begin
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (p_squad);
  opp := _draft_draw(5, people, null, (array[72, 78, 83, 87])[p_no]);
  boost := _draft_boost(p_squad);
  select array_agg(c.ovr order by o) into ours from unnest(p_squad) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  select array_agg(c.ovr order by o) into theirs from unnest(opp) with ordinality x(id, o) join draft_cards c on c.id = x.id;
  for k in 1..5 loop
    l := _draft_leg((ours[k] + boost[k] - 22) / 1.1, (theirs[k] - 22) / 1.1, 1 + (k + p_no) % 2);
    if (l->>'won')::boolean then w := w + 1; end if;
    legs := legs || jsonb_build_array(l);
  end loop;
  return jsonb_build_object('no', p_no, 'opp', to_jsonb(opp), 'legs', legs, 'for', w, 'against', 5 - w, 'won', w >= 3);
end $$;

create or replace function _draft_rewards() returns jsonb
language sql immutable as $$
  select '[{"packs": {"standard": 1}, "tokens": 0}, {"packs": {"standard": 1}, "tokens": 75}, {"packs": {"premium": 1}, "tokens": 100},
           {"packs": {"premium": 2}, "tokens": 100}, {"packs": {"jumbo": 1}, "tokens": 500}]'::jsonb;
$$;

create or replace function _draft_card(p_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info, 'print_run', c.print_run)
    from card_catalogue c where c.id = p_id;
$$;

-- Everything the page shows. No ratings in it.
create or replace function draft_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d drafts; res jsonb;
begin
  perform _draft_check();
  res := jsonb_build_object('live', _draft_live(), 'super', is_super(), 'entry', 250, 'rewards', _draft_rewards(),
    'tokens', (select tokens from accounts where user_id = auth.uid()),
    'past', (select coalesce(jsonb_agg(jsonb_build_object('wins', x.wins, 'at', x.finished_at, 'test', x.test) order by x.id desc), '[]')
               from (select * from drafts where user_id = auth.uid() and status = 'done' order by id desc limit 8) x));
  select * into d from drafts where user_id = auth.uid() order by id desc limit 1;
  if d.id is null then return res; end if;
  return res || jsonb_build_object('draft', jsonb_build_object(
    'id', d.id, 'test', d.test, 'status', d.status, 'wins', d.wins, 'reward', d.reward,
    'squad', (select coalesce(jsonb_agg(_draft_card(x.id) order by x.o), '[]') from unnest(d.squad) with ordinality x(id, o)),
    'chem', to_jsonb(_draft_boost(d.squad)),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('i', l.i - 1, 'j', l.j - 1, 'label', l.label, 'pts', l.pts)), '[]') from _draft_chem(d.squad) l),
    'offer', (select coalesce(jsonb_agg(_draft_card(x.id) || jsonb_build_object('links',
                (select coalesce(jsonb_agg(jsonb_build_object('with', l.i - 1, 'label', l.label, 'pts', l.pts * case when l.i = 1 then 2 else 1 end) order by l.i), '[]')
                   from _draft_chem(d.squad || x.id) l where l.j = cardinality(d.squad) + 1)) order by x.o), '[]')
                from unnest(d.offer) with ordinality x(id, o)),
    'games', (select coalesce(jsonb_agg(g.v || jsonb_build_object('opp', (select jsonb_agg(_draft_card(y.id) order by y.o) from jsonb_array_elements_text(g.v->'opp') with ordinality y(id, o))) order by g.o), '[]')
                from jsonb_array_elements(d.games) with ordinality g(v, o))));
end $$;

create or replace function draft_start() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare live boolean := _draft_live();
begin
  perform _draft_check();
  perform pg_advisory_xact_lock(hashtext('draft:' || auth.uid()));
  if exists (select 1 from drafts where user_id = auth.uid() and status != 'done') then raise exception 'You already have a draft on the go'; end if;
  if live then
    update accounts set tokens = tokens - 250 where user_id = auth.uid() and tokens >= 250;
    if not found then raise exception 'You need 250 tokens to enter a draft'; end if;
  end if;
  insert into drafts (user_id, test, offer) values (auth.uid(), not live, _draft_draw(5, '{}', 78));
  return draft_state();
end $$;

create or replace function draft_pick(p_card text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d drafts; sq text[]; people text[];
begin
  perform _draft_check();
  select * into d from drafts where user_id = auth.uid() and status = 'picking' for update;
  if d.id is null then raise exception 'There''s nothing to pick right now'; end if;
  if p_card is null or not p_card = any (d.offer) then raise exception 'That card isn''t one of your choices'; end if;
  sq := d.squad || p_card;
  select array_agg(x) into people from draft_cards c, unnest(c.people) x where c.id = any (sq);
  update drafts set squad = sq, offer = case when cardinality(sq) < 5 then _draft_draw(5, people) else '{}' end,
                    status = case when cardinality(sq) < 5 then 'picking' else 'playing' end
   where id = d.id;
  return draft_state();
end $$;

-- Plays the next game. A run ends at the first loss or the fourth win, and
-- the prize is given then (a test run only says what it would have been).
create or replace function draft_play() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d drafts; g jsonb; w int; over_ boolean; r jsonb; k text; v int;
begin
  perform _draft_check();
  select * into d from drafts where user_id = auth.uid() and status = 'playing' for update;
  if d.id is null then raise exception 'There''s no game to play right now'; end if;
  g := _draft_game(d.squad, d.wins + 1);
  w := d.wins + case when (g->>'won')::boolean then 1 else 0 end;
  over_ := w >= 4 or not (g->>'won')::boolean;
  if over_ then
    r := _draft_rewards()->w;
    if not d.test then
      update accounts set tokens = tokens + (r->>'tokens')::int where user_id = d.user_id;
      for k, v in select key, value::int from jsonb_each_text(r->'packs') loop
        insert into card_pack_vouchers (user_id, pack, qty) values (d.user_id, k, v)
        on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + excluded.qty;
      end loop;
    end if;
  end if;
  update drafts set games = games || jsonb_build_array(g), wins = w, status = case when over_ then 'done' else 'playing' end,
                    reward = r, finished_at = case when over_ then now() end
   where id = d.id;
  return draft_state();
end $$;

-- Test runs can be thrown away at any point.
create or replace function draft_scrap() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  delete from drafts where user_id = auth.uid() and test and status != 'done';
  return draft_state();
end $$;

create or replace function draft_refresh() returns int
language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return _draft_refresh();
end $$;

revoke all on function _draft_live(), _draft_check(), _draft_bonus(text), _draft_weight(text), _draft_refresh(), _draft_chem(text[]), _draft_boost(text[]),
  _draft_draw(int, text[], numeric, numeric), _draft_leg(numeric, numeric, int), _draft_game(text[], int), _draft_rewards(), _draft_card(text) from public, anon, authenticated;
revoke all on function draft_state(), draft_start(), draft_pick(text), draft_play(), draft_scrap(), draft_refresh() from public, anon;
grant execute on function draft_state(), draft_start(), draft_pick(text), draft_play(), draft_scrap(), draft_refresh() to authenticated;

-- People on cards with no record on the site: rated by hand as a strong
-- A Team player until Mikey says otherwise.
insert into draft_players (slug, name, ovr, parts, manual)
select distinct on (s.slug) s.slug, s.name, 80, '{"by_hand": true}'::jsonb, 80
  from (select player_slug as slug, name from card_catalogue where kind in ('legend', 'captain', 'special', 'one-of-one', 'tribute', 'stage-winner', 'moments')
        union all select info->'b'->>'slug', info->'b'->>'name' from card_catalogue where kind = 'rivalry') s
 where not exists (select 1 from players p where p.slug = s.slug) and s.slug not like '%-v-%' and s.slug != 'sheffield-a'
on conflict do nothing;

select _draft_refresh();
