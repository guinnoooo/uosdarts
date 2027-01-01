// Squad Battles overalls for the collection and trades pages: each player
// card's overall at normal, Prestige I and Prestige II. Fetched once a visit.

import { sb } from './db.js';

let got = null;
export function loadOveralls() {
  got ??= sb.rpc('card_overalls').then(({ data }) => data || {}, () => ({}));
  return got;
}

// A card's overall at a prestige level, or null for cards that don't play.
export const overallOf = (map, c, lvl = c.prestige || 0) => map?.[c.id]?.[Math.max(0, Math.min(2, lvl))] ?? null;

// Best overall first; cards that don't play go last.
export const byOverall = (map, lvlOf = c => c.prestige || 0) => (a, b) => (overallOf(map, b, lvlOf(b)) ?? -1) - (overallOf(map, a, lvlOf(a)) ?? -1);
