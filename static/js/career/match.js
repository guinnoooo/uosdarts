// A career match on the board: 501, first to so many legs, or a set number
// of legs when `total` is given (so it can be drawn). You throw your own
// darts, either every one ('all') or only when you're on a finish ('fin',
// with your scoring played out for you). Everyone else's darts are played
// out by DartBot at their real average and checkout rate, and land on the
// board as they go. For pairs, partners take turns on each side.
//
// playMatch(root, options) draws it into root and calls onDone(result) at the
// end: { won, legs: [you, them], darts, points, oneEighties, best, bounces },
// where the darts and points are yours alone.

import { throwingGame, oddsOf } from '../throwing.js';
import { checkout } from '../darts.js';
import { visit, botFor, ovrFromAvg, ovrFromDbl, bounceOf, THEIR_BOUNCE } from './engine.js?v=5';
import { esc } from '../db.js';

const wait = ms => new Promise(done => setTimeout(done, ms));

// level: your { avg, dbl } tonight, pints included. sway: how much more
// the hand wanders (1 is normal).
// For doubles and trebles, `partners` and `opps` give everyone on each side.
export function playMatch(root, { s, opp, opp2 = null, partner = null, partners = null, opps = null, legs = 3, total = 0, start = 501, mode = 'all', level, sway = 1, beers = 0, feel, title = '', onDone }) {
  partners = partners || (partner ? [partner] : []);
  opps = opps || [opp, ...(opp2 ? [opp2] : [])];
  const feelNow = sway === 1 ? feel : { ...feel, sway: feel.sway.map(v => v * sway) };
  const odds = oddsOf(feelNow);
  const card = { score: ovrFromAvg(level.avg), finish: ovrFromDbl(level.dbl, odds) };
  const mine = botFor(level);
  // Each side's throwers in turn: you (null, thrown by hand) then a partner.
  const sides = [[null, ...partners.map(botFor)], opps.map(botFor)];
  const names = [[s.name, ...partners.map(p => p.name)], opps.map(p => p.name)];
  const sideName = i => names[i].filter(Boolean).join(' & ');
  partner = partners[0] || null;
  const M = { legs: [0, 0], rem: [start, start], next: [0, 0], first: Math.random() < 0.5 ? 0 : 1, who: 0, darts: 0, points: 0, tons: 0, best: 0, bounces: 0, visit: [], show: [null, null], over: false, left: false };
  M.who = M.first;
  const over = () => (total ? M.legs[0] + M.legs[1] >= total : M.legs[0] >= legs || M.legs[1] >= legs);
  const thrower = () => M.next[M.who] % sides[M.who].length;

  root.innerHTML = `<div class="cr-match">
    <p class="cr-mtitle">${esc(title)}</p>
    <div class="cr-score">
      <div data-side="0"><b>${esc(sideName(0))}</b><span class="cr-legs" data-legs="0">0</span><span class="cr-rem" data-rem="0">${start}</span></div>
      <div data-side="1"><b>${esc(sideName(1))}</b><span class="cr-legs" data-legs="1">0</span><span class="cr-rem" data-rem="1">${start}</span></div>
    </div>
    <p class="cr-fmt muted small">${total ? `${total} legs` : `First to ${legs}`} · ${start}${beers ? ` · ${beers} pint${beers > 1 ? 's' : ''} down` : ''}</p>
    <canvas class="cr-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw."></canvas>
    <p class="cr-say" data-say aria-live="polite"></p>
    <div class="cr-visit" data-visit></div>
    <p class="cr-skip"><button class="tc-linkbtn" data-skip>Play out the rest</button></p>
  </div>`;
  const $ = q => root.querySelector(q);
  const say = (t, cls = '') => { $('[data-say]').textContent = t; $('[data-say]').className = `cr-say ${cls}`; };
  let ready = true;
  const game = throwingGame($('canvas'), { ovr: card.score, feel: feelNow, onThrow: landed, onState: st => { ready = st === 'ready'; $('canvas')?.classList.toggle('aiming', st === 'aim'); }, bounce: () => Math.random() < bounceOf(s) });
  // The board only takes another dart once the last one has landed and the
  // view has settled.
  const settled = async () => { while (!ready && !M.left) await wait(40); };
  game.lock(true);

  function paint() {
    [0, 1].forEach(i => {
      $(`[data-legs="${i}"]`).textContent = M.legs[i];
      $(`[data-rem="${i}"]`).textContent = M.show[i] ?? M.rem[i];
      $(`[data-side="${i}"]`).classList.toggle('on', M.who === i && !M.over);
    });
    $('[data-visit]').innerHTML = M.visit.map(d => `<span${d.bounce ? ' class="out"' : ''}>${esc(d.label)}</span>`).join('');
  }

  // Whose go it is now, and what happens. No routes are shown: working out
  // the finish is part of the game.
  async function next() {
    if (M.over || M.left) return;
    paint();
    const k = thrower();
    if (M.who === 1) { await played(sides[1][k], 1, k, false); return; }
    if (k === 1) { await played(sides[0][1], 0, k, false); return; }
    const onFinish = !!checkout(M.rem[0], 3);
    if (mode === 'fin' && !onFinish) { await played(mine, 0, 0, true); return; }
    M.visit = [];
    game.setCard(onFinish ? card.finish : card.score, feelNow);
    game.lock(false);
    say(`You need ${M.rem[0]}`);
    paint();
  }

  // A visit played out for someone, with each dart landing in turn.
  async function played(bot, i, k, yours) {
    game.lock(true);
    const v = visit(bot, M.rem[i], yours ? bounceOf(s) : THEIR_BOUNCE);
    const who = names[i][k] || sideName(i);
    say(yours ? 'Your scoring, played out' : `${who} to throw`);
    M.visit = [];
    paint();
    for (const d of v.darts) {
      if (M.left) return;
      await wait(yours ? 250 : 400);
      await settled();
      if (M.left) return;
      game.theirs(d.x, d.y, !!d.bounce);
      await wait(480);
      M.visit.push(d);
      // The score at the top counts down dart by dart.
      const so = M.rem[i] - M.visit.reduce((t, x) => t + x.v, 0);
      M.show[i] = so >= 0 && so !== 1 ? so : M.rem[i];
      paint();
    }
    await settled();
    M.show[i] = null;
    M.next[i]++;
    if (yours) { M.darts += v.darts.length; M.bounces += v.darts.filter(d => d.bounce).length; if (!v.bust) M.points += v.scored; if (v.scored === 180) M.tons++; }
    if (!v.bust) M.rem[i] -= v.scored;
    const bounced = v.darts.some(d => d.bounce) ? ' (one bounced out)' : '';
    say(v.out ? `${yours ? 'You' : who} checked out ${v.scored}` : v.bust ? `Bust${bounced}` : `${v.scored} scored${bounced}`, v.out ? (i ? 'bad' : 'good') : '');
    await wait(900);
    if (M.left) return;
    game.clear();
    if (v.out) { if (yours) M.best = Math.max(M.best, v.scored); legOver(i); return; }
    M.who = 1 - i;
    next();
  }

  // One of your darts has landed.
  async function landed(hit) {
    if (M.who !== 0 || M.over) return;
    M.visit.push(hit);
    const left = M.rem[0] - M.visit.reduce((t, d) => t + d.v, 0);
    M.show[0] = left >= 0 && left !== 1 ? left : M.rem[0];
    paint();
    const out = left === 0 && hit.dbl, bust = !out && left < 2;
    if (!out && !bust && M.visit.length < 3) {
      game.setCard(checkout(left, 3 - M.visit.length) ? card.finish : card.score, feelNow);
      say(hit.bounce ? `Bounced out. ${left} left` : `${left} left`, hit.bounce ? 'bad' : '');
      return;
    }
    game.lock(true);
    M.show[0] = null;
    const scored = bust ? 0 : M.rem[0] - left;
    M.darts += M.visit.length;
    M.bounces += M.visit.filter(d => d.bounce).length;
    M.next[0]++;
    if (!bust) { M.points += scored; M.rem[0] = left; }
    if (scored === 180) M.tons++;
    say(out ? `Checked out ${scored}!` : bust ? 'Bust' : hit.bounce ? `Bounced out. ${scored} scored` : `${scored}`, out ? 'good' : bust || hit.bounce ? 'bad' : '');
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
    if (over()) { finish(); return; }
    M.rem = [start, start];
    M.next = [0, 0];
    M.first = 1 - M.first;
    M.who = M.first;
    M.visit = [];
    say(`${i ? sideName(1) : partner ? 'Your pair' : 'You'} won the leg. ${M.legs[0]}–${M.legs[1]}`, i ? 'bad' : 'good');
    setTimeout(next, 1300);
  }

  function finish() {
    M.over = true;
    game.lock(true);
    paint();
    const won = M.legs[0] > M.legs[1], drew = M.legs[0] === M.legs[1];
    say(drew ? `Drawn ${M.legs[0]}–${M.legs[1]}` : won ? `You won ${M.legs[0]}–${M.legs[1]}` : `You lost ${M.legs[0]}–${M.legs[1]}`, drew ? '' : won ? 'good' : 'bad');
    $('[data-skip]')?.remove();
    setTimeout(() => { game.destroy(); onDone(result()); }, 1400);
  }
  const result = () => ({ won: M.legs[0] > M.legs[1], legs: [...M.legs], darts: [M.darts, 0], points: [M.points, 0], oneEighties: M.tons, best: M.best, bounces: M.bounces });

  // Plays the rest out: this leg from where it is, then the legs left.
  $('[data-skip]').addEventListener('click', () => {
    if (M.over) return;
    M.left = true;
    game.lock(true);
    for (let guard = 0; guard < 5000 && !over(); guard++) {
      const i = M.who, k = thrower(), yours = i === 0 && k === 0;
      const v = visit(yours ? mine : sides[i][k], M.rem[i], yours ? bounceOf(s) : THEIR_BOUNCE);
      M.next[i]++;
      if (yours) { M.darts += v.darts.length; M.bounces += v.darts.filter(d => d.bounce).length; if (!v.bust) M.points += v.scored; if (v.scored === 180) M.tons++; if (v.out) M.best = Math.max(M.best, v.scored); }
      if (!v.bust) M.rem[i] -= v.scored;
      if (M.rem[i] === 0) {
        M.legs[i]++;
        M.rem = [start, start];
        M.next = [0, 0];
        M.first = 1 - M.first;
        M.who = M.first;
      } else M.who = 1 - i;
    }
    M.left = false;
    finish();
  });

  next();
  return { leave() { M.left = true; game.destroy(); } };
}
