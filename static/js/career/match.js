// A career match on the board: 501 (or 701), first to so many legs, or a set
// number of legs when `total` is given (so it can be drawn). You throw your
// own darts, either every one ('all') or only when you're on a finish
// ('fin'). Everyone else's darts are played out by DartBot at their real
// average and checkout rate. For pairs and trebles, partners take turns on
// each side.
//
// In 'all', every dart lands on the board as it's thrown, and a button plays
// out the rest of the leg. In 'fin' it goes like a Squad Battle: the
// scoring is played out at once, and the board only comes in when someone is
// on a finish.
//
// playMatch(root, options) draws it into root and calls onDone(result) at the
// end: { won, legs: [you, them], darts, points, oneEighties, best, bounces },
// where the darts and points are yours alone.

import { throwingGame, oddsOf, withPints, lookFor } from '../throwing.js?v=15';
import { checkout } from '../darts.js';
import { visit, botFor, ovrFromAvg, ovrFromDbl, bounceOf, THEIR_BOUNCE } from './engine.js?v=15';
import { esc } from '../db.js';

const wait = ms => new Promise(done => setTimeout(done, ms));

// level: your { avg, dbl } tonight, pints included. sway: how much more
// the hand wanders (1 is normal).
// For doubles and trebles, `partners` and `opps` give everyone on each side.
export function playMatch(root, { s, opp, opp2 = null, partner = null, partners = null, opps = null, legs = 3, total = 0, start = 501, mode = 'all', level, sway = 1, beers = 0, feel, title = '', from = [0, 0], onLeg = () => {}, onDone }) {
  partners = partners || (partner ? [partner] : []);
  opps = opps || [opp, ...(opp2 ? [opp2] : [])];
  const feelNow = withPints(feel, beers);
  const odds = oddsOf(feelNow);
  const card = { score: ovrFromAvg(level.avg), finish: ovrFromDbl(level.dbl, odds) };
  const mine = botFor(level);
  // Each side's throwers in turn: you (thrown by hand) then any partners.
  const sides = [[mine, ...partners.map(botFor)], opps.map(botFor)];
  const names = [[s.name, ...partners.map(p => p.name)], opps.map(p => p.name)];
  const sideName = i => names[i].join(' & ');
  const M = { legs: [...from], rem: [start, start], next: [0, 0], first: Math.random() < 0.5 ? 0 : 1, who: 0, darts: 0, points: 0, tons: 0, best: 0, bounces: 0, visit: [], show: [null, null], over: false, gen: 0 };
  M.who = M.first;
  const over = () => (total ? M.legs[0] + M.legs[1] >= total : M.legs[0] >= legs || M.legs[1] >= legs);
  const thrower = () => M.next[M.who] % sides[M.who].length;
  const onFinish = i => !!checkout(M.rem[i], 3);

  root.innerHTML = `<div class="cr-match">
    <p class="cr-mtitle">${esc(title)}</p>
    <div class="cr-score">
      <div data-side="0"><b>${esc(sideName(0))}</b><span class="cr-legs" data-legs="0">${M.legs[0]}</span><span class="cr-rem" data-rem="0">${start}</span></div>
      <div data-side="1"><b>${esc(sideName(1))}</b><span class="cr-legs" data-legs="1">${M.legs[1]}</span><span class="cr-rem" data-rem="1">${start}</span></div>
    </div>
    <p class="cr-fmt muted small">${total ? `${total} legs` : `First to ${legs}`} · ${start}${beers ? ` · ${beers} pint${beers > 1 ? 's' : ''} down` : ''}</p>
    <canvas class="cr-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw."></canvas>
    <p class="cr-say" data-say aria-live="polite"></p>
    <div class="cr-visit" data-visit></div>
    <p class="cr-sims"><button class="tc-btn small" data-leg>Sim to the end of this leg</button><button class="tc-btn small" data-skip>Sim the rest of the match</button></p>
  </div>`;
  const $ = q => root.querySelector(q);
  const say = (t, cls = '') => { $('[data-say]').textContent = t; $('[data-say]').className = `cr-say ${cls}`; };
  let ready = true;
  const game = throwingGame($('canvas'), { ovr: card.score, feel: feelNow, onThrow: landed, onState: st => { ready = st === 'ready'; $('canvas')?.classList.toggle('aiming', st === 'aim'); }, bounce: () => Math.random() < bounceOf(s), look: s.me?.look || {}, fav: s.me?.fav || null });
  game.lock(true);
  // Anything waiting checks it's still the same turn: a button that plays
  // things out moves the match on, and whatever was in progress stops.
  const stale = gen => gen !== M.gen || M.over;
  // The board only takes another dart once the last one has landed.
  const settled = async gen => { while (!ready && !stale(gen)) await wait(40); };

  function paint() {
    [0, 1].forEach(i => {
      $(`[data-legs="${i}"]`).textContent = M.legs[i];
      $(`[data-rem="${i}"]`).textContent = M.show[i] ?? M.rem[i];
      $(`[data-side="${i}"]`).classList.toggle('on', M.who === i && !M.over);
    });
    $('[data-visit]').innerHTML = M.visit.map(d => `<span${d.bounce ? ' class="out"' : ''}>${esc(d.label)}</span>`).join('');
  }

  // Counts a finished visit: the score, and your figures if it was yours.
  function count(i, k, v) {
    M.next[i]++;
    if (i === 0 && k === 0) {
      M.darts += v.darts.length;
      M.bounces += v.darts.filter(d => d.bounce).length;
      if (!v.bust) M.points += v.scored;
      if (v.scored === 180) M.tons++;
      if (v.out) M.best = Math.max(M.best, v.scored);
    }
    if (!v.bust) M.rem[i] -= v.scored;
  }
  function newLeg() {
    M.rem = [start, start];
    M.next = [0, 0];
    M.first = 1 - M.first;
    M.who = M.first;
    M.visit = [];
    M.show = [null, null];
  }
  // Plays visits out at once, without the board, while `until()` holds.
  // With oneLeg it stops when a leg is won.
  function quick(until, oneLeg = false) {
    for (let guard = 0; guard < 5000 && !over() && until(); guard++) {
      const i = M.who, k = thrower();
      const v = visit(sides[i][k], M.rem[i], i === 0 && k === 0 ? bounceOf(s) : THEIR_BOUNCE, i === 0 && k === 0 ? s.me?.fav || null : null);
      count(i, k, v);
      if (M.rem[i] === 0) { M.legs[i]++; onLeg([...M.legs]); if (over()) return; newLeg(); if (oneLeg) return; } else M.who = 1 - i;
    }
  }

  // Whose go it is now, and what happens. No routes are shown: working out
  // the finish is part of the game.
  async function next() {
    if (M.over) return;
    if (over()) { finish(); return; }
    // Key moments: everything is played out except your finishes of 100 or
    // more, and the finishes in a leg that could decide the match.
    // Finishes only: nothing is shown until someone's on a finish.
    // Once either side is on a finish, every visit is shown, yours included,
    // so you can see where the leg is.
    if (mode === 'fin' && !onFinish(0) && !onFinish(1)) {
      quick(() => !onFinish(0) && !onFinish(1), true);
      paint();
      if (over()) { finish(); return; }
    }
    paint();
    const k = thrower();
    if (M.who === 1 || k > 0 || (mode === 'fin' && !onFinish(0))) { await played(M.who, k); return; }
    M.visit = [];
    game.setCard(onFinish(0) ? card.finish : card.score, feelNow);
    game.lock(false);
    say(`You need ${M.rem[0]}`);
    paint();
  }

  // Someone else's visit, with each dart landing in turn.
  async function played(i, k) {
    const gen = M.gen;
    game.lock(true);
    const me = i === 0 && k === 0;
    const v = visit(sides[i][k], M.rem[i], me ? bounceOf(s) : THEIR_BOUNCE, me ? s.me?.fav || null : null);
    const who = me ? 'You' : names[i][k];
    say(mode !== 'all' ? `${who} ${me ? 'need' : 'needs'} ${M.rem[i]}` : `${who} to throw`);
    M.visit = [];
    paint();
    for (const d of v.darts) {
      await wait(400);
      await settled(gen);
      if (stale(gen)) return;
      // Everyone throws their own darts: yours as you set them, everyone
      // else's picked for them.
      game.theirs(d.x, d.y, !!d.bounce, i === 0, me ? null : lookFor(who));
      await wait(480);
      if (stale(gen)) return;
      M.visit.push(d);
      const so = M.rem[i] - M.visit.reduce((t, x) => t + x.v, 0);
      M.show[i] = so >= 0 && so !== 1 ? so : M.rem[i];
      paint();
    }
    await settled(gen);
    if (stale(gen)) return;
    M.show[i] = null;
    count(i, k, v);
    const bounced = v.darts.some(d => d.bounce) ? ' (one bounced out)' : '';
    say(v.out ? `${who} checked out ${v.scored}` : v.bust ? `Bust${bounced}` : `${v.scored} scored${bounced}`, v.out ? (i ? 'bad' : 'good') : '');
    await wait(900);
    if (stale(gen)) return;
    game.clear();
    if (v.out) { legOver(i); return; }
    M.who = 1 - i;
    next();
  }

  // One of your darts has landed.
  async function landed(hit) {
    if (M.who !== 0 || thrower() !== 0 || M.over) return;
    const gen = M.gen;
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
    const v = { darts: M.visit, scored: bust ? 0 : M.rem[0] - left, bust, out };
    count(0, 0, v);
    say(out ? `Checked out ${v.scored}!` : bust ? 'Bust' : hit.bounce ? `Bounced out. ${v.scored} scored` : `${v.scored}`, out ? 'good' : bust || hit.bounce ? 'bad' : '');
    paint();
    await wait(1000);
    if (stale(gen)) return;
    game.clear();
    if (out) { legOver(0); return; }
    M.who = 1;
    next();
  }

  function legOver(i) {
    M.legs[i]++;
    onLeg([...M.legs]);
    paint();
    if (over()) { finish(); return; }
    newLeg();
    say(`${i ? sideName(1) : partners.length ? 'Your side' : 'You'} won the leg. ${M.legs[0]}–${M.legs[1]}`, i ? 'bad' : 'good');
    const gen = M.gen;
    setTimeout(() => { if (!stale(gen)) next(); }, 1300);
  }

  function finish() {
    if (M.over) return;
    M.over = true;
    game.lock(true);
    paint();
    const won = M.legs[0] > M.legs[1], drew = M.legs[0] === M.legs[1];
    say(drew ? `Drawn ${M.legs[0]}–${M.legs[1]}` : won ? `You won ${M.legs[0]}–${M.legs[1]}` : `You lost ${M.legs[0]}–${M.legs[1]}`, drew ? '' : won ? 'good' : 'bad');
    $('.cr-skip')?.remove();
    setTimeout(() => { game.destroy(); onDone(result()); }, 1400);
  }
  const result = () => ({ won: M.legs[0] > M.legs[1], legs: [...M.legs], darts: [M.darts, 0], points: [M.points, 0], oneEighties: M.tons, best: M.best, bounces: M.bounces });

  // Stops whatever's in progress: a half-thrown visit of yours doesn't count.
  function interrupt() {
    M.gen++;
    game.lock(true);
    game.reset();
    M.visit = [];
    M.show = [null, null];
  }
  // Plays out the rest of this leg, then carries on with the next one.
  $('[data-leg]')?.addEventListener('click', () => {
    if (M.over) return;
    interrupt();
    const before = [...M.legs];
    quick(() => true, true);
    paint();
    if (over()) { finish(); return; }
    const won = M.legs[0] > before[0];
    say(`${won ? (partners.length ? 'Your side' : 'You') : sideName(1)} won the leg. ${M.legs[0]}–${M.legs[1]}`, won ? 'good' : 'bad');
    const gen = M.gen;
    setTimeout(() => { if (!stale(gen)) next(); }, 1300);
  });
  // Plays out the rest of the match.
  $('[data-skip]').addEventListener('click', () => {
    if (M.over) return;
    interrupt();
    quick(() => true);
    finish();
  });

  next();
  return { leave() { M.gen++; M.over = true; game.destroy(); } };
}
