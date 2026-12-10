-- Remove The Fortress location card added in migration 189. It was a
-- Season 2 card that never went live, so nobody owns a copy.

delete from public.card_catalogue
 where id = 'location:the-fortress'
   and not active
   and not exists (select 1 from public.card_pulls where card_id = 'location:the-fortress');
