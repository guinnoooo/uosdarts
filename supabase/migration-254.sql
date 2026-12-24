-- The Refractor, Precious Metal Gem, Big Drinker and Jack McTight cards from
-- migration-253 are Season 3 cards. None are live or pulled yet.
do $$
declare n int;
begin
  update card_catalogue
     set info = jsonb_set(coalesce(info, '{}'::jsonb), '{season}', '3')
   where kind in ('refractor', 'gem', 'drinker') or id = 'special:jack-mcknight--tight';
  get diagnostics n = row_count;
  if n != 100 then raise exception 'expected 100 cards, found %', n; end if;
end $$;
