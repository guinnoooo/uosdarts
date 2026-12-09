// Trading cards trial: your collection. Shows every card in the set, the
// ones you own face up and the rest as gaps, and opens any card large so you
// can tilt it about. Super admins only while the cards are being tested.

import { sb, esc, toast, toUsername, showLoadError } from '../db.js';
import { loadCardImages } from '../card-images.js';
import { navHTML, wireNav } from '../cards-nav.js';
import { KINDS, KIND_LABEL, CHASE, loadStats, cardHTML, cardFace, rank, prestigeName } from '../cards.js';

const app = document.getElementById('app');
const ctx = { stats: {}, owner: '' };
// who: whose collection is showing (null is your own). all: show every card
// face, owned or not. preview: show the cards that aren't live yet instead.
// All three are for super admins.
const S = { cards: [], filter: 'all', owned: null, who: null, whoName: '', all: false, preview: false, people: [], qs: {}, sort: 'rare' };
let isSuper = false;
let myName = '';

async function loadInner() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/collection/'); return; }
  const { data: role } = await sb.rpc('my_admin_role');
  isSuper = role === 'super';
  // The name on the card is the account's username, never an email address.
  const { data: me } = await sb.rpc('my_account');
  ctx.owner = myName = String(me?.display_name || toUsername(session.user.email)).split('@')[0];
  const [stats, , people, shop] = await Promise.all([loadStats(), loadCardImages(), isSuper ? sb.rpc('super_card_collectors') : null, sb.rpc('card_shop')]);
  S.people = people?.data || [];
  S.qs = shop?.data?.quicksell || {};
  ctx.stats = stats;
  await refresh();
}

async function refresh() {
  const { data, error } = S.preview ? await sb.rpc('super_card_preview')
    : S.who ? await sb.rpc('super_card_collection', { p_user: S.who }) : await sb.rpc('card_collection');
  ctx.owner = S.who ? S.whoName : myName;
  if (error) throw error;
  S.cards = (data || []).sort((a, b) => rank(b.kind) - rank(a.kind) || a.name.localeCompare(b.name));
  draw();
}

function draw() {
  const owned = S.cards.filter(c => c.copies > 0);
  const pulled = owned.reduce((t, c) => t + c.copies, 0);
  const pct = S.cards.length ? Math.round(100 * owned.length / S.cards.length) : 0;
  const count = k => {
    const all = S.cards.filter(c => k === 'all' || c.kind === k);
    return S.preview ? `${all.length}` : `${all.filter(c => c.copies > 0).length}/${all.length}`;
  };
  // The preview only has filters for the kinds it holds.
  const order = ['all', ...KINDS.slice().reverse().filter(k => !S.preview || S.cards.some(c => c.kind === k))];
  // Start on the cards you own, once you own any.
  if (S.owned === null) S.owned = owned.length > 0;
  const shown = S.cards.filter(c => (S.filter === 'all' || c.kind === S.filter) && (S.preview || !S.owned || c.copies > 0));
  // Most copies first puts your duplicates at the top; ties keep the usual
  // rarest-first order.
  if (S.sort === 'copies') shown.sort((a, b) => b.copies - a.copies || rank(b.kind) - rank(a.kind) || a.name.localeCompare(b.name));
  if (S.sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name) || rank(b.kind) - rank(a.kind));
  // Phones get three small cards a row; tap one to see it large.
  const phone = window.innerWidth < 640;
  const s = phone ? Math.min(0.36, (Math.min(window.innerWidth, 640) - 64) / 3 / 300) : 0.46;

  app.innerHTML = `<div class="tc-page tc-scope">
    ${navHTML('collection', { isSuper })}
    ${isSuper ? `<div class="tc-banner tc-superbar"><span><b>Super admin</b></span>
      ${S.preview ? '' : `<label>Collection of <select data-who>
        <option value="">Me</option>
        ${S.people.map(p => `<option value="${esc(p.user_id)}"${p.user_id === S.who ? ' selected' : ''}>${esc(p.display_name || 'Unnamed')} (${p.cards})</option>`).join('')}
      </select></label>
      <label class="tc-check"><input type="checkbox" data-all${S.all ? ' checked' : ''}> Show every card face</label>`}
      <label class="tc-check"><input type="checkbox" data-preview${S.preview ? ' checked' : ''}> Season 2 preview</label></div>` : ''}
    ${S.preview ? `<h1 class="cn-title">Season 2 preview</h1>
    <div style="color: #c9c3b6">${S.cards.length} cards waiting for launch. Only super admins can see these until Season 2 goes live.</div>` : `<h1 class="cn-title">${S.who ? `${esc(S.whoName)}'s collection` : 'My collection'}</h1>
    <div style="color: #c9c3b6">${owned.length} of ${S.cards.length} cards (${pct}%) · ${pulled} in all</div>
    <div class="tc-progress" aria-hidden="true"><div style="width: ${pct}%"></div></div>
    <div class="tc-own" role="group" aria-label="Which cards to show">
      <button class="tc-reset${S.owned ? ' on' : ''}" data-owned="1" aria-pressed="${S.owned}">${S.who ? 'Their cards' : 'My cards'}<span>${owned.length}</span></button>
      <button class="tc-reset${S.owned ? '' : ' on'}" data-owned="0" aria-pressed="${!S.owned}">Whole set<span>${S.cards.length}</span></button>
    </div>`}
    <label class="tc-sort">Sort <select data-sort>
      <option value="rare"${S.sort === 'rare' ? ' selected' : ''}>Rarest first</option>
      <option value="copies"${S.sort === 'copies' ? ' selected' : ''}>Most copies first</option>
      <option value="name"${S.sort === 'name' ? ' selected' : ''}>Name</option>
    </select></label>
    <div class="tc-filters">
      ${order.map(k => `<button class="tc-filter${S.filter === k ? ' on' : ''}" data-filter="${k}">${k === 'all' ? 'All' : esc(KIND_LABEL[k])}<span>${count(k)}</span></button>`).join('')}
    </div>
    ${shown.length ? `<div class="tc-grid tc-still${phone ? ' compact' : ''}">${shown.map(c => slot(c, s)).join('')}</div>`
      : `<p class="muted">${S.owned ? (S.who ? 'None of these yet.' : 'You have none of these yet. <a href="/cards/packs/">Open a pack</a>, or buy one on the <a href="/cards/market/">market</a>.') : 'No cards here yet.'}</p>`}
  </div>`;
  wireNav(app);

  app.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { S.filter = b.dataset.filter; draw(); }));
  app.querySelector('[data-sort]').addEventListener('change', e => { S.sort = e.target.value; draw(); });
  app.querySelectorAll('[data-owned]').forEach(b => b.addEventListener('click', () => { S.owned = b.dataset.owned === '1'; draw(); }));
  app.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => view(S.cards.find(c => c.id === b.dataset.view))));
  app.querySelector('[data-who]')?.addEventListener('change', async e => {
    S.who = e.target.value || null;
    S.whoName = S.who ? (S.people.find(p => p.user_id === S.who)?.display_name || 'Unnamed') : '';
    await refresh();
  });
  app.querySelector('[data-all]')?.addEventListener('change', e => { S.all = e.target.checked; draw(); });
  app.querySelector('[data-preview]')?.addEventListener('change', async e => {
    S.preview = e.target.checked;
    S.filter = 'all';
    await refresh();
  });
}

// Which one of a player's Stage Winner or Moments cards this is.
const which = c => (c.kind === 'stage-winner' ? (c.info || {}).event : c.kind === 'moments' ? (c.info || {}).title : c.kind === 'location' ? (c.info || {}).town : '') || '';
const label = (c, lvl = c.prestige) => esc(KIND_LABEL[c.kind]) + (lvl ? ` · ${prestigeName(lvl)}` : '') + (which(c) ? ` · ${esc(which(c))}` : '');
// The card types that can be prestiged: three of a level make one of the next.
const TIERED = ['base', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art'];

// How many of a card can exist, for the Season 2 preview.
const runText = c => c.print_run === 1 ? ' · only one exists' : c.print_run ? ` · ${c.print_run} exist` : '';

const numbers = c => (c.serials || []).map(n => `#${String(n).padStart(2, '0')}`).join(', ');

function slot(c, s) {
  const land = cardFace(c, ctx).land;
  const card = { ...c, serial: (c.serials || [])[0] || null };
  // Season 2 cards that aren't live yet, for super admins to check.
  if (S.preview) {
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset" data-view="${esc(c.id)}" aria-label="Look at ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">${cardHTML(card, ctx, s)}</button>
      <div class="tc-meta"><b>${esc(c.name)}</b><span>${label(c)}${runText(c)}</span></div>
    </div>`;
  }
  // Super admins can look at every card face, owned or not.
  if (S.all && !c.copies) {
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset tc-unowned" data-view="${esc(c.id)}" aria-label="Look at ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">${cardHTML(card, ctx, s)}</button>
      <div class="tc-meta"><b>${esc(c.name)}</b><span>${label(c)} · not owned</span></div>
    </div>`;
  }
  if (c.copies > 0) {
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset" data-view="${esc(c.id)}" aria-label="Look at ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">
        ${cardHTML(card, ctx, s)}${c.copies > 1 ? `<span class="tc-count">×${c.copies}</span>` : ''}
      </button>
      <div class="tc-meta"><b>${esc(c.name)}</b><span>${label(c)}${c.print_run > 1 ? ` · ${numbers(c)} of ${c.print_run}` : ''}</span></div>
    </div>`;
  }
  const soldOut = c.print_run && c.pulled_total >= c.print_run;
  const w = (land ? 420 : 300) * s, h = (land ? 300 : 420) * s;
  return `<div class="tc-slot${land ? ' wide' : ''}">
    <div class="tc-missing" style="--s: ${s}; width: ${w}px; height: ${h}px"><strong>${esc(KIND_LABEL[c.kind])}</strong>${which(c) ? `<span>${esc(which(c))}</span>` : ''}${CHASE.includes(c.kind) && c.print_run ? `<span>${c.print_run === 1 ? 'Only one exists' : `${c.print_run} exist`}</span>` : ''}${soldOut ? '<span>All pulled</span>' : ''}</div>
    <div class="tc-meta"><b>${esc(c.name)}</b><span>Not collected</span></div>
  </div>`;
}

// ------------------------------------------------------------ one card, large

function view(c, lvl = c.prestige || 0) {
  if (!c) return;
  const tiered = TIERED.includes(c.kind);
  const levels = c.levels || [c.copies, 0, 0], spare = c.spare || [0, 0, 0];
  const land = cardFace(c, ctx).land;
  const w = land ? 420 : 300, h = land ? 300 : 420;
  // Leave room under the card for its details and the sell form.
  const s = Math.min(1.15, (window.innerWidth - 40) / w, (window.innerHeight - (tiered ? 450 : 360)) / h);
  const card = { ...c, serial: (c.serials || [])[0] || null, prestige: lvl };
  const root = document.createElement('div');
  root.className = 'tc-viewer tc-scope';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', `${c.name}, ${KIND_LABEL[c.kind]}`);
  const first = c.first_pulled ? new Date(c.first_pulled).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  root.innerHTML = `<button class="tc-btn small tc-close" data-close>Close</button>
    <div class="tc-viewer-stage" data-stage>
      <div class="tc-viewer-card" data-card style="--s: ${s}; filter: drop-shadow(0 30px 30px rgba(0,0,0,0.7))">
        ${cardHTML(card, ctx, s)}<div class="tc-gloss" data-gloss style="background-position: 50% 0"></div>
      </div>
    </div>
    <div class="tc-viewer-info"><h2>${esc(c.name)}</h2>
      ${S.preview ? `${label(c, lvl)}${runText(c)}<br>Season 2 preview. Not in packs until Season 2 launches.` : `${label(c, lvl)}${c.print_run > 1 ? ` · numbered to ${c.print_run}<br>Your ${c.serials.length === 1 ? 'number' : 'numbers'}: ${numbers(c)}` : ''}
      <br>${S.who ? (tiered ? `They have ${levels[lvl]}` : `They have ${c.copies}`) : tiered ? (levels[lvl] ? `You have ${levels[lvl]}` : 'You don\'t have this one yet') : c.copies === 1 ? 'You have 1' : `You have ${c.copies}`}${first && !tiered ? ` · first pulled ${esc(first)}` : ''}`}
      <br><span style="color: #8f8f8f; font-size: .85rem">Drag the card to tilt it</span></div>
    ${tiered ? prestigeBox(levels, spare, lvl, !!S.who || S.preview) : ''}
    <div class="tc-sell" data-sell></div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';

  const stage = root.querySelector('[data-stage]');
  const el = root.querySelector('[data-card]');
  const gloss = root.querySelector('[data-gloss]');
  let start = null;
  const tilt = (rx, ry) => {
    el.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    // Foils that follow the tilt (the Vendor's security thread) read --tilt.
    el.style.setProperty('--tilt', rx + ry);
    gloss.style.backgroundPosition = `${50 + ry * 2.5}% 0`;
  };
  // Stop the browser picking up the card's photo and dragging it away
  // instead of tilting the card.
  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.addEventListener('pointerdown', e => {
    e.preventDefault();
    start = { x: e.clientX, y: e.clientY };
    el.classList.add('dragging');
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!start) return;
    const clamp = v => Math.max(-22, Math.min(22, v));
    tilt(clamp(-(e.clientY - start.y) / 6), clamp((e.clientX - start.x) / 6));
  });
  const end = () => { start = null; el.classList.remove('dragging'); tilt(0, 0); };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);

  const close = () => { root.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('[data-close]').addEventListener('click', close);
  root.addEventListener('click', e => { if (e.target === root) close(); });
  root.querySelector('[data-close]').focus({ preventScroll: true });
  root.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => { close(); view(c, Number(b.dataset.level)); }));
  root.querySelector('[data-combine]')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!confirm(`Combine 3 ${lvl ? 'Prestige I' : 'normal'} ${KIND_LABEL[c.kind]} cards of ${c.name} into one ${prestigeName(lvl + 1)}? The three are used up.`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('card_combine', { p_card: c.id, p_level: lvl });
    if (error) { toast(error.message); b.disabled = false; return; }
    toast(`Made a ${prestigeName(lvl + 1)} ${c.name}`, false);
    close();
    await refresh();
    view(S.cards.find(x => x.id === c.id), lvl + 1);
  });
  // After a quick sale, show the card again if any copies are left.
  const sold = async () => {
    close();
    await refresh();
    const left = S.cards.find(x => x.id === c.id);
    if (left && left.copies) view(left, tiered && (left.levels || [])[lvl] ? lvl : left.prestige || 0);
  };
  if (!S.who && !S.preview) sellBox(c, root.querySelector('[data-sell]'), tiered ? lvl : null, sold);
}

// Prestige: pick a level to look at, and combine three of a level into one
// of the next.
function prestigeBox(levels, spare, lvl, readOnly = false) {
  const names = ['Normal', prestigeName(1), prestigeName(2)];
  const tabs = names.map((n, i) => `<button class="tc-reset tc-plevel${i === lvl ? ' on' : ''}" data-level="${i}" aria-pressed="${i === lvl}">${n}<span>×${levels[i]}</span></button>`).join('');
  let action = '<p class="muted small">Top level. This is as far as it goes.</p>';
  if (readOnly) action = '';
  else if (lvl < 2) {
    const need = `${lvl ? 'Prestige I' : 'normal'} copies`;
    const held = levels[lvl] - spare[lvl];
    action = spare[lvl] >= 3
      ? `<button class="tc-btn gold small" data-combine>Combine 3 into ${prestigeName(lvl + 1)}</button>`
      : `<p class="muted small">${spare[lvl]} of 3 ${need} to make a ${prestigeName(lvl + 1)}${held > 0 ? ` (${held} free or on the market, which don't count)` : ''}.</p>`;
  }
  return `<div class="tc-prestige"><div class="tc-plevels" role="group" aria-label="Prestige level">${tabs}</div>${action}</div>`;
}

// What one copy sells straight back for: the price set for its kind, times
// 3 for a Prestige I and 9 for a Prestige II.
const qsValue = (kind, lvl) => Number(S.qs[kind] || 0) * [1, 3, 9][lvl || 0];

// Selling: each copy you pulled (not the free ones) can go on the market
// with a starting bid and, if you like, a buy now price, or be quick sold
// straight back for a fixed number of tokens.
async function sellBox(c, box, lvl = null, sold = () => {}) {
  const { data: all, error } = await sb.rpc('card_my_copies', { p_card: c.id });
  if (error || !all) return;
  const data = lvl === null ? all : all.filter(x => (x.prestige || 0) === lvl);
  const copies = data.filter(x => !x.gift);
  if (!copies.length) { box.innerHTML = data.length ? '<p class="muted small">Your copy was free, so it can\'t be sold.</p>' : ''; return; }
  const pick = copies.find(x => !x.listing);
  const free = copies.filter(x => !x.listing);
  const each = qsValue(c.kind, lvl || 0);
  box.innerHTML = `${copies.filter(x => x.listing).map(x => `<p class="small">${x.serial ? `#${x.serial} ` : ''}On the market${x.listing.bid ? `, top bid ${x.listing.bid.toLocaleString('en-GB')}` : ''}. <a href="/cards/market/">See it</a></p>`).join('')}
    ${pick ? `<form class="tc-sellform" data-sellform>
      <label>Starting bid <input type="number" min="10" step="1" value="100" name="start" required></label>
      <label>Buy now <input type="number" min="11" step="1" placeholder="optional" name="buy"></label>
      <button class="tc-btn gold small" type="submit">Sell${copies.length > 1 && pick.serial ? ` #${pick.serial}` : ''}</button>
    </form><p class="muted small">Listed for 24 hours, or until someone pays the buy now price.</p>` : ''}
    ${pick && each ? `<div class="tc-qs">
      <button class="tc-btn small" data-qs="1">Quick sell${free.length > 1 && pick.serial ? ` #${pick.serial}` : ''} for ${each.toLocaleString('en-GB')} tokens</button>
      ${free.length > 1 ? `<button class="tc-btn small" data-qs="${free.length - 1}">Quick sell ${free.length - 1}, keep 1, for ${(each * (free.length - 1)).toLocaleString('en-GB')} tokens</button>` : ''}
    </div>` : ''}`;
  box.querySelectorAll('[data-qs]').forEach(b => b.addEventListener('click', async () => {
    const n = Number(b.dataset.qs);
    // Keep the lowest number, sell the rest.
    const go = n === 1 ? [pick] : free.slice(1);
    if (!confirm(`Sell ${n === 1 ? 'this card' : `${n} copies`} straight back for ${(each * n).toLocaleString('en-GB')} tokens? ${n === 1 ? 'It\'s' : 'They\'re'} gone for good.`)) return;
    box.querySelectorAll('button').forEach(x => { x.disabled = true; });
    const { data: r, error: err } = await sb.rpc('card_quicksell', { p_pulls: go.map(x => x.id) });
    if (err) { toast(err.message); box.querySelectorAll('button').forEach(x => { x.disabled = false; }); return; }
    toast(`Sold for ${Number(r.tokens).toLocaleString('en-GB')} tokens`, false);
    sold();
  }));
  const form = box.querySelector('[data-sellform]');
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const start = Number(form.start.value), buy = form.buy.value ? Number(form.buy.value) : null;
    const btn = form.querySelector('button');
    btn.disabled = true;
    const { error: err } = await sb.rpc('card_list', { p_pull: pick.id, p_start: start, p_buy_now: buy });
    if (err) { toast(err.message); btn.disabled = false; return; }
    toast('On the market for 24 hours', false);
    sellBox(c, box, lvl);
  });
}

async function load() {
  try {
    await loadInner();
  } catch (e) {
    showLoadError(app, e);
  }
}

load();
