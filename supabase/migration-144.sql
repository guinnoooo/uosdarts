-- Five more Legend cards: Greg Batting, Nathan Hennessy, Steve Organ, George
-- Francis and Rob Worrall.
--
-- Legends don't have Base, Foil or Holo cards, so those go for the three who
-- had them, and Nathan Hennessy's Signature card goes too. Nobody but the
-- super admin had pulled any of them, so the cards and those pulls are
-- deleted outright. The roster sync already skips anyone with a Legend card,
-- so they won't come back. Super admins get the new Legends automatically
-- (migration-142).

delete from public.card_pulls where card_id in (
  'signature:nathan-hennessy',
  'base:nathan-hennessy', 'foil:nathan-hennessy', 'holo:nathan-hennessy',
  'base:steve-organ', 'foil:steve-organ', 'holo:steve-organ',
  'base:george-francis', 'foil:george-francis', 'holo:george-francis');
delete from public.card_catalogue where id in (
  'signature:nathan-hennessy',
  'base:nathan-hennessy', 'foil:nathan-hennessy', 'holo:nathan-hennessy',
  'base:steve-organ', 'foil:steve-organ', 'holo:steve-organ',
  'base:george-francis', 'foil:george-francis', 'holo:george-francis');

insert into public.card_catalogue (id, kind, player_slug, name) values
  ('legend:greg-batting', 'legend', 'greg-batting', 'Greg Batting'),
  ('legend:nathan-hennessy', 'legend', 'nathan-hennessy', 'Nathan Hennessy'),
  ('legend:steve-organ', 'legend', 'steve-organ', 'Steve Organ'),
  ('legend:george-francis', 'legend', 'george-francis', 'George Francis'),
  ('legend:rob-worrall', 'legend', 'rob-worrall', 'Rob Worrall')
on conflict (id) do nothing;
