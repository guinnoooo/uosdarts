-- Remove the Legend cards that have no photo: Greg Batting, Rob Worrall, Steve Organ.
-- Only super admin gift copies existed; nobody had pulled them.
delete from card_listings where pull_id in (select id from card_pulls where card_id in ('legend:greg-batting', 'legend:rob-worrall', 'legend:steve-organ'));
delete from card_pulls where card_id in ('legend:greg-batting', 'legend:rob-worrall', 'legend:steve-organ');
delete from card_catalogue where id in ('legend:greg-batting', 'legend:rob-worrall', 'legend:steve-organ');
