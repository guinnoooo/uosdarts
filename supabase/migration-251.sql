-- Best checkouts hit before the site recorded matches (kept in the player
-- YAML files) now count in player_stats, like base_180s and base_100_plus.
-- Fixes the daily Higher or Lower showing Cian Hughes on 107, not 152.
alter table players add column base_high_checkout int not null default 0;
update players set base_high_checkout = 152 where slug = 'cian-hughes';
update players set base_high_checkout = 146 where slug = 'dan-campbell';
do $o$ declare d text := pg_get_functiondef('public.player_stats(text)'::regprocedure);
begin
  if position('    coalesce(s.high_checkout, 0),' in d) = 0 then raise exception 'player_stats has changed'; end if;
  execute replace(d, '    coalesce(s.high_checkout, 0),', '    greatest(coalesce(s.high_checkout, 0), p.base_high_checkout),');
end $o$;
