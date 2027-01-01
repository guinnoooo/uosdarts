-- Squad Battles: shorter lines for what each venue does. Any that have been
-- rewritten since are left alone.
update squad_venues v set blurb = n.now from (values
  ('best', 'Your best player plays better. Your best two at Prestige I and your best three at Prestige II', 'Your best players play better'),
  ('alumni', 'Your alumni play better, but not on Legend cards', 'Your alumni play better (not Legends)'),
  ('fed', 'Your team plays better in singles and the visitors play worse', 'Your team is better in singles, the visitors worse'),
  ('drinkers', 'Anyone with a Big Drinker card plays better, whichever card of theirs you use', 'Your Big Drinkers play better'),
  ('kicked', 'One of the visitors might get kicked out before their single, and you win it', 'One of the visitors might get kicked out')) n(buff, was, now)
 where v.buff = n.buff and v.blurb = n.was;
update squad_venues set title = 'Food''s out' where card_id = 'location:club-baize' and title = 'Food before the singles';
