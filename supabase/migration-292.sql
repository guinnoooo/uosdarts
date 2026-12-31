-- When you got each card, for sorting a collection newest first. A pulled
-- card uses pulled_at; one that changed hands (a trade, a sale, a Player
-- Pick) uses got_at, kept by a trigger.

alter table card_pulls add column if not exists got_at timestamptz;

create or replace function _card_pull_moved() returns trigger
language plpgsql set search_path to 'public' as $$
begin new.got_at := now(); return new; end $$;
drop trigger if exists card_pull_moved on card_pulls;
create trigger card_pull_moved before update of user_id on card_pulls
  for each row when (new.user_id is distinct from old.user_id) execute function _card_pull_moved();

-- Cards that have already changed hands, from the trades and market sales.
update card_pulls p set got_at = x.at
  from (select id, max(at) as at from (
          select unnest(give || want) as id, closed_at as at from card_trades where status = 'accepted'
          union all select pull_id, closed_at from card_listings where status = 'sold') y group by id) x
 where p.id = x.id and p.got_at is null;

-- Card id to when you last got a copy of it. A super admin can ask for anyone's.
create or replace function card_got_dates(p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not card_player() then raise exception 'Log in to collect cards'; end if;
  if p_user is not null and p_user != auth.uid() and not is_super() then raise exception 'Super admins only'; end if;
  return (select coalesce(jsonb_object_agg(x.card_id, x.at), '{}') from (
    select card_id, floor(extract(epoch from max(coalesce(got_at, pulled_at))) * 1000) as at
      from card_pulls where user_id = coalesce(p_user, auth.uid()) group by card_id) x);
end $$;
revoke all on function card_got_dates(uuid) from public, anon;
grant execute on function card_got_dates(uuid) to authenticated;
revoke all on function _card_pull_moved() from public, anon, authenticated;
