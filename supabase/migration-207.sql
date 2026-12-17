-- One-off games from outside (like the two DartConnect games on 2026-12-16)
-- still count towards averages and the model, but don't show as events on
-- a player's profile or its average-by-event chart.
alter table external_events add column if not exists show_as_event boolean not null default true;
update external_events set show_as_event = false where id in (449, 450);
do $t$
declare d text; n text;
begin
  d := pg_get_functiondef('public.player_profile(text,text)'::regprocedure);
  n := replace(d, $$e.played_on >= season_start and e.source is distinct from 'Challonge'$$,
                  $$e.played_on >= season_start and e.source is distinct from 'Challonge' and e.show_as_event$$);
  if n = d then raise exception 'pattern not found'; end if;
  execute n;
end $t$;
