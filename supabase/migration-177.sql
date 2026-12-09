-- Full Art and Alternate Art have no limit, so they carry no number either.
-- card_open_pack only numbers a card with no print run when its info says
-- "numbered", so taking that off is all it needs. Nothing has been pulled yet.
update card_catalogue set info = info - 'numbered' where kind in ('full-art', 'alt-art') and info ? 'numbered';
