// Bet builders: several picks from one match as a single bet. Shared by the
// odds and match pages and the place-bet edge function, so a bet is struck at
// the price people see. No browser or database code in here.
//
// Picks from one match can't just have their odds multiplied, because they
// move together: someone who wins has usually averaged more and taken the
// highest checkout. So the match is played out several thousand times, dart by
// dart, and those games are weighted until they agree with every chance the
// markets already give (markets.js). The chance of a set of picks is then the
// weight of the games where they all came in, which has every link between
// them in it. The markets that only exist here (highest checkout, fastest leg
// and so on) are priced from the same games.
//
// Checked against 446 finished matches (tools/builder-eval.mjs). The random
// numbers start from the same place every time, so the page and the server
// play out the same games.

import { MK, LONG_LADDER, marketChances, marketPrices, nightAvg } from './markets.js';
import { ladderValue, decimalOf } from './prices.js';
import { matchChance } from './winprob.js';

export const BB = {
  games: 6000,         // how many times a match is played out
  rounds: 12,          // passes of weighting them to agree with the markets
  // How someone throws, from their average (x): the visit they score while
  // there's plenty left, their chance of a treble, and of a double.
  hiA: 45.8, hiB: 1.05, hiTop: 0.75,
  trebleA: 0.058, trebleB: 0.0018, hot: 3,   // a third treble is likelier once two are in
  doubleA: 0.095, doubleB: 0.0045,
  night: 1.5,          // how much a player's average moves from night to night
  legEdge: 0.015,      // extra margin for each pick after the first, in case a link is off
  avgCaution: 0.5,     // averages: how far to lean to "not linked" when that's the shorter price
  book3: 0.19,         // margin on markets with three outcomes, less of it on a favourite
  share: 0.25,        // how much of the other picks' margins is added to the biggest one
  maxEdge: 1.4,        // the most the margins of all the picks can add up to
  minEdge: 0.04,       // the least margin a builder is sold at
  form: 0.2,           // how alike a player's scoring is from one match to the next (0 to 1)
  sure: 0.985,         // a market where one outcome is likelier than this isn't offered
  least: 0.002,        // a set of picks less likely than this isn't priced
  maxPicks: 8,
};

// How the pages lay the markets out.
const GROUPS = [['Result', ['cs', 'hcap', 'legs', 'first']], ['Checkouts', ['hc', 'co', 'best']],
  ['Scoring', ['tons', 'tons1', 'tons2', 'most', 'ton1', 'x140', '180']], ['Averages', ['hiavg', 'avg1', 'avg2']]];
export const marketGroups = markets => GROUPS.map(([name, keys]) => [name, keys.map(k => markets.find(mk => mk.key === k)).filter(Boolean)]).filter(g => g[1].length);

const implied = f => 1 / (ladderValue(f) + 1);
// Builders get a few more steps between the long prices, so rounding costs less.
const LADDER_BB = [...LONG_LADDER, '22/1', '28/1', '30/1', '45/1', '55/1', '60/1', '70/1', '90/1'].sort((a, b) => ladderValue(a) - ladderValue(b));
function priceFor(prob, ladder = LONG_LADDER) {
  let best = ladder[0];
  for (const f of ladder) if (implied(f) >= prob) best = f;
  return best;
}
const priced = price => ({ price, decimal: decimalOf(price) });

// ---------------------------------------------------------------- playing it out

function randomFrom(a) {
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function thrower(avg) {
  const x = Math.max(22, Math.min(95, avg));
  const hi = x < 60 ? BB.hiA + (x - 40) * BB.hiB : BB.hiA + 20 * BB.hiB + (x - 60) * BB.hiTop;
  const treble = Math.max(0.02, BB.trebleA + BB.trebleB * (x - 30));
  // Singles make up the rest of the visit (a miss is worth about 4).
  const single = Math.max(0.15, Math.min(0.97 - treble, (hi / 3 - 3.96 - 56.04 * treble) / 16.04));
  return { treble, hit: treble + single, double: Math.max(0.05, Math.min(0.24, BB.doubleA + (x - 40) * BB.doubleB)),
    setUp: 0.45 + 0.45 * Math.min(0.95, treble + single) };
}

// The double a treble leaves from 61 to 100, best first. From a few (99 is
// one) no treble does, so those go for the 20.
const LEAVES = [];
for (let l = 61; l <= 100; l++) LEAVES[l] = [40, 32, 36, 24, 16, 20, 38, 34, 30, 28, 26, 22, 18, 12, 10, 8, 6, 4, 2, 14]
  .find(e => (l - e) % 3 === 0 && (l - e) / 3 <= 20);

// Plays the match n times. Each game is what the markets settle on: legs, the
// first leg, 100+ visits and so on, with [player 1, player 2] pairs.
export function playOut(avgs, L, n = BB.games) {
  const rand = randomFrom(1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const games = new Array(n);
  let score = 0, darts = 0, after = 0;
  const visit = (t, from) => {
    let left = from, trebles = 0;
    for (let k = 1; k <= 3; k++) {
      const x = rand();
      let s;
      if (left > 60) {
        if (x < t.treble * (trebles === 2 ? BB.hot : 1)) { trebles++; s = LEAVES[left] ? left - LEAVES[left] : 60; }
        else if (x < t.hit) s = 20;
        else { const y = rand(); s = y < 0.38 ? 5 : y < 0.76 ? 1 : y < 0.80 ? 15 : y < 0.84 ? 3 : y < 0.92 ? 12 : 0; }
      } else if (left === 50 || (left <= 40 && left % 2 === 0)) {
        if (x < t.double) { score = from; darts = k; after = 0; return; }
        s = rand() < 0.45 ? left / 2 : 0;
      } else {
        const to = left > 40 ? 40 : left > 32 ? 32 : left > 16 ? 16 : left > 8 ? 8 : left > 4 ? 4 : 2;
        s = x < t.setUp ? left - to : rand() < 0.15 ? 0 : 1 + Math.floor(rand() * 20);
      }
      left -= s;
      if (left < 2) { score = 0; darts = 3; after = from; return; }   // bust
    }
    score = from - left; darts = 3; after = left;
  };
  for (let i = 0; i < n; i++) {
    const t = [thrower(avgs[0] + BB.night * normal()), thrower(avgs[1] + BB.night * normal())];
    const g = { legs: [0, 0], first: 0, tons: [0, 0], x140: 0, x180: 0, out: [0, 0], best: 999, ton1: 0, avg: [0, 0] };
    const pts = [0, 0], thrown = [0, 0];
    let starts = rand() < 0.5 ? 0 : 1;
    while (g.legs[0] < L && g.legs[1] < L) {
      const left = [501, 501], used = [0, 0];
      let p = starts;
      for (let v = 0; v < 200; v++) {
        visit(t[p], left[p]);
        left[p] = after; pts[p] += score; thrown[p] += darts; used[p] += darts;
        if (score >= 100) {
          g.tons[p]++; if (!g.ton1) g.ton1 = p + 1;
          if (score >= 140) g.x140++;
          if (score === 180) g.x180++;
        }
        if (!after) break;
        p = 1 - p;
      }
      if (after) p = left[0] <= left[1] ? 0 : 1;   // never happens in practice
      g.legs[p]++;
      if (!g.first) g.first = p + 1;
      if (score > g.out[p]) g.out[p] = score;
      if (used[p] < g.best) g.best = used[p];
      starts = 1 - starts;
    }
    g.avg = [0, 1].map(k => (thrown[k] ? pts[k] / thrown[k] * 3 : 0));
    games[i] = g;
  }
  return games;
}

// ---------------------------------------------------------------- settling a pick

// Whether a pick came in, from a game (or a real match put in the same
// shape). The database settles the same way (selection_result, migration 283).
export function cameIn(s, g) {
  const n = Number(s.market.slice(-1)) - 1, over = x => (x > s.line) === (s.pick === 'a');
  const who = (a, b) => s.pick === (a > b ? 'a' : b > a ? 'b' : 'x');
  switch (s.market) {
    case 'win': return (g.legs[0] > g.legs[1]) === (s.pick === '1');
    case 'cs': return s.pick === `${g.legs[0]}-${g.legs[1]}`;
    case 'hcap': return over(s.fav === 1 ? g.legs[0] - g.legs[1] : g.legs[1] - g.legs[0]);
    case 'legs': return over(g.legs[0] + g.legs[1]);
    case 'first': return (g.first === 1) === (s.pick === 'a');
    case 'tons': return over(g.tons[0] + g.tons[1]);
    case 'tons1': case 'tons2': return over(g.tons[n]);
    case 'avg1': case 'avg2': return over(g.avg[n]);
    case '180': return (g.x180 > 0) === (s.pick === 'a');
    case 'x140': return (g.x140 > 0) === (s.pick === 'a');
    case 'hiavg': return (g.avg[0] > g.avg[1]) === (s.pick === 'a');
    case 'most': return who(g.tons[0], g.tons[1]);
    case 'hc': return who(g.out[0], g.out[1]);
    case 'co': return over(Math.max(g.out[0], g.out[1]));
    case 'best': return over(g.best);
    case 'ton1': return s.pick === (g.ton1 === 1 ? 'a' : g.ton1 === 2 ? 'b' : 'x');
  }
  return false;
}

// ---------------------------------------------------------------- the book on a match

// The weights that make the games agree with the markets: each market in turn
// has its outcomes scaled to the chances it should have, over and over.
function weigh(games, markets) {
  const n = games.length, w = new Float64Array(n).fill(1 / n);
  const sets = markets.map(mk => {
    if (mk.key === 'hcap' || mk.key === 'legs') return null;   // both follow from the correct score
    if (mk.lines?.length) {
      // Split by every line at once: up to the first, between each, over the last.
      const cut = mk.lines.map(x => x[0]), p = [];
      for (let i = 0; i <= cut.length; i++) p.push(Math.max(1e-6, (i ? mk.lines[i - 1][1] : 1) - (i < cut.length ? mk.lines[i][1] : 0)));
      const of = { tons: g => g.tons[0] + g.tons[1], tons1: g => g.tons[0], tons2: g => g.tons[1], avg1: g => g.avg[0], avg2: g => g.avg[1] }[mk.key];
      return { p, at: games.map(g => { const v = of(g); let i = 0; while (i < cut.length && v > cut[i]) i++; return i; }) };
    }
    return { p: mk.outcomes.map(o => o.p), at: games.map(g => mk.outcomes.findIndex(o => cameIn({ market: mk.key, pick: o.pick, line: mk.line }, g))) };
  }).filter(Boolean);
  for (let k = 0; k < BB.rounds; k++) {
    for (const { p, at } of sets) {
      const sum = new Float64Array(p.length);
      for (let i = 0; i < n; i++) sum[at[i]] += w[i];
      for (let i = 0; i < n; i++) w[i] *= sum[at[i]] > 0 ? p[at[i]] / sum[at[i]] : 1;
    }
  }
  let sum = 0, sq = 0;
  for (const x of w) { sum += x; sq += x * x; }
  for (let i = 0; i < n; i++) w[i] /= sum;
  return { w, worth: sum * sum / sq };   // how many equally weighted games they're worth
}

const overUnder = (line, p, dp = 1) => [{ pick: 'a', label: `Over ${line.toFixed(dp)}`, p }, { pick: 'b', label: `Under ${line.toFixed(dp)}`, p: 1 - p }];

// Everything that can be bet on in a match, with prices, and price(picks) for
// a builder. winPrices is the winner market's own two prices.
export function matchBook(pv, m, figs, names, winPrices) {
  const base = marketChances(pv, m, figs, names);
  const [n1, n2] = names, L = Math.max(1, Number(m.legs_to_win) || 1);
  const can = base.some(mk => mk.key === 'avg1');   // builders need the scoring markets
  if (!can) return { markets: base.filter(offered).map(finish), form: () => null, price: () => ({ error: 'No bet builder on this match' }) };

  const games = playOut([nightAvg(pv, 1, L), nightAvg(pv, 2, L)], L);
  if (L === 1) base.unshift({ key: 'cs', hidden: true, outcomes: winOnly(matchChance(pv, m)) });
  const { w, worth } = weigh(games, base);
  const all = base.filter(mk => !mk.hidden);
  const chance = f => { let t = 0; for (let i = 0; i < games.length; i++) if (f(games[i])) t += w[i]; return t; };

  const three = (key, title, none) => all.push({ key, title, multi: true, three: true,
    outcomes: [['a', n1], ['b', n2], ['x', none]].map(([pick, label]) => ({ pick, label, p: chance(g => cameIn({ market: key, pick }, g)) })) });
  const lined = (key, title, at, unit) => {
    const ls = at.map(x => [x, chance(g => cameIn({ market: key, pick: 'a', line: x }, g))]).filter(x => x[1] > 0.06 && x[1] < 0.94);
    if (!ls.length) return;
    const main = ls.reduce((a, b) => (Math.abs(b[1] - 0.5) < Math.abs(a[1] - 0.5) ? b : a));
    all.push({ key, title, unit, line: main[0], lines: ls, outcomes: overUnder(main[0], main[1]) });
  };
  if (L > 1) three('hc', 'Highest checkout', 'Level');
  lined('co', 'Highest checkout in the match', [20.5, 40.5, 60.5, 80.5, 100.5]);
  lined('best', 'Fastest leg (darts)', [18.5, 21.5, 24.5, 27.5, 30.5, 33.5, 36.5, 39.5, 42.5]);
  const hi = chance(g => g.avg[0] > g.avg[1]);
  all.push({ key: 'hiavg', title: 'Higher match average', outcomes: [{ pick: 'a', label: n1, p: hi }, { pick: 'b', label: n2, p: 1 - hi }] });
  three('most', 'Most 100+ visits', 'Level');
  three('ton1', 'First 100+ visit', 'No 100+');
  const p140 = chance(g => g.x140 > 0);
  all.push({ key: 'x140', title: '140+ in the match', outcomes: [{ pick: 'a', label: 'Yes', p: p140 }, { pick: 'b', label: 'No', p: 1 - p140 }] });

  const markets = all.filter(offered).map(finish);
  // A pick's market at its own line, with its price there.
  const find = s => outcomeOf(markets, s, names, winPrices);

  function price(picks) {
    if (picks.length > BB.maxPicks) return { error: `Up to ${BB.maxPicks} picks from one match` };
    if (new Set(picks.map(s => s.market)).size !== picks.length) return { error: 'One pick from each market' };
    const found = picks.map(find);
    if (found.some(x => !x)) return { error: 'One of those picks isn\'t available any more' };
    const hits = found.map(x => games.map(g => cameIn(x, g)));
    const joint = skip => { let t = 0; for (let i = 0; i < games.length; i++) if (hits.every((h, k) => skip.includes(k) || h[i])) t += w[i]; return t; };
    let p = joint([]);
    if (p < BB.least) return { error: 'Those picks can\'t all win together' };
    // A pick the others already settle adds nothing to the bet.
    for (let k = 0; k < picks.length; k++) {
      if (joint([k]) <= p * 1.004) return { error: `Your other picks already cover “${found[k].say}”` };
    }
    // Averages are the one link that's less certain, so where treating them as
    // separate gives the shorter price, go part of the way there.
    const avgs = found.map((x, k) => (/avg/.test(x.market) ? k : -1)).filter(k => k >= 0);
    if (avgs.length && avgs.length < found.length) {
      const apart = joint(avgs) * joint(found.map((_, k) => k).filter(k => !avgs.includes(k)));
      if (apart > p) p += BB.avgCaution * (apart - p);
    }
    const fair = p;
    p += 0.5 * Math.sqrt(p * (1 - p) / worth);   // and allow for it being a sample
    // The margin: all of the biggest one among the picks' own prices, part of
    // the others', and a bit for each link.
    const own = found.map(x => Math.max(1, implied(x.price) / x.p)).sort((a, b) => b - a);
    const edge = own.reduce((t, e, i) => t * (i ? e ** BB.share : e), 1) * (1 + BB.legEdge) ** (picks.length - 1);
    // Always longer than any of its picks alone, by at least part of what the
    // others add, so putting a pick in is never for nothing.
    const cap = Math.min(...found.map(x => implied(x.price) * Math.min(1, p / x.p) ** 0.5));
    const sell = Math.max(Math.min(cap, p * Math.min(BB.maxEdge, edge)), p * (1 + BB.minEdge));
    return { ...priced(priceFor(sell, LADDER_BB)), chance: fair };
  }

  // How much likelier each player being on form (or off it) makes the picks,
  // at the points of FORM: [player 1's, player 2's]. For accas (linkOf). null
  // when they're only about the result, which doesn't carry over.
  function form(picks) {
    if (picks.every(s => ['win', 'cs', 'hcap', 'legs', 'first'].includes(s.market))) return null;
    const found = picks.map(find);
    if (found.some(x => !x)) return null;
    const hit = games.map(g => found.every(x => cameIn(x, g)));
    return [0, 1].map(k => {
      let mean = 0, sq = 0;
      games.forEach((g, i) => { mean += w[i] * g.avg[k]; sq += w[i] * g.avg[k] ** 2; });
      const sd = Math.sqrt(sq - mean * mean), r = Math.sqrt(BB.form);
      const chanceAt = z => {
        let on = 0, all = 0;
        games.forEach((g, i) => {
          const a = (g.avg[k] - mean) / sd;
          const t = w[i] * Math.exp(a * a / 2 - (a - r * z) ** 2 / (2 * (1 - BB.form)));
          all += t; if (hit[i]) on += t;
        });
        return on / all;
      };
      const at = FORM.map(([z]) => chanceAt(z)), usual = FORM.reduce((t, [, q], i) => t + q * at[i], 0);
      return at.map(x => (usual > 0 ? x / usual : 1));
    });
  }
  // One of the games, as often as its weight says, for a number from 0 to 1
  // (the Bet Lab plays matches out with it).
  let upTo = null;
  function play(x) {
    if (!upTo) { let t = 0; upTo = w.map(v => (t += v)); }
    let lo = 0, hi = games.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (upTo[mid] < x) lo = mid + 1; else hi = mid; }
    return games[lo];
  }
  return { markets, price, form, play };
}

// Someone throwing well throws well all night, so picks on the same player's
// scoring in different matches are linked too (845 pairs of matches: a bit
// under 0.1 on averages and 100+ visits, nothing on results). This is how much
// likelier an acca is than its matches multiplied, never less than 1.
// groups: one per match, { players: [id, id], form: what form() gave }.
const FORM = [[-2.857, 0.011257], [-1.3556, 0.222076], [0, 0.533334], [1.3556, 0.222076], [2.857, 0.011257]];   // points on a normal curve and their weights
export function linkOf(groups) {
  const by = new Map();
  for (const g of groups) if (g.form) g.players.forEach((id, k) => { if (id) by.set(id, [...(by.get(id) ?? []), g.form[k]]); });
  let link = 1;
  for (const forms of by.values()) {
    if (forms.length > 1) link *= Math.max(1, FORM.reduce((t, [, q], i) => t + q * forms.reduce((x, f) => x * f[i], 1), 0));
  }
  return Math.round(link * 1000) / 1000;
}

// A single leg has no correct score market, so its winner is pinned instead.
function winOnly(p) {
  return [{ pick: '1-0', p }, { pick: '0-1', p: 1 - p }];
}

const offered = mk => mk.outcomes.every(o => o.p < BB.sure);

// Prices on a market's outcomes, and on each of its other lines.
function finish(mk) {
  const book = x => (mk.three
    ? x.outcomes.map(o => priceFor(Math.min(0.99, Math.max(0.0099, o.p * (1 + BB.book3 * (1 - o.p))))))
    : marketPrices(x));
  const put = (outcomes, x) => { const ps = book({ ...x, outcomes }); return outcomes.map((o, i) => ({ ...o, ...priced(ps[i]) })); };
  const out = { ...mk, outcomes: put(mk.outcomes, mk) };
  if (mk.lines) {
    const [a, b] = mk.outcomes;
    out.lines = mk.lines.filter(x => x[1] > 0.06 && x[1] < 0.94).map(([line, p]) => {
      const o = mk.key === 'hcap' ? [{ pick: 'a', label: swapLine(a.label, -line), p }, { pick: 'b', label: swapLine(b.label, line), p: 1 - p }] : overUnder(line, p);
      return { line, outcomes: line === mk.line ? out.outcomes : put(o, mk) };
    });
  }
  return out;
}
const swapLine = (label, h) => label.replace(/[-+][\d.]+$/, h > 0 ? `+${h}` : `${h}`);

// The outcome a pick means, or null if it's not on offer: { market, pick,
// line, fav, label, title, p, price, decimal }. No line means the main one.
export function outcomeOf(markets, s, names, winPrices) {
  if (s.market === 'win') {
    const cs = markets.find(x => x.key === 'cs');
    const i = Number(s.pick) - 1;
    if (i !== 0 && i !== 1) return null;
    const p1 = cs ? cs.outcomes.filter(o => { const [a, b] = o.pick.split('-').map(Number); return a > b; }).reduce((t, o) => t + o.p, 0)
      : implied(winPrices[0]) / (implied(winPrices[0]) + implied(winPrices[1]));
    return { market: 'win', pick: s.pick, line: null, fav: null, label: names[i], say: `${names[i]} to win`, p: i ? 1 - p1 : p1, ...priced(winPrices[i]) };
  }
  const mk = markets.find(x => x.key === s.market);
  if (!mk) return null;
  const line = s.line == null ? mk.line ?? null : Number(s.line);
  const at = line === (mk.line ?? null) ? mk : mk.lines?.find(x => x.line === line);
  const o = at?.outcomes.find(x => x.pick === s.pick);
  return o ? { market: mk.key, pick: o.pick, line, fav: mk.fav ?? null, label: o.label, say: `${mk.title}: ${o.label}`, mk, p: o.p, price: o.price, decimal: o.decimal } : null;
}
