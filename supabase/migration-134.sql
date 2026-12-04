-- Rarer cards. Better cards are rarer in every pack, and the rare cards now
-- run, commonest first: Stage Winner, Signature, Moments, Legend, then 1 of 1
-- and Tribute. These also become the defaults on the Drop rates tab.

update public.card_odds o set value = v.w, default_value = v.w
from (values ('std_base', 80), ('std_foil', 14), ('std_holo', 5), ('std_chase', 1),
             ('hi_holo', 85), ('hi_chase', 15),
             ('chase_stage-winner', 35), ('chase_signature', 28), ('chase_moments', 20),
             ('chase_legend', 12), ('chase_one-of-one', 5)) v(k, w)
where o.key = v.k;

-- List the rare cards on the tab in the same order.
update public.card_odds set sort = case key when 'chase_stage-winner' then 7 when 'chase_signature' then 8
  when 'chase_moments' then 9 when 'chase_legend' then 10 when 'chase_one-of-one' then 11 else sort end;
