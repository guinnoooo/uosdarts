-- Bigger payouts for ranked battles.
update card_settings set value = '{"first": 200, "win": 150, "lose": 75, "most": 10}' where key = 'squad_pay';
