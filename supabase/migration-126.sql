-- DartBot personalities. A bot can have a taunt it posts in the match chat
-- after each of its visits, a pace (how much slower than normal it throws)
-- and a theme for the match page. Ruben Parker's bot is The Villain: slow,
-- dark red, and keen to tell you who he is.
alter table players
  add column if not exists bot_taunt text check (bot_taunt is null or length(bot_taunt) between 1 and 280),
  add column if not exists bot_pace numeric check (bot_pace is null or bot_pace between 0.5 and 4),
  add column if not exists bot_theme text check (bot_theme is null or bot_theme in ('villain'));

update players set bot_name = 'The Villain', bot_taunt = 'I''m the Villain', bot_pace = 2.5, bot_theme = 'villain'
 where name = 'Ruben Parker';

-- Bot chat messages: posted from the scorer's phone, but shown as the bot,
-- once per bot visit, and they don't count against the scorer's chat limits.
alter table match_chat
  add column if not exists is_bot boolean not null default false,
  add column if not exists bot_visit bigint unique;

drop function if exists public.dartbot_players();
create function public.dartbot_players()
returns table(id uuid, name text, slug text, bot_name text, provisional_avg numeric, career jsonb, dbl_darts integer,
              bot_taunt text, bot_pace numeric, bot_theme text)
language sql stable security definer set search_path to 'public' as $function$
  with dd as (
    select case v.player when 1 then m.player1_id else m.player2_id end as pid, sum(v.darts_at_double)::int as n
      from visits v
      join matches m on m.id = v.match_id
      join tournaments t on t.id = m.tournament_id
     where t.deleted_at is null and (not t.is_friendly or t.friendly_counted)
     group by 1)
  select p.id, p.name, p.slug, coalesce(p.bot_name, p.name || ' Bot'), p.provisional_avg, mc.career, coalesce(dd.n, 0),
         p.bot_taunt, p.bot_pace, p.bot_theme
    from players p
    left join model_cache mc on mc.player_id = p.id
    left join dd on dd.pid = p.id
   where p.provisional_avg is not null or (mc.career->>'darts')::int > 0
   order by p.name;
$function$;
grant execute on function public.dartbot_players() to anon, authenticated;

-- The bot's taunt after visit p_visit. Only the game's scorer can send it,
-- only for a visit the bot threw, and only once per visit.
create or replace function public.dartbot_taunt(p_match uuid, p_visit bigint, p_bot uuid)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  t tournaments;
  m matches;
  p players;
begin
  select * into m from matches where id = p_match;
  if not found or m.scorer_id is distinct from auth.uid() then return; end if;
  select * into t from tournaments where id = m.tournament_id;
  if t.bot_ids is null or not (p_bot = any(t.bot_ids)) then return; end if;
  if not exists (select 1 from visits where id = p_visit and match_id = p_match and player = 2) then return; end if;
  select * into p from players where id = p_bot;
  if p.bot_taunt is null then return; end if;
  insert into match_chat (match_id, user_id, author, body, is_bot, bot_visit)
  values (p_match, auth.uid(), coalesce(p.bot_name, p.name || ' Bot'), p.bot_taunt, true, p_visit)
  on conflict (bot_visit) do nothing;
end $function$;
grant execute on function public.dartbot_taunt(uuid, bigint, uuid) to authenticated;

-- A bot's message: tapping its name says it's a DartBot, not who was scoring.
do $$
declare d text; a text;
begin
  d := pg_get_functiondef('chat_real_name'::regproc);
  a := 'return (select a.display_name from match_chat c join accounts a on a.user_id = c.user_id where c.id = p_message);';
  if position(a in d) = 0 then raise exception 'chat_real_name anchor missing'; end if;
  execute replace(d, a, 'if exists (select 1 from match_chat where id = p_message and is_bot) then return ''DartBot''; end if;
  ' || a);
  d := pg_get_functiondef('post_chat'::regproc);
  a := 'where user_id = auth.uid() and created_at > now() - interval ''2 seconds'')';
  if position(a in d) = 0 then raise exception 'post_chat anchor 1 missing'; end if;
  d := replace(d, a, 'where user_id = auth.uid() and not is_bot and created_at > now() - interval ''2 seconds'')');
  a := 'where user_id = auth.uid() and created_at > now() - interval ''1 minute'') >= 15';
  if position(a in d) = 0 then raise exception 'post_chat anchor 2 missing'; end if;
  execute replace(d, a, 'where user_id = auth.uid() and not is_bot and created_at > now() - interval ''1 minute'') >= 15');
end $$;
