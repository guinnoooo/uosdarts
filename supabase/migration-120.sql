-- DartBot: friendlies against a computer opponent that throws like a real
-- UoS player. A DartBot game is an ordinary friendly (same password, same
-- limits, never counts for anything) whose second side is the bot, or two
-- bots in pairs. bot_ids holds which players the bots copy, in order.
-- The bot's darts are worked out on the scorer's phone and sent with
-- record_visit like any other visit.

alter table tournaments add column if not exists bot_ids uuid[];

-- Figures each bot plays to: everyone with a record on the site or a
-- provisional average. These are already public on profiles.
create or replace function public.dartbot_players()
returns table(id uuid, name text, slug text, provisional_avg numeric, career jsonb)
language sql stable security definer set search_path to 'public' as $function$
  select p.id, p.name, p.slug, p.provisional_avg, mc.career
    from players p
    left join model_cache mc on mc.player_id = p.id
   where p.provisional_avg is not null or (mc.career->>'darts')::int > 0
   order by p.name;
$function$;
grant execute on function public.dartbot_players() to anon, authenticated;

-- Starts a DartBot friendly. p_p1 is you (or "you & partner"), p_bots the
-- player each bot copies: one for singles, two for pairs.
create or replace function public.create_dartbot(p_password text, p_p1 text, p_bots uuid[],
  p_legs integer default 3, p_start integer default 501, p_sets integer default null)
returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare
  names text;
  m uuid;
begin
  if p_bots is null or cardinality(p_bots) not in (1, 2) then raise exception 'Pick an opponent'; end if;
  if cardinality(p_bots) = 2 and p_bots[1] = p_bots[2] then raise exception 'Pick two different opponents'; end if;
  select string_agg(p.name || ' Bot', ' & ' order by array_position(p_bots, p.id)) into names
    from players p where p.id = any(p_bots);
  if names is null or cardinality(string_to_array(names, ' & ')) != cardinality(p_bots) then
    raise exception 'That opponent isn''t available';
  end if;
  m := create_friendly(p_password, p_p1, names, p_legs, p_start, p_sets, false, null);
  update tournaments t set bot_ids = p_bots, name = 'DartBot: ' || x.p1_name || ' v ' || x.p2_name
    from matches x where x.id = m and t.id = x.tournament_id;
  return m;
end $function$;
grant execute on function public.create_dartbot(text, text, uuid[], integer, integer, integer) to authenticated;
