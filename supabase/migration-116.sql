-- Nobody can bet on a match they're playing in, in any market: their own
-- name, their opponent, or any side market. A player is linked to their
-- account by accounts.player_id. my_account now returns it so the pages can
-- say why there are no prices instead of letting the bet fail.

create or replace function public.own_match(p_player uuid, p_match uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_player is not null and exists (
    select 1 from matches m where m.id = p_match
       and p_player in (coalesce(m.player1_id, m.counted_p1_id), coalesce(m.player2_id, m.counted_p2_id)));
$$;

do $$
declare d text; n text;
  scoring text := E'raise exception ''You can''''t bet on a match you''''re scoring'';\n    end if;\n';
begin
  d := pg_get_functiondef('public.place_bet_internal(uuid,uuid,uuid,smallint,uuid,text,text,text,numeric,integer,integer)'::regprocedure);
  n := replace(d, scoring, scoring || E'    if own_match(a.player_id, p_match) then raise exception ''You can''''t bet on your own match''; end if;\n');
  if n = d then raise exception 'place_bet_internal not as expected'; end if;
  execute n;

  d := pg_get_functiondef('public.place_selections_internal(uuid,integer,jsonb,integer)'::regprocedure);
  n := replace(d, scoring, scoring || E'    if own_match(a.player_id, (s->>''match_id'')::uuid) then raise exception ''You can''''t bet on your own match''; end if;\n');
  if n = d then raise exception 'place_selections_internal not as expected'; end if;
  execute n;

  d := pg_get_functiondef('public.my_account()'::regprocedure);
  n := replace(d, '''can_bet'', a.can_bet,', '''can_bet'', a.can_bet, ''player_id'', a.player_id,');
  if n = d then raise exception 'my_account not as expected'; end if;
  execute n;
end $$;
