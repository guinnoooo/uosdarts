-- The Pro Card SBC also needs two coloured Refractors (Red, Blue or Green):
-- 3 Refractors of any tier and 2 coloured ones, instead of 5 of any tier.
update card_sbc_tiers set requirements = jsonb_build_array(
    jsonb_build_object('count', 3, 'kinds', jsonb_build_array('refractor'), 'label', '3 Refractors'),
    jsonb_build_object('count', 2, 'kinds', jsonb_build_array('refractor'), 'label', '2 Red, Blue or Green Refractors',
      'cards', (select jsonb_agg(id order by id) from card_catalogue where kind = 'refractor' and info->>'tier' in ('red', 'blue', 'green'))),
    '{"count": 2, "kinds": ["gem"], "label": "2 Precious Metal Gems"}'::jsonb,
    '{"count": 3, "kinds": ["stage-winner", "moments", "location"], "label": "3 Stage Winners, Moments or Locations"}'::jsonb,
    '{"count": 20, "kinds": ["holo"], "label": "20 Holos"}'::jsonb)
 where sbc_id = '5bc0f0a0-0000-4000-8000-000000000324' and tier = 1;
