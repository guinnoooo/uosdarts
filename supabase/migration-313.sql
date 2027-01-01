-- Ranked battles pay 250 for a win and 125 for a loss, and the first of the
-- day 100 more (350 for a first win).
update card_settings set value = value || '{"win": 250, "lose": 125, "first": 100}' where key = 'squad_pay';
