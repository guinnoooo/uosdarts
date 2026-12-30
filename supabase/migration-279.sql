-- Draft: no more Gold and Elite sets. Every card on offer rolls its own type
-- from the odds below, then a card of that type. A captain's five are all 84 or
-- better, or 91 or better 12% of the time, and the page isn't told which.

-- The odds of each card type, in per cent.
create or replace function _draft_odds() returns table (grp text, pct numeric)
language sql immutable set search_path = public as $$
  values ('base', 30), ('foil', 21), ('holo', 17), ('refractor', 5), ('xmas', 3), ('full-art', 3), ('alt-art', 2.5), ('stage-winner', 2.5), ('totw', 2.5),
         ('committee', 2), ('drinker', 2), ('moments', 2), ('gem-ruby', 1.5), ('signature', 1.5), ('refractor-colour', 1), ('gem-sapphire', 1),
         ('captain', 0.6), ('legend', 0.6), ('gem-emerald', 0.6), ('gem-diamond', 0.25), ('superfractor', 0.25), ('one-of-one', 0.2);
$$;

create or replace function _draft_five(p_captain boolean, p_out text[]) returns text[]
language plpgsql volatile security definer set search_path = public as $$
declare used text[] := p_out; got text[] := '{}'; g text; c record; low numeric;
begin
  low := case when not p_captain then 0 when random() < 0.12 then 91 else 84 end;
  for i in 1..5 loop
    -- a type with nobody left to offer is passed over
    select o.grp into g from _draft_odds() o
     where exists (select 1 from draft_cards x where x.grp = o.grp and x.ovr >= low and not x.people && used)
     order by -ln(1 - random()) / o.pct limit 1;
    select x.id, x.people into c from draft_cards x where x.grp = g and x.ovr >= low and not x.people && used order by random() limit 1;
    exit when c.id is null;
    got := got || c.id; used := used || c.people;
  end loop;
  return got;
end $$;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('draft_start()'::regprocedure);
  n := replace(f, 'declare live boolean := _draft_live(); o record;', 'declare live boolean := _draft_live();');
  n := replace(n, E'  select * into o from _draft_offer(true, ''{}'');\n', '');
  n := replace(n, 'offer, tier, ver) values (auth.uid(), not live, o.cards, o.tier, 3)', 'offer, ver) values (auth.uid(), not live, _draft_five(true, ''{}''), 3)');
  if n ~ '_draft_offer|tier|o\.cards|o record' then raise exception 'draft_start not patched'; end if;
  execute n;
  f := pg_get_functiondef('draft_pick(text)'::regprocedure);
  n := replace(f, 'people text[]; o record;', 'people text[];');
  n := replace(n, E'    select * into o from _draft_offer(false, people);\n', '');
  n := replace(n, 'offer = o.cards, tier = o.tier where', 'offer = _draft_five(false, people) where');
  n := replace(n, ', tier = null', '');
  if n ~ '_draft_offer|tier|o\.cards|o record' then raise exception 'draft_pick not patched'; end if;
  execute n;
  f := pg_get_functiondef('draft_state()'::regprocedure);
  n := replace(f, ', ''tier'', d.tier', '');
  if n ~ 'tier' then raise exception 'draft_state not patched'; end if;
  execute n;
end $$;

drop function _draft_offer(boolean, text[]);
alter table drafts drop column tier;

revoke all on function _draft_odds(), _draft_five(boolean, text[]) from public, anon, authenticated;
