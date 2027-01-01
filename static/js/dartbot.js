// DartBot: a computer opponent that throws like a real UoS player.
//
// Every dart is thrown at a real board. The bot picks a target the way a
// player would (treble 20 to score, the checkout chart's route to finish),
// and where the dart lands is spread around that target. How wide the
// spread is comes from the player's figures on the site:
//   - darts aimed at a double use a spread that hits the double as often as
//     the player's checkout percentage;
//   - every other dart uses a spread tuned so that whole legs from 501 come
//     out at the player's three-dart average.
// No DOM and no database here, so it can be tested on its own.

import { checkout } from './darts.js';
import { careerOf } from './winprob.js';

// Board sizes in mm from the centre (standard board).
export const R = { bull: 6.35, outer: 15.9, tripleIn: 99, tripleOut: 107, doubleIn: 162, doubleOut: 170 };
// Numbers clockwise from the top.
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

// Where to aim for a target like "T20", "D16", "Bull", "25" or "7".
export function aimPoint(t) {
  if (t === 'Bull') return [0, 0];
  if (t === '25') return [0, (R.bull + R.outer) / 2];
  const ring = t[0] === 'T' ? 'T' : t[0] === 'D' ? 'D' : 'S';
  const n = Number(ring === 'S' ? t : t.slice(1));
  const r = ring === 'T' ? (R.tripleIn + R.tripleOut) / 2
    : ring === 'D' ? (R.doubleIn + R.doubleOut) / 2
    : (R.tripleOut + R.doubleIn) / 2;
  const a = Math.PI / 2 - ORDER.indexOf(n) * (Math.PI / 10);
  return [r * Math.cos(a), r * Math.sin(a)];
}

// What a dart landing at (x, y) scores: { v, dbl, label }.
export function scoreAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { v: 50, dbl: true, label: 'Bull' };
  if (r <= R.outer) return { v: 25, dbl: false, label: '25' };
  if (r > R.doubleOut) return { v: 0, dbl: false, label: 'Miss' };
  let a = Math.PI / 2 - Math.atan2(y, x);   // clockwise from the top
  a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const n = ORDER[Math.floor((a + Math.PI / 20) / (Math.PI / 10)) % 20];
  if (r >= R.doubleIn) return { v: n * 2, dbl: true, label: `D${n}` };
  if (r >= R.tripleIn && r <= R.tripleOut) return { v: n * 3, dbl: false, label: `T${n}` };
  return { v: n, dbl: false, label: String(n) };
}

// A small seeded random number generator, so tuning gives the same answer
// every time, plus normal draws from it.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function normal(rand) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

const isDoubleTarget = t => t === 'Bull' || t[0] === 'D';

// Scoring and set-up darts. When the bot can't finish this visit it plans
// the darts it has left, the way a decent player does: score heavily, but
// not at the cost of leaving a number with no finish (169, 168, 166, 165,
// 163, 162, 159), and set up a two or one dart finish when it can. The plan
// is worked out once for a tidy thrower and used by every bot, so good bots
// rarely leave a bogey number and weaker ones only do when their darts
// stray.
const PLAN_SPREAD = 11;
const CANDIDATES = [
  ...[20, 19, 18, 17, 16, 15].map(n => `T${n}`),
  ...Array.from({ length: 20 }, (_, i) => String(20 - i)),
  'Bull', '25',
];
const finishIn = (r, k) => r >= 2 && r <= 170 && !!checkout(r, k);
// What being left on r at the end of a visit is worth, in points.
function leaveValue(r) {
  if (r > 170) return 0;
  if (!finishIn(r, 3)) return -45;
  return 10 + (finishIn(r, 2) ? 8 : 0) + (finishIn(r, 1) ? 4 : 0);
}
let PLAN = null;
function buildPlan() {
  const rand = rng(3);
  // Where a dart aimed at each target lands, for the tidy thrower.
  const dist = CANDIDATES.map(t => {
    const [ax, ay] = aimPoint(t);
    const seen = new Map();
    for (let i = 0; i < 1500; i++) {
      const h = scoreAt(ax + normal(rand) * PLAN_SPREAD, ay + normal(rand) * PLAN_SPREAD);
      const k = h.label;
      if (!seen.has(k)) seen.set(k, { ...h, p: 0 });
      seen.get(k).p += 1 / 1500;
    }
    return [...seen.values()];
  });
  const MAX = 501;
  const W = [Array.from({ length: MAX + 1 }, (_, r) => leaveValue(r))];
  const best = [null];
  for (let k = 1; k <= 3; k++) {
    W[k] = new Array(MAX + 1).fill(0);
    best[k] = new Array(MAX + 1).fill('T20');
    for (let r = 2; r <= MAX; r++) {
      if (finishIn(r, k)) { W[k][r] = r + 50; continue; }
      let top = -Infinity;
      CANDIDATES.forEach((t, i) => {
        let v = 0;
        for (const o of dist[i]) {
          const after = r - o.v;
          if (after === 0 && o.dbl) v += o.p * (r + 50);
          else if (after < 2) v += o.p * -25;
          else v += o.p * (o.v + W[k - 1][after]);
        }
        if (v > top + 1e-9) { top = v; best[k][r] = t; }
      });
      W[k][r] = top;
    }
  }
  return best;
}

// What to aim the next dart at, with `rem` left and `left` darts in the visit.
export function target(rem, left) {
  const route = checkout(rem, left);
  if (route) return route[0];
  if (rem > 501) return 'T20';
  PLAN ??= buildPlan();
  return PLAN[left][rem];
}

// One visit: up to three darts from `rem`. Returns the darts thrown, what
// the visit counts as, and the figures record_visit wants.
//   { darts: [{label, v}], score, bust, checkout, used, atDouble }
export function throwVisit(bot, rem, rand = Math.random) {
  const darts = [];
  let left = rem;
  let atDouble = 0;
  for (let i = 0; i < 3; i++) {
    const t = target(left, 3 - i);
    const onDouble = isDoubleTarget(t) && checkout(left, 1)?.[0] === t;
    if (onDouble) atDouble++;
    const sd = onDouble ? bot.sdDouble : bot.sdScore;
    const [ax, ay] = aimPoint(t);
    const hit = scoreAt(ax + normal(rand) * sd, ay + normal(rand) * sd);
    darts.push(hit);
    const after = left - hit.v;
    if (after === 0 && hit.dbl) {
      return { darts, score: rem, bust: false, checkout: true, used: i + 1, atDouble };
    }
    if (after < 2) {
      return { darts, score: rem - left + hit.v, bust: true, checkout: false, used: i + 1, atDouble };
    }
    left = after;
  }
  return { darts, score: rem - left, bust: false, checkout: false, used: 3, atDouble };
}

// One leg from 501 with nobody else at the board: total darts and points.
function legFrom501(bot, rand) {
  let rem = 501, darts = 0;
  for (let v = 0; v < 60 && rem > 0; v++) {
    const r = throwVisit(bot, rem, rand);
    darts += r.used;
    if (!r.bust) rem -= r.score;
  }
  return { darts, points: 501 - rem };
}

function averageOf(bot, legs, seed) {
  const rand = rng(seed);
  let darts = 0, points = 0;
  for (let i = 0; i < legs; i++) {
    const l = legFrom501(bot, rand);
    darts += l.darts;
    points += l.points;
  }
  return (points / darts) * 3;
}

// Spread that hits a double `pct` of the time. Worked out by hitting D16
// many times at each spread and halving the range.
function doubleSpread(pct) {
  const want = Math.min(0.6, Math.max(0.04, pct));
  const hitRate = sd => {
    const rand = rng(7);
    const [ax, ay] = aimPoint('D16');
    let hits = 0;
    for (let i = 0; i < 4000; i++) if (scoreAt(ax + normal(rand) * sd, ay + normal(rand) * sd).label === 'D16') hits++;
    return hits / 4000;
  };
  let lo = 1, hi = 120;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (hitRate(mid) > want) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// Checkout rates on the site follow averages closely: across players with
// 40+ darts at a double, the rate is about 0.54 x average - 10.7 (in %), so
// a 45 average hits about 13% and a 60 average about 22%. A player's own
// rate is trusted as far as their record goes: with 40 darts at a double it
// counts for half, pulled the rest of the way to what their average would
// suggest. No bot goes below the floor (only one in ten regular players is
// under 7.5%), so a few early misses can't leave one stuck on a double.
const DOUBLE_FLOOR = 0.08;
const DOUBLE_PRIOR = 40;
const expectedDouble = avg => Math.min(0.35, Math.max(DOUBLE_FLOOR, (0.54 * avg - 10.7) / 100));

// The figures a bot plays to, from a player's career on the site and any
// provisional average. `career` is model_cache's { avg, first9, dbl_pct, darts };
// `dblDarts` is how many darts they've thrown at a double.
export function botLevel(career, prov, dblDarts = 0) {
  const c = careerOf({ p1: career, p1_prov: prov }, 1);
  const avg = Number(c?.avg) || 45;
  const typical = expectedDouble(avg);
  const real = parseFloat(career?.dbl_pct);
  const n = Number(dblDarts) || 0;
  const w = n / (n + DOUBLE_PRIOR);
  const dbl = Number.isFinite(real) ? typical + w * (real / 100 - typical) : typical;
  return { avg: Math.round(avg * 100) / 100, dbl: Math.max(DOUBLE_FLOOR, dbl) };
}

// Builds a bot that plays at `avg` with `dbl` (0-1) on the doubles.
const cache = new Map();
export function makeBot({ avg, dbl }) {
  const key = `${avg.toFixed(2)}:${dbl.toFixed(3)}`;
  if (cache.has(key)) return cache.get(key);
  const sdDouble = doubleSpread(dbl);
  // Bigger spread, lower average: halve the range until legs come out right.
  // 1,000 legs a step keeps the answer within about half a point; eleven
  // steps narrow the spread to a fraction of a millimetre.
  let lo = 3, hi = 140;
  for (let i = 0; i < 11; i++) {
    const mid = (lo + hi) / 2;
    if (averageOf({ sdScore: mid, sdDouble }, 1000, 11) > avg) lo = mid; else hi = mid;
  }
  const bot = { avg, dbl, sdDouble, sdScore: (lo + hi) / 2 };
  cache.set(key, bot);
  return bot;
}

// For checking a bot: its average over `legs` legs from 501.
export const testAverage = (bot, legs = 500, seed = 99) => averageOf(bot, legs, seed);
