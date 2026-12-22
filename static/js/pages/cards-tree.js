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
// The tree's middle is at x 480, so each row is even about it.
const HOOKS = [
  [480, 196],
  [426, 296], [534, 296],
  [392, 400], [480, 414], [568, 400],
  [374, 508], [444, 524], [516, 524], [586, 508],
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
  return `Comes down at 5pm on 28 December · ${d ? `${d}d ` : ''}${h}h left`;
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

// A wrapped present, drawn as a real box in 3D: the box, a lid with its
// ribbon, a glow for when it opens. The bow sits on top of the lid but is
// drawn flat over the box, so it never cuts into the lid. Its wrapping shows
// its tier.
export function presentHTML(tier) {
  const face = c => `<i class="${c}"><b aria-hidden="true"></b></i>`;
  return `<span class="tp t${tier}" aria-hidden="true">
    <span class="tp-shadow"></span><span class="tp-aura"></span><span class="tp-glow"></span>
    <span class="tp-scene">
      <span class="tp-box">${face('bf')}${face('bb')}${face('br')}${face('bl')}<i class="bi"></i></span>
      <span class="tp-lid">${face('lf')}${face('lb')}${face('lr')}${face('ll')}<i class="lt"><b></b><b class="h"></b></i></span>
    </span>
    <span class="tp-bow"><i class="bw1"></i><i class="bw2"></i><i class="kn"></i></span>
  </span>`;
}

const TIER_NAME = ['Brown Paper', 'Christmas', 'Tartan', 'Frosted', 'Golden', 'Star'];

// Presents sit in a row on the floor under the tree, centred on its trunk.
function presentSpot(p, i, all) {
  const gap = Math.min(80, 390 / Math.max(1, all.length - 1));
  const x = 476 + (i - (all.length - 1) / 2) * gap;
  const y = 650;
  const when = p.day ? new Date(`${p.day}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : `${p.tier} globe${p.tier === 1 ? '' : 's'}`;
  return `<button class="tt-present" data-present="${i}" style="left: ${Math.round(x - 38)}px; top: ${y - 30}px; z-index: ${10 + i}" aria-label="Open your ${TIER_NAME[p.tier]} present (${esc(when)})" title="${esc(`${TIER_NAME[p.tier]} present · ${when}`)}">${presentHTML(p.tier)}</button>`;
}

// Trading in: 10 Baubles for a Bauble you pick, 3 Snow Globes for a Snow
// Globe, or 15 Baubles for a Snow Globe. Only spares can go: one of every
// Bauble is always kept (`keepAll`), and one of every Snow Globe on the shelf.
const KIND = {
  bauble: { many: 'Baubles', one: 'Bauble', where: 'tree', keepAll: true, list: () => T.baubles },
  snowglobe: { many: 'Snow Globes', one: 'Snow Globe', where: 'shelf', keepAll: false, list: () => T.globes },
};
const SWAP = {
  bauble: { from: 'bauble', to: 'bauble', need: 10, tab: 'Baubles (10 for 1)' },
  snowglobe: { from: 'snowglobe', to: 'snowglobe', need: 3, tab: 'Snow Globes (3 for 1)' },
  globe: { from: 'bauble', to: 'snowglobe', need: 15, tab: '15 Baubles for a Snow Globe' },
};

// Your copies of one kind. The first copy of each card is the one you keep
// when it's in the room (`up`), or always for Baubles (`held`).
function copies(kind, list) {
  const placed = new Set(KIND[kind].list().filter(c => c.placed).map(c => c.id));
  const seen = new Set();
  return list.map(x => {
    const first = !seen.has(x.id);
    seen.add(x.id);
    const up = first && placed.has(x.id);
    return { ...x, up, held: first && (up || KIND[kind].keepAll) };
  });
}

// Suggests which to hand in: spare copies only, most copies first so stacks
// shrink evenly.
function handIn(mode, list) {
  const n = {};
  list.forEach(x => { n[x.id] = (n[x.id] || 0) + 1; });
  return list.filter(x => !x.held).sort((a, b) => n[b.id] - n[a.id]).slice(0, SWAP[mode].need);
}

// Trading in, in two steps: pick the cards to hand in, then pick the one you
// get for them.
function tradeIn() {
  let mode = 'bauble';
  let chosen = new Set();
  let step = 1;
  let target = null;
  const m = modal('<div class="tt-help tt-swapbox" data-swapbox></div>');
  const box = m.querySelector('[data-swapbox]');
  // In test mode there are no real cards, so show three of each to pick from.
  const from = () => SWAP[mode].from;
  const mine = () => copies(from(), T.testing
    ? KIND[from()].list().flatMap((c, i) => [1, 2, 3].map(n => ({ pull: -3 * i - n, id: c.id, kind: from() })))
    : (T.spares || []).filter(x => x.kind === from()).sort((a, b) => a.id.localeCompare(b.id) || a.pull - b.pull));
  const card = (id, kind) => KIND[kind].list().find(c => c.id === id);
  const s = window.innerWidth < 640 ? 0.2 : 0.24;

  const render = () => {
    const S = SWAP[mode], F = KIND[S.from], G = KIND[S.to];
    const list = mine();
    const free = list.filter(x => !x.held).length;
    const tabs = `<div class="tt-tabs">${Object.keys(SWAP).map(k => `<button class="tc-btn small${k === mode ? ' gold' : ''}" data-mode="${k}">${SWAP[k].tab}</button>`).join('')}</div>`;
    const keepNote = F.keepAll ? 'you keep one of each' : `ones on the ${F.where} stay there`;
    if (step === 1) {
      box.innerHTML = `<p class="tt-modal-title">Trade in</p>${tabs}
        <p>Pick ${S.need} spare ${F.many} to hand in. <b>${chosen.size}/${S.need}</b></p>
        ${list.length ? `<div class="tt-handin">${list.map(x => {
          const c = card(x.id, S.from);
          const tag = x.up ? `on the ${F.where}` : x.held ? 'keeping' : '';
          return `<button class="tc-reset tt-handcard" data-pull="${x.pull}" aria-pressed="${chosen.has(x.pull)}"${x.held ? ' disabled' : ''}>${cardHTML({ ...c, kind: S.from }, ctxRef, s)}${tag ? `<span>${tag}</span>` : ''}</button>`;
        }).join('')}</div>` : `<p class="muted">You don't have any ${F.many} yet.</p>`}
        ${free < S.need ? `<p class="muted small">You need ${S.need - free} more spare ${F.many} to trade in (${keepNote}).</p>` : ''}
        <div class="tt-actions"><button class="tc-btn" data-close>Close</button>${free >= S.need ? `<button class="tc-btn" data-spares>Pick spares for me</button>` : ''}<button class="tc-btn gold" data-next${chosen.size === S.need ? '' : ' disabled'}>Next</button></div>`;
    } else {
      box.innerHTML = `<p class="tt-modal-title">Pick your ${G.one}</p>
        <p>For the ${S.need} ${F.many} you're handing in.</p>
        <div class="tt-swaplist">${G.list().map(c => `<button class="tc-reset tt-player" data-target="${esc(c.id)}" aria-pressed="${c.id === target}">${esc(c.name)}${c.owned && !T.testing ? '' : ' <i>new</i>'}</button>`).join('')}</div>
        <div class="tt-actions"><button class="tc-btn" data-back>Back</button><button class="tc-btn gold" data-go${target ? '' : ' disabled'}>${target ? `Trade in for ${esc(card(target, S.to).name)}` : 'Pick one'}</button></div>`;
    }
  };

  box.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const S = SWAP[mode], F = KIND[S.from], G = KIND[S.to];
    if (b.dataset.mode) { mode = b.dataset.mode; chosen = new Set(); step = 1; target = null; render(); return; }
    if (b.dataset.pull) {
      const id = Number(b.dataset.pull);
      if (chosen.has(id)) chosen.delete(id);
      else if (chosen.size < S.need) chosen.add(id);
      render();
      return;
    }
    if ('spares' in b.dataset) { chosen = new Set(handIn(mode, mine()).map(x => x.pull)); render(); return; }
    if ('next' in b.dataset) { step = 2; render(); return; }
    if ('back' in b.dataset) { step = 1; render(); return; }
    if (b.dataset.target) { target = b.dataset.target; render(); return; }
    if ('go' in b.dataset) {
      if (!target) return;
      if (!T.testing && !confirm(`Hand in these ${S.need} ${F.many} for ${card(target, S.to).name}'s ${G.one}? They're gone for good.`)) return;
      b.disabled = true;
      const { data, error } = await sb.rpc('card_tree_swap', { p_pulls: T.testing ? [] : [...chosen], p_target: target });
      if (error) { toast(error.message); b.disabled = false; return; }
      m.remove();
      modal(`<p class="tt-modal-title">${data.test ? 'Test trade in: nothing changed' : `${esc(data.name)}'s ${KIND[data.kind].one} is yours`}</p>
        <div class="tt-show">${cardHTML(data, ctxRef, window.innerWidth < 640 ? 0.7 : 0.9)}</div>
        <div class="tt-actions"><button class="tc-btn gold" data-close>Done</button></div>`);
      if (!data.test) drawTree(panelEl, ctxRef, superUser);
    }
  });
  render();
}

function help() {
  modal(`<div class="tt-help">
    <p class="tt-modal-title">How the tree works</p>
    <ul>
      <li>Tap a glowing spot to put up a Bauble or Snow Globe you've pulled. Your cards stay yours.</li>
      <li>Hang all ${T.baubles.length} Baubles and the star lights up: make a Christmas Star card of any player.</li>
      <li>Every midnight a present appears under the tree. The more Snow Globes on the shelf, the better it is.</li>
      <li>Trade in spare Baubles and Snow Globes: 10 Baubles for a Bauble, 3 Snow Globes for a Snow Globe, or 15 Baubles for a Snow Globe. You keep one of every Bauble, and the Snow Globes on your shelf.</li>
      <li>The tree comes down at 5pm on 28 December, along with any presents not opened.</li>
    </ul>
    <div class="tt-actions"><button class="tc-btn gold" data-close>Got it</button></div>
  </div>`);
}

// Opening a present: it wiggles, the lid and bow fly off, light spills out,
// then the cards come out.
function openPresent(p) {
  // A second tap on the same present (or a quick double tap) does nothing.
  if (!(T.presents || []).includes(p) || document.querySelector('.tt-open')) return;
  // The present is as big as the screen allows, up to 1.6 times its size.
  const k = Math.max(0.8, Math.min(1.6, (window.innerHeight - 200) / 340, (window.innerWidth - 40) / 288));
  const m = modal(`<div class="tt-open" data-stage>
      <button class="tc-reset tt-bigpresent" data-tap aria-label="Open the present" style="width: ${Math.round(180 * k)}px; height: ${Math.round(190 * k)}px; margin-bottom: ${Math.round(40 * k)}px; --k: ${k.toFixed(3)}">${presentHTML(p.tier)}</button>
      <p class="tt-hint" data-hint>Tap to open</p>
      <div class="tt-got" data-got></div>
      <div class="tt-actions" data-done hidden><button class="tc-btn" data-qs hidden></button><a class="tc-btn" href="/collection/" data-coll hidden>View collection</a><button class="tc-btn gold" data-close>Done</button></div>
    </div>`, true);
  const box = m.querySelector('.tp');
  const tap = m.querySelector('[data-tap]');
  let going = false;
  tap.addEventListener('click', async () => {
    if (going) return;
    going = true;
    m.querySelector('[data-hint]').textContent = '';
    box.classList.add('shake');
    const [res] = await Promise.all([
      sb.rpc('card_tree_open_present', p.day ? { p_day: p.day } : { p_tier: p.tier }),
      new Promise(ok => setTimeout(ok, 800)),
    ]);
    if (res.error) { toast(res.error.message); m.remove(); drawTree(panelEl, ctxRef, superUser); return; }
    // Opened: take it from under the tree straight away, however the pop-up
    // is closed.
    if (!res.data.test) {
      T.presents = T.presents.filter(x => x !== p);
      draw();
    }
    box.classList.remove('shake');
    box.classList.add('open');
    await new Promise(ok => setTimeout(ok, 900));
    const cards = res.data.cards || [];
    // Cards sized so they all fit on the screen.
    const perRow = Math.min(cards.length, window.innerWidth < 640 ? 3 : 4);
    const rows = Math.ceil(cards.length / perRow);
    const s = Math.max(0.24, Math.min(0.5, (window.innerWidth - 40 - (perRow - 1) * 10) / perRow / 300, (window.innerHeight - 200 - (rows - 1) * 10) / rows / 420));
    tap.classList.add('gone');
    m.querySelector('[data-got]').innerHTML = `${res.data.test ? '<p class="tt-hint">Test present: nothing was kept</p>' : ''}
      <div class="tt-cards" style="max-width: ${Math.ceil(perRow * (300 * s + 10))}px">${cards.map((c, i) => `<div style="animation-delay: ${i * 110}ms">${cardHTML(c, ctxRef, s)}</div>`).join('')}</div>
      ${res.data.tokens ? `<p class="tt-hint">+${Number(res.data.tokens).toLocaleString('en-GB')} tokens</p>` : ''}`;
    m.querySelector('[data-done]').hidden = false;
    // The cards are out: the pop-up scrolls again, so everything can be reached.
    m.classList.remove('fixed');
    m.querySelector('[data-done] [data-close]').focus({ preventScroll: true });
    if (!res.data.test) {
      m.querySelector('[data-coll]').hidden = false;
      offerQuickSell(m, cards);
    }
    refreshNav();
  });
}


// The tree, drawn at 420 x 640 (its middle at x 210). Each layer of
// branches has tufted sides and a drooping, scalloped hem dusted with snow.
// The layers are drawn from the bottom up, all in one shading across the
// whole tree, each casting a soft shadow on the one below; lights twinkle
// along the tinsel.
const TIERS = [[20, 196, 128], [96, 322, 168], [190, 452, 196], [290, 578, 214]];

function tierPath([top, bottom, half]) {
  // The right side, from the top down: each tuft juts out, then tucks back in.
  const n = 6;
  const right = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const y = top + (bottom - top) * t;
    const x = half * t;
    right.push([x + 5, y + 3]);
    if (i < n) right.push([x - 7, y - 1]);
  }
  const pt = ([x, y], dir) => `${(210 + dir * x).toFixed(1)} ${y.toFixed(1)}`;
  // The hem, right to left, in drooping scallops.
  const scallops = Math.round(half / 24);
  let hem = '';
  for (let k = 0; k < scallops; k++) {
    const x1 = 210 + (half + 5) - (2 * (half + 5) * (k + 1)) / scallops;
    const xm = 210 + (half + 5) - (2 * (half + 5) * (k + 0.5)) / scallops;
    hem += ` Q${xm.toFixed(1)} ${(bottom + 19).toFixed(1)} ${x1.toFixed(1)} ${(bottom + 3).toFixed(1)}`;
  }
  return `M210 ${top} ${right.map(p => `L${pt(p, 1)}`).join(' ')}${hem} ${right.slice().reverse().slice(1).map(p => `L${pt(p, -1)}`).join(' ')} Z`;
}

function snowHem([, bottom, half]) {
  const scallops = Math.round(half / 24);
  let out = '';
  for (let k = 0; k < scallops; k++) {
    if ((k + Math.round(bottom)) % 3 === 0) continue;
    const xm = 210 + (half + 5) - (2 * (half + 5) * (k + 0.5)) / scallops;
    const w = (half + 5) / scallops;
    out += `<path d="M${(xm - w * 0.55).toFixed(1)} ${bottom + 6} Q${xm.toFixed(1)} ${bottom + 15} ${(xm + w * 0.55).toFixed(1)} ${bottom + 6} Q${xm.toFixed(1)} ${bottom + 9} ${(xm - w * 0.55).toFixed(1)} ${bottom + 6} Z" fill="#eef4ff" opacity="0.8"></path>`;
  }
  return out;
}

function treeSVG() {
  const lights = [];
  const garlands = [[150, 182, 270, 182, 36], [102, 302, 318, 302, 46], [62, 432, 358, 432, 54], [30, 556, 390, 556, 60]];
  const glPaths = garlands.map(([x1, y1, x2, y2, sag]) => `M${x1} ${y1} Q210 ${y1 + sag * 2} ${x2} ${y2}`);
  garlands.forEach(([x1, y1, x2, , sag], g) => {
    for (let i = 1; i < 9; i++) {
      const t = i / 9;
      const x = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * 210 + t * t * x2;
      const y = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * (y1 + sag * 2) + t * t * y1;
      lights.push(`<circle class="tt-light" cx="${x.toFixed(1)}" cy="${(y + 4).toFixed(1)}" r="3.2" style="animation-delay: -${((i * 0.7 + g * 0.45) % 3).toFixed(2)}s"></circle>`);
    }
  });
  return `<svg class="tt-tree" aria-hidden="true" width="420" height="660" viewBox="0 0 420 660" style="left: 270px; top: 70px">
    <defs>
      <linearGradient id="ttNeedle" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="400" y2="120"><stop offset="0" stop-color="#3b8a52"></stop><stop offset="0.45" stop-color="#236a3c"></stop><stop offset="1" stop-color="#123f20"></stop></linearGradient>
      <linearGradient id="ttShade" gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="0" y2="600"><stop offset="0" stop-color="rgba(255,255,255,0.06)"></stop><stop offset="1" stop-color="rgba(0,0,0,0.18)"></stop></linearGradient>
      <pattern id="ttTufts" width="14" height="10" patternUnits="userSpaceOnUse"><path d="M2 9 L5 3 M7 9 L9 2 M11 9 L13 4" stroke="rgba(140,200,140,0.22)" stroke-width="1" stroke-linecap="round"></path></pattern>
      <radialGradient id="ttGlowTree" cx="0.5" cy="0.55" r="0.55"><stop offset="0" stop-color="rgba(255,214,140,0.35)"></stop><stop offset="1" stop-color="rgba(255,214,140,0)"></stop></radialGradient>
      <linearGradient id="ttBasket" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a6b3a"></stop><stop offset="1" stop-color="#5e3d1c"></stop></linearGradient>
    </defs>
    <ellipse cx="210" cy="330" rx="230" ry="320" fill="url(#ttGlowTree)"></ellipse>
    <rect x="196" y="560" width="28" height="56" fill="#4a2d14"></rect>
    <path d="M150 600 L270 600 L258 652 L162 652 Z" fill="url(#ttBasket)"></path>
    <path d="M154 612 H266 M157 624 H263 M159 636 H261" stroke="rgba(40,22,8,0.45)" stroke-width="2"></path>
    <path d="M146 598 H274" stroke="#b58552" stroke-width="7" stroke-linecap="round"></path>
    ${TIERS.slice().reverse().map(t => `<path d="${tierPath(t)}" fill="rgba(5,25,12,0.45)" transform="translate(0 7)"></path><path d="${tierPath(t)}" fill="url(#ttNeedle)"></path><path d="${tierPath(t)}" fill="url(#ttShade)"></path><path d="${tierPath(t)}" fill="url(#ttTufts)"></path>${snowHem(t)}`).join('')}
    ${glPaths.map(d => `<path d="${d}" stroke="#a87808" stroke-width="5" fill="none" opacity="0.55"></path><path d="${d}" stroke="#ffd75a" stroke-width="3" fill="none" stroke-dasharray="1 4" stroke-linecap="round"></path>`).join('')}
    ${lights.join('')}
  </svg>`;
}

function draw() {
  // Redrawing keeps the page where it was.
  const scrollY = window.scrollY;
  const hung = T.baubles.filter(b => b.placed).length;
  const shelved = T.globes.filter(g => g.placed).length;
  const all = hung === T.baubles.length && T.baubles.length > 0;
  const starState = T.star ? 'claimed' : all ? 'ready' : 'locked';
  const presents = (T.presents || []).length;
  const windowSnow = Array.from({ length: 14 }, (_, i) => `<i data-fall="${6 + (i % 4)},${-(i * 0.8).toFixed(1)},-20,190" style="left: ${(i * 37 + 5) % 94 + 2}%; top: 0; width: ${2 + (i % 2)}px; height: ${2 + (i % 2)}px"></i>`).join('');
  panelEl.innerHTML = `
    ${T.testing ? `<p class="tt-test">Test mode <button class="tc-btn small" data-reset>Reset</button> <button class="tc-btn small gold" data-launch>Launch Christmas</button></p>` : ''}
    <div class="tt-head"><p class="tt-count"><b>${hung}/${T.baubles.length}</b> Baubles · <b>${shelved}/${T.globes.length}</b> Snow Globes${presents ? ` · <b>${presents}</b> present${presents === 1 ? '' : 's'} to open` : ''}</p><span class="tt-headbtns"><button class="tc-btn small" data-swap>Trade in</button><button class="tc-btn small tt-q" data-help aria-label="How the tree works">?</button></span></div>
    <div class="tt-frame" data-frame style="height: ${panelEl.querySelector('[data-frame]')?.style.height || `${H}px`}">
      <div class="tt-room" data-room style="width: ${W}px; height: ${H}px">
        <div class="tt-wall" aria-hidden="true"></div>
        <div class="tt-window" aria-hidden="true"><span class="tt-sky" data-live="snow">${windowSnow}</span><span class="tt-roofs"></span><i class="tt-bar v"></i><i class="tt-bar h"></i></div>
        <div class="tt-curtain l" aria-hidden="true"></div><div class="tt-curtain r" aria-hidden="true"></div>
        <svg class="tt-bunting" aria-hidden="true" width="720" height="70" viewBox="0 0 720 70"><path d="M0 8 Q180 58 360 14 Q540 58 720 8" stroke="#1f5c3a" stroke-width="9" fill="none" stroke-linecap="round"></path>${Array.from({ length: 15 }, (_, i) => { const t = (i + 0.5) / 15; const half = t < 0.5 ? t * 2 : (t - 0.5) * 2; const x = t * 720; const y = 8 + (4 * half * (1 - half)) * 44 + (t < 0.5 ? 0 : 3); return `<circle class="tt-light" cx="${x.toFixed(0)}" cy="${(y + 7).toFixed(0)}" r="4" style="animation-delay: -${((i * 0.53) % 3).toFixed(2)}s"></circle>`; }).join('')}</svg>
        <div class="tt-floor" aria-hidden="true"></div>
        <div class="tt-rug" aria-hidden="true"></div>
        <div class="tt-shelf" style="top: 400px; left: 51px; width: 196px" aria-hidden="true"></div>
        <div class="tt-shelf" style="top: 552px" aria-hidden="true"></div>
        ${treeSVG()}
        <button class="tt-star ${starState}" data-star aria-label="${starState === 'claimed' ? 'Your Christmas Star card' : starState === 'ready' ? 'Claim the star' : `The star: hang all ${T.baubles.length} Baubles to light it`}" style="left: 442px; top: 24px">
          <svg width="76" height="76" viewBox="0 0 100 100" aria-hidden="true"><path d="${STAR}"></path></svg>
          ${starState === 'locked' ? `<span>${hung}/${T.baubles.length}</span>` : ''}
        </button>
        ${T.baubles.map((b, i) => HOOKS[i] ? ornament(b, HOOKS[i][0], HOOKS[i][1]) : '').join('')}
        ${T.globes.map((g, i) => SHELF[i] ? globe(g, SHELF[i][0], SHELF[i][1]) : '').join('')}
        ${(T.presents || []).map((pr, i, all) => presentSpot(pr, i, all)).join('')}
      </div>
    </div>
    <p class="muted small tt-end">${esc(timeLeft())}</p>`;
  panelEl.querySelector('[data-help]').addEventListener('click', help);
  panelEl.querySelector('[data-swap]').addEventListener('click', tradeIn);
  panelEl.querySelectorAll('[data-present]').forEach(b => b.addEventListener('click', () => openPresent(T.presents[Number(b.dataset.present)])));

  const frame = panelEl.querySelector('[data-frame]');
  const room = panelEl.querySelector('[data-room]');
  const fit = () => {
    const k = Math.min(1, frame.clientWidth / W);
    room.style.transform = `scale(${k})`;
    frame.style.height = `${H * k}px`;
  };
  fit();
  window.scrollTo(0, scrollY);
  fitObserver?.disconnect();
  fitObserver = new ResizeObserver(fit);
  fitObserver.observe(frame);

  panelEl.querySelectorAll('[data-spot]').forEach(b => b.addEventListener('click', () => spot(b.dataset.spot)));
  panelEl.querySelector('[data-star]').addEventListener('click', star);
  panelEl.querySelector('[data-launch]')?.addEventListener('click', async () => {
    if (!confirm('Launch Christmas for everyone?')) return;
    const { error } = await sb.rpc('super_christmas_launch');
    if (error) { toast(error.message); return; }
    toast('Christmas is live', false);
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
  if (!c.owned) { toast(`You haven't found ${c.name}'s ${what} yet`); return; }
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
  if (left) { toast(`${left} more Bauble${left === 1 ? '' : 's'} to go`, false); return; }
  // Any player: search, see their star card, claim it.
  const s = window.innerWidth < 640 ? 0.6 : 0.8;
  let chosen = null;
  const preview = p => cardHTML({ id: `star:${p.slug}`, kind: 'star', player_slug: p.slug, name: p.name, info: {} }, ctxRef, s);
  const m = modal(`<p class="tt-modal-title">Pick a player for your Christmas Star</p>
    <div class="tt-starpick">
      <div class="tt-starlist">
        <input type="search" class="tt-search" placeholder="Search players" aria-label="Search players" data-search>
        <div class="tt-players" data-players role="listbox" aria-label="Players"></div>
      </div>
      <div class="tt-preview" data-preview></div>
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

// "Quick sell all" for the cards a present gave, at the quick sell prices.
async function offerQuickSell(m, cards) {
  const { data: shop } = await sb.rpc('card_shop');
  const price = c => Number(shop?.quicksell?.[c.kind] || 0);
  const sell = cards.filter(c => c.pull_id && price(c) > 0);
  const total = sell.reduce((t, c) => t + price(c), 0);
  const b = m.querySelector('[data-qs]');
  if (!sell.length || !b) return;
  b.textContent = `Quick sell all · ${total.toLocaleString('en-GB')} tokens`;
  b.hidden = false;
  b.addEventListener('click', async () => {
    if (!confirm(`Sell ${sell.length === cards.length ? 'every card in this present' : `${sell.length} of these cards`} for ${total.toLocaleString('en-GB')} tokens? They're gone for good.`)) return;
    b.disabled = true;
    const { data, error } = await sb.rpc('card_quicksell', { p_pulls: sell.map(c => c.pull_id) });
    if (error) { toast(error.message); b.disabled = false; return; }
    toast(`Sold ${data.sold} card${data.sold === 1 ? '' : 's'} for ${Number(data.tokens).toLocaleString('en-GB')} tokens`, false);
    b.hidden = true;
    refreshNav();
  });
}

function modal(html, fixed = false) {
  const m = document.createElement('div');
  m.className = `tt-modal tc-scope${fixed ? ' fixed' : ''}`;
  m.setAttribute('role', 'dialog');
  m.innerHTML = `<div class="tt-modal-in">${html}</div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') m.remove(); });
  m.querySelector('button')?.focus({ preventScroll: true });
  return m;
}
