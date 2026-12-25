-- Quick sell prices by tier for Refractors and Gems: the rarer the tier, the
-- more it sells back for. Other cards are priced by type as before.
create or replace function _card_qs_key(p_kind text, p_info jsonb) returns text
language sql immutable as $$
  select case
    when p_kind = 'refractor' then case coalesce(p_info->>'tier', 'refractor') when 'refractor' then 'refractor' when 'super' then 'superfractor' else 'refractor-colour' end
    when p_kind = 'gem' then 'gem-' || coalesce(p_info->>'tier', 'ruby')
    else p_kind end
$$;

create or replace function _card_qs_value(p_kind text, p_info jsonb, p_prestige integer) returns integer
language sql stable security definer set search_path to 'public' as $$
  select coalesce(floor((select value from card_odds where key = 'qs_' || _card_qs_key(p_kind, p_info)))::int,
                  floor((select value from card_odds where key = 'qs_' || p_kind))::int, 0)
         * (array[1, 3, 9])[coalesce(p_prestige, 0) + 1];
$$;
revoke all on function _card_qs_value(text, jsonb, integer) from public, anon, authenticated;

insert into card_odds (key, grp, label, sort, value, default_value) values
  ('qs_refractor-colour', 'quicksell', 'Red, Blue and Green Refractor', 18, 200, 200),
  ('qs_superfractor', 'quicksell', 'Superfractor', 19, 2500, 2500),
  ('qs_gem-ruby', 'quicksell', 'Ruby Gem', 20, 150, 150),
  ('qs_gem-sapphire', 'quicksell', 'Sapphire Gem', 21, 200, 200),
  ('qs_gem-emerald', 'quicksell', 'Emerald Gem', 22, 400, 400),
  ('qs_gem-diamond', 'quicksell', 'Diamond Gem', 23, 2500, 2500)
on conflict (key) do nothing;
-- Every Gem now has a tier price, so the single Gem price goes.
delete from card_odds where key = 'qs_gem';
update card_odds set sort = 17 where key = 'qs_refractor';
update card_odds set sort = 24 where key = 'qs_drinker';

do $$
declare f text;
  a text := $a$_card_qs_value(c.kind, p.prestige)$a$;
  b text := $a$_card_qs_value(c.kind, c.info, p.prestige)$a$;
begin
  f := pg_get_functiondef('card_quicksell'::regproc);
  if (length(f) - length(replace(f, a, ''))) / length(a) != 2 then raise exception 'card_quicksell: expected 2 price lookups'; end if;
  execute replace(f, a, b);
end $$;
