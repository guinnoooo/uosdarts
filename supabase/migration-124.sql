-- DartBot names. A player can have a name for their bot; without one it's
-- "<name> Bot". dartbot_players returns it, and create_dartbot uses it for
-- the bot's side of the match.
alter table players add column if not exists bot_name text check (bot_name is null or (length(btrim(bot_name)) between 1 and 40 and bot_name not like '%&%'));

update players set bot_name = x.b from (values
  ('Oli Graham', 'Hat Bot'), ('Matt Watts', '1 Club'), ('Mikey Guinness', 'Guinness Bot'),
  ('Luke Egan', 'Egan Bot'), ('Dan Wells', 'Preorder Bot'), ('Max Halder', 'The General'),
  ('Aidan Wood', 'The 1 Seed'), ('Jack Warby', 'Warby Bot'), ('Sam Tookey', 'Tookey AI')
) as x(n, b) where players.name = x.n;

drop function if exists public.dartbot_players();
create function public.dartbot_players()
returns table(id uuid, name text, slug text, bot_name text, provisional_avg numeric, career jsonb)
language sql stable security definer set search_path to 'public' as $function$
  select p.id, p.name, p.slug, coalesce(p.bot_name, p.name || ' Bot'), p.provisional_avg, mc.career
    from players p
    left join model_cache mc on mc.player_id = p.id
   where p.provisional_avg is not null or (mc.career->>'darts')::int > 0
   order by p.name;
$function$;
grant execute on function public.dartbot_players() to anon, authenticated;

do $$
declare d text; a text;
begin
  d := pg_get_functiondef('create_dartbot'::regproc);
  a := 'select string_agg(p.name || '' Bot'', '' & '' order by array_position(p_bots, p.id)) into names';
  if position(a in d) = 0 then raise exception 'create_dartbot anchor missing'; end if;
  execute replace(d, a, 'select string_agg(coalesce(p.bot_name, p.name || '' Bot''), '' & '' order by array_position(p_bots, p.id)) into names');
end $$;
