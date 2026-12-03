-- Saving the bot's visit in a DartBot game. It goes through record_visit as
-- before, but only if it really is the bot's turn and nothing has been
-- saved since the scorer's phone worked the visit out (p_after: the id of
-- the last visit it saw, 0 for none). Without this, a scorer with the game
-- open twice (two tabs, or phone and laptop) would have both throw for the
-- bot, and the second visit would be saved as the player's own.
create or replace function public.record_bot_visit(p_match uuid, p_after bigint, p_score integer,
  p_darts integer default 3, p_doubles integer default 0)
returns boolean
language plpgsql security definer set search_path to 'public' as $function$
declare
  m matches;
  l legs;
  n int;
  last_id bigint;
begin
  select * into m from matches where id = p_match for update;
  if not found then raise exception 'Match not found'; end if;
  if not exists (select 1 from tournaments where id = m.tournament_id and bot_ids is not null) then
    raise exception 'Not a DartBot game';
  end if;
  if m.status != 'live' then return false; end if;
  select coalesce(max(id), 0) into last_id from visits where match_id = p_match;
  if last_id != coalesce(p_after, 0) then return false; end if;
  select * into l from legs where match_id = p_match order by leg_no desc limit 1;
  select count(*) into n from visits where leg_id = l.id;
  if (case when n % 2 = 0 then l.starter else 3 - l.starter end) != 2 then return false; end if;
  perform record_visit(p_match, p_score, p_darts, p_doubles);
  return true;
end $function$;
grant execute on function public.record_bot_visit(uuid, bigint, integer, integer, integer) to authenticated;

-- The friendly limit (10 an hour per scorer) no longer counts DartBot games,
-- which are short and get replayed a lot. DartBot has its own: 30 an hour.
do $$
declare d text; a text;
begin
  d := pg_get_functiondef('create_friendly'::regproc);
  a := 'where tt.is_friendly and x.scorer_id = auth.uid() and tt.created_at > now() - interval ''1 hour'') >= 10 then';
  if position(a in d) = 0 then raise exception 'create_friendly anchor missing'; end if;
  execute replace(d, a, 'where tt.is_friendly and tt.bot_ids is null and x.scorer_id = auth.uid() and tt.created_at > now() - interval ''1 hour'') >= 10 then');
  d := pg_get_functiondef('create_dartbot'::regproc);
  a := '  m := create_friendly(';
  if position(a in d) = 0 then raise exception 'create_dartbot anchor missing'; end if;
  execute replace(d, a, '  if (select count(*) from matches x join tournaments tt on tt.id = x.tournament_id
       where tt.bot_ids is not null and x.scorer_id = auth.uid() and tt.created_at > now() - interval ''1 hour'') >= 30 then
    raise exception ''That''''s a lot of DartBot games in an hour. Try again later'';
  end if;
' || a);
end $$;
