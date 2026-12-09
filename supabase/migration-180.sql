-- Daily Higher or Lower: people only. Doubles pairs and teams are players in
-- the database so their matches can be scored, and they have averages, so
-- they could come up in the game. Games already dealt today keep their cards.
do $$
declare d text := pg_get_functiondef('card_hl_start()'::regprocedure);
  a text := $a$from v where v.slug is not null and v.val > 0 order by v.val, random()$a$;
begin
  if position(a in d) = 0 then raise exception 'card_hl_start has changed: patch not applied'; end if;
  d := replace(d, a, $b$from v where v.slug is not null and v.val > 0
       and not exists (select 1 from players t where t.slug = v.slug and t.is_team)
     order by v.val, random()$b$);
  execute d;
end $$;
