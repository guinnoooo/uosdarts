-- Christmas Day packs at 100 and 400 tokens, every special packable with a
-- lean towards Season 3 (as at the Season 2 launch), 1/1s kept scarce, and a
-- Christmas Day loyalty bonus given out when Season 3 launches.

-- Prices and the better odds inside the Christmas Day packs.
update card_odds set value = 100, default_value = 100 where key = 'price_xmasday';
update card_odds set value = 400, default_value = 400 where key = 'price_xmasjumbo';
update card_odds set value = 48, default_value = 48 where key = 'xd_base';
update card_odds set value = 10, default_value = 10 where key = 'xd_chase';
update card_odds set value = 55, default_value = 55 where key = 'xdhi_holo';
update card_odds set value = 45, default_value = 45 where key = 'xdhi_chase';

-- Season 3 weights, applied at launch. Together they come to about the same
-- as all the older special kinds put together, so roughly half of every
-- special is a Season 3 card. The 1/1 weights are low so they last.
update card_settings set value = jsonb_set(value, '{odds}', '{"chase_refractor": 55, "chase_refractor-colour": 26, "chase_superfractor": 0.3,
  "chase_gem-ruby": 34, "chase_gem-sapphire": 18, "chase_gem-emerald": 5, "chase_gem-diamond": 0.25,
  "chase_drinker": 50, "chase_one-of-one": 0.5, "qs_refractor": 100, "qs_gem": 150, "qs_drinker": 100}'::jsonb)
 where key = 'season3';

-- Specials in the Christmas Day packs come from every special kind (the
-- Season 3 lean comes from the weights): the plain pack's specials come from
-- its better-odds slots, and the Jumbo guarantees two.
do $$
declare f text;
  a1 text := $a$    when 'xmasday' then array['xd', 'xd', 'xd', 'xdhi', 'new']
    when 'xmasjumbo' then array_fill('xd'::text, array[11]) || array['xdhi', 'xdhi', 'new', 'new']$a$;
  b1 text := $a$    when 'xmasday' then array['xd', 'xd', 'xd', 'xd', 'xdhi']
    when 'xmasjumbo' then array_fill('xd'::text, array[11]) || array['xdhi', 'xdhi', 'chase', 'chase']$a$;
  a2 text := $a$(v_kind = 'chase' or (v_kind = 'top' and cc.kind in ('legend', 'one-of-one', 'tribute', 'special')) or (v_kind = 'new' and cc.info->>'season' = '3'))$a$;
  b2 text := $a$(v_kind = 'chase' or (v_kind = 'top' and cc.kind in ('legend', 'one-of-one', 'tribute', 'special')))$a$;
  a3 text := $a$           where (cc.active or (v_kind = 'new' and coalesce(current_setting('uos.test', true), '') = 'on')) and cc.kind in ('legend'$a$;
  b3 text := $a$           where (cc.active or (cc.info->>'season' = '3' and coalesce(current_setting('uos.test', true), '') = 'on')) and cc.kind in ('legend'$a$;
  a4 text := $a$      when 'new' then 'new'
$a$;
  a5 text := $a$    if v_kind in ('chase', 'top', 'new') then$a$;
  b5 text := $a$    if v_kind in ('chase', 'top') then$a$;
begin
  f := pg_get_functiondef('card_open_pack'::regproc);
  if position(a1 in f) = 0 or position(a2 in f) = 0 or position(a3 in f) = 0 or position(a4 in f) = 0 or position(a5 in f) = 0 then
    raise exception 'card_open_pack: a piece was not found';
  end if;
  execute replace(replace(replace(replace(replace(f, a1, b1), a2, b2), a3, b3), a4, ''), a5, b5);
end $$;

-- The Christmas Day loyalty bonus. Everyone gets something; the more someone
-- uses the site, the more they get. Each activity is capped so no single one
-- decides the tier.
create table if not exists card_xmas_bonus (
  user_id uuid primary key references auth.users(id) on delete cascade,
  score int not null,
  tier int not null,
  tier_name text not null,
  tokens int not null,
  packs jsonb not null default '{}'::jsonb,
  given_at timestamptz not null default now(),
  seen_at timestamptz
);
alter table card_xmas_bonus enable row level security;

create or replace function _card_xmas_scores()
returns table (user_id uuid, score int, tier int, tier_name text, tokens int, packs jsonb)
language sql stable security definer set search_path to 'public' as $$
  with a as (select ac.user_id, ac.player_id from accounts ac where not ac.banned),
  m as (select a.user_id,
    (select count(*) from matches x where a.player_id is not null and x.status = 'complete' and a.player_id in (x.player1_id, x.player2_id))
      + (select count(*) from external_results e where a.player_id is not null and e.player_id = a.player_id) as games,
    (select count(*) from matches x where a.user_id in (x.scorer_id, x.scorer2_id, x.referee_id)) as scored,
    (select count(*) from card_pack_log l where l.user_id = a.user_id) as packs,
    (select coalesce(sum(l.price), 0) from card_pack_log l where l.user_id = a.user_id) as pack_spend,
    (select count(*) from bets b where b.user_id = a.user_id) as bets,
    (select coalesce(sum(b.stake), 0) from bets b where b.user_id = a.user_id) as bet_spend,
    (select count(*) from card_daily_log d where d.user_id = a.user_id) as daily,
    (select count(*) from match_chat c where c.user_id = a.user_id and not coalesce(c.is_bot, false)) as chat,
    (select count(*) from card_trades t where a.user_id in (t.from_user, t.to_user))
      + (select count(*) from card_listings t where a.user_id in (t.seller, t.buyer)) as market,
    (select count(distinct f.gw) from fantasy_picks f where f.user_id = a.user_id) as fgw
    from a),
  s as (select m.user_id, (least(games * 3, 150) + least(scored * 4, 100) + least(packs, 150) + least(pack_spend / 200, 100)
      + least(bets, 100) + least(bet_spend / 1000, 100) + least(daily, 90) + least(chat, 40) + least(market * 2, 60) + least(fgw * 10, 30))::int as score
    from m)
  select s.user_id, s.score, t.tier, t.name, t.tokens, t.packs
    from s cross join lateral (select * from (values
      (5, 'Santa''s Favourite', 450, 1000, '{"xmasday": 2, "xmasjumbo": 2}'::jsonb),
      (4, 'Top of the Tree', 300, 750, '{"xmasday": 2, "xmasjumbo": 1}'::jsonb),
      (3, 'Christmas Pudding', 200, 500, '{"xmasday": 2}'::jsonb),
      (2, 'Christmas Cracker', 100, 350, '{"xmasday": 1}'::jsonb),
      (1, 'Stocking Filler', 0, 200, '{}'::jsonb)) v(tier, name, min_score, tokens, packs)
      where s.score >= v.min_score order by v.tier desc limit 1) t
$$;
revoke all on function _card_xmas_scores() from public, anon, authenticated;

-- Gives the bonus out, once only.
create or replace function _card_xmas_bonus_give() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if exists (select 1 from card_settings where key = 'xmas_bonus_given') then
    return jsonb_build_object('accounts', 0, 'tokens', 0);
  end if;
  insert into card_xmas_bonus (user_id, score, tier, tier_name, tokens, packs)
  select user_id, score, tier, tier_name, tokens, packs from _card_xmas_scores();
  get diagnostics n = row_count;
  update accounts a set tokens = a.tokens + b.tokens from card_xmas_bonus b where b.user_id = a.user_id;
  insert into card_pack_vouchers (user_id, pack, qty)
  select b.user_id, p.key, p.value::int from card_xmas_bonus b, jsonb_each_text(b.packs) p
  on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + excluded.qty;
  insert into card_settings (key, value) values ('xmas_bonus_given', to_jsonb(now()));
  return jsonb_build_object('accounts', n, 'tokens', (select coalesce(sum(tokens), 0) from card_xmas_bonus));
end $$;
revoke all on function _card_xmas_bonus_give() from public, anon, authenticated;

-- What the bonus would be, for the Card Lab before launching.
create or replace function card_xmas_bonus_preview() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return (select jsonb_agg(jsonb_build_object('tier', tier, 'name', tier_name, 'accounts', n, 'tokens', tokens, 'packs', packs) order by tier desc)
    from (select tier, tier_name, tokens, packs, count(*) n from _card_xmas_scores() group by 1, 2, 3, 4) x);
end $$;

-- Marks the bonus message as read.
create or replace function card_xmas_bonus_seen() returns void
language sql security definer set search_path to 'public' as $$
  update card_xmas_bonus set seen_at = now() where user_id = auth.uid() and seen_at is null
$$;
revoke execute on function card_xmas_bonus_preview() from anon;
revoke execute on function card_xmas_bonus_seen() from anon;

-- The shop tells each player about their bonus until they've read it.
do $$
declare f text;
  a text := $a$    'christmas', _xmas_live(),$a$;
  b text := $a$    'christmas', _xmas_live(),
    'xmas_bonus', (select jsonb_build_object('tier', x.tier, 'name', x.tier_name, 'tokens', x.tokens, 'packs', x.packs) from card_xmas_bonus x where x.user_id = auth.uid() and x.seen_at is null),$a$;
begin
  f := pg_get_functiondef('card_shop'::regproc);
  if position(a in f) = 0 then raise exception 'card_shop: christmas not found'; end if;
  execute replace(f, a, b);
end $$;

-- The launch also updates weights that already exist (the 1 of 1 weight)
-- and gives out the loyalty bonus.
create or replace function card_launch_season3() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  s jsonb;
  n int;
  b jsonb;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  select value into s from card_settings where key = 'season3' for update;
  if s is null then raise exception 'Season 3 isn''t set up'; end if;
  if coalesce((s->>'live')::boolean, false) then raise exception 'Season 3 is already live'; end if;

  insert into card_odds (key, grp, label, sort, value, default_value)
  select l.key, l.value->>'grp', l.value->>'label', (l.value->>'sort')::int, (s->'odds'->>l.key)::numeric, (s->'odds'->>l.key)::numeric
    from jsonb_each(s->'labels') l
  on conflict (key) do nothing;
  update card_odds o set value = (s->'odds'->>o.key)::numeric, default_value = (s->'odds'->>o.key)::numeric where s->'odds' ? o.key;

  update card_catalogue set active = true where not active and info->>'season' = '3';
  get diagnostics n = row_count;
  if now() < _xmasday_ends() then
    update card_settings set value = coalesce((select jsonb_agg(v) from jsonb_array_elements(value) v where v not in ('"xmasday"', '"xmasjumbo"')), '[]'::jsonb) where key = 'packs_hidden';
  end if;
  b := _card_xmas_bonus_give();
  update card_settings set value = jsonb_set(value, '{live}', 'true'::jsonb) where key = 'season3';
  return jsonb_build_object('cards', n, 'packs_until', _xmasday_ends(), 'bonus', b);
end $$;
revoke execute on function card_launch_season3() from anon;
