-- Alex Fall and Alex Vienna are the same person. Everything recorded under
-- Alex Fall moves to Alex Vienna (matches, events, Order of Merit, results,
-- referee queue), every Alex Fall trading card becomes the Alex Vienna card
-- of the same kind, and the Alex Fall player and cards are removed.
-- Every tournament either of them played in is complete, so nothing live
-- changes.

do $$
declare
  f uuid := (select id from players where slug = 'alex-fall');
  v uuid := (select id from players where slug = 'alex-vienna');
begin
  if f is null or v is null then
    raise exception 'alex-fall or alex-vienna not found';
  end if;

  update matches set player1_id = v where player1_id = f;
  update matches set player2_id = v where player2_id = f;
  update matches set winner_id = v where winner_id = f;
  update matches set counted_p1_id = v where counted_p1_id = f;
  update matches set counted_p2_id = v where counted_p2_id = f;
  update matches set referee_id = v where referee_id = f;
  update tournaments set champion_id = v where champion_id = f;
  update tournament_players set player_id = v where player_id = f;
  update oom_points set player_id = v where player_id = f;
  update ref_queue set player_id = v where player_id = f;
  update external_events set player_id = v where player_id = f;
  update external_results set player_id = v where player_id = f;
  update external_results set opponent_player_id = v where opponent_player_id = f;
  update bets set player_id = v where player_id = f;
  update futures_selections set player_id = v where player_id = f;
  update fantasy_prices set player_id = v where player_id = f and not exists (select 1 from fantasy_prices x where x.player_id = v);
  update fantasy_picks set player_id = v where player_id = f;
  update outright_caps set player_id = v where player_id = f;
  update stats_excluded set player_id = v where player_id = f;
  update player_seeds set player_id = v where player_id = f;
  update accounts set player_id = v where player_id = f;

  -- Settled bets keep their wording but show the right name.
  update bets set market = replace(market, 'Alex Fall', 'Alex Vienna'), selection = replace(selection, 'Alex Fall', 'Alex Vienna')
    where market like '%Alex Fall%' or selection like '%Alex Fall%';
  update bet_selections set title = replace(title, 'Alex Fall', 'Alex Vienna'), label = replace(label, 'Alex Fall', 'Alex Vienna')
    where title like '%Alex Fall%' or label like '%Alex Fall%';

  -- Cards: every pull of an Alex Fall card becomes the Alex Vienna card of
  -- the same kind. Today's Higher or Lower and the pack log follow.
  update card_pulls set card_id = replace(card_id, ':alex-fall', ':alex-vienna') where card_id like '%:alex-fall';
  update card_pack_log set cards = array_replace(array_replace(array_replace(cards,
      'base:alex-fall', 'base:alex-vienna'), 'foil:alex-fall', 'foil:alex-vienna'), 'holo:alex-fall', 'holo:alex-vienna')
    where cards::text like '%alex-fall%';
  update card_daily_hl set players = replace(replace(players::text, 'alex-fall', 'alex-vienna'), 'Alex Fall', 'Alex Vienna')::jsonb
    where players::text like '%alex-fall%';
  delete from card_catalogue where player_slug = 'alex-fall';

  delete from model_cache where player_id = f;
  delete from players where id = f;
end $$;

-- Rebuild the ratings and averages with both records together.
select refresh_model_cache(true);
