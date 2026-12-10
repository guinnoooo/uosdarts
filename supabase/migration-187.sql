-- Ben Barwani's nickname on The Gambler.

update public.card_catalogue
   set info = info || '{"nickname": "The Bulldozer"}'::jsonb
 where id = 'special:ben-barwani--gambler';
