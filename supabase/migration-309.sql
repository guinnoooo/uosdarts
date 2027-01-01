-- Fairer battles. The side that isn't thrown by hand was finishing better than
-- people really do, most of all with good cards. odds are worked out again
-- from how real battles went (oddsOf in throwing.js, with the feel as saved).
update card_settings set value = value || jsonb_build_object('odds', '{"d":[0.143,0.147,0.151,0.155,0.158,0.162,0.166,0.17,0.174,0.179,0.183,0.187,0.192,0.196,0.2,0.205,0.21,0.214,0.219,0.224,0.229,0.234,0.239,0.244,0.25,0.255,0.26,0.266,0.272,0.277,0.283,0.289,0.295,0.301,0.308,0.314,0.319,0.324,0.33,0.335,0.341,0.346,0.352,0.358,0.363,0.369,0.375,0.381,0.387,0.393,0.398],"t":[0.105,0.108,0.112,0.115,0.119,0.122,0.126,0.13,0.133,0.137,0.141,0.145,0.15,0.154,0.158,0.163,0.168,0.172,0.177,0.182,0.188,0.193,0.199,0.204,0.21,0.216,0.222,0.228,0.235,0.241,0.248,0.255,0.262,0.269,0.277,0.284,0.29,0.297,0.303,0.31,0.316,0.323,0.329,0.336,0.343,0.35,0.357,0.363,0.37,0.377,0.384]}'::jsonb) where key = 'throwing';

-- Friendlies are unlimited. Only ranked battles are once a day each.
create or replace function _squad_today(p_home uuid, p_away uuid) returns int
language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from squad_battles where kind = 'ranked' and home = p_home and away = p_away
     and created_at >= date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London';
$$;
do $do$
declare f text := pg_get_functiondef('squad_attack'::regproc); n text;
begin
  n := replace(f, 'if _squad_today(p_user, auth.uid()) > 0 then', 'if not p_friendly and _squad_today(p_user, auth.uid()) > 0 then');
  if n = f then raise exception 'Nothing to change'; end if;
  execute n;
end $do$;

-- Venues, evened out on everyone's real cards: about 56%, 59% and 61% of wins
-- at home between even teams at the three levels. Any changed since are left.
update squad_venues v set amount = n.amt from (values
  ('slingers', '{1.3,1.8,2.3}'::text[], '{5,6.2,7.5}'::text[]), ('drinkers', '{2.3,3,3.7}', '{6.5,7.8,9}'), ('legends', '{1.6,2.2,2.8}', '{2.8,3.7,4.8}'),
  ('alumni', '{1.3,1.8,2.3}', '{1,1.4,1.8}'), ('best', '{3.2,3.2,3.2}', '{3.4,2.6,2.3}'), ('fed', '{0.7,1,1.3}', '{0.6,0.9,1.1}')) n(buff, was, amt)
 where v.buff = n.buff and v.amount = n.was;
