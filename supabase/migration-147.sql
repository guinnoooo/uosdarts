-- Card wording: James Streatfield's Moments card reads "Prem Champion", and
-- the Drop rates tab calls rare cards "special cards".

update public.card_catalogue set info = info || '{"title": "Prem Champion"}'::jsonb
 where id = 'moments:james-streatfield--prem-champion';
update public.card_odds set label = 'Special card' where key in ('std_chase', 'hi_chase');
