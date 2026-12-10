-- The Gambler: a Season 2 special 1 of 1 for Ben Barwani, in the same
-- banknote layout as The Vendor. Inactive until Season 2 launches, like the
-- rest of the drop. Ben isn't on the Order of Merit, so the card's picture
-- lives with the card (images/cards/special/ben-barwani--gambler.jpg).

insert into public.card_catalogue (id, kind, player_slug, name, info, print_run, active)
values ('special:ben-barwani--gambler', 'special', 'ben-barwani', 'Ben Barwani',
        '{"season": 2, "design": "gambler", "title": "The Gambler"}'::jsonb, 1, false)
on conflict (id) do nothing;
