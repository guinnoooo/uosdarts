-- Trades can ask for tokens as well as offer them. ask_tokens is paid by the
-- person accepting, checked when they accept like everything else.
alter table card_trades add column if not exists ask_tokens integer not null default 0 check (ask_tokens >= 0 and ask_tokens <= 10000000);

drop function if exists public.card_trade_offer(uuid, bigint[], bigint[], integer);
create or replace function public.card_trade_offer(p_to uuid, p_give bigint[], p_want bigint[], p_tokens integer default 0, p_ask integer default 0)
 returns bigint language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); g bigint[]; w bigint[]; t int := coalesce(p_tokens, 0); a int := coalesce(p_ask, 0); snap jsonb; tid bigint;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  if p_to is null or p_to = uid then raise exception 'Pick someone else to trade with'; end if;
  if not exists (select 1 from accounts where user_id = p_to and not banned) then raise exception 'That account can''t trade'; end if;
  select coalesce(array_agg(distinct x), '{}') into g from unnest(coalesce(p_give, '{}')) x;
  select coalesce(array_agg(distinct x), '{}') into w from unnest(coalesce(p_want, '{}')) x;
  if cardinality(g) + cardinality(w) = 0 then raise exception 'Add at least one card to the trade'; end if;
  if cardinality(g) + cardinality(w) > 40 then raise exception 'A trade can have up to 40 cards'; end if;
  if t < 0 or t > 10000000 or a < 0 or a > 10000000 then raise exception 'Tokens have to be between 0 and 10,000,000'; end if;
  if t > 0 and a > 0 then raise exception 'Offer tokens or ask for them, not both'; end if;
  if t > (select tokens from accounts where user_id = uid) then raise exception 'You only have % tokens', (select tokens from accounts where user_id = uid); end if;
  if (select count(*) from _card_tradeable(uid) where id = any (g)) != cardinality(g) then
    raise exception 'Some of the cards you''re offering aren''t yours to trade (free copies and cards on the market can''t be traded)';
  end if;
  if (select count(*) from _card_tradeable(p_to) where id = any (w)) != cardinality(w) then
    raise exception 'Some of the cards you asked for can''t be traded any more';
  end if;
  if (select count(*) from card_trades where from_user = uid and status = 'open') >= 20 then
    raise exception 'You can have up to 20 open offers. Cancel one first';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('side', case when p.id = any (g) then 'give' else 'want' end, 'pull', p.id,
           'id', c.id, 'kind', c.kind, 'player_slug', c.player_slug, 'name', c.name, 'info', c.info,
           'print_run', c.print_run, 'serial', p.serial, 'prestige', p.prestige)), '[]')
    into snap
    from card_pulls p join card_catalogue c on c.id = p.card_id
   where p.id = any (g || w);
  insert into card_trades (from_user, to_user, give, want, tokens, ask_tokens, cards) values (uid, p_to, g, w, t, a, snap)
  returning id into tid;
  return tid;
end $$;

create or replace function public.card_trade_respond(p_trade bigint, p_accept boolean)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); tr card_trades; why text;
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  select * into tr from card_trades where id = p_trade for update;
  if tr.id is null or tr.to_user != uid then raise exception 'That offer isn''t yours to answer'; end if;
  if tr.status != 'open' then raise exception 'That offer has already been closed'; end if;
  if not p_accept then
    update card_trades set status = 'declined', closed_at = now() where id = tr.id;
    return jsonb_build_object('ok', true, 'status', 'declined');
  end if;

  perform card_market_settle();
  perform 1 from accounts where user_id in (tr.from_user, tr.to_user) order by user_id for update;
  perform 1 from card_pulls where id = any (tr.give || tr.want) order by id for update;
  if tr.ask_tokens > (select tokens from accounts where user_id = tr.to_user) then
    -- Your own balance: say so, and leave the offer open for when you can.
    raise exception 'You need % tokens to accept this', tr.ask_tokens;
  end if;
  if exists (select 1 from accounts where user_id = tr.from_user and banned) then
    why := 'Their account can''t trade any more';
  elsif (select count(*) from _card_tradeable(tr.from_user) where id = any (tr.give)) != cardinality(tr.give) then
    why := 'Some of the cards they offered aren''t theirs to trade any more';
  elsif (select count(*) from _card_tradeable(tr.to_user) where id = any (tr.want)) != cardinality(tr.want) then
    why := 'Some of the cards they asked for aren''t yours to trade any more';
  elsif tr.tokens > (select tokens from accounts where user_id = tr.from_user) then
    why := 'They don''t have the tokens they offered any more';
  end if;
  if why is not null then
    update card_trades set status = 'void', closed_at = now() where id = tr.id;
    return jsonb_build_object('ok', false, 'status', 'void', 'message', why || ', so the offer has been cancelled');
  end if;

  update card_pulls set user_id = tr.to_user where id = any (tr.give);
  update card_pulls set user_id = tr.from_user where id = any (tr.want);
  if tr.tokens > 0 then
    update accounts set tokens = tokens - tr.tokens where user_id = tr.from_user;
    update accounts set tokens = tokens + tr.tokens where user_id = tr.to_user;
  end if;
  if tr.ask_tokens > 0 then
    update accounts set tokens = tokens - tr.ask_tokens where user_id = tr.to_user;
    update accounts set tokens = tokens + tr.ask_tokens where user_id = tr.from_user;
  end if;
  update card_trades set status = 'accepted', closed_at = now() where id = tr.id;
  perform _card_trades_void(tr.give || tr.want);
  return jsonb_build_object('ok', true, 'status', 'accepted');
end $$;

create or replace function public.card_trades()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid();
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  return jsonb_build_object('trades', coalesce((select jsonb_agg(x order by x.open desc, x.at desc) from (
    select t.id, t.status, t.status = 'open' as open, t.tokens, t.ask_tokens, t.cards, t.created_at, t.closed_at,
           coalesce(t.closed_at, t.created_at) as at, t.from_user = uid as mine,
           (select display_name from accounts where user_id = t.from_user) as from_name,
           (select display_name from accounts where user_id = t.to_user) as to_name,
           t.status = 'open'
             and (select count(*) from _card_tradeable(t.from_user) where id = any (t.give)) = cardinality(t.give)
             and (select count(*) from _card_tradeable(t.to_user) where id = any (t.want)) = cardinality(t.want)
             and t.tokens <= (select tokens from accounts where user_id = t.from_user) as valid,
           t.ask_tokens <= (select tokens from accounts where user_id = t.to_user) as affordable
      from card_trades t
     where (t.from_user = uid or t.to_user = uid)
       and (t.status = 'open' or t.id in (select id from card_trades where (from_user = uid or to_user = uid) and status != 'open'
                                            order by closed_at desc nulls last limit 20))) x), '[]'::jsonb));
end $$;

revoke all on function public.card_trade_offer(uuid, bigint[], bigint[], integer, integer) from public, anon;
grant execute on function public.card_trade_offer(uuid, bigint[], bigint[], integer, integer) to authenticated;
