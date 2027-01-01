// Trying two teams out (super admins, at the bottom of Setup). Each side is
// someone's own team or any six cards at any level, with any venue. They can
// be played 100 times over on paper, or once for real, throwing as the away
// side. Nothing counts.

import { sb, esc, toast } from '../db.js';
import { KINDS, KIND_LABEL, prestigeName } from '../cards.js';
import { kindName } from '../card-filter.js';
import { holdPage } from '../hold-page.js';
import { matchRows } from './cards-squads-battle.js';

const KEEP = 'squad-tests';
// home and away: { user } for someone's team, or { cards, venue } for a
// custom one. A card is { id, lvl }.
let T = null;
let people = null, cards = null, venues = [], res = null, box = null, kit = null;

const empty = () => ({ user: null, cards: Array(6).fill(null), venue: null });
function load() {
  try { T = JSON.parse(localStorage.getItem(KEEP)); } catch { T = null; }
  if (!T?.home?.cards || !T?.away?.cards) T = { home: empty(), away: empty() };
}
function save() { try { localStorage.setItem(KEEP, JSON.stringify(T)); } catch { /* just not kept */ } }

export async function drawTests(el, tools, places) {
  box = el;
  kit = tools;
  venues = places;
  if (!T) load();
  box.innerHTML = '<p class="muted small">Loading everyone\'s team and every card…</p>';
  const [a, b] = await Promise.all([people ? { data: people } : sb.rpc('super_squad_people'), cards ? { data: cards } : sb.rpc('super_throw_cards')]);
  people = a.data || [];
  cards = b.data || [];
  const fresh = s => !T[s].user && T[s].cards.every(c => !c);
  if (fresh('home') && people[0]) T.home.user = people[0].id;
  if (fresh('away') && people[1]) T.away.user = people[1].id;
  // Cards that have gone since, and people who can't field a team any more.
  for (const s of ['home', 'away']) {
    T[s].cards = T[s].cards.map(c => (c && find(c.id)?.ovr[Math.min(c.lvl, find(c.id).ovr.length - 1)] ? c : null));
    if (T[s].user && !people.some(p => p.id === T[s].user)) T[s].user = people[0]?.id || null;
  }
  if (box.isConnected) draw();
}

const find = id => cards.find(c => c.id === id);
const rate = c => { const o = find(c.id).ovr; return o[Math.min(c.lvl, o.length - 1)]; };
const type = c => `${kindName(find(c.id))}${c.lvl ? ` · ${prestigeName(c.lvl)}` : ''}`;
const label = s => (T[s].user ? people.find(p => p.id === T[s].user)?.name || '?' : 'Custom team');
const spec = s => (T[s].user ? { user: T[s].user } : { cards: T[s].cards.filter(Boolean), venue: s === 'home' ? T[s].venue : null });

function side(s) {
  const t = T[s], n = t.cards.filter(Boolean);
  return `<section class="sq-trial"><h4>${s === 'home' ? 'Home' : 'Away'}</h4>
    <label>Team <select data-from="${s}"><option value="">Custom: any cards</option>${people.map(p => `<option value="${p.id}"${p.id === t.user ? ' selected' : ''}>${esc(p.name)} (${p.rating})</option>`).join('')}</select></label>
    ${t.user ? `<div class="sq-btns"><button class="tc-btn small" data-copy="${s}">Change their cards</button></div>` : `
      <ol>${t.cards.map((c, i) => `<li><button class="tc-reset sq-row" data-slot="${s}|${i}">${c ? `<strong>${rate(c)}</strong><span><b>${esc(find(c.id).name)}</b><span class="sq-type">${esc(type(c))}</span></span>` : `<strong>+</strong><span class="sq-type">${i ? `Player ${i + 1}` : 'Captain'}</span>`}</button></li>`).join('')}</ol>
      <p class="sq-type">${n.length === 6 ? `Average ${Math.round(n.reduce((a, c) => a + rate(c), 0) / 6)}. ` : ''}They play in this order: 1 to 3 then 4 to 6 in trebles, and in pairs in doubles.</p>
      ${s === 'home' ? `<label>Venue <select data-venue><option value="">None</option>${venues.map(v => `<option value="${esc(v.id)}"${v.id === t.venue?.id ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        ${t.venue ? `<label>Its level <select data-vlvl>${['Normal', 'Prestige I', 'Prestige II'].map((l, i) => `<option value="${i}"${i === t.venue.lvl ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}` : ''}
      <div class="sq-btns"><button class="tc-btn small" data-any="${s}">Random six</button><button class="tc-btn small" data-none="${s}">Clear</button></div>`}</section>`;
}

function draw() {
  const ready = ['home', 'away'].every(s => T[s].user || T[s].cards.every(Boolean));
  box.innerHTML = `<p class="muted small">Use anyone's team, or build one from any cards. Nothing here counts.</p>
    <div class="sq-trials">${side('home')}${side('away')}</div>
    <div class="sq-btns"><button class="tc-btn gold" data-paper${ready ? '' : ' disabled'}>Play 100 times</button><button class="tc-btn" data-real${ready ? '' : ' disabled'}>Play it yourself</button></div>
    <p class="muted small">If you play it yourself, you're the away team.</p>
    ${res ? sheet() : ''}`;
  const on = (sel, ev, fn) => box.querySelectorAll(sel).forEach(x => x.addEventListener(ev, () => fn(x)));
  const change = fn => { fn(); res = null; save(); draw(); };
  on('[data-from]', 'change', x => change(() => { T[x.dataset.from].user = x.value || null; }));
  on('[data-venue]', 'change', x => change(() => { T.home.venue = x.value ? { id: x.value, lvl: T.home.venue?.lvl || 0 } : null; }));
  on('[data-vlvl]', 'change', x => change(() => { T.home.venue.lvl = Number(x.value); }));
  on('[data-none]', 'click', x => change(() => { T[x.dataset.none] = empty(); }));
  on('[data-any]', 'click', x => change(() => {
    // Six different players, each on any of their cards at any level.
    const pool = [...cards], got = [], who = new Set();
    while (got.length < 6 && pool.length) {
      const [c] = pool.splice(Math.floor(Math.random() * pool.length), 1);
      if (!who.has(c.player_slug)) { who.add(c.player_slug); got.push({ id: c.id, lvl: Math.floor(Math.random() * c.ovr.length) }); }
    }
    T[x.dataset.any].cards = got;
  }));
  on('[data-copy]', 'click', async x => {
    const s = x.dataset.copy;
    x.disabled = true;
    const { data, error } = await sb.rpc('super_squad_team', { p_user: T[s].user });
    if (error) { toast(error.message); x.disabled = false; return; }
    change(() => { T[s] = { user: null, cards: data.cards, venue: data.venue }; });
  });
  on('[data-slot]', 'click', x => { const [s, i] = x.dataset.slot.split('|'); pick(s, Number(i)); });
  on('[data-paper]', 'click', x => go(x, false));
  on('[data-real]', 'click', x => go(x, true));
}

async function go(b, play) {
  b.disabled = true;
  const names = [label('home'), label('away')];
  const { data, error } = await sb.rpc('super_squad_trial', { p_home: spec('home'), p_away: spec('away'), p_play: play });
  if (error) { toast(error.message); b.disabled = false; return; }
  if (play) { kit.play(); return; }
  res = { ...data, names };
  if (!box.isConnected) return;
  draw();
  box.querySelector('.sq-sheet').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function sheet() {
  const g = res.game, h = res.home, a = res.away, top = (t, name) => `<div><b>${esc(name)}</b><span class="sq-type">Rated ${t.rating}</span></div>`;
  return `<section class="sq-sheet">
    <p class="sq-pct">The home team won <b>${res.home_pct}</b> of 100. Here's one more:</p>
    <header>${top(h, res.names[0])}<strong>${g.for}–${g.against}</strong>${top(a, res.names[1])}</header>
    ${h.venue ? `<p class="sq-type">At ${esc(h.venue.name)}${h.venue.prestige ? ` (${prestigeName(h.venue.prestige)})` : ''}: ${kit.buff(h.venue)}</p>` : '<p class="sq-type">No home venue</p>'}
    ${matchRows(g.matches, h.cards, a.cards)}
  </section>`;
}

// Picking a card: a plain list of every card at every level, best first.
function pick(s, i) {
  const all = cards.flatMap(c => c.ovr.map((o, lvl) => ({ c, lvl, o }))).sort((x, y) => y.o - x.o), m = document.createElement('div');
  m.className = 'tt-modal tc-scope sq-modal';
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  m.setAttribute('aria-label', 'Pick a card');
  m.innerHTML = `<div class="sq-pick"><div class="sq-pickbar"><b>${i ? `Player ${i + 1}` : 'Captain'}</b>${T[s].cards[i] ? '<button class="tc-btn small" data-out>Take out</button>' : ''}<button class="tc-btn small" data-close>Close</button></div>
    <div class="sq-filter"><input type="search" data-find placeholder="Search for a player" aria-label="Search for a player" autocomplete="off">
      <select data-kind aria-label="Card type"><option value="">All cards</option>${KINDS.filter(k => cards.some(c => c.kind === k)).map(k => `<option value="${k}">${esc(KIND_LABEL[k] || k)}</option>`).join('')}</select></div>
    <div class="sq-lines" data-list></div></div>`;
  const list = m.querySelector('[data-list]'), held = holdPage();
  let most = 80, shown = [];
  const close = () => { held(); m.remove(); box.querySelector(`[data-slot="${s}|${i}"]`)?.focus({ preventScroll: true }); };
  const fill = () => {
    const q = m.querySelector('[data-find]').value.trim().toLowerCase(), kind = m.querySelector('[data-kind]').value;
    shown = all.filter(x => (!q || x.c.name.toLowerCase().includes(q)) && (!kind || x.c.kind === kind));
    list.innerHTML = shown.slice(0, most).map((x, n) => `<button class="tc-reset sq-row" data-n="${n}"><strong>${x.o}</strong><span><b>${esc(x.c.name)}</b><span class="sq-type">${esc(kindName(x.c))}${x.lvl ? ` · ${prestigeName(x.lvl)}` : ''}</span></span></button>`).join('')
      + (shown.length > most ? `<button class="tc-btn small" data-more>Show more (${shown.length - most} left)</button>` : '') || '<p class="muted">No cards like that.</p>';
  };
  const again = () => { most = 80; fill(); list.scrollTop = 0; };
  fill();
  m.querySelector('[data-find]').addEventListener('input', again);
  m.querySelector('[data-kind]').addEventListener('change', again);
  m.addEventListener('click', e => {
    if (e.target === m || e.target.closest('[data-close]')) { close(); return; }
    if (e.target.closest('[data-more]')) { most += 120; fill(); return; }
    const b = e.target.closest('[data-n]');
    if (!b && !e.target.closest('[data-out]')) return;
    T[s].cards[i] = b ? { id: shown[b.dataset.n].c.id, lvl: shown[b.dataset.n].lvl } : null;
    res = null;
    save();
    draw();
    close();
  });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(m);
  m.querySelector('[data-close]').focus({ preventScroll: true });
}
