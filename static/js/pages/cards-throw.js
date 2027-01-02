// Throwing Lab (super admins): tries the throwing game with any card, before
// it goes anywhere near Squad Battles. Three ways to play it, a tally for each
// card used, and sliders for how it feels. Only the feel can be saved, and
// then battles play the same.
//
// Only loaded on /cards/throwing-lab/, with its own stylesheet.

import { sb, esc, toast } from '../db.js';
import { KINDS, KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, prestigeName } from '../cards.js';
import { throwingGame, feelOf, oddsOf, FEEL, withPints, pintFeel } from '../throwing.js?v=13';
import { checkout } from '../darts.js';
import { makeBot, throwVisit } from '../dartbot.js';
import { holdPage } from '../hold-page.js';
import { helpBtn, wireHelp } from '../help.js';

let ctx = null;
let panel = null;
let cards = [];
let game = null;
let me = null;                  // { c, lvl }: the card throwing
let recent = [];                // the last few used, to go between
let saved = FEEL;               // the feel battles use
let feel = structuredClone(FEEL);
let pints = 0;                  // career mode pints, to try how they feel
const felt = () => withPints(feel, pints);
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
  const [{ data, error }, now] = await Promise.all([sb.rpc('super_throw_cards'), sb.rpc('super_throw_feel')]);
  if (error || !data?.length) { panel.innerHTML = `<p class="muted">${esc(error?.message || 'No cards to throw with.')}</p>`; return; }
  cards = data;
  if (now.data) saved = now.data;
  feel = structuredClone(saved);
  me = { c: cards[0], lvl: 0 };
  recent = [{ ...me }];
  panel.innerHTML = `<div class="th">
    <p class="tc-lab-note">Super admins only ${helpBtn('throw')}</p>
    <div class="th-top">
      <div class="th-who" data-card></div>
      <div class="th-play">
        <div class="th-modes" role="group" aria-label="What to play">${Object.entries(MODES).map(([k, t]) => `<button class="tc-btn small" data-mode="${k}">${t}</button>`).join('')}</div>
        <div class="th-opts" data-opts></div>
        <div class="th-score" data-score></div>
        <canvas class="th-board" tabindex="0" role="img" aria-label="Dartboard. Hold to aim and let go to throw. With a keyboard, hold space and steady it with the arrow keys."></canvas>
        <p class="th-say" data-say aria-live="polite"></p>
        <button class="tc-btn gold th-again" data-again hidden></button>
      </div>
    </div>
    <h3 class="cn-sub">Results by card</h3><div data-tally></div>
    <details class="th-tune"><summary>Change how it feels</summary><div data-tune></div></details>
  </div>`;
  wireHelp(panel, { throw: ['How to throw', ['Tap a target, then hold.', 'Drag to steady it. Let go on green.', 'Drag to the bottom to cancel.']] });
  game = throwingGame($('canvas'), { ovr: ovr(), feel: felt(), onThrow: landed, onState: s => {
    $('canvas').classList.toggle('aiming', s === 'aim');
    // Practice goes round again: the fourth dart starts a new three.
    if (s === 'aim' && M.visit.length === 3) { M.visit = []; game.clear(); score(); }
  } });
  panel.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { setup.mode = b.dataset.mode; begin(); }));
  $('[data-again]').addEventListener('click', () => begin());
  drawTune();
  drawCard();
  begin();
}

// ------------------------------------------------------------ the card

// Changing card starts again, on the same finish so two cards can be compared.
function use(c, lvl = 0) {
  if (me.c === c && me.lvl === lvl) return;
  me = { c, lvl };
  remember();
  game.setCard(ovr(), felt());
  drawCard();
  begin(true);
}
const same = (a, b) => a.c === b.c && a.lvl === b.lvl;
function remember() { recent = [{ ...me }, ...recent.filter(r => !same(r, me))].slice(0, 5); }

// Every card at every level, best first.
const every = () => cards.flatMap(c => c.ovr.map((o, lvl) => ({ c, lvl, o }))).sort((a, b) => b.o - a.o);
const QUICK = { best: ['Best', all => all[0]], mid: ['Middle', all => all[all.length >> 1]], worst: ['Weakest', all => all[all.length - 1]],
  any: ['Random', all => { const rest = all.filter(x => !same(x, me)); return rest[Math.floor(Math.random() * rest.length)]; }] };

function drawCard() {
  const c = me.c, others = recent.filter(r => !same(r, me));
  $('[data-card]').innerHTML = `<div class="th-card"><button class="tc-reset th-thumb tc-still" data-change aria-label="Change card">${fit(c, me.lvl, 84)}</button>
      <div><strong>${ovr()}</strong><b>${esc(c.name)}</b><span>${esc(typeName(c, me.lvl))}</span>
      ${c.ovr.length > 1 ? `<div class="th-lvls" role="group" aria-label="Prestige">${c.ovr.map((o, i) => `<button class="tc-btn small${i === me.lvl ? ' gold' : ''}" data-lvl="${i}" aria-pressed="${i === me.lvl}">${i ? `P${i}` : 'Normal'} · ${o}</button>`).join('')}</div>` : ''}</div></div>
    <div class="th-picks"><button class="tc-btn small gold" data-change>Change card</button>${Object.entries(QUICK).map(([k, [t]]) => `<button class="tc-btn small" data-quick="${k}">${t}</button>`).join('')}</div>
    ${others.length ? `<div class="th-picks th-recent"><span>Used before</span>${others.map((r, i) => `<button class="tc-btn small" data-recent="${i}"><b>${r.c.ovr[r.lvl]}</b> ${esc(r.c.name)}</button>`).join('')}</div>` : ''}
    <div class="th-picks th-pints"><span>Pints (career)</span><button class="tc-btn small" data-pint="-1" aria-label="One fewer">−</button><b data-pintn>${pints}</b><button class="tc-btn small" data-pint="1" aria-label="One more">+</button><small data-pintfx></small></div>
    <small class="th-feel" data-feelnow></small>`;
  drawFeel();
  panel.querySelectorAll('[data-pint]').forEach(b => b.addEventListener('click', () => {
    pints = Math.max(0, Math.min(10, pints + Number(b.dataset.pint)));
    $('[data-pintn]').textContent = pints;
    game.setCard(ovr(), felt());
    drawFeel();
  }));
  panel.querySelectorAll('[data-lvl]').forEach(b => b.addEventListener('click', () => use(c, Number(b.dataset.lvl))));
  panel.querySelectorAll('[data-change]').forEach(b => b.addEventListener('click', choose));
  panel.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => { const q = QUICK[b.dataset.quick][1](every()); use(q.c, q.lvl); }));
  panel.querySelectorAll('[data-recent]').forEach(b => b.addEventListener('click', () => { const r = others[b.dataset.recent]; use(r.c, r.lvl); }));
}
function drawFeel() {
  const f = feelOf(ovr(), felt());
  $('[data-feelnow]').textContent = `Ring ${f.tight.toFixed(1)} to ${f.wide.toFixed(0)} mm, sway ${f.sway.toFixed(1)} mm, beat ${f.beat.toFixed(2)} s`;
  const p = pintFeel(pints), fx = $('[data-pintfx]');
  if (fx) fx.textContent = pints ? `ring ×${p.tight.toFixed(2)}, sway ×${p.sway.toFixed(2)}` : '';
}

// Picking a card, with each prestige level as its own choice.
function choose() {
  const box = document.createElement('div');
  box.className = 'tt-modal tc-scope';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Pick a card to throw with');
  box.innerHTML = `<div class="th-pick"><div class="th-pickbar"><b>Pick a card</b><button class="tc-btn small" data-close>Close</button></div>
    <div class="th-pickbar"><input type="search" data-find placeholder="Search for a player" aria-label="Search for a player" autocomplete="off">
      <select data-kind aria-label="Card type"><option value="">All cards</option>${KINDS.filter(k => cards.some(c => c.kind === k)).map(k => `<option value="${k}">${esc(KIND_LABEL[k] || k)}</option>`).join('')}</select></div>
    <div class="th-list" data-list></div></div>`;
  // A plain list: drawing every card, each with its photo and foil, is more
  // than a phone has memory for.
  const all = every(), list = box.querySelector('[data-list]'), PAGE = 80;
  let most = PAGE, shown = [];
  const held = holdPage();
  const close = () => { held(); box.remove(); $('.th-picks [data-change]').focus({ preventScroll: true }); };
  const tiles = from => shown.slice(from, most).map((x, i) => `<button class="tc-reset${same(x, me) ? ' on' : ''}" data-pick="${from + i}"><strong>${x.o}</strong><b>${esc(x.c.name)}</b><span>${esc(typeName(x.c, x.lvl))}</span></button>`).join('')
    + (shown.length > most ? `<button class="tc-btn small th-more" data-more>Show more (${shown.length - most} left)</button>` : '');
  const fill = () => {
    const find = box.querySelector('[data-find]').value.trim().toLowerCase(), kind = box.querySelector('[data-kind]').value;
    shown = all.filter(({ c }) => (!find || c.name.toLowerCase().includes(find)) && (!kind || c.kind === kind));
    most = PAGE;
    list.innerHTML = tiles(0) || '<p class="muted">No cards like that.</p>';
    list.scrollTop = 0;
  };
  fill();
  box.querySelector('[data-find]').addEventListener('input', fill);
  box.querySelector('[data-kind]').addEventListener('change', fill);
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-pick]'), more = e.target.closest('[data-more]');
    if (more) { const from = most; most += PAGE; more.remove(); list.insertAdjacentHTML('beforeend', tiles(from)); return; }
    if (b) { const x = shown[b.dataset.pick]; close(); use(x.c, x.lvl); } else if (e.target === box || e.target.closest('[data-close]')) close();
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

// keep: play the same finish again, after changing card.
function begin(keep) {
  panel.querySelectorAll('[data-mode]').forEach(b => { const on = b.dataset.mode === setup.mode; b.classList.toggle('gold', on); b.setAttribute('aria-pressed', on); });
  const opts = $('[data-opts]');
  opts.innerHTML = setup.mode === 'checkout' ? `<label>Finish <select data-finish>${Object.entries(FINISH).map(([k, [t]]) => `<option value="${k}"${k === setup.finish ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`
    : setup.mode === 'leg' ? `<label>From <select data-start>${[61, 121, 170, 301, 501].map(n => `<option${n === setup.start ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label><span>Against a <output>${setup.opp}</output> rated card</span><input type="range" data-opp min="50" max="100" value="${setup.opp}"></label>` : '';
  $('[data-finish]')?.addEventListener('change', e => { setup.finish = e.target.value; begin(); });
  $('[data-start]')?.addEventListener('change', e => { setup.start = Number(e.target.value); begin(); });
  $('[data-opp]')?.addEventListener('input', e => { setup.opp = Number(e.target.value); $('[data-opts] output').textContent = setup.opp; });
  $('[data-opp]')?.addEventListener('change', () => begin());
  clearTimeout(M?.timer);
  const rem = setup.mode === 'checkout' ? (keep === true && M?.mode === 'checkout' ? M.from : pickFinish()) : setup.mode === 'leg' ? setup.start : null;
  M = { mode: setup.mode, rem, from: rem, them: rem, visit: [], over: false, timer: 0 };
  const was = game.target;
  game.reset();
  game.lock(false);
  game.setTarget(was);
  say(setup.mode === 'practice' ? 'Tap a target, then hold' : setup.mode === 'checkout' ? `${rem} left` : 'You throw first');
  score();
}

function score() {
  $('[data-score]').innerHTML = `${M.rem != null ? `<div><small>You</small><b>${M.rem}</b></div>` : ''}
    <div class="th-darts">${[0, 1, 2].map(i => `<i>${esc(M.visit[i]?.label || '')}</i>`).join('')}</div>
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
      }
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
    score();
    drawTally();
  }, 1100);
}

// ------------------------------------------------------------ tally and feel

function drawTally() {
  const rows = [...tally.values()].filter(t => t.darts).sort((a, b) => b.ovr - a.ovr);
  $('[data-tally]').innerHTML = rows.length ? `<div class="th-scroll"><table><thead><tr><th>Card</th><th>Darts</th><th>Doubles</th><th>Trebles</th><th>Checkouts</th><th>Legs</th></tr></thead>
    <tbody>${rows.map(t => `<tr><th scope="row"><b>${t.ovr}</b> ${esc(t.name)}<small>${esc(t.type)}</small></th><td>${t.darts}</td><td>${pct(t.dbl, t.dblAt)}<small>${t.dbl}/${t.dblAt}</small></td><td>${pct(t.trb, t.trbAt)}<small>${t.trb}/${t.trbAt}</small></td><td>${pct(t.out, t.outAt)}<small>${t.out}/${t.outAt}</small></td><td>${t.leg}/${t.legAt}</td></tr>`).join('')}</tbody></table></div>
    <button class="tc-btn small" data-wipe>Clear results</button>` : '<p class="muted small">No darts yet</p>';
  $('[data-wipe]')?.addEventListener('click', () => { tally = new Map(); drawTally(); });
}

const unsaved = () => { $('[data-unsaved]').hidden = ['tight', 'wide', 'sway', 'beat', 'mid'].every(k => String(feel[k]) === String(saved[k])); };
function moved() { game.setCard(ovr(), felt()); drawFeel(); unsaved(); }
function drawTune() {
  $('[data-tune]').innerHTML = `<p class="muted small">Set for a 50 and a 100 card. The rest are in between.</p>
    ${Object.entries(SLIDERS).map(([k, [label, min, max, step]]) => `<fieldset><legend>${label}</legend>${[50, 100].map((o, i) => `<label>${o} card <output>${feel[k][i]}</output><input type="range" data-feel="${k}" data-end="${i}" min="${min}" max="${max}" step="${step}" value="${feel[k][i]}"></label>`).join('')}</fieldset>`).join('')}
    <fieldset><legend>An 85 card feels like</legend><label>Rating <output>${feel.mid}</output><input type="range" data-mid min="80" max="95" step="1" value="${feel.mid}"></label></fieldset>
    <p class="th-unsaved" data-unsaved hidden>Battles still use the last saved settings</p>
    <div class="th-picks"><button class="tc-btn small gold" data-keep>Use in battles</button><button class="tc-btn small" data-reset>Back to saved</button><button class="tc-btn small" data-copy>Copy these settings</button></div>`;
  panel.querySelectorAll('[data-feel]').forEach(r => r.addEventListener('input', () => {
    feel[r.dataset.feel][Number(r.dataset.end)] = Number(r.value);
    r.previousElementSibling.textContent = r.value;
    moved();
  }));
  $('[data-mid]').addEventListener('input', e => { feel.mid = Number(e.target.value); e.target.previousElementSibling.textContent = feel.mid; moved(); });
  $('[data-keep]').addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    const { data, error } = await sb.rpc('super_throw_feel', { p_feel: feel, p_odds: oddsOf(feel) });
    b.disabled = false;
    if (error) { toast(error.message); return; }
    saved = data;
    unsaved();
    toast('Saved. Battles now feel like this.');
  });
  unsaved();
  $('[data-reset]').addEventListener('click', () => { feel = structuredClone(saved); game.setCard(ovr(), felt()); drawTune(); drawFeel(); });
  $('[data-copy]').addEventListener('click', async e => {
    const b = e.currentTarget, text = JSON.stringify(feel);
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { prompt('Copy these settings', text); }
    setTimeout(() => { b.textContent = 'Copy these settings'; }, 1500);
  });
}
