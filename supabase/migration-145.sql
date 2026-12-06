-- Location cards: venues the club plays at, landscape like Moments. They are
-- rare cards (drawn in the rare card slot) with their own weight on the
-- Drop rates tab, set as the commonest rare to start with. No print run.
-- Each venue's slug sits in player_slug, and its address in info.

alter table public.card_catalogue drop constraint if exists card_catalogue_kind_check;
alter table public.card_catalogue add constraint card_catalogue_kind_check
  check (kind in ('base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location'));

insert into public.card_odds (key, grp, label, sort, value, default_value)
values ('chase_location', 'chase', 'Location', 6, 40, 40)
on conflict (key) do nothing;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.card_open_pack'::regproc);
  if position('''one-of-one'', ''tribute'')' in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(d, '''one-of-one'', ''tribute'')', '''one-of-one'', ''tribute'', ''location'')');
end $do$;

insert into public.card_catalogue (id, kind, player_slug, name, info) values
  ('location:crookes-social-club', 'location', 'crookes-social-club', 'Crookes Social Club',
    '{"street": "Mulehouse Rd, Crookes", "town": "Sheffield", "postcode": "S10 1TD"}'),
  ('location:beehive', 'location', 'beehive', 'Beehive',
    '{"street": "240-246 West St, City Centre", "town": "Sheffield", "postcode": "S1 4EU"}'),
  ('location:balby-rec', 'location', 'balby-rec', 'Balby Rec',
    '{"street": "81-89 Balby Rd", "town": "Doncaster", "postcode": "DN4 0RE"}'),
  ('location:cube-and-triangle', 'location', 'cube-and-triangle', 'Cube and Triangle',
    '{"street": "40 Silver St", "town": "Lincoln", "postcode": "LN2 1EH"}'),
  ('location:club-baize', 'location', 'club-baize', 'Club Baize',
    '{"street": "14 West St, Beighton", "town": "Sheffield", "postcode": "S20 1EP"}')
on conflict (id) do nothing;
