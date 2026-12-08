// Trading cards trial: your collection. Shows every card in the set, the
// ones you own face up and the rest as gaps, and opens any card large so you
// can tilt it about. Super admins only while the cards are being tested.

import { sb, esc, toast, toUsername, showLoadError } from '../db.js';
import { loadCardImages } from '../card-images.js';
import { KINDS, KIND_LABEL, CHASE, loadStats, cardHTML, cardFace, rank, prestigeName } from '../cards.js';

const app = document.getElementById('app');
const ctx = { stats: {}, owner: '' };
const S = { cards: [], filter: 'all', owned: false };

async function loadInner() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/collection/'); return; }
  const { data: role, error } = await sb.rpc('my_admin_role');
  if (error) throw error;
  if (role !== 'super') {
    app.innerHTML = `<div class="panel narrow center"><h2>Collection</h2>
      <p class="muted">Trading cards are coming soon. Only the committee can collect them while we test them.</p></div>`;
    return;
  }
  // The name on the card is the account's username, never an email address.
  const { data: me } = await sb.rpc('my_account');
  ctx.owner = String(me?.display_name || toUsername(session.user.email)).split('@')[0];
  const [stats] = await Promise.all([loadStats(), loadCardImages()]);
  ctx.stats = stats;
  await refresh();
}

async function refresh() {
  const { data, error } = await sb.rpc('card_collection');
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
    return `${all.filter(c => c.copies > 0).length}/${all.length}`;
  };
  const order = ['all', ...KINDS.slice().reverse()];
  const shown = S.cards.filter(c => (S.filter === 'all' || c.kind === S.filter) && (!S.owned || c.copies > 0));
  const s = window.innerWidth < 520 ? 0.5 : 0.52;

  app.innerHTML = `<div class="tc-page tc-scope">
    <div class="tc-banner"><span><b>Trial</b> · Super admins only. Packs are free while we test the cards.</span>
      <button class="tc-btn small" data-reset>Reset my collection</button></div>
    <div class="tc-head"><h1>My collection</h1><a class="tc-btn gold small" href="/cards/">Open packs</a></div>
    <div style="color: #c9c3b6">${owned.length} of ${S.cards.length} cards (${pct}%) · ${pulled} pulled in all</div>
    <div class="tc-progress" aria-hidden="true"><div style="width: ${pct}%"></div></div>
    <div class="tc-filters">
      ${order.map(k => `<button class="tc-filter${S.filter === k ? ' on' : ''}" data-filter="${k}">${k === 'all' ? 'All' : esc(KIND_LABEL[k])}<span>${count(k)}</span></button>`).join('')}
      <button class="tc-filter${S.owned ? ' on' : ''}" data-owned aria-pressed="${S.owned}" style="margin-left: auto">Only cards I own</button>
    </div>
    ${shown.length ? `<div class="tc-grid">${shown.map(c => slot(c, s)).join('')}</div>`
      : `<p class="muted">${S.owned ? 'You have none of these yet. <a href="/cards/">Open a pack</a>.' : 'No cards here yet.'}</p>`}
  </div>`;

  app.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { S.filter = b.dataset.filter; draw(); }));
  app.querySelector('[data-owned]').addEventListener('click', () => { S.owned = !S.owned; draw(); });
  app.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => view(S.cards.find(c => c.id === b.dataset.view))));
  app.querySelector('[data-reset]').addEventListener('click', reset);
}

// Which one of a player's Stage Winner or Moments cards this is.
const which = c => (c.kind === 'stage-winner' ? (c.info || {}).event : c.kind === 'moments' ? (c.info || {}).title : c.kind === 'location' ? (c.info || {}).town : '') || '';
const label = (c, lvl = c.prestige) => esc(KIND_LABEL[c.kind]) + (lvl ? ` · ${prestigeName(lvl)}` : '') + (which(c) ? ` · ${esc(which(c))}` : '');
const TIERED = ['base', 'foil', 'holo'];

const numbers = c => (c.serials || []).map(n => `#${String(n).padStart(2, '0')}`).join(', ');

function slot(c, s) {
  const land = cardFace(c, ctx).land;
  const card = { ...c, serial: (c.serials || [])[0] || null };
  if (c.copies > 0) {
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset" data-view="${esc(c.id)}" aria-label="Look at ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">
        ${cardHTML(card, ctx, s)}${c.copies > 1 ? `<span class="tc-count">×${c.copies}</span>` : ''}
      </button>
      <div class="tc-meta"><b>${esc(c.name)}</b><br>${label(c)}${c.print_run > 1 ? ` · ${numbers(c)} of ${c.print_run}` : ''}</div>
    </div>`;
  }
  const soldOut = c.print_run && c.pulled_total >= c.print_run;
  const w = (land ? 420 : 300) * s, h = (land ? 300 : 420) * s;
  return `<div class="tc-slot${land ? ' wide' : ''}">
    <div class="tc-missing" style="--s: ${s}; width: ${w}px; height: ${h}px"><strong>${esc(KIND_LABEL[c.kind])}</strong>${which(c) ? `<span>${esc(which(c))}</span>` : ''}${CHASE.includes(c.kind) && c.print_run ? `<span>${c.print_run === 1 ? 'Only one exists' : `${c.print_run} exist`}</span>` : ''}${soldOut ? '<span>All pulled</span>' : ''}</div>
    <div class="tc-meta"><b>${esc(c.name)}</b><br>Not collected</div>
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
      ${label(c, lvl)}${c.print_run > 1 ? ` · numbered to ${c.print_run}<br>Your ${c.serials.length === 1 ? 'number' : 'numbers'}: ${numbers(c)}` : ''}
      <br>${tiered ? (levels[lvl] ? `You have ${levels[lvl]}` : 'You don\'t have this one yet') : c.copies === 1 ? 'You have 1' : `You have ${c.copies}`}${first && !tiered ? ` · first pulled ${esc(first)}` : ''}
      <br><span style="color: #8f8f8f; font-size: .85rem">Drag the card to tilt it</span></div>
    ${tiered ? prestigeBox(levels, spare, lvl) : ''}
    <div class="tc-sell" data-sell></div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';

  const stage = root.querySelector('[data-stage]');
  const el = root.querySelector('[data-card]');
  const gloss = root.querySelector('[data-gloss]');
  let start = null;
  const tilt = (rx, ry) => {
    el.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    gloss.style.backgroundPosition = `${50 + ry * 2.5}% 0`;
  };
  stage.addEventListener('pointerdown', e => {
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
  sellBox(c, root.querySelector('[data-sell]'), tiered ? lvl : null);
}

// Prestige: pick a level to look at, and combine three of a level into one
// of the next.
function prestigeBox(levels, spare, lvl) {
  const names = ['Normal', prestigeName(1), prestigeName(2)];
  const tabs = names.map((n, i) => `<button class="tc-reset tc-plevel${i === lvl ? ' on' : ''}" data-level="${i}" aria-pressed="${i === lvl}">${n}<span>×${levels[i]}</span></button>`).join('');
  let action = '<p class="muted small">Top level. This is as far as it goes.</p>';
  if (lvl < 2) {
    const need = `${lvl ? 'Prestige I' : 'normal'} copies`;
    const held = levels[lvl] - spare[lvl];
    action = spare[lvl] >= 3
      ? `<button class="tc-btn gold small" data-combine>Combine 3 into ${prestigeName(lvl + 1)}</button>`
      : `<p class="muted small">${spare[lvl]} of 3 ${need} to make a ${prestigeName(lvl + 1)}${held > 0 ? ` (${held} free or on the market, which don't count)` : ''}.</p>`;
  }
  return `<div class="tc-prestige"><div class="tc-plevels" role="group" aria-label="Prestige level">${tabs}</div>${action}</div>`;
}

// Selling: each copy you pulled (not the free ones) can go on the market
// with a starting bid and, if you like, a buy now price.
async function sellBox(c, box, lvl = null) {
  const { data: all, error } = await sb.rpc('card_my_copies', { p_card: c.id });
  if (error || !all) return;
  const data = lvl === null ? all : all.filter(x => (x.prestige || 0) === lvl);
  const copies = data.filter(x => !x.gift);
  if (!copies.length) { box.innerHTML = data.length ? '<p class="muted small">Your copy was free, so it can\'t be sold.</p>' : ''; return; }
  const pick = copies.find(x => !x.listing);
  box.innerHTML = `${copies.filter(x => x.listing).map(x => `<p class="small">${x.serial ? `#${x.serial} ` : ''}On the market${x.listing.bid ? `, top bid ${x.listing.bid.toLocaleString('en-GB')}` : ''}. <a href="/cards/?tab=market">See it</a></p>`).join('')}
    ${pick ? `<form class="tc-sellform" data-sellform>
      <label>Starting bid <input type="number" min="10" step="1" value="100" name="start" required></label>
      <label>Buy now <input type="number" min="11" step="1" placeholder="optional" name="buy"></label>
      <button class="tc-btn gold small" type="submit">Sell${copies.length > 1 && pick.serial ? ` #${pick.serial}` : ''}</button>
    </form><p class="muted small">Listed for 24 hours, or until someone pays the buy now price.</p>` : ''}`;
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

async function reset() {
  if (!confirm('Clear every card you have pulled? Numbered cards go back into the packs.')) return;
  const { error } = await sb.rpc('card_reset_trial');
  if (error) { toast(error.message); return; }
  toast('Collection cleared', false);
  await refresh();
}

async function load() {
  try {
    await loadInner();
  } catch (e) {
    showLoadError(app, e);
  }
}

load();
