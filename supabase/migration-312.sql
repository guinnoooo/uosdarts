-- Ranked battles pay 200 for a win and 100 for a loss.
update card_settings set value = value || '{"win": 200, "lose": 100}' where key = 'squad_pay';
