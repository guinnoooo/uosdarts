-- Alternate Art is limited to 100 of each card, numbered like the other
-- limited cards (07 / 100). Nothing has been pulled yet.
update card_catalogue set print_run = 100 where kind = 'alt-art';
