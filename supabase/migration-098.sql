-- Tournament winner markets can be switched off per event by a super admin,
-- at any point. Off hides the odds on the tournament page and stops new
-- outright bets; bets already placed stay and settle as normal.
-- On by default (PCs and the rest); off for the Ham Cup, which has its own
-- futures market.

alter table public.tournaments add column if not exists outright_odds boolean not null default true;
update public.tournaments set outright_odds = false where id = '2a9b8f8a-1d6f-4fa9-877a-91185a55e8e7';

create or replace function public.outright_bet_block(p_tournament uuid)
 returns text
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case
    when t.id is null then 'Tournament not found'
    when t.deleted_at is not null or t.is_friendly or t.kind is not null then 'This tournament can''t be bet on'
    when not t.outright_odds then 'There''s no tournament winner market for this event'
    when t.status = 'complete' then 'This tournament has finished'
    when not exists (select 1 from matches m where m.tournament_id = t.id) then 'Betting opens once the draw is made'
    when exists (select 1 from matches m where m.tournament_id = t.id
                  and (m.status = 'live' or (m.status = 'complete' and m.player1_id is not null and m.player2_id is not null)))
      then 'Betting closed when the tournament started'
  end
  from (select 1) x left join tournaments t on t.id = p_tournament;
$function$;

create or replace function public.super_set_outright(p_tournament uuid, p_on boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  update tournaments set outright_odds = p_on where id = p_tournament;
  if not found then raise exception 'Tournament not found'; end if;
end $function$;

revoke all on function public.super_set_outright(uuid, boolean) from public, anon;
grant execute on function public.super_set_outright(uuid, boolean) to authenticated;
