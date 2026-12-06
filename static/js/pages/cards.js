// Trading cards trial: the pack shop and the pack opening. Only super admins
// can use it for now, and the packs are free. The cards in a pack are rolled
// by the database (card_open_pack) the moment a pack is opened; this page
// only plays the opening.

import { sb, esc, toast, toUsername, showLoadError } from '../db.js';
import { loadCardImages } from '../card-images.js';
import { PACKS, CHASE, KIND_LABEL, FILTER_DEFS, rank, loadStats, packHTML, packArt, cardHTML, cardFace, portraitFace, cardBack } from '../cards.js';

const app = document.getElementById('app');
const ctx = { stats: {}, owner: '' };

// ------------------------------------------------------------ the shop

async function loadInner() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/cards/'); return; }
  const { data: role, error } = await sb.rpc('my_admin_role');
  if (error) throw error;
  if (role !== 'super') {
    app.innerHTML = `<div class="panel narrow center"><h2>Trading cards</h2>
      <p class="muted">Trading cards are coming soon. Only the committee can open packs while we test them.</p></div>`;
    return;
  }
  ctx.owner = toUsername(session.user.email);
  const [stats] = await Promise.all([loadStats(), loadCardImages(), sb.rpc('card_sync_roster')]);
  ctx.stats = stats;
  drawShop();
}

let tab = new URLSearchParams(location.search).get('tab') === 'market' ? 'market' : 'packs';

function drawShop() {
  app.innerHTML = `${FILTER_DEFS}<div class="tc-page tc-scope">
    <div class="tc-banner"><span><b>Trial</b> · Super admins only. Every pack is free and you can open as many as you like.</span>
      <a href="/collection/">My collection</a></div>
    <div class="tc-head"><h1>Trading cards</h1><a class="tc-btn small" href="/collection/">View collection</a></div>
    <div class="tc-tabs" role="tablist">
      <button role="tab" data-tab="packs" class="${tab === 'packs' ? 'on' : ''}" aria-selected="${tab === 'packs'}">Packs</button>
      <button role="tab" data-tab="market" class="${tab === 'market' ? 'on' : ''}" aria-selected="${tab === 'market'}">Market</button>
      <button role="tab" data-tab="odds" class="${tab === 'odds' ? 'on' : ''}" aria-selected="${tab === 'odds'}">Drop rates</button>
    </div>
    <div data-panel></div>
  </div>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; drawShop(); }));
  const panel = app.querySelector('[data-panel]');
  if (tab === 'odds') { drawOdds(panel); return; }
  if (tab === 'market') { drawMarket(panel); return; }
  panel.innerHTML = `<div class="tc-shop">${Object.keys(PACKS).map(k => `
      <div class="tc-shop-item">
        <button class="tc-reset" data-open="${k}" aria-label="Open a ${esc(PACKS[k].label)} pack">
          <div class="tc-pack-wrap"><div class="tc-pack-scale"><div class="tc-bob">${packHTML(k)}</div></div></div>
          <div class="tc-floor" aria-hidden="true"></div>
        </button>
        <h2>${esc(PACKS[k].label)} pack</h2>
        <p>${esc(PACKS[k].blurb)}</p>
        <button class="tc-btn gold" data-open="${k}">Open · Free</button>
      </div>`).join('')}
    </div>`;
  panel.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openPack(b.dataset.open)));
}

// ------------------------------------------------------------ drop rates

const GROUPS = {
  std: ['Normal cards', 'Every card in a Standard pack, and the first four in a Premium pack.'],
  hi: ['Holo or better', 'The last card of a Premium pack, and the first two of a Gold pack.'],
  chase: ['Special cards', 'Once a special card is drawn, which kind it is. Each kind\'s share is split evenly between its cards that are still available, so one Tribute drops as often as one 1 of 1.'],
};

async function drawOdds(panel) {
  panel.innerHTML = '<p class="muted">Loading…</p>';
  const { data, error } = await sb.rpc('card_get_odds');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const odds = data.odds || [];
  const counts = data.counts || {};
  const val = {};
  odds.forEach(o => { val[o.key] = Number(o.value); });

  const pct = n => `${n >= 10 ? n.toFixed(1) : n >= 1 ? n.toFixed(2) : n.toFixed(3)}%`;
  const share = (grp, key) => {
    const total = odds.filter(o => o.grp === grp).reduce((t, o) => t + Math.max(0, val[o.key] || 0), 0);
    return total > 0 ? Math.max(0, val[key] || 0) / total : 0;
  };

  const render = () => {
    panel.innerHTML = `<div class="tc-odds">${Object.keys(GROUPS).map(g => `
      <section><h3>${GROUPS[g][0]}</h3><p>${GROUPS[g][1]}</p>
        <table><tbody>${odds.filter(o => o.grp === g).map(o => {
          const kind = o.key.replace(/^chase_/, '');
          const n = g === 'chase' ? counts[kind] || 0 : 0;
          const each = g === 'chase' && n ? `${pct(100 * share(g, o.key) / n)} each of ${n}` : g === 'chase' ? 'none left' : '';
          return `<tr><td>${esc(o.label)}</td>
            <td><input type="number" min="0" step="any" inputmode="decimal" data-key="${esc(o.key)}" value="${val[o.key]}" aria-label="${esc(GROUPS[g][0])}: ${esc(o.label)} weight"></td>
            <td data-pct="${esc(o.key)}">${pct(100 * share(g, o.key))}</td><td>${each}</td></tr>`;
        }).join('')}</tbody></table>
      </section>`).join('')}</div>
      <div class="tc-odds-summary" data-summary></div>
      <div class="tc-odds-actions">
        <button class="tc-btn gold" data-save>Save drop rates</button>
        <button class="tc-btn" data-defaults>Back to the defaults</button>
      </div>
      <p class="muted small" style="margin-top: 12px">The numbers are weights, shared out within each box, so they don't need to add up to 100. Changes apply to the next pack anyone opens.</p>`;
    summary();
    panel.querySelectorAll('[data-key]').forEach(inp => inp.addEventListener('input', () => {
      const v = Number(inp.value);
      val[inp.dataset.key] = Number.isFinite(v) && v >= 0 ? v : 0;
      odds.forEach(o => { panel.querySelector(`[data-pct="${o.key}"]`).textContent = pct(100 * share(o.grp, o.key)); });
      summary();
    }));
    panel.querySelector('[data-save]').addEventListener('click', save);
    panel.querySelector('[data-defaults]').addEventListener('click', () => {
      odds.forEach(o => { val[o.key] = Number(o.default_value); });
      render();
    });
  };

  // The chance of at least one special card in each pack.
  const summary = () => {
    const s = share('std', 'std_chase'), h = share('hi', 'hi_chase');
    const std = 1 - (1 - s) ** 5, prem = 1 - (1 - s) ** 4 * (1 - h);
    panel.querySelector('[data-summary]').innerHTML = `<span>Chance of a special card: Standard <b>${pct(100 * std)}</b></span>
      <span>Premium <b>${pct(100 * prem)}</b></span><span>Gold <b>100%</b></span>`;
  };

  const save = async () => {
    for (const g of Object.keys(GROUPS)) {
      if (!odds.some(o => o.grp === g && val[o.key] > 0)) { toast(`${GROUPS[g][0]} needs at least one weight above zero`); return; }
    }
    const btn = panel.querySelector('[data-save]');
    btn.disabled = true;
    const { error: e } = await sb.rpc('card_set_odds', { p_odds: val });
    btn.disabled = false;
    if (e) { toast(e.message); return; }
    toast('Drop rates saved', false);
  };

  render();
}

// ------------------------------------------------------------ the market

const tokens = n => Number(n).toLocaleString('en-GB');

function timeLeft(at) {
  const ms = new Date(at) - Date.now();
  if (ms <= 0) return 'Ending';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h ? `${h}h ${m}m left` : m ? `${m}m left` : 'Under a minute left';
}

let marketTimer = null;

// Listings like FIFA's: a starting bid, an optional buy now price, 24 hours.
// Bids are held as soon as they're made and handed back if someone outbids.
async function drawMarket(panel) {
  clearInterval(marketTimer);
  panel.innerHTML = '<p class="muted">Loading the market…</p>';
  const { data, error } = await sb.rpc('card_market');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const all = data.listings || [];
  const open = all.filter(l => l.status === 'open' && !l.mine);
  const mine = all.filter(l => l.mine);
  const won = all.filter(l => l.won && !l.mine);
  const s = window.innerWidth < 520 ? 0.42 : 0.46;

  const tile = l => {
    const c = l.card;
    const price = l.status === 'open'
      ? (l.bid ? `Top bid <b>${tokens(l.bid)}</b> · ${l.bids} bid${l.bids === 1 ? '' : 's'}` : `Starting bid <b>${tokens(l.start_price)}</b>`)
      : l.status === 'sold' ? `Sold for <b>${tokens(l.sold_price)}</b>` : l.status === 'expired' ? 'No bids' : 'Taken down';
    let actions = '';
    if (l.status === 'open' && !l.mine) {
      actions = `<div class="tc-bidrow">
          ${l.leading ? '<span class="tc-leading">You\'re winning</span>' : `<input type="number" min="${l.min_bid}" step="1" value="${l.min_bid}" data-bidamt="${l.id}" aria-label="Your bid"><button class="tc-btn small" data-bid="${l.id}">Bid</button>`}
          ${l.buy_now ? `<button class="tc-btn small gold" data-buynow="${l.id}" data-price="${l.buy_now}">Buy now ${tokens(l.buy_now)}</button>` : ''}
        </div>`;
    } else if (l.status === 'open' && l.mine && !l.bid) {
      actions = `<div class="tc-bidrow"><button class="tc-btn small" data-unlist="${l.id}">Take it down</button></div>`;
    }
    return `<div class="tc-slot${cardFace(c, ctx).land ? ' wide' : ''}">
        ${cardHTML(c, ctx, s)}
        <div class="tc-meta"><b>${esc(c.name)}</b><br>${esc(KIND_LABEL[c.kind] || c.kind)}${c.serial && c.print_run > 1 ? ` · #${c.serial} of ${c.print_run}` : ''}</div>
        <div class="tc-meta">${price}${l.status === 'open' && l.buy_now && l.mine ? ` · buy now ${tokens(l.buy_now)}` : ''}<br>${l.status === 'open' ? timeLeft(l.ends_at) : ''}${!l.mine && l.seller_name ? ` · from ${esc(l.seller_name)}` : ''}</div>
        ${actions}
      </div>`;
  };
  const section = (title, list, empty) => `<h2 class="tc-market-h">${title}</h2>
    ${list.length ? `<div class="tc-grid">${list.map(tile).join('')}</div>` : `<p class="muted">${empty}</p>`}`;

  panel.innerHTML = `<div class="tc-market-top"><span>You have <b>${tokens(data.tokens ?? 0)}</b> tokens</span>
      <span class="muted small">List a card from your collection: open it and press Sell. Listings run for 24 hours or until someone pays the buy now price.</span></div>
    ${section('On the market', open, 'Nothing for sale right now.')}
    ${section('Your listings', mine, 'You haven\'t listed anything this week.')}
    ${won.length ? section('Bought this week', won, '') : ''}`;

  panel.querySelectorAll('[data-bid]').forEach(b => b.addEventListener('click', async () => {
    const id = Number(b.dataset.bid);
    const amt = Number(panel.querySelector(`[data-bidamt="${id}"]`).value);
    b.disabled = true;
    const { data: r, error: e } = await sb.rpc('card_bid', { p_listing: id, p_amount: amt });
    if (e) { toast(e.message); b.disabled = false; return; }
    toast(r?.bought ? `Bought for ${tokens(r.price)} tokens` : `Bid placed: ${tokens(amt)} tokens`, false);
    drawMarket(panel);
  }));
  panel.querySelectorAll('[data-buynow]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm(`Buy it now for ${tokens(b.dataset.price)} tokens?`)) return;
    b.disabled = true;
    const { error: e } = await sb.rpc('card_buy_now', { p_listing: Number(b.dataset.buynow) });
    if (e) { toast(e.message); b.disabled = false; return; }
    toast('Bought. It\'s in your collection.', false);
    drawMarket(panel);
  }));
  panel.querySelectorAll('[data-unlist]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Take this card off the market?')) return;
    const { error: e } = await sb.rpc('card_cancel_listing', { p_listing: Number(b.dataset.unlist) });
    if (e) { toast(e.message); return; }
    toast('Taken off the market', false);
    drawMarket(panel);
  }));
  // Keep prices and times fresh while the tab is open.
  marketTimer = setInterval(() => { if (tab === 'market' && document.body.contains(panel)) drawMarket(panel); else clearInterval(marketTimer); }, 60000);
}

// ------------------------------------------------------------ the opening

// The stage is drawn at 420 x 640 and scaled to fit the screen.
const W = 420, H = 640;
const PACK_X = 80, PACK_Y = 232;
const CARD_X = PACK_X + 19, CARD_Y = PACK_Y + 30;
const N_SEG = 8;
const JAG = [46, 41, 48, 43, 47, 40, 45, 49, 42, 46, 39, 44, 48, 42, 45, 40, 47, 43, 49, 41, 46, 44, 40, 47, 43, 46];
const TEAR = JAG.map((y, i) => [Math.round(i * 260 / (JAG.length - 1)), y]);

function yAt(x) {
  for (let j = 1; j < TEAR.length; j++) {
    if (x <= TEAR[j][0]) {
      const a = TEAR[j - 1], b = TEAR[j];
      return a[1] + (b[1] - a[1]) * (x - a[0]) / Math.max(1, b[0] - a[0]);
    }
  }
  return TEAR[TEAR.length - 1][1];
}

function clips() {
  const zigBot = [];
  for (let x = 260; x >= 0; x -= 5) zigBot.push(`${x}px ${390 - ((x / 5) % 2 ? 0 : 4)}px`);
  const pts = dy => TEAR.map(p => `${p[0]}px ${p[1] + dy}px`);
  const sw = 260 / N_SEG;
  const segs = [];
  for (let i = 0; i < N_SEG; i++) {
    const x0 = i * sw, x1 = (i + 1) * sw;
    const top = [`${x0}px ${Math.round(x0 / 5) % 2 ? 0 : 4}px`];
    for (let x = Math.ceil(x0 / 5) * 5; x <= x1; x += 5) top.push(`${x}px ${(x / 5) % 2 ? 0 : 4}px`);
    top.push(`${x1}px 0px`);
    const bot = [`${x1}px ${yAt(x1).toFixed(1)}px`];
    for (let j = TEAR.length - 1; j >= 0; j--) if (TEAR[j][0] > x0 && TEAR[j][0] < x1) bot.push(`${TEAR[j][0]}px ${TEAR[j][1]}px`);
    bot.push(`${x0}px ${yAt(x0).toFixed(1)}px`);
    segs.push({ clip: `polygon(${top.concat(bot).join(', ')})`, x1 });
  }
  return {
    front: `polygon(${pts(0).join(', ')}, ${zigBot.join(', ')})`,
    back: `polygon(${pts(-5).join(', ')}, ${zigBot.join(', ')})`,
    line: TEAR.map(p => p.join(',')).join(' '),
    segs,
  };
}

let O = null; // the opening in progress

function openPack(kind) {
  closeOpening();
  const C = clips();
  const root = document.createElement('div');
  root.className = 'tc-open tc-scope';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', `Opening a ${PACKS[kind].label} pack`);
  root.innerHTML = `${FILTER_DEFS}
    <div class="tc-open-top"><p data-hint></p><button class="tc-btn small" data-skip>Skip</button></div>
    <div class="tc-stage-wrap" data-wrap><div class="tc-stage" data-stage>
      <div data-dim aria-hidden="true" style="position: absolute; inset: -400px; background: rgba(0,0,0,0.6); opacity: 0; transition: opacity 0.8s ease; pointer-events: none; z-index: 5"></div>
      <div data-halo class="tc-halo" aria-hidden="true" style="display: none; position: absolute; left: ${CARD_X - 52}px; top: 70px; width: 330px; height: 400px; border-radius: 40px; background: radial-gradient(ellipse at center, rgba(255,210,100,0.55) 0%, rgba(255,210,100,0.12) 55%, rgba(255,210,100,0) 72%); filter: blur(12px); z-index: 6; pointer-events: none"></div>
      <div data-packback style="position: absolute; left: ${PACK_X}px; top: ${PACK_Y}px; width: 260px; height: 390px; z-index: 2; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s">
        <div style="position: absolute; inset: 0; clip-path: ${C.back}; background: linear-gradient(180deg, #e3e6eb 0%, #9aa0aa 3%, #5d6270 8%, ${PACKS[kind].seal} 16%, #0d0b12 100%)"></div>
      </div>
      <div data-cards></div>
      <div data-packfront style="position: absolute; left: ${PACK_X}px; top: ${PACK_Y}px; width: 260px; height: 390px; z-index: 30; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s; filter: drop-shadow(0 26px 30px rgba(0,0,0,0.6))">
        <button class="tc-reset tc-bob" data-tear aria-label="Tear open the pack" disabled style="position: relative; width: 260px; height: 390px">
          <div style="position: absolute; inset: 0; clip-path: ${C.front}; overflow: hidden">
            ${packArt(kind)}
            <svg class="tc-ov" data-torn width="260" height="390" aria-hidden="true" style="opacity: 0"><polyline points="${C.line}" fill="none" stroke="#eef0f4" stroke-width="2.2" stroke-dasharray="320" style="stroke-dashoffset: 320; transition: stroke-dashoffset 0.16s linear"></polyline></svg>
          </div>
          <div data-strip style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; transform-origin: 100% 100%; pointer-events: none">
            ${C.segs.map(g => `<div data-seg style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; transform-origin: ${g.x1}px ${yAt(g.x1).toFixed(1)}px; transition: transform 0.12s linear, transform-origin 0.12s linear">
              <div style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; clip-path: ${g.clip}; overflow: hidden">${packArt(kind, { sheen: false })}</div>
            </div>`).join('')}
          </div>
          <div class="tc-tearhint" data-tearhint aria-hidden="true" style="position: absolute; left: 18px; top: 44px; width: 60px; border-top: 2px dashed rgba(255,255,255,0.8)"></div>
        </button>
      </div>
      <button class="tc-reset" data-pile disabled aria-label="Turn the pile over" style="position: absolute; left: ${CARD_X - 10}px; top: 110px; width: 240px; height: 340px; z-index: 45; border-radius: 14px"></button>
    </div></div>
    <div class="tc-results" data-results></div>
    <div class="tc-results-actions" data-actions>
      <button class="tc-btn" data-close>Back to packs</button>
      <a class="tc-btn" href="/collection/">View collection</a>
      <button class="tc-btn gold" data-again>Open another</button>
    </div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';

  O = { kind, root, cards: [], els: {}, phase: 'sealed', tearP: 0, flipped: false, k: 0, timers: [], ready: false };
  const $ = s => root.querySelector(s);
  O.els = {
    hint: $('[data-hint]'), wrap: $('[data-wrap]'), stage: $('[data-stage]'), dim: $('[data-dim]'), halo: $('[data-halo]'),
    back: $('[data-packback]'), front: $('[data-packfront]'), tear: $('[data-tear]'), torn: $('[data-torn]'),
    line: $('[data-torn] polyline'), strip: $('[data-strip]'), segs: [...root.querySelectorAll('[data-seg]')],
    tearhint: $('[data-tearhint]'), pile: $('[data-pile]'), cardsBox: $('[data-cards]'), results: $('[data-results]'), actions: $('[data-actions]'),
  };
  // Clicking anywhere tears the pack or turns the next card. The pack and
  // pile buttons are there for keyboards, and their clicks land here too.
  root.addEventListener('click', e => {
    if (!O || e.target.closest('.tc-open-top, [data-results], [data-actions]')) return;
    if (O.phase === 'sealed') tear();
    else if (O.phase === 'stack') next();
  });
  $('[data-skip]').addEventListener('click', () => showResults());
  $('[data-close]').addEventListener('click', closeOpening);
  $('[data-again]').addEventListener('click', () => openPack(kind));
  root.addEventListener('keydown', e => { if (e.key === 'Escape') closeOpening(); });
  fit();
  render();

  sb.rpc('card_open_pack', { p_pack: kind }).then(({ data, error }) => {
    if (!O || O.root !== root) return;
    if (error) { toast(error.message || 'Could not open the pack'); closeOpening(); return; }
    // Commonest first, so the best card is the last one turned over.
    O.cards = (data || []).slice().sort((a, b) => rank(a.kind) - rank(b.kind));
    buildCards();
    O.ready = true;
    O.els.tear.disabled = false;
    render();
  });
}

function fit() {
  if (!O) return;
  const s = Math.min(1, (window.innerWidth - 16) / W, (window.innerHeight - 70) / H);
  O.els.wrap.style.width = `${W * s}px`;
  O.els.wrap.style.height = `${H * s}px`;
  O.els.stage.style.transform = `scale(${s})`;
}
window.addEventListener('resize', fit);

function buildCards() {
  O.els.cardsBox.innerHTML = O.cards.map(c => `
    <div data-card style="position: absolute; left: ${CARD_X}px; top: ${CARD_Y}px; width: 222px; height: 311px; transform-origin: 0 0">
      <div data-scale style="width: 222px; height: 311px; transform-origin: 0 0; transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1); perspective: 1000px; filter: drop-shadow(0 10px 14px rgba(0,0,0,0.45))">
        <div data-turn style="width: 222px; height: 311px; transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) 0.15s; transform-style: preserve-3d">
          <div class="flip" data-flip>
            <div class="side">${cardBack()}</div>
            <div class="side front"><div class="tc-design" style="--s: 0.74">${portraitFace(c, ctx)}</div></div>
          </div>
        </div>
      </div>
    </div>`).join('');
  O.cardEls = [...O.els.cardsBox.querySelectorAll('[data-card]')].map(el => ({
    el, scale: el.querySelector('[data-scale]'), turn: el.querySelector('[data-turn]'), flip: el.querySelector('[data-flip]'),
  }));
}

function later(fn, ms) { O.timers.push(setTimeout(fn, ms)); }

function tear() {
  if (!O || !O.ready || O.phase !== 'sealed') return;
  O.phase = 'tearing';
  render();
  const me = O;
  for (let p = 1; p <= N_SEG; p++) later(() => { if (O === me) { O.tearP = p; render(); } }, 180 + p * 105);
  later(() => { if (O === me) { O.phase = 'sliding'; render(); } }, 1350);
  later(() => { if (O === me) { O.phase = 'stack'; render(); } }, 2600);
}

function next() {
  if (!O || O.phase !== 'stack') return;
  if (!O.flipped) O.flipped = true;
  else if (O.k < O.cards.length - 1) O.k += 1;
  else { showResults(); return; }
  render();
}

function render() {
  const { els, phase, flipped, k } = O;
  const n = O.cards.length;
  const last = n - 1;
  const stacked = phase === 'stack';
  const gone = stacked || phase === 'results';
  const tearP = phase === 'sealed' ? 0 : phase === 'tearing' ? O.tearP : N_SEG;

  // the pack
  els.tear.classList.toggle('tc-bob', phase === 'sealed');
  els.front.classList.toggle('tc-rip', phase === 'tearing');
  els.back.classList.toggle('tc-rip', phase === 'tearing');
  for (const el of [els.front, els.back]) {
    el.style.transform = gone ? 'translateY(520px) rotate(6deg)' : 'none';
    el.style.opacity = gone ? 0 : 1;
  }
  els.tearhint.style.opacity = phase === 'sealed' ? 1 : 0;
  els.torn.style.opacity = phase === 'sealed' ? 0 : 1;
  els.line.style.strokeDashoffset = (320 * (1 - tearP / N_SEG)).toFixed(0);
  els.strip.classList.toggle('tc-away', phase !== 'sealed' && phase !== 'tearing');
  // The torn part of the strip lifts as one piece about the end of the tear.
  const hx = tearP * (260 / N_SEG), hy = yAt(hx);
  const lift = tearP ? 2 + tearP * 1.6 : 0;
  els.segs.forEach((seg, i) => {
    const torn = i < tearP;
    seg.style.transformOrigin = torn ? `${hx.toFixed(1)}px ${hy.toFixed(1)}px` : seg.style.transformOrigin;
    seg.style.transform = torn ? `translateY(${(-tearP * 0.9).toFixed(1)}px) rotate(${lift.toFixed(1)}deg)` : 'none';
    seg.firstElementChild.style.filter = torn ? 'brightness(1.08)' : '';
  });

  // the cards
  (O.cardEls || []).forEach((ce, i) => {
    const depth = i >= k ? i - k : (last - k) + 1 + i;
    let x = CARD_X, y = CARD_Y, s = 1, tr = 'none';
    if (phase === 'sliding') { y = 20 + i * 2; x = CARD_X + i; tr = `top 1.05s cubic-bezier(0.3, 0, 0.15, 1) ${i * 35}ms, left 1.05s ease`; }
    if (stacked) { x = CARD_X + depth * 2; y = 120 + depth * 3; tr = 'top 0.8s cubic-bezier(0.2, 0.8, 0.2, 1), left 0.8s cubic-bezier(0.2, 0.8, 0.2, 1)'; }
    if (stacked && k === last && flipped && i === last) s = 1.08;
    const top = stacked && flipped && i === k;
    ce.el.style.left = `${x}px`;
    ce.el.style.top = `${y}px`;
    ce.el.style.transition = tr;
    ce.el.style.zIndex = 20 - depth;
    ce.el.classList.toggle('tc-tuck', stacked && flipped && i === k - 1);
    ce.scale.style.transform = `scale(${s})`;
    ce.turn.style.transform = `rotate(${O.cards[i].kind === 'moments' && top ? 90 : 0}deg)`;
    ce.flip.style.transform = `rotateY(${flipped ? 180 : 0}deg)`;
  });

  // a chase card waiting at the bottom of the pile
  const chaseLast = n && CHASE.includes(O.cards[last].kind);
  const tease = chaseLast && stacked && flipped && k === last - 1;
  els.halo.style.display = tease ? 'block' : 'none';
  els.dim.style.opacity = chaseLast && stacked && flipped && k >= last - 1 ? 0.55 : 0;

  els.pile.disabled = !stacked;
  els.pile.setAttribute('aria-label', !flipped ? 'Turn the pile over' : k < last ? 'Next card' : 'See the whole pack');
  els.hint.textContent = !O.ready ? 'Getting your pack…'
    : phase === 'sealed' ? 'Tap the pack to tear it open'
      : phase === 'tearing' || phase === 'sliding' ? ''
        : !flipped ? 'Tap the pile to turn it over'
          : k < last - 1 ? `Tap for the next card (${k + 1} of ${n})`
            : k === last - 1 ? 'One card left…'
              : 'Tap to see the whole pack';
}

function showResults() {
  if (!O) return;
  if (!O.ready) { closeOpening(); return; }
  O.timers.forEach(clearTimeout);
  O.timers = [];
  O.phase = 'results';
  O.els.wrap.style.display = 'none';
  O.root.querySelector('[data-skip]').style.visibility = 'hidden';
  O.els.hint.textContent = `Your ${PACKS[O.kind].label} pack`;
  const s = window.innerWidth < 640 ? 0.46 : 0.6;
  O.els.results.innerHTML = O.cards.map((c, i) => `
    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px; animation-delay: ${i * 90}ms">
      ${cardHTML(c, ctx, s)}
      <div style="font-size: 13px; color: #a7a39a; text-align: center">${esc(KIND_LABEL[c.kind] || c.kind)}${c.serial && c.print_run > 1 ? ` · ${c.serial} of ${c.print_run}` : ''}</div>
    </div>`).join('');
  O.els.results.classList.add('on');
  O.els.actions.classList.add('on');
  O.root.querySelector('[data-again]').focus({ preventScroll: true });
}

function closeOpening() {
  if (!O) return;
  O.timers.forEach(clearTimeout);
  O.root.remove();
  O = null;
  document.body.style.overflow = '';
}

async function load() {
  try {
    await loadInner();
  } catch (e) {
    showLoadError(app, e);
  }
}

load();
