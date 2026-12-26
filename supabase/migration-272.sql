-- Chopmaster and its GuinnessBet market, linked.
--
-- chop_config.futures_market names the market. A Chopmaster person matches a
-- selection by player, or by name when they have no player (Jaimes Adkins).
-- Whenever someone goes out (a round ends, or Sam puts them out), their
-- selection is settled as lost. If Sam puts them back, a selection
-- Chopmaster settled is reopened (chop_settled remembers which).
--
-- When the field shrinks, the prices of the runners left are suggested
-- shorter, for a super admin to approve like any other suggested move: each
-- runner keeps their share of the book, scaled back up to the size it was
-- when the prices were last set (chop_config.book_target). Nothing is
-- suggested until the book is 5% smaller, and each price goes to the nearer
-- rung of the ladder.

alter table chop_config add column if not exists futures_market bigint references futures_markets (id) on delete set null;
alter table chop_config add column if not exists book_target numeric;

create table if not exists chop_settled (selection bigint primary key references futures_selections (id) on delete cascade);
alter table chop_settled enable row level security;

-- The selection a Chopmaster person bets on, if any.
create or replace function _chop_sel(p_person bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select s.id from chop_people p
    join chop_config c on c.futures_market is not null
    join futures_selections s on s.market_id = c.futures_market
     and ((p.player_id is not null and s.player_id = p.player_id)
          or (p.player_id is null and s.player_id is null and lower(s.name) = lower(p.name)))
   where p.id = p_person
   limit 1;
$$;

create or replace function _chop_futures_sync() returns void
language plpgsql security definer set search_path = public as $$
declare c chop_config; r record; s_book numeric; n_in int; fresh text; p numeric; shorter text; longer text;
begin
  select * into c from chop_config;
  if c.futures_market is null then return; end if;

  -- Out: settled as lost. Back in: reopened, if it was Chopmaster that settled it.
  for r in select p.id, p.out_round, s.id as sel, s.result from chop_people p
             join lateral (select _chop_sel(p.id) as id) x on x.id is not null
             join futures_selections s on s.id = x.id loop
    if r.out_round is not null and r.result is null then
      perform settle_future_selection(r.sel, 'lost');
      insert into chop_settled values (r.sel) on conflict do nothing;
    elsif r.out_round is null and r.result = 'lost' and exists (select 1 from chop_settled where selection = r.sel) then
      perform settle_future_selection(r.sel, null);
      delete from chop_settled where selection = r.sel;
    end if;
  end loop;

  -- Suggested prices once the book has shrunk below where it was set.
  if c.book_target is null then return; end if;
  select sum(1 / frac_decimal(price)) into s_book from futures_selections
   where market_id = c.futures_market and result is null and price is not null;
  select count(*) into n_in from chop_people where out_round is null;
  for r in select * from futures_selections where market_id = c.futures_market and result is null and price is not null loop
    fresh := null;
    if s_book is not null and s_book < c.book_target * 0.95 then
      p := least(0.9, (1 / frac_decimal(r.price)) * c.book_target / s_book);
      -- The nearer rung of the price ladder.
      shorter := ladder_price(p); longer := ladder_price_out(p);
      fresh := case when abs(ln(frac_decimal(shorter) * p)) <= abs(ln(frac_decimal(longer) * p)) then shorter else longer end;
      if fresh = r.price or fresh = r.rejected then fresh := null; end if;
    end if;
    if fresh is not null then
      update futures_selections
         set proposed = fresh, proposed_form = fresh, proposed_at = now(),
             proposed_reason = format('Chopmaster: %s left in, so everyone''s chances go up', n_in)
       where id = r.id and proposed is distinct from fresh;
    else
      update futures_selections set proposed = null, proposed_reason = null, proposed_at = null, proposed_form = null
       where id = r.id and proposed is not null and proposed_reason like 'Chopmaster:%';
    end if;
  end loop;
end $$;

-- Setting prices by hand (or approving them) resets the size of the book the
-- suggestions aim for.
create or replace function _chop_book_reset() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update chop_config set book_target = (
    select sum(1 / frac_decimal(price)) from futures_selections
     where market_id = chop_config.futures_market and result is null and price is not null)
   where futures_market = new.market_id;
  return null;
end $$;
drop trigger if exists chop_book_reset on futures_selections;
create trigger chop_book_reset after update of price on futures_selections
  for each row when (old.price is distinct from new.price and new.price is not null) execute function _chop_book_reset();
drop trigger if exists chop_book_add on futures_selections;
create trigger chop_book_add after insert on futures_selections
  for each row when (new.price is not null) execute function _chop_book_reset();

-- Sync after everything that changes who's in.
do $$
declare d text; fn text;
begin
  d := pg_get_functiondef('chop_close_round()'::regprocedure);
  if position('_chop_futures_sync' in d) = 0 then
    if position('  return r.n;' in d) = 0 then raise exception 'chop_close_round has changed'; end if;
    execute replace(d, '  return r.n;', E'  perform _chop_futures_sync();\n  return r.n;');
  end if;
  foreach fn in array array['chop_undo_close()', 'chop_set_out(bigint,boolean)'] loop
    d := pg_get_functiondef(fn::regprocedure);
    if position('_chop_futures_sync' in d) = 0 then
      if position('end $function$' in d) = 0 then raise exception '% has changed', fn; end if;
      execute regexp_replace(d, E'end \\$function\\$\\s*$', E'  perform _chop_futures_sync();\nend $function$\n');
    end if;
  end loop;
end $$;

-- The generic suggester (Suggest button, model script) leaves Chopmaster's
-- suggestions alone instead of clearing them.
do $$
declare d text := pg_get_functiondef('futures_propose(jsonb,bigint)'::regprocedure);
  a text := $a$where id = r.id and proposed is not null;$a$;
begin
  if position(a in d) = 0 then raise exception 'futures_propose has changed'; end if;
  execute replace(d, a, $b$where id = r.id and proposed is not null and coalesce(proposed_reason, '') not like 'Chopmaster:%';$b$);
end $$;

-- The board links the market to the Chopmaster page.
do $$
declare d text := pg_get_functiondef('futures_board()'::regprocedure);
  a text := $a$'title', m.title$a$;
begin
  if position(a in d) = 0 then raise exception 'futures_board has changed'; end if;
  execute replace(d, a, $b$'title', m.title, 'link', case when m.id = (select futures_market from chop_config) then '/chopmaster/' end$b$);
end $$;

-- The Chopmaster page shows each person's price and links to the market.
create or replace function chop_state() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'now', now(),
    'can_manage', _chop_can(),
    'config', (select to_jsonb(c) - 'id' - 'book_target' from chop_config c),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pl.name, p.name), 'slug', pl.slug, 'out', p.out_round,
                                                            'price', s.price, 'result', s.result) order by coalesce(pl.name, p.name)), '[]')
                 from chop_people p left join players pl on pl.id = p.player_id
                 left join futures_selections s on s.id = _chop_sel(p.id)),
    'market_open', (select m.status = 'open' from chop_config c join futures_markets m on m.id = c.futures_market),
    'rounds', (select coalesce(jsonb_agg(to_jsonb(r) order by r.n), '[]') from chop_rounds r),
    'replies', (select coalesce(jsonb_agg(jsonb_build_object('round', x.round, 'person', x.person, 'ord', x.ord, 'at', x.at) order by x.round, x.ord nulls last, x.at), '[]') from chop_replies x),
    'players', case when _chop_can() then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from players where not coalesce(is_team, false)) end
  );
$$;

revoke all on function _chop_sel(bigint), _chop_futures_sync(), _chop_book_reset() from public, anon, authenticated;

-- Link the Chopmaster Winner market, and price everyone still in who wasn't
-- on it (the triggers then set the book size the suggestions aim for).
update chop_config set futures_market = 14 where futures_market is null;

insert into futures_selections (market_id, player_id, name, price, base_price, cash_price)
select 14, p.player_id, coalesce(pl.name, p.name), v.price, v.price, v.price
  from (values ('Adam Butcher', '25/1'), ('Jack McKnight', '25/1'), ('Liam English', '33/1'), ('Alfie Mortimer', '33/1'),
               ('Zack Sefton', '33/1'), ('Will Brice', '40/1'), ('Barney Chaudhry', '40/1'), ('Jude Cockin', '40/1'),
               ('Harvey Richards', '50/1'), ('Joe Hopkins', '50/1'), ('Joseph D''Ambrosio', '50/1'), ('Luke Davies', '50/1'),
               ('Jaimes Adkins', '66/1')) v(name, price)
  join chop_people p on p.name = v.name
  left join players pl on pl.id = p.player_id
 where _chop_sel(p.id) is null;

update chop_config set book_target = (select sum(1 / frac_decimal(price)) from futures_selections where market_id = 14 and result is null and price is not null);
