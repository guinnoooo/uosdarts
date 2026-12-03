-- DartBot games tidy themselves up. The scorer's phone checks in every
-- minute while the game is open (dartbot_ping). An unfinished DartBot game
-- nobody has checked in on for 10 minutes is deleted by a job that runs
-- every minute. Finished games stay, like any other result.
-- Ordinary friendlies are unchanged.
--
-- DartBot games also stay out of "Friendlies to check": a bot's darts must
-- never count towards anyone's figures.

alter table tournaments add column if not exists bot_seen_at timestamptz;

create or replace function public.dartbot_ping(p_match uuid)
returns void
language sql security definer set search_path to 'public' as $function$
  update tournaments t set bot_seen_at = now()
    from matches m
   where m.id = p_match and t.id = m.tournament_id and t.bot_ids is not null
     and m.scorer_id = auth.uid();
$function$;
grant execute on function public.dartbot_ping(uuid) to authenticated;

create or replace function public.dartbot_cleanup()
returns integer
language sql security definer set search_path to 'public' as $function$
  with gone as (
    delete from tournaments t
     where t.bot_ids is not null and t.is_friendly
       and coalesce(t.bot_seen_at, t.created_at) < now() - interval '10 minutes'
       and exists (select 1 from matches m where m.tournament_id = t.id and m.status != 'complete')
    returning 1)
  select count(*)::int from gone;
$function$;
revoke execute on function public.dartbot_cleanup() from public, anon, authenticated;

select cron.schedule('dartbot-cleanup', '* * * * *', 'select public.dartbot_cleanup()');

-- create_dartbot marks the game as just seen.
do $$
declare d text := pg_get_functiondef('create_dartbot'::regproc);
begin
  d := replace(d, 'set bot_ids = p_bots,', 'set bot_ids = p_bots, bot_seen_at = now(),');
  execute d;
end $$;

-- Friendlies to check: no DartBot games, and they can't be counted.
do $$
declare d text;
begin
  d := replace(pg_get_functiondef('super_list_friendlies'::regproc),
    'where t.is_friendly and t.deleted_at is null and m.status = ''complete''',
    'where t.is_friendly and t.bot_ids is null and t.deleted_at is null and m.status = ''complete''');
  execute d;
  d := replace(pg_get_functiondef('super_count_friendly'::regproc),
    'if not found or not t.is_friendly then raise exception ''Friendly not found''; end if;',
    'if not found or not t.is_friendly then raise exception ''Friendly not found''; end if;
  if t.bot_ids is not null then raise exception ''DartBot games can''''t be counted''; end if;');
  execute d;
end $$;
