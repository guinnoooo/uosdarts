// The Christmas tree: a little room with shelves for Snow Globes and a tree
// for Baubles. Put up the ones you own; hang every Bauble and the star on top
// opens, and you pick one Christmas Star card to keep. Nothing is handed in.
// The database checks everything (card_tree, card_tree_place,
// card_tree_claim); this page only draws the room.

import { sb, esc, toast } from '../db.js';
import { cardHTML } from '../cards.js';
import { cardImage } from '../card-images.js';
import { refreshNav } from '../cards-nav.js';

// The room is drawn at 720 x 760 and scaled to fit the page.
const W = 720;
const H = 760;

// Where each Bauble hangs: rows of 1, 2, 3 and 4 down the tree.
const HOOKS = [
  [470, 190],
  [420, 290], [530, 290],
  [388, 395], [480, 408], [572, 395],
  [374, 505], [444, 522], [516, 522], [586, 505],
];
// Where each Snow Globe sits: two on the top shelf, three below.
const SHELF = [[79, 318], [153, 318], [42, 470], [116, 470], [190, 470]];

const initials = name => String(name || '').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
const STAR = 'M50 4 L61.8 37.6 L97.6 38.2 L69 59.8 L79.4 94 L50 73.6 L20.6 94 L31 59.8 L2.4 38.2 L38.2 37.6 Z';

let T = null; // the tree as card_tree last gave it
let panelEl = null;
let ctxRef = null;
let superUser = false;
let fitObserver = null;

export async function drawTree(panel, ctx, isSuper) {
  panelEl = panel;
  ctxRef = ctx;
  superUser = isSuper;
  panel.innerHTML = '<p class="muted">Putting the tree up…</p>';
  const { data, error } = await sb.rpc('card_tree');
  if (error) { panel.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  T = data;
  draw();
}

function timeLeft() {
  const ms = new Date(T.ends) - Date.now();
  if (ms <= 0) return 'The tree has come down for this year.';
  const d = Math.floor(ms / 86400000);
  const h = Math.floor(ms / 3600000) % 24;
  return `The tree comes down at midnight at the end of 27 December: ${d ? `${d} day${d === 1 ? '' : 's'} ` : ''}${h} hour${h === 1 ? '' : 's'} left.`;
}

// A Bauble as it hangs on the tree.
function ornament(b, x, y) {
  const url = b.owned ? cardImage(b.player_slug, 'bauble') : null;
  const face = url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials(b.name))}</span>`;
  const state = b.placed ? 'up' : b.owned ? 'ready' : 'missing';
  const label = b.placed ? `${b.name}'s Bauble, on the tree` : b.owned ? `Hang ${b.name}'s Bauble` : `${b.name}'s Bauble, not found yet`;
  return `<button class="tt-orn ${state}" data-spot="${esc(b.id)}" style="left: ${x - 30}px; top: ${y}px" aria-label="${esc(label)}" title="${esc(b.name)}">
    <i class="tt-string" aria-hidden="true"></i><i class="tt-cap" aria-hidden="true"></i><b>${state === 'up' ? face : state === 'ready' ? '<span>+</span>' : face}</b>
  </button>`;
}

// A Snow Globe on its shelf, snowing.
function globe(g, x, y) {
  const url = g.owned ? cardImage(g.player_slug, 'snowglobe') : null;
  const state = g.placed ? 'up' : g.owned ? 'ready' : 'missing';
  const flakes = Array.from({ length: 6 }, (_, i) => `<i data-fall="${3 + (i % 3)},${-(i * 0.6).toFixed(1)},-10,70" style="left: ${(i * 29 + 9) % 80 + 8}%; top: 0"></i>`).join('');
  const face = state === 'up' ? `${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials(g.name))}</span>`}<span class="tt-snow" data-live="snow">${flakes}</span>`
    : state === 'ready' ? '<span>+</span>' : `<span>${esc(initials(g.name))}</span>`;
  const label = g.placed ? `${g.name}'s Snow Globe, on the shelf` : g.owned ? `Put ${g.name}'s Snow Globe on the shelf` : `${g.name}'s Snow Globe, not found yet`;
  return `<button class="tt-globe ${state}" data-spot="${esc(g.id)}" style="left: ${x}px; top: ${y}px" aria-label="${esc(label)}" title="${esc(g.name)}">
    <b>${face}</b><i class="tt-base" aria-hidden="true"></i>
  </button>`;
}

function draw() {
  const hung = T.baubles.filter(b => b.placed).length;
  const shelved = T.globes.filter(g => g.placed).length;
  const all = hung === T.baubles.length && T.baubles.length > 0;
  const starState = T.star ? 'claimed' : all ? 'ready' : 'locked';
  const windowSnow = Array.from({ length: 14 }, (_, i) => `<i data-fall="${6 + (i % 4)},${-(i * 0.8).toFixed(1)},-20,190" style="left: ${(i * 37 + 5) % 94 + 2}%; top: 0; width: ${2 + (i % 2)}px; height: ${2 + (i % 2)}px"></i>`).join('');
  panelEl.innerHTML = `
    ${T.testing ? `<p class="tt-test">Testing: only super admins can see the tree. Every Bauble and Snow Globe counts as yours, and claiming the star keeps nothing. <button class="tc-btn small" data-reset>Start my tree again</button> <button class="tc-btn small gold" data-launch>Launch Christmas for everyone</button></p>` : ''}
    <p class="muted tt-lead">Put up the Baubles and Snow Globes you've pulled. Hang all ${T.baubles.length} Baubles and the star on top lights up: make a Christmas Star card of any player you like. Your cards stay yours.</p>
    <p class="tt-count"><b>${hung} / ${T.baubles.length}</b> Baubles hung · <b>${shelved} / ${T.globes.length}</b> Snow Globes on the shelf</p>
    <div class="tt-frame" data-frame>
      <div class="tt-room" data-room style="width: ${W}px; height: ${H}px">
        <div class="tt-wall" aria-hidden="true"></div>
        <div class="tt-window" aria-hidden="true"><span class="tt-sky" data-live="snow">${windowSnow}</span><i class="tt-bar v"></i><i class="tt-bar h"></i></div>
        <div class="tt-floor" aria-hidden="true"></div>
        <div class="tt-rug" aria-hidden="true"></div>
        <div class="tt-shelf" style="top: 400px; left: 51px; width: 196px" aria-hidden="true"></div>
        <div class="tt-shelf" style="top: 552px" aria-hidden="true"></div>
        <svg class="tt-tree" aria-hidden="true" width="420" height="640" viewBox="0 0 420 640" style="left: 270px; top: 70px">
          <rect x="185" y="560" width="50" height="60" rx="4" fill="#5b3a1e"></rect>
          <polygon points="210,20 330,190 90,190" fill="#1f6b3f"></polygon>
          <polygon points="210,100 370,320 50,320" fill="#1c6039"></polygon>
          <polygon points="210,200 400,450 20,450" fill="#185634"></polygon>
          <polygon points="210,300 420,575 0,575" fill="#144b2d"></polygon>
          <path d="M120 175 Q210 215 300 175 M85 300 Q210 350 335 300 M50 430 Q210 490 370 430 M25 555 Q210 620 395 555" stroke="#e0b23a" stroke-width="3" fill="none" stroke-dasharray="2 7" stroke-linecap="round" opacity="0.9"></path>
        </svg>
        <div class="tt-presents" aria-hidden="true"><i style="left: 0; width: 70px; height: 54px; background: #b51e30"></i><i style="left: 58px; width: 56px; height: 72px; background: #1f5c8a"></i><i style="left: 300px; width: 64px; height: 48px; background: #d8a520"></i><i style="left: 350px; width: 54px; height: 62px; background: #6e2c8c"></i></div>
        <button class="tt-star ${starState}" data-star aria-label="${starState === 'claimed' ? 'Your Christmas Star card' : starState === 'ready' ? 'Claim the star' : `The star: hang all ${T.baubles.length} Baubles to light it`}" style="left: 442px; top: 24px">
          <svg width="76" height="76" viewBox="0 0 100 100" aria-hidden="true"><path d="${STAR}"></path></svg>
          ${starState === 'locked' ? `<span>${hung}/${T.baubles.length}</span>` : ''}
        </button>
        ${T.baubles.map((b, i) => HOOKS[i] ? ornament(b, HOOKS[i][0], HOOKS[i][1]) : '').join('')}
        ${T.globes.map((g, i) => SHELF[i] ? globe(g, SHELF[i][0], SHELF[i][1]) : '').join('')}
      </div>
    </div>
    <p class="muted small tt-end">${esc(timeLeft())}</p>`;

  const frame = panelEl.querySelector('[data-frame]');
  const room = panelEl.querySelector('[data-room]');
  const fit = () => {
    const k = Math.min(1, frame.clientWidth / W);
    room.style.transform = `scale(${k})`;
    frame.style.height = `${H * k}px`;
  };
  fit();
  fitObserver?.disconnect();
  fitObserver = new ResizeObserver(fit);
  fitObserver.observe(frame);

  panelEl.querySelectorAll('[data-spot]').forEach(b => b.addEventListener('click', () => spot(b.dataset.spot)));
  panelEl.querySelector('[data-star]').addEventListener('click', star);
  panelEl.querySelector('[data-launch]')?.addEventListener('click', async () => {
    if (!confirm('Launch Christmas for everyone? The Christmas Series, Bauble, Snow Globe and Star cards go live, the Christmas pack goes on sale and the tree opens, until the end of 27 December.')) return;
    const { data, error } = await sb.rpc('super_christmas_launch');
    if (error) { toast(error.message); return; }
    toast(`Christmas is live: ${data.cards} cards turned on`, false);
    refreshNav();
    drawTree(panelEl, ctxRef, superUser);
  });
  panelEl.querySelector('[data-reset]')?.addEventListener('click', async () => {
    const { error } = await sb.rpc('super_tree_reset');
    if (error) { toast(error.message); return; }
    drawTree(panelEl, ctxRef, superUser);
  });
}

async function place(id, on) {
  const { data, error } = await sb.rpc('card_tree_place', { p_card: id, p_on: on });
  if (error) { toast(error.message); return false; }
  T = data;
  draw();
  return true;
}

function find(id) {
  return T.baubles.find(b => b.id === id) || T.globes.find(g => g.id === id);
}

function spot(id) {
  const c = find(id);
  if (!c) return;
  const what = c.kind === 'bauble' ? 'Bauble' : 'Snow Globe';
  if (!c.owned) { toast(`You haven't found ${c.name}'s ${what} yet. They come in Christmas packs.`); return; }
  if (!c.placed) { place(id, true); return; }
  // Up already: show the card, with the option to take it down.
  const m = modal(`<div class="tt-show">${cardHTML(c, ctxRef, window.innerWidth < 640 ? 0.7 : 0.9)}</div>
    <div class="tt-actions"><button class="tc-btn" data-down>Take it down</button><button class="tc-btn gold" data-close>Close</button></div>`);
  m.querySelector('[data-down]').addEventListener('click', async () => { if (await place(id, false)) m.remove(); });
}

function star() {
  if (T.star) {
    const c = T.star_card;
    if (c) modal(`<p class="tt-modal-title">Your Christmas Star</p><div class="tt-show">${cardHTML(c, ctxRef, window.innerWidth < 640 ? 0.7 : 0.9)}</div><div class="tt-actions"><button class="tc-btn gold" data-close>Close</button></div>`);
    return;
  }
  const left = T.baubles.filter(b => !b.placed).length;
  if (left) { toast(`Hang ${left} more Bauble${left === 1 ? '' : 's'} to light the star.`, false); return; }
  // Any player: search, see their star card, claim it.
  const s = window.innerWidth < 640 ? 0.6 : 0.8;
  let chosen = null;
  const preview = p => cardHTML({ id: `star:${p.slug}`, kind: 'star', player_slug: p.slug, name: p.name, info: {} }, ctxRef, s);
  const m = modal(`<p class="tt-modal-title">The star is lit. Pick any player for your Christmas Star</p>
    <div class="tt-starpick">
      <div class="tt-starlist">
        <input type="search" class="tt-search" placeholder="Search players" aria-label="Search players" data-search>
        <div class="tt-players" data-players role="listbox" aria-label="Players"></div>
      </div>
      <div class="tt-preview" data-preview><p class="muted">Pick a player to see their star.</p></div>
    </div>
    <div class="tt-actions"><button class="tc-btn" data-close>Not yet</button><button class="tc-btn gold" data-claim disabled>Pick a player</button></div>`);
  const list = m.querySelector('[data-players]');
  const claim = m.querySelector('[data-claim]');
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fill = q => {
    const shown = T.players.filter(p => !q || norm(p.name).includes(norm(q)));
    list.innerHTML = shown.length
      ? shown.map(p => `<button class="tc-reset tt-player" role="option" data-slug="${esc(p.slug)}" aria-selected="${p.slug === chosen}">${esc(p.name)}</button>`).join('')
      : '<p class="muted small">No players match.</p>';
  };
  fill('');
  m.querySelector('[data-search]').addEventListener('input', e => fill(e.target.value.trim()));
  list.addEventListener('click', e => {
    const b = e.target.closest('[data-slug]');
    if (!b) return;
    chosen = b.dataset.slug;
    list.querySelectorAll('[data-slug]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    const p = T.players.find(x => x.slug === chosen);
    m.querySelector('[data-preview]').innerHTML = preview(p);
    claim.textContent = `Claim ${p.name}`;
    claim.disabled = false;
  });
  claim.addEventListener('click', async () => {
    const p = T.players.find(x => x.slug === chosen);
    if (!p || !confirm(`Make your Christmas Star ${p.name}? You only get one.`)) return;
    claim.disabled = true;
    const { data, error } = await sb.rpc('card_tree_claim', { p_player: chosen });
    if (error) { toast(error.message); claim.disabled = false; return; }
    m.remove();
    refreshNav();
    modal(`<p class="tt-modal-title">${data.test ? 'Test claim: nothing was kept' : 'Merry Christmas! The star is yours'}</p>
      <div class="tt-show">${cardHTML(data, ctxRef, window.innerWidth < 640 ? 0.7 : 0.9)}</div>
      <div class="tt-actions">${data.test ? '' : '<a class="tc-btn" href="/collection/">View collection</a>'}<button class="tc-btn gold" data-close>Close</button></div>`);
    if (!data.test) { T.star = data.id; T.star_card = data; draw(); }
  });
}

function modal(html) {
  const m = document.createElement('div');
  m.className = 'tt-modal tc-scope';
  m.setAttribute('role', 'dialog');
  m.innerHTML = `<div class="tt-modal-in">${html}</div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') m.remove(); });
  m.querySelector('button')?.focus({ preventScroll: true });
  return m;
}
