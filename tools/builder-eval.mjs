// How well are bet builders (static/js/builder.js) priced?
//
//   node tools/builder-eval.mjs builder-data.json
//
// builder-data.json is the result of supabase/builder-eval-export.sql: every
// finished match with what was known before it and each visit thrown. For each
// match it prices the markets that only builders have, then a spread of random
// bet builders, and compares them with what happened.

import fs from 'fs';
import { matchBook, cameIn, outcomeOf } from '../static/js/builder.js';
import { matchPrices, fewDarts, decimalOf } from '../static/js/prices.js';

const all = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).filter(m => m.legs?.every(l => l[2]) && !fewDarts(m.f));

// A real match in the shape the markets settle on.
function played(m) {
  const g = { legs: [m.l1, m.l2], first: m.legs[0][1], tons: [0, 0], x140: 0, x180: 0, out: [0, 0], best: 999, ton1: 0 };
  const pts = [0, 0], thrown = [0, 0];
  for (const [, , visits] of m.legs) {
    const used = [0, 0];
    for (const v of visits.split(' ')) {
      const [who, score, darts, rem] = v.split(':').map(x => parseInt(x)), p = who - 1;
      pts[p] += score; thrown[p] += darts; used[p] += darts;
      if (score >= 100) { g.tons[p]++; g.ton1 ||= who; if (score >= 140) g.x140++; if (score === 180) g.x180++; }
      if (rem === 0) { g.out[p] = Math.max(g.out[p], score); g.best = Math.min(g.best, used[p]); }
    }
  }
  g.avg = [0, 1].map(k => Math.round((thrown[k] ? pts[k] / thrown[k] * 3 : 0) * 100) / 100);
  return g;
}

let seed = 7;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const NEW = ['hc', 'co', 'best', 'hiavg', 'most', 'ton1', 'x140'];
const singles = {}, builders = {}, bands = {};
let refused = 0, tried = 0, ms = 0;
const add = (t, k, p, price, won) => {
  const r = (t[k] ??= { n: 0, p: 0, won: 0, back: 0, imp: 0 });
  r.n++; r.p += p; r.won += won ? 1 : 0; r.back += won ? decimalOf(price) : 0; r.imp += 1 / decimalOf(price);
};
for (const m of all) {
  const row = { player1_id: 1, player2_id: 2, legs_to_win: m.L, start_score: 501 }, names = ['P1', 'P2'];
  const t0 = performance.now();
  const wp = matchPrices(m.f, row), book = matchBook(m.f, row, m.figs, names, wp);
  ms += performance.now() - t0;
  const real = played(m), picks = [];
  for (const pick of ['1', '2']) picks.push({ market: 'win', pick });
  for (const mk of book.markets) {
    for (const at of [mk, ...(mk.lines ?? []).filter(x => x.line !== mk.line)]) {
      for (const [i, o] of at.outcomes.entries()) {
        const s = { market: mk.key, pick: o.pick, line: at.line ?? null, fav: mk.fav };
        picks.push(s);
        if (NEW.includes(mk.key)) add(singles, `${mk.key} ${mk.three ? o.pick : i ? 'under/no' : 'over/yes'}`, o.p, o.price, cameIn(s, real));
        else if (at !== mk) add(singles, `${mk.key.replace(/[12]$/, '')} other ${i ? 'under' : 'over'}`, o.p, o.price, cameIn(s, real));
      }
    }
  }
  for (const size of [2, 2, 2, 3, 3, 4, 5]) for (let k = 0; k < 12; k++) {
    const set = [];
    while (set.length < Math.min(size, book.markets.length)) { const s = picks[Math.floor(rand() * picks.length)]; if (!set.some(x => x.market === s.market)) set.push(s); }
    const r = book.price(set);
    tried++;
    if (r.error) { refused++; continue; }
    const multiplied = set.reduce((t, s) => t * outcomeOf(book.markets, s, names, wp).decimal, 1);
    const won = set.every(s => cameIn(s, real));
    add(builders, `${size} picks`, r.chance, r.price, won);
    builders[`${size} picks`].multi = (builders[`${size} picks`].multi ?? 0) + (won ? multiplied : 0);
    const d = r.decimal, band = d < 2 ? 'under Evens' : d < 4 ? 'Evens to 3/1' : d < 8 ? '3/1 to 7/1' : d < 21 ? '7/1 to 20/1' : 'over 20/1';
    add(bands, band, r.chance, r.price, won);
  }
}
const pc = x => `${(100 * x).toFixed(1)}%`;
console.log(`${all.length} matches, ${(ms / all.length).toFixed(0)} ms each to price\n`);
console.log('market               bets    chance given   came in   kept by the book');
for (const [k, r] of Object.entries(singles)) console.log(k.padEnd(18), String(r.n).padStart(6), pc(r.p / r.n).padStart(12), pc(r.won / r.n).padStart(11), pc(1 - r.back / r.n).padStart(12));
console.log(`\nrandom bet builders (${pc(refused / tried)} refused: can't win, or a pick adds nothing)`);
console.log('                     bets   price says  true chance   came in   kept by the book   if the odds were just multiplied');
for (const [k, r] of [...Object.entries(builders), ...Object.entries(bands)]) {
  console.log(k.padEnd(18), String(r.n).padStart(6), pc(r.imp / r.n).padStart(10), pc(r.p / r.n).padStart(11), pc(r.won / r.n).padStart(10), pc(1 - r.back / r.n).padStart(12), r.multi == null ? '' : pc(1 - r.multi / r.n).padStart(22));
}
