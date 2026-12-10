-- Remove the Captain cards from the committee series: Lewis Forrest (2025/26)
-- and Ben O'Callaghan (2026/27) already have A Team Captain cards. Neither
-- was ever live, so nobody owns a copy.

delete from public.card_catalogue c
 where c.id in ('committee:lewis-forrest--2025-26', 'committee:ben-ocallaghan--2026-27')
   and not c.active
   and not exists (select 1 from public.card_pulls p where p.card_id = c.id);
