// Practice drills, thrown by hand on a practice day. Each gives a score, and
// the better it is for your level, the more the session is worth:
//   scoring: nine darts at the treble 20s, points scored
//   doubles: twelve darts, each at a double picked for you, doubles hit
//   checkouts: three finishes from 41 to 100, six darts at each, finishes made
//
// runDrill(root, options) draws it into root and calls onDone(score).

import { throwingGame, oddsOf } from '../throwing.js';
import { checkout } from '../darts.js';
import { yourLevel, ovrFromAvg, ovrFromDbl, bounceOf, DRILLS } from './engine.js';

const wait = ms => new Promise(done => setTimeout(done, ms));
const DOUBLES = [...Array.from({ length: 20 }, (_, i) => `D${i + 1}`), 'Bull'];

export function runDrill(root, { s, kind, feel, onDone }) {
  const lvl = yourLevel(s), odds = oddsOf(feel);
  const card = { score: ovrFromAvg(lvl.avg), finish: ovrFromDbl(lvl.dbl, odds) };
  const D = { n: 0, score: 0, darts: [], want: null, rem: 0, from: 0, used: 0, fin: 0, done: false };
  const total = { scoring: 9, doubles: 12, checkouts: 18 }[kind];

  root.innerHTML = `<div class="cr-match cr-drill">
    <p class="cr-mtitle">Practice: ${DRILLS[kind].name}</p>
    <p class="cr-drill-how">${DRILLS[kind].text}</p>
    <div class="cr-drill-score"><span data-left></span><b data-score>0</b></div>
    <canvas class="cr-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw."></canvas>
    <p class="cr-say" data-say aria-live="polite"></p>
    <div class="cr-visit" data-visit></div>
  </div>`;
  const $ = q => root.querySelector(q);
  const say = (t, cls = '') => { $('[data-say]').textContent = t; $('[data-say]').className = `cr-say ${cls}`; };
  const game = throwingGame($('canvas'), { ovr: kind === 'scoring' ? card.score : card.finish, feel, onThrow: landed, onState: st => $('canvas')?.classList.toggle('aiming', st === 'aim'), bounce: () => Math.random() < bounceOf(s) });

  function paint() {
    $('[data-score]').textContent = kind === 'scoring' ? D.score : `${D.score} ${kind === 'doubles' ? 'hit' : 'out'}`;
    $('[data-left]').textContent = kind === 'checkouts' ? `Finish ${Math.min(3, D.fin + 1)} of 3 · ${6 - D.used} darts left at it` : `${total - D.n} dart${total - D.n === 1 ? '' : 's'} left`;
    $('[data-visit]').innerHTML = D.darts.map(d => `<span${d.bounce ? ' class="out"' : ''}>${d.label}</span>`).join('');
  }

  // What's asked of the next dart.
  function ask() {
    if (kind === 'scoring') say('Aim for the treble 20s');
    if (kind === 'doubles') { D.want = DOUBLES[Math.floor(Math.random() * DOUBLES.length)]; say(`Hit ${D.want === 'Bull' ? 'the bull' : D.want}`); }
    if (kind === 'checkouts') { game.setCard(checkout(D.rem, 3) ? card.finish : card.score, feel); say(D.used ? `${D.rem} left` : `Check out ${D.rem}`); }
    paint();
  }
  const newFinish = () => { D.rem = D.from = 41 + Math.floor(Math.random() * 60); D.used = 0; };

  // Clears the board between visits.
  async function nextVisit() {
    game.lock(true);
    await wait(800);
    game.clear();
    D.darts = [];
    game.lock(false);
    ask();
  }

  async function landed(hit) {
    if (D.done) return;
    D.n++;
    D.darts.push(hit);
    if (kind === 'scoring') {
      D.score += hit.v;
      paint();
      if (D.n >= total) { finish(); return; }
      if (D.darts.length === 3) await nextVisit();
      return;
    }
    if (kind === 'doubles') {
      const ok = !hit.bounce && hit.label === D.want;
      if (ok) D.score++;
      say(ok ? 'Hit' : hit.bounce ? 'Bounced out' : `Missed: ${hit.label}`, ok ? 'good' : 'bad');
      paint();
      if (D.n >= total) { finish(); return; }
      if (D.darts.length === 3) await nextVisit(); else { await wait(500); ask(); }
      return;
    }
    // Checkouts: a bust loses the rest of the visit and puts the score back.
    D.used++;
    const left = D.rem - hit.v;
    let visitOver = D.darts.length === 3, finishOver = false;
    if (left === 0 && hit.dbl) { D.score++; finishOver = true; say('Checked out', 'good'); }
    else if (left < 2) { D.rem = D.from; D.used = Math.min(6, D.used + 3 - D.darts.length); visitOver = true; say('Bust', 'bad'); }
    else D.rem = left;
    if (!finishOver && D.used >= 6) { finishOver = true; say('Out of darts for that one', 'bad'); }
    paint();
    if (finishOver) {
      D.fin++;
      if (D.fin >= 3) { finish(); return; }
      newFinish();
      await nextVisit();
    } else if (visitOver) { D.from = D.rem; await nextVisit(); }
    else ask();
  }

  async function finish() {
    D.done = true;
    game.lock(true);
    say(kind === 'scoring' ? `${D.score} in nine darts` : kind === 'doubles' ? `${D.score} of 12 doubles hit` : `${D.score} of 3 finishes made`, 'good');
    await wait(1400);
    game.destroy();
    onDone(D.score);
  }

  if (kind === 'checkouts') newFinish();
  ask();
  return { leave() { D.done = true; game.destroy(); } };
}
