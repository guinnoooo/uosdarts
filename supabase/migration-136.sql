-- #WhatOddsMikey: hand-priced bets that work exactly like superboosts (same
-- table, same betting, settling and closing) but show on the Odds page as
-- ordinary bets: no gold and no old price, just the price.
--
-- superboosts.kind tells them apart: 'boost' (the default, every existing
-- row) or 'request'. super_wom_save saves one through super_boost_save, so
-- every check stays in one place, then marks it as a request.

alter table public.superboosts add column if not exists kind text not null default 'boost';
alter table public.superboosts drop constraint if exists superboosts_kind_check;
alter table public.superboosts add constraint superboosts_kind_check check (kind in ('boost', 'request'));

create or replace function public.super_wom_save(p_id bigint, p_tournament uuid, p_title text, p_detail text,
                                                 p_price text, p_max integer, p_status text)
returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare bid bigint;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_id is not null and not exists (select 1 from superboosts where id = p_id and kind = 'request') then
    raise exception 'That isn''t a #WhatOddsMikey bet';
  end if;
  bid := super_boost_save(p_id, p_tournament, p_title, p_detail, null, p_price, p_max, p_status);
  update superboosts set kind = 'request' where id = bid;
  return bid;
end $function$;
revoke all on function public.super_wom_save(bigint, uuid, text, text, text, integer, text) from public, anon;
grant execute on function public.super_wom_save(bigint, uuid, text, text, text, integer, text) to authenticated;

create or replace function public.super_boosts()
returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
           'id', b.id, 'kind', b.kind, 'tournament_id', b.tournament_id, 'tournament', t.name, 'title', b.title, 'detail', b.detail,
           'was_price', b.was_price, 'price', b.price, 'max_stake', b.max_stake, 'status', b.status, 'result', b.result,
           'closes_at', b.closes_at, 'bets', coalesce(x.n, 0), 'staked', coalesce(x.staked, 0), 'liability', coalesce(x.liability, 0))
         order by (b.status = 'settled'), t.starts_at nulls last, b.sort, b.id)
    from superboosts b
    left join tournaments t on t.id = b.tournament_id
    left join lateral (select count(*) as n, sum(stake) as staked, sum(floor(stake * decimal_odds)) filter (where status = 'open') as liability
                         from bets where boost_id = b.id and status != 'cancelled') x on true), '[]'::jsonb);
end $function$;

create or replace function public.open_boosts()
returns jsonb
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'kind', b.kind, 'tournament_id', b.tournament_id, 'tournament', coalesce(t.name, 'Superboosts'), 'starts_at', t.starts_at,
           'title', b.title, 'detail', b.detail, 'was', b.was_price, 'price', b.price, 'max_stake', b.max_stake, 'closes_at', b.closes_at)
         order by t.starts_at nulls last, b.kind, b.sort, b.id), '[]'::jsonb)
    from superboosts b left join tournaments t on t.id = b.tournament_id and t.deleted_at is null
   where b.status = 'open' and (b.closes_at is null or b.closes_at > now())
     and (b.tournament_id is null or not tournament_started(b.tournament_id));
$function$;

-- The bet's market reads "#WhatOddsMikey" instead of "Superboost".
create or replace function public.place_boost_bet(p_boost bigint, p_price text, p_stake integer)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  uid uuid := auth.uid();
  a accounts;
  b superboosts;
  why text;
  bid bigint;
  already integer;
begin
  if uid is null then raise exception 'Log in to bet'; end if;
  perform apply_topups(uid);
  select * into a from accounts where user_id = uid for update;
  if not found then raise exception 'Confirm your email to start betting'; end if;
  if a.banned then raise exception 'Your account can''t place bets'; end if;
  if not a.can_bet then raise exception 'Admin logins can''t bet. Sign up with your email to bet.'; end if;
  if p_stake is null or p_stake < 10 then raise exception 'The smallest bet is 10 tokens'; end if;
  if p_stake > a.tokens then raise exception 'You only have % tokens', a.tokens; end if;

  select * into b from superboosts where id = p_boost for share;
  why := boost_bet_block(p_boost);
  if why is not null then raise exception '%', why; end if;
  if p_price is distinct from b.price then
    return jsonb_build_object('changed', true, 'price', b.price);
  end if;
  if b.max_stake is not null then
    select coalesce(sum(stake), 0) into already from bets
     where boost_id = p_boost and user_id = uid and status != 'cancelled';
    if already + p_stake > b.max_stake then
      raise exception 'The most you can stake on this % is % tokens%',
        case when b.kind = 'request' then 'bet' else 'superboost' end, b.max_stake,
        case when already > 0 then format(' (you have %s on already)', already) else '' end;
    end if;
  end if;

  update accounts set tokens = tokens - p_stake where user_id = uid;
  insert into bets (user_id, kind, boost_id, selection, market, price, decimal_odds, stake)
  values (uid, 'boost', b.id, b.title,
          case when b.kind = 'request' then '#WhatOddsMikey'
               else 'Superboost' || coalesce(' (was ' || b.was_price || ')', '') end,
          b.price, frac_decimal(b.price), p_stake)
  returning id into bid;
  return jsonb_build_object('id', bid, 'tokens', a.tokens - p_stake);
end $function$;
