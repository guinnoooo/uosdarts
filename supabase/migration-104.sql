-- Superboosts close only when their tournament's first match starts, so each
-- one needs a tournament and there's no closing time to set any more.
-- p_closes_at stays in the signature so an admin page open from before still
-- saves, but it's ignored.

update superboosts set closes_at = null where closes_at is not null and status != 'settled';

create or replace function public.super_boost_save(p_id bigint, p_tournament uuid, p_title text, p_detail text, p_was text, p_price text, p_max integer, p_status text, p_closes_at timestamp with time zone default null)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare bid bigint; now_p text := nullif(btrim(coalesce(p_price, '')), ''); was text := nullif(btrim(coalesce(p_was, '')), '');
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_tournament is null then raise exception 'Pick the tournament it''s for. It closes when that tournament''s first match starts.'; end if;
  if nullif(btrim(p_title), '') is null then raise exception 'Say what the superboost is'; end if;
  if now_p ~* '^evens$' then now_p := 'Evens'; end if;
  if was ~* '^evens$' then was := 'Evens'; end if;
  if frac_decimal(now_p) is null or frac_decimal(now_p) <= 1 then raise exception 'Can''t read % as a price. Use 5/2, 8/11 or Evens.', coalesce(now_p, 'that'); end if;
  if was is not null and (frac_decimal(was) is null or frac_decimal(was) <= 1) then raise exception 'Can''t read % as the old price', was; end if;
  if was is not null and frac_decimal(was) >= frac_decimal(now_p) then raise exception 'The boosted price should be bigger than the old one'; end if;
  if p_status not in ('draft', 'open', 'closed') then raise exception 'Pick draft, open or closed (settle it with a result)'; end if;
  if p_id is null then
    insert into superboosts (tournament_id, title, detail, was_price, price, max_stake, status, closes_at, sort)
    values (p_tournament, btrim(p_title), nullif(btrim(coalesce(p_detail, '')), ''), was, now_p, p_max, p_status, null,
            coalesce((select max(sort) from superboosts where tournament_id is not distinct from p_tournament), 0) + 1)
    returning id into bid;
  else
    update superboosts set tournament_id = p_tournament, title = btrim(p_title), detail = nullif(btrim(coalesce(p_detail, '')), ''),
           was_price = was, price = now_p, max_stake = p_max,
           status = case when status = 'settled' then status else p_status end, closes_at = null
     where id = p_id returning id into bid;
    if bid is null then raise exception 'Superboost not found'; end if;
  end if;
  return bid;
end $function$;
