-- Remove the James Henderson vs Mikey Guinness rivalry card. It was a
-- Season 2 card that never went live, so nobody owns a copy.

delete from public.card_catalogue
 where id = 'rivalry:james-henderson-v-mikey-guinness'
   and not active
   and not exists (select 1 from public.card_pulls where card_id = 'rivalry:james-henderson-v-mikey-guinness');
