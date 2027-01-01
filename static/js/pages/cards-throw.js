// Throwing Lab (super admins): tries the throwing game with any card, before
// it goes anywhere near Squad Battles. Three ways to play it, a tally for each
// card used, and sliders for how it feels. Nothing here is saved.
//
// Only loaded on /cards/throwing-lab/, with its own stylesheet.

import { sb, esc } from '../db.js';
import { KINDS, KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, prestigeName } from '../cards.js';
import { throwingGame, feelOf, FEEL } from '../throwing.js';
import { checkout } from '../darts.js';
import { makeBot, throwVisit } from '../dartbot.js';

let ctx = null;
let panel = null;
let cards = [];
let game = null;
let me = null;                  // { c, lvl }: the card throwing
let feel = structuredClone(FEEL);
let tally = new Map();          // by card and level
let M = null;                   // what's being played

const MODES = { practice: 'Practice', checkout: 'Checkout', leg: 'Leg' };
const FINISH = { one: ['One dart (2 to 40)', 2, 40], two: ['Two darts (41 to 98)', 41, 98], three: ['Three darts (99 to 170)', 99, 170] };
const setup = { mode: 'practice', finish: 'two', start: 121, opp: 75 };
const SLIDERS = { tight: ['Ring at its tightest (mm)', 2, 40, 0.5], wide: ['Ring at its widest (mm)', 20, 90, 1], sway: ['Hand sway (mm)', 0, 25, 0.5], beat: ['Ring beat (seconds)', 0.5, 3, 0.05] };

const typeName = (c, lvl) => `${(c.kind === 'refractor' ? REFRACTOR_TIERS[(c.info || {}).tier]?.label
  : c.kind === 'gem' && GEM_TIERS[(c.info || {}).tier] ? `${GEM_TIERS[c.info.tier].label} Gem` : '') || KIND_LABEL[c.kind] || c.kind}${lvl ? ` · ${prestigeName(lvl)}` : ''}`;
const fit = (c, lvl, w) => cardHTML({ ...c, prestige: lvl }, ctx, cardFace(c, ctx).land ? w / 420 : w / 300);
const ovr = () => me.c.ovr[me.lvl];
const pct = (a, b) => (b ? `${Math.round(100 * a / b)}%` : '–');
const $ = sel => panel.querySelector(sel);

// The average a card plays at in Squad Battles (_squad_show and _squad_avg),
// and the doubles that go with it, for the one you play a leg against.
const botOf = o => { const raw = 55 + (o - 50) * 59 / 50, avg = (92 + (raw - 92) * 0.6 - 22) / 1.1; return makeBot({ avg, dbl: Math.min(0.35, Math.max(0.08, (0.54 * avg - 10.7) / 100)) }); };

export async function drawThrowLab(el, context) {
  panel = el;
  ctx = context;
  panel.innerHTML = '<p class="muted">Loading the cards…</p>';
  const { data, error } = await sb.rpc('super_throw_cards');
  if (error || !data?.length) { panel.innerHTML = `<p class="muted">${esc(error?.message || 'No cards to throw with.')}</p>`; return; }
  cards = data;
  me = { c: cards[0], lvl: 0 };
  panel.innerHTML = `<div class="th">
    <p class="tc-lab-note">Only super admins can see this page. Nothing here is saved or wins anything.</p>
    <div class="th-top">
      <div class="th-play">
        <div class="th-modes" role="group" aria-label="What to play">${Object.entries(MODES).map(([k, t]) => `<button class="tc-btn small" data-mode="${k}">${t}</button>`).join('')}</div>
        <div class="th-opts" data-opts></div>
        <div class="th-score" data-score></div>
        <canvas class="th-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw. With a keyboard, hold space and steady it with the arrow keys."></canvas>
        <p class="th-say" data-say aria-live="polite"></p>
        <button class="tc-btn gold th-again" data-again hidden></button>
      </div>
      <div class="th-side">
        <div data-card></div>
        <h3 class="cn-sub">How to throw</h3>
        <ul class="th-rules"><li>Tap the board to pick what to aim at.</li><li>Hold anywhere to close in. The ring opens and closes, and your hand sways.</li><li>Drag to steady it, and let go when the ring turns green.</li></ul>
      </div>
    </div>
    <h3 class="cn-sub">Results by card</h3><div data-tally></div>
    <details class="th-tune"><summary>Change how it feels</summary><div data-tune></div></details>
  </div>`;
  game = throwingGame($('canvas'), { ovr: ovr(), feel, onThrow: landed, onState: s => {
    $('canvas').classList.toggle('aiming', s === 'aim');
    // Practice goes round again: the fourth dart starts a new three.
    if (s === 'aim' && M.visit.length === 3) { M.visit = []; game.clear(); score(); }
  } });
  panel.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { setup.mode = b.dataset.mode; begin(); }));
  $('[data-again]').addEventListener('click', begin);
  drawTune();
  drawCard();
  begin();
}

// ------------------------------------------------------------ the card

function use(c, lvl = 0) { me = { c, lvl }; game.setCard(ovr(), feel); drawCard(); drawTally(); begin(); }

function drawCard() {
  const c = me.c, f = feelOf(ovr(), feel);
  $('[data-card]').innerHTML = `<div class="th-card"><span class="tc-still">${fit(c, me.lvl, 116)}</span>
      <div><strong>${ovr()}</strong><b>${esc(c.name)}</b><span>${esc(typeName(c, me.lvl))}</span>
      ${c.ovr.length > 1 ? `<div class="th-lvls" role="group" aria-label="Prestige">${c.ovr.map((o, i) => `<button class="tc-btn small${i === me.lvl ? ' gold' : ''}" data-lvl="${i}" aria-pressed="${i === me.lvl}">${i ? 'I'.repeat(i) : 'Normal'}</button>`).join('')}</div>` : ''}
      <small>Ring ${f.tight.toFixed(1)} to ${f.wide.toFixed(0)} mm, sway ${f.sway.toFixed(1)} mm, beat ${f.beat.toFixed(2)} s</small></div></div>
    <div class="th-picks"><button class="tc-btn small" data-change>Change card</button><button class="tc-btn small" data-quick="best">Best</button><button class="tc-btn small" data-quick="mid">Middle</button><button class="tc-btn small" data-quick="worst">Weakest</button><button class="tc-btn small" data-quick="any">Random</button></div>`;
  panel.querySelectorAll('[data-lvl]').forEach(b => b.addEventListener('click', () => use(c, Number(b.dataset.lvl))));
  $('[data-change]').addEventListener('click', choose);
  // Every card at every level, best first.
  const all = cards.flatMap(x => x.ovr.map((o, lvl) => ({ c: x, lvl, o }))).sort((a, b) => b.o - a.o);
  const quick = { best: () => all[0], mid: () => all[all.length >> 1], worst: () => all[all.length - 1], any: () => all[Math.floor(Math.random() * all.length)] };
  panel.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => { const q = quick[b.dataset.quick](); use(q.c, q.lvl); }));
}

function choose() {
  const box = document.createElement('div');
  box.className = 'tt-modal tc-scope';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Pick a card to throw with');
  box.innerHTML = `<div class="th-pick"><div class="th-pickbar"><input type="search" data-find placeholder="Search for a player" aria-label="Search for a player">
      <select data-kind aria-label="Card type"><option value="">All cards</option>${KINDS.filter(k => cards.some(c => c.kind === k)).map(k => `<option value="${k}">${esc(KIND_LABEL[k] || k)}</option>`).join('')}</select>
      <button class="tc-btn small" data-close>Close</button></div><div class="th-list" data-list></div></div>`;
  const close = () => { box.remove(); $('[data-change]').focus({ preventScroll: true }); };
  const fill = () => {
    const find = box.querySelector('[data-find]').value.trim().toLowerCase(), kind = box.querySelector('[data-kind]').value;
    const all = cards.filter(c => (!find || c.name.toLowerCase().includes(find)) && (!kind || c.kind === kind));
    box.querySelector('[data-list]').innerHTML = all.slice(0, 60).map(c => `<button class="tc-reset" data-id="${esc(c.id)}"><span class="tc-still">${fit(c, 0, 88)}</span><strong>${c.ovr[0]}</strong><b>${esc(c.name)}</b><span>${esc(typeName(c, 0))}</span></button>`).join('')
      + (all.length > 60 ? `<p class="muted small">${all.length - 60} more. Search to narrow it down.</p>` : all.length ? '' : '<p class="muted">No cards like that.</p>');
  };
  fill();
  box.querySelector('[data-find]').addEventListener('input', fill);
  box.querySelector('[data-kind]').addEventListener('change', fill);
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-id]');
    if (b) { close(); use(cards.find(c => c.id === b.dataset.id)); } else if (e.target === box || e.target.closest('[data-close]')) close();
  });
  box.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(box);
  box.querySelector('[data-close]').focus({ preventScroll: true });
}

// ------------------------------------------------------------ playing

const row = () => {
  const k = `${me.c.id}|${me.lvl}`;
  if (!tally.has(k)) tally.set(k, { name: me.c.name, type: typeName(me.c, me.lvl), ovr: ovr(), darts: 0, dbl: 0, dblAt: 0, trb: 0, trbAt: 0, out: 0, outAt: 0, leg: 0, legAt: 0 });
  return tally.get(k);
};
const say = (text, cls = '') => { const p = $('[data-say]'); p.textContent = text; p.className = `th-say ${cls}`; };
// A finish that can be done in three.
const pickFinish = () => { const [, lo, hi] = FINISH[setup.finish]; for (;;) { const n = lo + Math.floor(Math.random() * (hi - lo + 1)); if (checkout(n, 3) && (setup.finish !== 'one' || n % 2 === 0)) return n; } };

function begin() {
  panel.querySelectorAll('[data-mode]').forEach(b => { const on = b.dataset.mode === setup.mode; b.classList.toggle('gold', on); b.setAttribute('aria-pressed', on); });
  const opts = $('[data-opts]');
  opts.innerHTML = setup.mode === 'checkout' ? `<label>Finish <select data-finish>${Object.entries(FINISH).map(([k, [t]]) => `<option value="${k}"${k === setup.finish ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`
    : setup.mode === 'leg' ? `<label>From <select data-start>${[61, 121, 170, 301, 501].map(n => `<option${n === setup.start ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label><span>Against a <output>${setup.opp}</output> rated card</span><input type="range" data-opp min="50" max="100" value="${setup.opp}"></label>` : '';
  $('[data-finish]')?.addEventListener('change', e => { setup.finish = e.target.value; begin(); });
  $('[data-start]')?.addEventListener('change', e => { setup.start = Number(e.target.value); begin(); });
  $('[data-opp]')?.addEventListener('input', e => { setup.opp = Number(e.target.value); $('[data-opts] output').textContent = setup.opp; });
  $('[data-opp]')?.addEventListener('change', begin);
  clearTimeout(M?.timer);
  const rem = setup.mode === 'checkout' ? pickFinish() : setup.mode === 'leg' ? setup.start : null;
  M = { mode: setup.mode, rem, from: rem, them: rem, visit: [], over: false, timer: 0 };
  game.clear();
  game.lock(false);
  if (rem) aimNext();
  say(setup.mode === 'practice' ? 'Tap anything to aim at it, then hold to throw.' : setup.mode === 'checkout' ? `${rem} left. Three darts to finish it.` : 'You throw first.');
  score();
}

// Aims at what the checkout chart says, or treble 20. Tapping changes it.
const aimNext = () => game.setTarget(checkout(M.rem, 3 - M.visit.length)?.[0] || 'T20');

function score() {
  const route = M.rem && !M.over ? checkout(M.rem, 3 - M.visit.length) : null;
  $('[data-score]').innerHTML = `${M.rem != null ? `<div><small>You</small><b>${M.rem}</b></div>` : ''}
    <div class="th-darts">${[0, 1, 2].map(i => `<i>${esc(M.visit[i]?.label || '')}</i>`).join('')}<small>${route ? route.join(' ') : '&nbsp;'}</small></div>
    ${M.mode === 'leg' ? `<div><small>Them</small><b>${M.them}</b></div>` : ''}`;
  const again = $('[data-again]');
  again.hidden = !M.over;
  again.textContent = M.mode === 'checkout' ? 'Next finish' : 'New leg';
}

function landed(hit) {
  const t = row(), at = hit.target;
  t.darts++;
  if (at === 'Bull' || at[0] === 'D') { t.dblAt++; if (hit.label === at) t.dbl++; }
  if (at[0] === 'T') { t.trbAt++; if (hit.label === at) t.trb++; }
  const before = M.rem;
  M.visit.push(hit);
  const timing = hit.timing < 0.12 ? 'Great timing' : hit.timing < 0.45 ? 'Good timing' : hit.timing < 0.75 ? 'A bit off' : 'Poor timing';
  say(`${hit.label === 'Miss' ? 'Missed the board' : hit.label}. ${timing}.`, hit.label === at ? 'good' : '');
  if (M.rem != null) {
    const left = before - hit.v, out = left === 0 && hit.dbl, bust = !out && left < 2;
    if (out) { M.rem = 0; finish(true, `${hit.label} for the ${M.mode === 'leg' ? 'leg' : 'finish'}!`); } else {
      if (bust) M.rem = before + M.visit.slice(0, -1).reduce((a, d) => a + d.v, 0); else M.rem = left;
      if (bust || M.visit.length === 3) {
        if (M.mode === 'checkout') finish(false, bust ? 'Bust.' : `${M.rem} left. No good this time.`);
        else { if (bust) say('Bust.', 'bad'); theirs(); }
      } else aimNext();
    }
  }
  score();
  drawTally();
}

function finish(won, text) {
  const t = row();
  if (M.mode === 'checkout') { t.outAt++; if (won) t.out++; } else { t.legAt++; if (won) t.leg++; }
  M.over = true;
  game.lock(true);
  say(text, won ? 'good' : 'bad');
}

// The other card's visit: worked out by DartBot, a dart at a time.
function theirs() {
  game.lock(true);
  const now = M;
  M.timer = setTimeout(() => {
    const v = throwVisit(botOf(setup.opp), now.them);
    if (now !== M) return;
    if (v.checkout) now.them = 0; else if (!v.bust) now.them -= v.score;
    const threw = v.darts.map(d => d.label).join(', ');
    if (v.checkout) finish(false, `They threw ${threw} and won the leg.`);
    else { say(`They threw ${threw}${v.bust ? ' and bust' : ''}. Your throw.`); game.lock(false); }
    now.visit = [];
    game.clear();
    if (!now.over) aimNext();
    score();
    drawTally();
  }, 1100);
}

// ------------------------------------------------------------ tally and feel

function drawTally() {
  const rows = [...tally.values()].filter(t => t.darts).sort((a, b) => b.ovr - a.ovr);
  $('[data-tally]').innerHTML = rows.length ? `<div class="th-scroll"><table><thead><tr><th>Card</th><th>Darts</th><th>Doubles</th><th>Trebles</th><th>Checkouts</th><th>Legs</th></tr></thead>
    <tbody>${rows.map(t => `<tr><th scope="row"><b>${t.ovr}</b> ${esc(t.name)}<small>${esc(t.type)}</small></th><td>${t.darts}</td><td>${pct(t.dbl, t.dblAt)}<small>${t.dbl}/${t.dblAt}</small></td><td>${pct(t.trb, t.trbAt)}<small>${t.trb}/${t.trbAt}</small></td><td>${pct(t.out, t.outAt)}<small>${t.out}/${t.outAt}</small></td><td>${t.leg}/${t.legAt}</td></tr>`).join('')}</tbody></table></div>
    <button class="tc-btn small" data-wipe>Clear results</button>` : '<p class="muted small">Throw a few darts and each card\'s results show here.</p>';
  $('[data-wipe]')?.addEventListener('click', () => { tally = new Map(); drawTally(); });
}

function drawTune() {
  $('[data-tune]').innerHTML = `<p class="muted small">Each one is set for a 50 rated card and a 100 rated card, and the rest are in between.</p>
    ${Object.entries(SLIDERS).map(([k, [label, min, max, step]]) => `<fieldset><legend>${label}</legend>${[50, 100].map((o, i) => `<label>${o} card <output>${feel[k][i]}</output><input type="range" data-feel="${k}" data-end="${i}" min="${min}" max="${max}" step="${step}" value="${feel[k][i]}"></label>`).join('')}</fieldset>`).join('')}
    <div class="th-picks"><button class="tc-btn small" data-reset>Back to normal</button><button class="tc-btn small" data-copy>Copy these settings</button></div>`;
  panel.querySelectorAll('[data-feel]').forEach(r => r.addEventListener('input', () => {
    feel[r.dataset.feel][Number(r.dataset.end)] = Number(r.value);
    r.previousElementSibling.textContent = r.value;
    game.setCard(ovr(), feel);
    drawCard();
  }));
  $('[data-reset]').addEventListener('click', () => { feel = structuredClone(FEEL); game.setCard(ovr(), feel); drawTune(); drawCard(); });
  $('[data-copy]').addEventListener('click', async e => {
    const b = e.currentTarget, text = JSON.stringify(feel);
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { prompt('Copy these settings', text); }
    setTimeout(() => { b.textContent = 'Copy these settings'; }, 1500);
  });
}
