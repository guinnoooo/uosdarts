// A career match on the board: 501 (or 701), first to so many legs. You throw
// your own darts, either every one ('all') or only when you're on a finish
// ('fin', with your scoring played out for you). The other player's darts
// are played out by DartBot at their real average and checkout rate, and
// land on the board as they go.
//
// playMatch(root, options) draws it into root and calls onDone(result) at the
// end: { won, legs: [you, them], darts, points, oneEighties, best }.

import { throwingGame, oddsOf } from '../throwing.js';
import { checkout } from '../darts.js';
import { visit, botFor, yourLevel } from './engine.js';
import { esc } from '../db.js';

// Your level as a card rating, for how the ring feels: the average for
// scoring darts, and the checkout rate for darts at a finish.
const ovrFromAvg = a => 50 + ((a * 1.1 - 70) / 0.6 + 37) * 50 / 59;
function ovrFromDbl(d, odds) {
  const i = odds.d.findIndex(p => p >= d);
  return i < 0 ? 100 : 50 + i;
}

const wait = ms => new Promise(done => setTimeout(done, ms));

export function playMatch(root, { s, opp, legs, start = 501, mode = 'all', beers = 0, feel, title = '', onDone }) {
  const you = yourLevel(s, beers), odds = oddsOf(feel);
  const mine = botFor(you), theirs = botFor(opp);
  const card = { score: ovrFromAvg(you.avg), finish: ovrFromDbl(you.dbl, odds) };
  const M = { legs: [0, 0], rem: [start, start], first: Math.random() < 0.5 ? 0 : 1, who: 0, darts: [0, 0], points: [0, 0], tons: 0, best: 0, visit: [], busy: false, over: false, left: false };
  M.who = M.first;

  root.innerHTML = `<div class="cr-match">
    <p class="cr-mtitle">${esc(title)}</p>
    <div class="cr-score">
      <div data-side="0"><b>${esc(s.name)}</b><span class="cr-legs" data-legs="0">0</span><span class="cr-rem" data-rem="0">${start}</span></div>
      <div data-side="1"><b>${esc(opp.name)}</b><span class="cr-legs" data-legs="1">0</span><span class="cr-rem" data-rem="1">${start}</span></div>
    </div>
    <p class="cr-fmt muted small">First to ${legs} · ${start}${beers ? ` · ${beers} pint${beers > 1 ? 's' : ''} down` : ''}</p>
    <canvas class="cr-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw."></canvas>
    <p class="cr-say" data-say aria-live="polite"></p>
    <div class="cr-visit" data-visit></div>
    <p class="cr-skip"><button class="tc-linkbtn" data-skip>Play out the rest</button></p>
  </div>`;
  const $ = q => root.querySelector(q);
  const say = (t, cls = '') => { $('[data-say]').textContent = t; $('[data-say]').className = `cr-say ${cls}`; };
  const game = throwingGame($('canvas'), { ovr: card.score, feel, onThrow: landed, onState: st => $('canvas')?.classList.toggle('aiming', st === 'aim') });
  game.lock(true);

  function paint() {
    [0, 1].forEach(i => {
      $(`[data-legs="${i}"]`).textContent = M.legs[i];
      $(`[data-rem="${i}"]`).textContent = M.rem[i];
      $(`[data-side="${i}"]`).classList.toggle('on', M.who === i && !M.over);
    });
    $('[data-visit]').innerHTML = M.visit.map(d => `<span>${esc(d.label)}</span>`).join('');
  }

  // Whose go it is now, and what happens.
  async function next() {
    if (M.over || M.left) return;
    paint();
    if (M.who === 1) { await played(theirs, 1); return; }
    const route = checkout(M.rem[0], 3);
    if (mode === 'fin' && !route) { await played(mine, 0); return; }
    // Your darts: the ring is your finishing when you're on a checkout.
    M.visit = [];
    game.setCard(route ? card.finish : card.score, feel);
    game.lock(false);
    say(route ? `You need ${M.rem[0]}: ${route.join(' ')}` : `You need ${M.rem[0]}`);
    paint();
  }

  // A visit played out for someone, with each dart landing in turn.
  async function played(bot, i) {
    M.busy = true;
    game.lock(true);
    const v = visit(bot, M.rem[i]);
    say(i ? `${opp.name} to throw` : 'Your scoring, played out');
    M.visit = [];
    for (const d of v.darts) {
      if (M.left) return;
      await wait(i ? 650 : 420);
      game.theirs(d.x, d.y);
      M.visit.push(d);
      paint();
    }
    M.darts[i] += v.darts.length;
    if (!v.bust) { M.points[i] += v.scored; M.rem[i] -= v.scored; }
    if (i === 0 && v.scored === 180) M.tons++;
    say(v.out ? `${i ? opp.name : 'You'} checked out ${v.scored}` : v.bust ? 'Bust' : `${v.scored} scored`, v.out ? (i ? 'bad' : 'good') : '');
    await wait(900);
    if (M.left) return;
    game.clear();
    M.busy = false;
    if (v.out) { if (i === 0) M.best = Math.max(M.best, v.scored); legOver(i); return; }
    M.who = 1 - i;
    next();
  }

  // One of your darts has landed.
  async function landed(hit) {
    if (M.who !== 0 || M.over) return;
    M.visit.push(hit);
    const left = M.rem[0] - M.visit.reduce((t, d) => t + d.v, 0);
    paint();
    const out = left === 0 && hit.dbl, bust = !out && left < 2;
    if (!out && !bust && M.visit.length < 3) {
      const route = checkout(left, 3 - M.visit.length);
      game.setCard(route ? card.finish : card.score, feel);
      say(route ? `${left}: ${route.join(' ')}` : `${left} left`);
      return;
    }
    game.lock(true);
    const scored = bust ? 0 : M.rem[0] - left;
    M.darts[0] += M.visit.length;
    if (!bust) { M.points[0] += scored; M.rem[0] = left; }
    if (scored === 180) M.tons++;
    say(out ? `Checked out ${scored}!` : bust ? 'Bust' : `${scored}`, out ? 'good' : bust ? 'bad' : '');
    paint();
    await wait(1000);
    if (M.left) return;
    game.clear();
    if (out) { M.best = Math.max(M.best, scored); legOver(0); return; }
    M.who = 1;
    next();
  }

  function legOver(i) {
    M.legs[i]++;
    paint();
    if (M.legs[i] >= legs) { finish(); return; }
    M.rem = [start, start];
    M.first = 1 - M.first;
    M.who = M.first;
    M.visit = [];
    say(`${i ? opp.name : 'You'} won the leg. ${M.legs[0]}–${M.legs[1]}`, i ? 'bad' : 'good');
    setTimeout(next, 1300);
  }

  function finish() {
    M.over = true;
    game.lock(true);
    paint();
    const won = M.legs[0] > M.legs[1];
    say(won ? `You won ${M.legs[0]}–${M.legs[1]}` : `You lost ${M.legs[0]}–${M.legs[1]}`, won ? 'good' : 'bad');
    $('[data-skip]').remove();
    setTimeout(() => { game.destroy(); onDone(result()); }, 1400);
  }
  const result = () => ({ won: M.legs[0] > M.legs[1], legs: [...M.legs], darts: [...M.darts], points: [...M.points], oneEighties: M.tons, best: M.best });

  // Plays the rest out: this leg from where it is, then the legs left.
  $('[data-skip]').addEventListener('click', () => {
    if (M.over) return;
    M.left = true;
    game.lock(true);
    let who = M.who;
    for (let guard = 0; guard < 5000 && M.legs[0] < legs && M.legs[1] < legs; guard++) {
      const v = visit(who ? theirs : mine, M.rem[who]);
      M.darts[who] += v.darts.length;
      if (!v.bust) { M.points[who] += v.scored; M.rem[who] -= v.scored; }
      if (who === 0 && v.scored === 180) M.tons++;
      if (M.rem[who] === 0) {
        if (who === 0) M.best = Math.max(M.best, v.scored);
        M.legs[who]++;
        M.rem = [start, start];
        M.first = 1 - M.first;
        who = M.first;
      } else who = 1 - who;
    }
    M.left = false;
    finish();
  });

  next();
  return { leave() { M.left = true; game.destroy(); } };
}
