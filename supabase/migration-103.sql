-- Superboosts linked to a tournament close when its first match starts,
-- the same moment the tournament winner market closes. A closing time set
-- on the boost still applies if it comes first.

create or replace function public.tournament_started(p_tournament uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from matches m
                  where m.tournament_id = p_tournament
                    and (m.status = 'live' or (m.status = 'complete' and m.player1_id is not null and m.player2_id is not null)));
$$;

create or replace function public.boost_bet_block(p_boost bigint)
returns text language sql stable security definer set search_path = public as $$
  select case
    when b.id is null then 'That superboost isn''t there any more'
    when b.status = 'draft' then 'That superboost isn''t open yet'
    when b.status != 'open' or b.closes_at <= now() then 'Betting on that superboost has closed'
    when b.tournament_id is not null and tournament_started(b.tournament_id)
      then 'Betting on that superboost closed when the tournament started'
  end
  from (select 1) x left join superboosts b on b.id = p_boost;
$$;

create or replace function public.open_boosts()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'tournament_id', b.tournament_id, 'tournament', coalesce(t.name, 'Superboosts'), 'starts_at', t.starts_at,
           'title', b.title, 'detail', b.detail, 'was', b.was_price, 'price', b.price, 'max_stake', b.max_stake, 'closes_at', b.closes_at)
         order by t.starts_at nulls last, b.sort, b.id), '[]'::jsonb)
    from superboosts b left join tournaments t on t.id = b.tournament_id and t.deleted_at is null
   where b.status = 'open' and (b.closes_at is null or b.closes_at > now())
     and (b.tournament_id is null or not tournament_started(b.tournament_id));
$$;
