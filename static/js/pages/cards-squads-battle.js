// Playing a Squad Battle. You pick someone, throw for the bull against their
// best player, and then the database plays the scoring out (squad_dart) and
// stops each time your side is on a finish for you to throw it. Every dart is
// sent as it lands, so a reload carries on from where it was.
//
// Only loaded when the Battle tab is open.

import { sb, esc, toast } from '../db.js';
import { throwingGame } from '../throwing.js';

const KIND = ['', 'Treble', 'Double', 'Single'], OF = [0, 2, 3, 6], BEFORE = [0, 0, 2, 5];
const last = n => n.split(' ').slice(-1)[0];
export const names = cs => (cs.length === 1 ? cs[0].name : `${cs.slice(0, -1).map(c => last(c.name)).join(', ')} & ${last(cs[cs.length - 1].name)}`);
// A venue's line is written for whose home it is, so the visitor gets it the
// other way round.
const turned = t => t.replace(/the visitors (play|miss)\b/gi, (_, v) => `@ team ${v === 'miss' ? 'misses' : 'plays'}`).replace(/the visitors/gi, '@ team')
  .replace(/\bYour\b/g, 'Their').replace(/\byour\b/g, 'their').replace(/\byou\b/g, 'they').replace(/(^|>\s*)@/, '$1Your').replace(/@/g, 'your');
const venue = v => `At ${esc(v.name)}. ${turned(kit.buff(v))}`;
const wait = ms => new Promise(r => setTimeout(r, ms));

// The matches played, one team on the left and the other on the right. flip
// puts the away team on the left.
export function matchRows(matches, left, right, flip = false) {
  return `<ol class="sq-rows">${matches.map((x, i) => {
    const [l, r] = flip ? [x.a, x.h] : [x.h, x.a], won = (x.w === 1) !== flip, legs = x.legs && (flip ? [x.legs[1], x.legs[0]] : x.legs), avg = x.avg && (flip ? [x.avg[1], x.avg[0]] : x.avg);
    return `${x.g !== matches[i - 1]?.g ? `<li class="head">${KIND[x.g]}s</li>` : ''}<li class="${won ? 'won' : 'lost'}">
      <span>${esc(names(l.map(n => left[n])))}<small>${x.kicked ? (flip ? 'Kicked out' : '') : avg[0]}</small></span><b>${legs ? legs.join('–') : won ? 'W' : 'L'}</b><span>${esc(names(r.map(n => right[n])))}<small>${x.kicked ? (flip ? '' : 'Kicked out') : avg[1]}</small></span></li>`;
  }).join('')}</ol>`;
}

let box = null, kit = null;
let D = null;        // the list: who you can attack and your last few
let B = null;        // the battle you're in
let game = null, open = null, busy = false, run = 0;
const $ = sel => box.querySelector(sel);

export async function drawBattle(el, tools) {
  box = el;
  kit = tools;
  leave();
  const { data, error } = await sb.rpc('squad_battle');
  if (!box.isConnected) return;
  if (error) { box.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  if (data.open) { B = data.open; start(); } else { B = null; D = data; list(); }
}

// Called when the tab is left: stops the board and anything playing out.
export function leave() { run++; game?.destroy(); game = null; busy = false; }

// ------------------------------------------------------- picking someone

const signed = n => `${Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? '−' : ''}${Math.abs(Math.round(n))}`;
// Typed in the search, whether friendlies are showing, and how many to draw.
const L = { find: '', friendly: false, most: 12 };
const seen = new Map();   // each person's six, once they've been opened

function list() {
  box.innerHTML = `<div class="sq-head"><div><h2>Pick a battle</h2><p class="muted small">You play away, against the team they've set.</p></div></div>
    ${D.ready ? '' : '<p class="tc-lab-note">You need six different players before you can play.</p>'}
    <div class="tc-own sq-kind" role="group" aria-label="What to play for"><button class="tc-reset${L.friendly ? '' : ' on'}" data-kind="" aria-pressed="${!L.friendly}">Ranked</button><button class="tc-reset${L.friendly ? ' on' : ''}" data-kind="1" aria-pressed="${L.friendly}">Friendly</button></div>
    <p class="muted small">${L.friendly ? 'Play anyone you like. It doesn\'t touch either rating.' : 'Anyone near you in the ranking. The numbers are what your rating gains or loses, so beating a weaker team is worth less.'}</p>
    <input type="search" class="sq-find" data-find value="${esc(L.find)}" placeholder="Search for someone" aria-label="Search for someone" autocomplete="off">
    <div class="sq-places" data-people></div>
    ${D.recent.length ? `<h3 class="cn-sub">Your last battles</h3><ul class="sq-recent">${D.recent.map(x => `<li><b class="${x.won ? 'won' : 'lost'}">${x.won ? 'Won' : 'Lost'} ${x.score[0]}–${x.score[1]}</b><span>${x.attack ? 'You played' : 'Played by'} ${esc(x.who)}</span><span>${x.friendly ? 'Friendly' : x.change == null ? '' : signed(x.change)}</span></li>`).join('')}</ul>` : ''}
    <h3 class="cn-sub">How it works</h3>
    <ul class="sq-rules"><li>Throw for the bull against their best player. Nearest throws first.</li>
      <li>The scoring is played for you. When your side is on a finish, you throw it. Better cards are easier to throw with.</li>
      <li>Each match is the best of three legs. First to six matches wins.</li><li>A battle you leave for a day is lost.</li></ul>`;
  box.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { L.friendly = !!b.dataset.kind; L.most = 12; open = null; list(); }));
  $('[data-find]').addEventListener('input', e => { L.find = e.target.value; L.most = 12; people(); });
  people();
}

// Just the people, so typing in the search leaves its box alone.
function people() {
  const at = $('[data-people]'), find = L.find.trim().toLowerCase();
  const all = D.rivals.filter(r => (L.friendly || r.near) && (!find || r.name.toLowerCase().includes(find)));
  const far = !L.friendly && find && !all.length && D.rivals.some(r => r.name.toLowerCase().includes(find));
  at.innerHTML = all.slice(0, L.most).map(r => `<div class="sq-place${open === r.id ? ' open' : ''}">
      <button class="tc-reset" data-open="${esc(r.id)}" aria-expanded="${open === r.id}"><span class="sq-rival">${kit.tierBadge(r.tier, 50)}</span>
        <span><b>${esc(r.name)}</b><span class="sq-type">${r.tier ? `${r.tier === 'top' ? 'Rank 1' : esc(r.tier)} · ${r.elo.toLocaleString('en-GB')} · ` : ''}Team rated ${r.rating}</span></span>${L.friendly ? '' : stakes(r)}</button>
      ${open === r.id ? `<div class="sq-more-info" data-six>${six(r)}</div>` : ''}</div>`).join('')
    + (all.length > L.most ? `<button class="tc-btn small sq-more" data-more>Show more (${all.length - L.most} left)</button>` : '')
    || `<p class="muted">${far ? 'They\'re too far from you in the ranking, but you can play them in a friendly.' : 'Nobody by that name.'}</p>`;
  at.querySelector('[data-more]')?.addEventListener('click', () => { L.most += 24; people(); });
  at.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.open;
    open = open === id ? null : id;
    people();
    if (!open || seen.has(id)) return;
    const { data, error } = await sb.rpc('squad_rival', { p_user: id });
    if (error) { toast(error.message); return; }
    seen.set(id, data);
    if (box.isConnected && open === id && $('[data-six]')) people();
  }));
  at.querySelector('[data-attack]')?.addEventListener('click', attack);
}

// What a win and a loss would do, after playing them already today.
const share = r => (r.today > 1 ? 0 : r.today ? 0.5 : 1);
const stakes = r => (r.stakes ? `<span class="sq-stakes"><b class="won">${signed(r.stakes.win * share(r)) || '0'}</b><b class="lost">${signed(r.stakes.lose * share(r)) || '0'}</b></span>` : '');

function six(r) {
  const t = seen.get(r.id);
  if (!t) return '<p class="muted small">Loading their team…</p>';
  return `<div class="sq-theirs">${t.cards.map(c => `<div><span class="sq-card tc-still">${kit.fit(c, 78)}</span><b>${esc(c.name)}</b></div>`).join('')}</div>
    <p class="sq-type">${t.venue ? venue(t.venue) : 'They have no home venue.'}</p>
    ${!L.friendly && r.today ? `<p class="sq-type">${r.today === 1 ? 'You\'ve played them once today, so this one counts for half.' : 'You\'ve played them twice today, so your rating won\'t move.'}</p>` : ''}
    <button class="tc-btn gold" data-attack="${esc(r.id)}"${D.ready ? '' : ' disabled'}>Play ${esc(r.name)}</button>`;
}

async function attack(e) {
  const b = e.currentTarget;
  b.disabled = true;
  const { data, error } = await sb.rpc('squad_attack', { p_user: b.dataset.attack, p_friendly: L.friendly });
  if (error) { toast(error.message); b.disabled = false; return; }
  if (!box.isConnected) return;
  B = data;
  start();
  box.scrollIntoView({ block: 'start' });
}

// ------------------------------------------------------------ the board

function start() {
  box.innerHTML = `<div class="sq-game">
    <header class="sq-vs"><div><b>You</b><span class="sq-type">Rated ${B.rating}</span></div><strong data-won></strong><div><b>${esc(B.them)}</b><span class="sq-type">Rated ${B.their_rating}</span></div></header>
    <p class="sq-type sq-at">${B.venue ? venue(B.venue) : ''}</p>
    <div class="sq-now" data-now></div>
    <div data-play><div class="sq-stage"><canvas class="sq-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw. With a keyboard, hold space and steady it with the arrow keys."></canvas><div class="sq-pop" data-pop hidden></div></div>
      <p class="sq-say" data-say aria-live="polite"></p></div>
    <div data-rows></div>
    <p class="sq-quit"><button class="tc-linkbtn" data-quit>Give up</button></p></div>`;
  $('[data-quit]').addEventListener('click', quit);
  game = throwingGame($('canvas'), { ovr: 75, onThrow: landed, onState: s => $('canvas')?.classList.toggle('aiming', s === 'aim') });
  game.lock(true);
  tallies();
  if (B.status === 'bull') bullOff(); else if (B.status === 'playing') yours(); else result();
}

const say = (text, cls = '') => { const p = $('[data-say]'); if (p) { p.textContent = text; p.className = `sq-say ${cls}`; } };
// Something over the board. For ms, or until it's tapped.
async function pop(html, cls, ms) {
  const p = $('[data-pop]');
  if (!p) return;
  p.className = `sq-pop ${cls}`;
  p.innerHTML = html;
  p.hidden = false;
  await Promise.race([wait(ms), new Promise(r => { p.onclick = r; })]);
}
const unpop = () => { const p = $('[data-pop]'); if (p) { p.hidden = true; p.innerHTML = ''; } };

const group = m => (m <= 2 ? 1 : m <= 5 ? 2 : 3);
const title = m => { const g = group(m); return `${KIND[g]} ${m - BEFORE[g]} of ${OF[g]}`; };
// Who's in a match: one already played, or the one that's on.
const sides = m => { const x = B.matches[m - 1] || (B.now?.m === m ? B.now : null); return x && [names(x.a.map(n => B.mine[n])), names(x.h.map(n => B.theirs[n]))]; };
async function intro(m) {
  const who = sides(m);
  if (who) await pop(`<small>Next up</small><b>${title(m)}</b><p><span>${esc(who[0])}</span><i>v</i><span>${esc(who[1])}</span></p>`, 'next', 2000);
  unpop();
}

function tallies(won = B.won, matches = B.matches) {
  $('[data-won]').textContent = `${won[0]}–${won[1]}`;
  $('[data-rows]').innerHTML = matches?.length ? matchRows(matches, B.mine, B.theirs, true) : '';
}

// The match being played: who's in it, what each side has left, and who's
// throwing ({ who: 1 them, 2 you, slot }).
function board(m, rem, up, hits, legs) {
  const won = who => legs?.[who === 2 ? 0 : 1] || 0, side = (who, slots, team, left) => `<div class="${up?.who === who ? 'on' : ''}"><em aria-label="${won(who)} leg${won(who) === 1 ? '' : 's'}">${[0, 1].map(i => `<u class="${i < won(who) ? 'got' : ''}"></u>`).join('')}</em><strong>${left}</strong>${slots ? `<span>${slots.map(n => `<i class="${up?.who === who && up.slot === n ? 'on' : ''}">${esc(last(team[n].name))}</i>`).join(' ')}</span>` : up?.who === who ? `<span><i class="on">${esc(last(team[up.slot].name))}</i></span>` : ''}</div>`;
  const here = B.now?.m === m ? B.now : null, done = B.matches[m - 1];
  $('[data-now]').innerHTML = `<p>${title(m)}</p><div class="sq-rem">${side(2, (here || done)?.a, B.mine, rem[0])}
    <div class="sq-darts">${[0, 1, 2].map(i => `<b>${esc(hits?.[i] || '')}</b>`).join('')}</div>${side(1, (here || done)?.h, B.theirs, rem[1])}</div>`;
}

// ----------------------------------------------------------- the bull-off

const PLACE = { 0: 'in the bull', 1: 'in the 25', 2: 'outside' };
const ringOf = ([x, y]) => { const r = Math.hypot(x, y); return r <= 6.35 ? 0 : r <= 15.9 ? 1 : 2; };
function bullOff() {
  const me = B.mine[B.top.slot], them = B.theirs[B.their_top];
  $('[data-now]').innerHTML = `<p>Bull-off</p><div class="sq-bull"><b>${esc(me.name)}</b><span>v</span><b>${esc(them.name)}</b></div>`;
  game.clear();
  game.setCard(B.top.ovr);
  game.setTarget('Bull');
  game.lock(false);
  say(B.bull.length ? 'Too close to call. Throw again.' : 'Nearest the bull throws first. Hold to aim, and let go when the ring is green.');
}

async function bullThrown(hit) {
  const mine = run, data = await send('squad_bull', hit);
  if (!data || mine !== run) return;
  B = data;
  const b = B.bull.at(-1);
  await wait(800);
  if (mine !== run) return;
  say(`${last(B.theirs[B.their_top].name)} to throw.`);
  game.theirs(...b.them);
  await wait(1500);
  if (mine !== run) return;
  if (!b.w) { say(`Both ${PLACE[ringOf(b.me)]}. Throw again.`); await wait(1600); if (mine === run) bullOff(); return; }
  say(b.w === 2 ? 'You\'re closest, so you throw first.' : 'They\'re closest, so they throw first.', b.w === 2 ? 'good' : 'bad');
  await wait(1800);
  if (mine !== run) return;
  game.clear();
  await intro(1);
  if (mine === run) carryOn();
}

// ------------------------------------------------------------- your finish

function yours() {
  const t = B.throw;
  if (!t) { result(); return; }
  board(B.now.m, [t.left, B.now.rem[1]], { who: 2, slot: t.slot }, t.hits, B.now.legs);
  game.setCard(t.ovr);
  game.lock(false);
  const n = 3 - t.hits.length;
  say(`${B.mine[t.slot].name} needs ${t.left}. ${n === 3 ? 'Three darts' : n === 2 ? 'Two darts' : 'One dart'} left.`);
}

async function landed(hit) {
  if (busy || !B) return;
  busy = true;
  game.lock(true);
  try { await (B.status === 'bull' ? bullThrown(hit) : finishThrown(hit)); } finally { busy = false; }
}

async function finishThrown(hit) {
  const mine = run, slot = B.throw.slot, m = B.now.m, legs = B.now.legs, before = B.now.rem[1], hits = [...B.throw.hits, hit.label];
  board(m, [B.throw.left, before], { who: 2, slot }, hits, legs);
  const data = await send('squad_dart', hit);
  if (!data || mine !== run) return;
  const over = !data.throw || data.throw.hits.length === 0;
  if (!over) { B = data; yours(); return; }
  const h = data.hit;
  board(m, [h.left, before], { who: 2, slot }, hits, legs);
  say(h.out ? `${h.label}! ${last(B.mine[slot].name)} checks out.` : h.bust ? 'Bust.' : `${h.left} left.`, h.out ? 'good' : h.bust ? 'bad' : '');
  await wait(h.out ? 1200 : 1100);
  if (mine !== run) return;
  game.clear();
  B = data;
  carryOn([h.left, before], m, legs);
}

// Sends a dart, trying again if the connection drops. If it can't be sent
// the battle is loaded again from where the database has it.
async function send(fn, hit) {
  const mine = run;
  for (let go = 0; go < 4; go++) {
    const { data, error } = await sb.rpc(fn, { p_id: B.id, p_n: B.darts, p_x: hit.x, p_y: hit.y });
    if (mine !== run) return null;
    if (!error) return data;
    if (error.code) { toast(error.message); break; }
    say('Lost connection. Trying again…', 'bad');
    await wait(1200 * (go + 1));
  }
  if (mine === run) drawBattle(box, kit);
  return null;
}

// ---------------------------------------------------------- what happened

// Plays out every visit since your last dart, then it's your throw again. rem
// is where match m stood, and legs the legs in it. Between two of your own
// finishes it slows down and says who's throwing; a leg or a match stops to
// say who's won it.
async function carryOn(rem = null, m = 1, legs = [0, 0]) {
  const mine = run, log = B.log || [], pace = Math.max(70, Math.min(260, 3000 / (log.length || 1))), gone = () => mine !== run || !box.isConnected;
  let at = m, left = rem;
  for (const x of log) {
    if (gone()) return;
    if (Array.isArray(x)) {
      const [n, who, slot, s, now] = x, name = (who === 2 ? B.mine : B.theirs)[slot].name, from = n <= 5 ? 701 : 501;
      at = n;
      left ??= [from, from];
      const slow = who === 1 && left[0] <= 170, did = now === 0 ? 'checks out' : s ? `scores ${s}` : 'scores nothing';
      if (slow) {
        board(n, left, { who, slot }, null, legs);
        say('');
        await pop(`<b>${esc(name)}</b> is throwing`, 'turn', 1000);
        if (gone()) return;
      }
      left[who === 2 ? 0 : 1] = now;
      board(n, left, { who, slot }, null, legs);
      say(`${last(name)} ${did}.`);
      if (slow) await pop(`<b>${esc(name)}</b> ${did}${now ? `, ${now} left` : ''}`, 'turn', 1000);
      else await wait(now <= 170 ? Math.max(pace, 320) : pace);
      unpop();
    } else if (x.leg) {
      const won = x.leg === 2;
      legs = [x.legs[1], x.legs[0]];
      if (left) board(x.m, left, null, null, legs);
      left = null;
      say('');
      await pop(`<small>${title(x.m)}</small><b>${won ? 'You win the leg' : `${esc(B.them)} wins the leg`}</b><strong>${legs[0]}–${legs[1]}</strong>${legs[0] === legs[1] ? '<small>Deciding leg next</small>' : ''}`, won ? 'won' : 'lost', 1900);
      unpop();
    } else {
      const won = x.w === 2, done = B.matches[x.m - 1], sofar = B.matches.slice(0, x.m), tot = [sofar.filter(y => y.w === 2).length, sofar.filter(y => y.w === 1).length];
      if (left) board(x.m, left, null, null, [done.legs[1], done.legs[0]]);
      left = null;
      legs = [0, 0];
      say('');
      if (x.kicked != null) await pop(`<small>${title(x.m)}</small><b>${esc(B.mine[x.kicked].name)} has been kicked out!</b><p>${esc(B.them)} wins the match without throwing.</p><small>Matches</small><strong>${tot[0]}–${tot[1]}</strong>`, 'lost big', 3200);
      else await pop(`<small>${title(x.m)}</small><b>${won ? 'You win the match' : `${esc(B.them)} wins the match`}</b><p>${done.legs[1]}–${done.legs[0]} in legs</p><small>Matches</small><strong>${tot[0]}–${tot[1]}</strong>`, `${won ? 'won' : 'lost'} big`, 2800);
      if (gone()) return;
      tallies(tot, sofar);
      if (x.m < B.matches.length || B.status !== 'done') { const from = x.m + 1 <= 5 ? 701 : 501; board(x.m + 1, [from, from]); await intro(x.m + 1); } else unpop();
    }
  }
  if (gone()) return;
  tallies();
  if (B.status === 'done') result(); else yours();
}

function result() {
  const r = B.result, c = Math.round(r.change ?? 0);
  tallies();
  $('[data-now]').innerHTML = '';
  $('[data-play]').innerHTML = `<div class="sq-over ${r.won ? 'won' : 'lost'}"><b>${r.won ? 'You won' : r.gave_up ? 'You gave up' : 'You lost'}</b><p>${B.test ? 'It was a test, so nothing changed.' : B.friendly ? 'It was a friendly, so nobody\'s rating changed.' : c ? `Your rating went ${c > 0 ? 'up' : 'down'} by ${Math.abs(c)}.` : 'Your rating didn\'t change.'}</p><button class="tc-btn gold" data-back>Play someone else</button></div>`;
  $('.sq-quit')?.remove();
  game?.destroy();
  game = null;
  $('[data-back]').addEventListener('click', () => { open = null; drawBattle(box, kit); });
}

async function quit() {
  if (!confirm('Give up? It counts as a loss.')) return;
  const { error } = await sb.rpc('squad_give_up', { p_id: B.id });
  if (error) toast(error.message);
  drawBattle(box, kit);
}
