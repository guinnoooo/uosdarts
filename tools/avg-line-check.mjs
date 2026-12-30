// Are the player average lines still in the right place? For every past
// player-match it compares what was thrown with the expected average (after
// MK.avgKeep pulls it to the middle, before MK.avgLine), by match length, and prints the middle result next to the
// current setting. Lines should sit at the middle result, so the overs and
// unders split about evenly.
//
//   node tools/avg-line-check.mjs model-data.json market-stats.txt
//
// The two files are the same ones tools/markets-eval.mjs reads.

import fs from 'fs';
import { MK, nightAvg } from '../static/js/markets.js';

const [file, statsFile] = process.argv.slice(2);
if (!file || !statsFile) { console.error('Usage: node tools/avg-line-check.mjs model-data.json market-stats.txt'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const stats = fs.readFileSync(statsFile, 'utf8').trim().split('\n').map(l => {
  const [t, , , L, , , , , a1, a2] = l.split('|');
  const ac = s => { if (!s) return null; const [, , , avg, darts] = s.split(',').map(Number); return { avg, darts }; };
  return { t, L: +L, act: [ac(a1), ac(a2)] };
});
if (stats.length !== data.length) throw new Error(`${data.length} matches but ${stats.length} stat lines: export both at the same time`);

const by = { 1: [], 2: [], 3: [] };
for (let i = 0; i < data.length; i++) {
  if (data[i].taken_at !== stats[i].t) throw new Error(`Line ${i + 1} doesn't match`);
  for (const n of [1, 2]) {
    const a = stats[i].act[n - 1];
    if (!a || !(a.darts >= 9)) continue;
    by[Math.min(3, stats[i].L)].push(a.avg - (nightAvg(data[i].features, n, stats[i].L) - MK.avgLine[Math.min(3, stats[i].L)]));
  }
}
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
console.log('first to   player-matches   middle result   current avgLine   difference');
for (const L of [1, 2, 3]) {
  const m = median(by[L]);
  console.log(`${L === 3 ? '3+' : L}`.padEnd(11) + String(by[L].length).padStart(14) + m.toFixed(2).padStart(16)
    + MK.avgLine[L].toFixed(2).padStart(18) + (m - MK.avgLine[L]).toFixed(2).padStart(13));
}
