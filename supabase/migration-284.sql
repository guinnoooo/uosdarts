-- Accas that back the same player's scoring in more than one match: their
-- odds come down by bets.link (linkOf in static/js/builder.js, worked out by
-- the place-bet function), since a player on form is on form all night.
-- Also turns down odds past a billion to one, which would break the totals.

alter table bets add column if not exists link numeric not null default 1 check (link >= 1);

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('place_selections_internal(uuid,integer,jsonb,integer)'::regprocedure);
  n := replace(f, 'p_sels jsonb, p_version integer)', 'p_sels jsonb, p_version integer, p_link numeric DEFAULT 1)');
  n := replace(n, 'select count(*), round(exp(sum(ln(d))), 4) into groups, prod', 'select count(*), round(exp(sum(ln(d))) / greatest(coalesce(p_link, 1), 1), 4) into groups, prod');
  n := replace(n, E'  if groups = 1 then\n', E'  if prod > 1000000000 then raise exception ''Those odds are too long. Take a pick out''; end if;\n  if prod <= 1 then raise exception ''No price for those picks''; end if;\n  if groups = 1 then\n');
  n := replace(n, 'price, decimal_odds, stake, model_version)', 'price, decimal_odds, stake, model_version, link)');
  n := replace(n, 'shown, dec, p_stake, p_version)', 'shown, dec, p_stake, p_version, case when groups > 1 then greatest(coalesce(p_link, 1), 1) else 1 end)');
  if position('p_link numeric' in n) = 0 or position('/ greatest(coalesce(p_link' in n) = 0 or position('1000000000' in n) = 0
     or position('model_version, link)' in n) = 0 or position('p_version, case when groups' in n) = 0 then raise exception 'place_selections_internal not patched'; end if;
  drop function place_selections_internal(uuid, integer, jsonb, integer);
  execute n;
  f := pg_get_functiondef('settle_bet_from_selections(bigint)'::regprocedure);
  n := replace(f, 'floor(b.stake * nice_decimal(prod))', 'floor(b.stake * greatest(1, nice_decimal(round(prod / b.link, 4))))');
  if n = f then raise exception 'settle_bet_from_selections not patched'; end if;
  execute n;
end $$;

revoke all on function place_selections_internal(uuid, integer, jsonb, integer, numeric) from public, anon, authenticated;
grant execute on function place_selections_internal(uuid, integer, jsonb, integer, numeric) to service_role;
