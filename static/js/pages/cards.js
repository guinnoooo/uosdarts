// Trading cards trial: the pack shop and the pack opening. Only super admins
// can use it for now, and the packs are free. The cards in a pack are rolled
// by the database (card_open_pack) the moment a pack is opened; this page
// only plays the opening.

import { sb, esc, toast, toUsername, showLoadError } from '../db.js';
import { loadCardImages } from '../card-images.js';
import { PACKS, CHASE, KINDS, KIND_LABEL, FILTER_DEFS, rank, loadStats, packHTML, packArt, cardHTML, cardFace, portraitFace, cardBack } from '../cards.js';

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
    <div class="tc-reveal-banner"><span><b>Trial</b> · Super admins only. Every pack is free and you can open as many as you like.</span>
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

function timeLeft(at, short = false) {
  const ms = new Date(at) - Date.now();
  if (ms <= 0) return 'Ending';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  if (short) return h ? `${h}h ${m}m` : m ? `${m}m` : '<1m';
  return h ? `${h}h ${m}m left` : m ? `${m}m left` : 'Under a minute left';
}

let marketTimer = null;
// What the market is showing. Kept between refreshes so the page doesn't jump.
const MK = { view: 'market', kind: '', sort: 'ending', sel: null };

// Listings like FIFA's: a starting bid, an optional buy now price, 24 hours.
// Bids are held as soon as they're made and handed back if someone outbids.
// Laid out like the FUT transfer market: cards in rows, each standing on a
// price plate, and the picked card shown large beside them with the buttons.
async function drawMarket(panel) {
  clearInterval(marketTimer);
  if (!panel.querySelector('.tc-mk')) panel.innerHTML = '<p class="muted">Loading the market…</p>';
  const { data, error } = await sb.rpc('card_market');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const all = data.listings || [];
  const views = {
    market: { label: 'Market', list: all.filter(l => l.status === 'open' && !l.mine), empty: 'Nothing for sale right now.' },
    mine: { label: 'Your listings', list: all.filter(l => l.mine), empty: 'You haven\'t listed anything this week. Open a card in your collection and press Sell.' },
    won: { label: 'Bought', list: all.filter(l => l.won && !l.mine), empty: 'You haven\'t bought anything this week.' },
  };
  const v = views[MK.view] || views.market;
  const kinds = [...new Set(v.list.map(l => l.card.kind))];
  if (MK.kind && !kinds.includes(MK.kind)) MK.kind = '';
  const price = l => l.bid || l.start_price;
  const order = {
    ending: (a, b) => new Date(a.ends_at) - new Date(b.ends_at),
    low: (a, b) => price(a) - price(b),
    high: (a, b) => price(b) - price(a),
    newest: (a, b) => b.id - a.id,
  }[MK.sort];
  const list = v.list.filter(l => !MK.kind || l.card.kind === MK.kind).sort(order);
  const wide = window.innerWidth >= 760;
  if (!list.some(l => l.id === MK.sel)) MK.sel = wide && list.length ? list[0].id : null;

  // Every card sits in the same size box so the plates line up; landscape
  // cards are scaled to the box's width.
  const fit = (c, w) => cardHTML(c, ctx, cardFace(c, ctx).land ? w / 420 : w / 300);
  const BOX = window.innerWidth < 520 ? 86 : 104;

  const plate = l => {
    if (l.status === 'open') {
      return `<div class="tc-mk-row"><span>${l.bid ? 'Bid' : 'Start'}</span><b>${tokens(price(l))}</b></div>
        <div class="tc-mk-row"><span>Buy now</span><b>${l.buy_now ? tokens(l.buy_now) : '–'}</b></div>
        <div class="tc-mk-time">${timeLeft(l.ends_at, true)}</div>`;
    }
    const word = l.status === 'sold' ? (l.mine ? 'Sold' : 'Won') : l.status === 'expired' ? 'No bids' : 'Taken down';
    return `<div class="tc-mk-row"><span>${word}</span><b>${l.status === 'sold' ? tokens(l.sold_price) : '–'}</b></div>
      <div class="tc-mk-time done">Finished</div>`;
  };
  const tile = l => {
    const state = l.status !== 'open' ? ' done' : l.leading ? ' winning' : l.mine ? ' own' : '';
    return `<div class="tc-mk-tile${state}${l.id === MK.sel ? ' sel' : ''}" role="button" tabindex="0" data-pick="${l.id}" aria-label="${esc(l.card.name)}, ${esc(KIND_LABEL[l.card.kind] || l.card.kind)}">
        <div class="tc-mk-card" style="height: ${Math.round(BOX * 1.4)}px">${fit(l.card, BOX)}</div>
        <div class="tc-mk-plate">${l.leading && l.status === 'open' ? '<div class="tc-mk-flag">Winning</div>' : ''}${plate(l)}</div>
      </div>`;
  };

  const detail = l => {
    if (!l) return '';
    const c = l.card;
    let actions = '';
    if (l.status === 'open' && !l.mine) {
      actions = `${l.leading ? '<p class="tc-leading">You\'re the top bidder</p>'
          : `<label class="tc-mk-bid">Your bid <input type="number" min="${l.min_bid}" step="1" value="${l.min_bid}" data-bidamt="${l.id}"></label>
             <button class="tc-btn" data-bid="${l.id}">Place bid</button>`}
        ${l.buy_now ? `<button class="tc-btn gold" data-buynow="${l.id}" data-price="${l.buy_now}">Buy now ${tokens(l.buy_now)}</button>` : ''}`;
    } else if (l.status === 'open' && l.mine && !l.bid) {
      actions = `<button class="tc-btn" data-unlist="${l.id}">Take it down</button>`;
    }
    const facts = l.status === 'open'
      ? `<dl class="tc-mk-facts">
          <dt>${l.bid ? 'Top bid' : 'Starting bid'}</dt><dd>${tokens(price(l))}</dd>
          <dt>Bids</dt><dd>${l.bids || 0}</dd>
          <dt>Buy now</dt><dd>${l.buy_now ? tokens(l.buy_now) : 'None'}</dd>
          <dt>Time left</dt><dd>${timeLeft(l.ends_at, true)}</dd>
          ${!l.mine && l.seller_name ? `<dt>Seller</dt><dd>${esc(l.seller_name)}</dd>` : ''}
        </dl>`
      : `<dl class="tc-mk-facts"><dt>Result</dt><dd>${l.status === 'sold' ? `Sold for ${tokens(l.sold_price)}` : l.status === 'expired' ? 'No bids' : 'Taken down'}</dd></dl>`;
    return `<button class="tc-mk-close link" data-close aria-label="Close">✕</button>
      <div class="tc-mk-big">${fit(c, cardFace(c, ctx).land ? (wide ? 260 : 210) : (wide ? 200 : 130))}</div>
      <h3>${esc(c.name)}</h3>
      <p class="muted small">${esc(KIND_LABEL[c.kind] || c.kind)}${c.serial && c.print_run > 1 ? ` · #${c.serial} of ${c.print_run}` : ''}</p>
      ${facts}
      <div class="tc-mk-actions">${actions}</div>`;
  };

  const sel = list.find(l => l.id === MK.sel);
  panel.innerHTML = `<div class="tc-market-top"><span>You have <b>${tokens(data.tokens ?? 0)}</b> tokens</span>
      <span class="muted small">Listings run for 24 hours or until someone pays the buy now price.</span></div>
    <div class="tc-mk-bar">
      <div class="tc-mk-views">${Object.entries(views).map(([k, x]) => `<button class="tc-reset${k === MK.view ? ' on' : ''}" data-view="${k}">${x.label} <span>${x.list.length}</span></button>`).join('')}</div>
      <div class="tc-mk-filters">
        <select data-mk="kind" aria-label="Card type"><option value="">All cards</option>${KINDS.filter(k => kinds.includes(k)).map(k => `<option value="${k}"${k === MK.kind ? ' selected' : ''}>${esc(KIND_LABEL[k] || k)}</option>`).join('')}</select>
        <select data-mk="sort" aria-label="Sort">${[['ending', 'Ending soonest'], ['low', 'Lowest price'], ['high', 'Highest price'], ['newest', 'Newest']].map(([k, t]) => `<option value="${k}"${k === MK.sort ? ' selected' : ''}>${t}</option>`).join('')}</select>
      </div>
    </div>
    <div class="tc-mk${sel ? ' has-sel' : ''}">
      ${list.length ? `<div class="tc-mk-grid" style="--box: ${BOX}px">${list.map(tile).join('')}</div>` : `<p class="muted tc-mk-empty">${v.empty}</p>`}
      <aside class="tc-mk-detail">${detail(sel)}</aside>
    </div>`;

  panel.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { MK.view = b.dataset.view; MK.sel = null; drawMarket(panel); }));
  panel.querySelectorAll('[data-mk]').forEach(el => el.addEventListener('change', () => { MK[el.dataset.mk] = el.value; drawMarket(panel); }));
  panel.querySelectorAll('[data-pick]').forEach(t => {
    const pick = () => { MK.sel = Number(t.dataset.pick); drawMarket(panel); };
    t.addEventListener('click', pick);
    t.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  });
  panel.querySelector('[data-close]')?.addEventListener('click', () => { MK.sel = -1; drawMarket(panel); });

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
  // Keep prices and times fresh while the tab is open, but not while someone
  // is typing a bid.
  marketTimer = setInterval(() => {
    if (tab !== 'market' || !document.body.contains(panel)) { clearInterval(marketTimer); return; }
    if (panel.contains(document.activeElement) && document.activeElement.matches('input, select')) return;
    drawMarket(panel);
  }, 60000);
}

// ------------------------------------------------------------ the opening

// The stage is drawn at 420 x 640 and scaled to fit the screen.
const W = 420, H = 640;
const PACK_X = 80, PACK_Y = 232;
const CARD_X = PACK_X + 19, CARD_Y = PACK_Y + 30;
const N_SEG = 16;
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
      <div data-rays class="tc-rays" aria-hidden="true"></div>
      <div data-sparks aria-hidden="true" style="position: absolute; left: 210px; top: 275px; width: 0; height: 0; z-index: 50; pointer-events: none"></div>
      <div data-banner class="tc-reveal-banner" aria-hidden="true"></div>
      <div data-flash aria-hidden="true" style="position: absolute; inset: -400px; background: #fff; opacity: 0; z-index: 60; pointer-events: none"></div>
      <div data-packback style="position: absolute; left: ${PACK_X}px; top: ${PACK_Y}px; width: 260px; height: 390px; z-index: 2; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s">
        <div style="position: absolute; inset: 0; clip-path: ${C.back}; background: linear-gradient(180deg, #e3e6eb 0%, #9aa0aa 3%, #5d6270 8%, ${PACKS[kind].seal} 16%, #0d0b12 100%)"></div>
      </div>
      <div data-cards></div>
      <div data-packfront style="position: absolute; left: ${PACK_X}px; top: ${PACK_Y}px; width: 260px; height: 390px; z-index: 30; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s; filter: drop-shadow(0 26px 30px rgba(0,0,0,0.6))">
        <button class="tc-reset tc-bob" data-tear aria-label="Tear open the pack" disabled style="position: relative; width: 260px; height: 390px">
          <div style="position: absolute; inset: 0; clip-path: ${C.front}; overflow: hidden">
            ${packArt(kind)}
            <svg class="tc-ov" data-torn width="260" height="390" aria-hidden="true" style="opacity: 0"><polyline points="${C.line}" fill="none" stroke="#f4f5f7" stroke-width="2.6" stroke-dasharray="320" style="stroke-dashoffset: 320"></polyline><polyline points="${C.line}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1" stroke-dasharray="2 3" transform="translate(0 2.5)"></polyline></svg>
          </div>
          <div data-shadow aria-hidden="true" style="position: absolute; left: 0; top: 0; width: 70px; height: 18px; border-radius: 50%; background: radial-gradient(ellipse at center, rgba(0,0,0,0.55), rgba(0,0,0,0) 70%); opacity: 0; pointer-events: none"></div>
          <div data-strip style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; pointer-events: none">${segChain(C, kind)}</div>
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

  O = { kind, root, cards: [], els: {}, phase: 'sealed', tearT: 0, flipped: false, k: 0, timers: [], ready: false, hold: null, drama: 0 };
  const $ = s => root.querySelector(s);
  O.els = {
    hint: $('[data-hint]'), wrap: $('[data-wrap]'), stage: $('[data-stage]'), dim: $('[data-dim]'), halo: $('[data-halo]'),
    back: $('[data-packback]'), front: $('[data-packfront]'), tear: $('[data-tear]'), torn: $('[data-torn]'),
    line: $('[data-torn] polyline'), strip: $('[data-strip]'), segs: [...root.querySelectorAll('[data-seg]')], shadow: $('[data-shadow]'),
    rays: $('[data-rays]'), flash: $('[data-flash]'), sparks: $('[data-sparks]'), banner: $('[data-banner]'),
    tearhint: $('[data-tearhint]'), pile: $('[data-pile]'), cardsBox: $('[data-cards]'), results: $('[data-results]'), actions: $('[data-actions]'),
  };
  // Clicking anywhere tears the pack or turns the next card. The pack and
  // pile buttons are there for keyboards, and their clicks land here too.
  root.addEventListener('click', e => {
    if (!O || e.target.closest('.tc-open-top, [data-results], [data-actions]')) return;
    if (O.dragged) { O.dragged = false; return; }
    if (O.phase === 'sealed') tear();
    else if (O.phase === 'stack') next();
  });
  // Or drag a finger across the top of the pack to tear it yourself.
  root.addEventListener('pointerdown', e => {
    if (!O || !O.ready || O.phase !== 'sealed' || !e.target.closest('[data-packfront]')) return;
    O.drag = { x: e.clientX, from: 0 };
  });
  root.addEventListener('pointermove', e => {
    if (!O?.drag || (O.phase !== 'sealed' && O.phase !== 'dragging')) return;
    const scale = O.els.stage.getBoundingClientRect().width / W;
    const t = Math.max(0, Math.min(1, (e.clientX - O.drag.x) / (230 * scale)));
    if (t > 0.03 && O.phase === 'sealed') { O.phase = 'dragging'; render(); }
    if (O.phase === 'dragging') { O.tearT = Math.max(O.tearT, t); drawTear(); if (O.tearT >= 1) { O.drag = null; O.dragged = true; finishTear(); } }
  });
  root.addEventListener('pointerup', () => {
    if (!O?.drag) return;
    O.drag = null;
    if (O.phase === 'dragging') { O.dragged = true; tear(O.tearT); }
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
    O.cards = (data || []).slice().sort((a, b) => tier(a.kind) - tier(b.kind) || rank(a.kind) - rank(b.kind));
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

// The strip is a chain of thin pieces, each inside the one to its right, so
// bending every joint the tear has passed makes the strip curl as it peels.
function segChain(C, kind) {
  let html = '';
  C.segs.forEach((g, i) => {
    html = `<div data-seg style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; transform-origin: ${g.x1.toFixed(1)}px ${yAt(g.x1).toFixed(1)}px">
      <div data-skin style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; clip-path: ${g.clip}; overflow: hidden">${packArt(kind, { sheen: false })}
        <svg width="260" height="70" aria-hidden="true" style="position: absolute; left: 0; top: 0"><polyline points="${C.line}" fill="none" stroke="#f4f5f7" stroke-width="3"></polyline></svg>
      </div>${html}</div>`;
  });
  return html;
}

// Draws the tear at O.tearT, from 0 (sealed) to 1 (all the way across).
function drawTear() {
  const { els } = O;
  const t = O.tearT, sw = 260 / N_SEG, hx = t * 260, hy = yAt(hx);
  els.torn.style.opacity = t > 0 ? 1 : 0;
  els.line.style.strokeDashoffset = (320 * (1 - t)).toFixed(1);
  // segs runs outermost (right) first; each joint bends once the tip is past it.
  let cum = 0;
  els.segs.forEach((seg, n) => {
    const i = N_SEG - 1 - n;
    const x1 = (i + 1) * sw;
    const bend = 4.2 * Math.max(0, Math.min(1, (hx - x1) / (sw * 1.5)));
    cum += bend;
    seg.style.transform = bend ? `rotate(${bend.toFixed(2)}deg) translateY(${(-bend * 0.06).toFixed(2)}px)` : 'none';
    const skin = seg.querySelector('[data-skin]');
    skin.style.filter = cum ? `brightness(${(1.06 - Math.min(0.4, cum / 260)).toFixed(3)})` : '';
  });
  els.shadow.style.opacity = t > 0 && t < 1 ? 0.9 : 0;
  els.shadow.style.transform = `translate(${(hx - 44).toFixed(1)}px, ${(hy - 6).toFixed(1)}px)`;
}

// Tears the rest of the way on its own, from wherever a drag stopped. It
// starts slow, catches and gives a little as foil does, then rips through.
function tear(from = 0) {
  if (!O || !O.ready || (O.phase !== 'sealed' && O.phase !== 'dragging')) return;
  O.phase = 'tearing';
  render();
  const me = O, t0 = performance.now(), dur = 1050 * (1 - from) + 150;
  const ease = u => {
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    return Math.min(1, e + 0.03 * Math.sin(u * Math.PI * 5) * (1 - u));
  };
  const step = now => {
    if (O !== me || O.phase !== 'tearing') return;
    const u = Math.min(1, (now - t0) / dur);
    O.tearT = Math.max(O.tearT, from + (1 - from) * ease(u));
    drawTear();
    if (u < 1) requestAnimationFrame(step); else finishTear();
  };
  requestAnimationFrame(step);
}

function finishTear() {
  const me = O;
  O.phase = 'tearing';
  O.tearT = 1;
  drawTear();
  O.els.strip.classList.add('tc-away');
  later(() => { if (O === me) { O.phase = 'sliding'; render(); } }, 380);
  later(() => { if (O === me) { O.phase = 'stack'; render(); } }, 1650);
}

// How big a reveal a card gets: 0 normal, 1 special card, 2 Legend, 3 a 1 of 1.
function tier(kind) {
  return kind === 'one-of-one' || kind === 'tribute' ? 3 : kind === 'legend' ? 2 : CHASE.includes(kind) ? 1 : 0;
}

function next() {
  if (!O || O.phase !== 'stack') return;
  if (!O.flipped) O.flipped = true;
  else if (O.k < O.cards.length - 1) O.k += 1;
  else { showResults(); return; }
  const t = tier(O.cards[O.k].kind);
  if (t >= 2 && O.flipped && O.k > 0) {
    // Keep it face down, build up, then turn it over.
    const me = O;
    O.phase = 'build';
    O.hold = O.k;
    O.drama = t;
    render();
    later(() => { if (O === me) { O.hold = null; O.phase = 'reveal'; render(); burst(t, O.cards[O.k].kind); } }, t === 3 ? 2300 : 1100);
    later(() => { if (O === me) { O.phase = 'stack'; render(); } }, t === 3 ? 3700 : 1900);
    return;
  }
  render();
}

// The moment it turns over: a flash, light and sparks, bigger for a 1 of 1.
// The Tribute gets soft white light and slow rising embers instead.
function burst(t, kind) {
  const { flash, sparks, wrap } = O.els;
  const soft = kind === 'tribute';
  flash.style.transition = 'none';
  flash.style.opacity = t === 3 ? (soft ? 0.7 : 0.95) : 0.45;
  requestAnimationFrame(() => { flash.style.transition = `opacity ${t === 3 ? 1.4 : 0.7}s ease-out`; flash.style.opacity = 0; });
  if (t === 3 && !soft) { wrap.classList.remove('tc-shake'); void wrap.offsetWidth; wrap.classList.add('tc-shake'); }
  const n = t === 3 ? (soft ? 26 : 70) : 28;
  sparks.innerHTML = Array.from({ length: n }, (_, i) => {
    const a = soft ? -Math.PI / 2 + (Math.random() - 0.5) * 1.6 : (i / n) * Math.PI * 2 + Math.random() * 0.3;
    const d = soft ? 180 + Math.random() * 160 : (t === 3 ? 170 : 120) + Math.random() * (t === 3 ? 190 : 90);
    const size = 2 + Math.random() * (t === 3 ? 5 : 3);
    const col = soft ? '#ffffff' : ['#ffe7a3', '#f0c75e', '#fff7dd', '#d9a93a'][i % 4];
    return `<i style="--dx: ${(Math.cos(a) * d).toFixed(0)}px; --dy: ${(Math.sin(a) * d).toFixed(0)}px; width: ${size.toFixed(1)}px; height: ${size.toFixed(1)}px; background: ${col}; animation-duration: ${(soft ? 2.6 : 1.1) + Math.random() * 0.6}s; animation-delay: ${(Math.random() * (soft ? 0.6 : 0.12)).toFixed(2)}s"></i>`;
  }).join('');
}

function render() {
  const { els, phase, flipped, k } = O;
  const n = O.cards.length;
  const last = n - 1;
  const stacked = phase === 'stack';
  const reveal = phase === 'build' || phase === 'reveal';
  const gone = stacked || reveal || phase === 'results';

  // the pack
  els.tear.classList.toggle('tc-bob', phase === 'sealed');
  els.front.classList.toggle('tc-rip', phase === 'tearing');
  els.back.classList.toggle('tc-rip', phase === 'tearing');
  for (const el of [els.front, els.back]) {
    el.style.transform = gone ? 'translateY(520px) rotate(6deg)' : 'none';
    el.style.opacity = gone ? 0 : 1;
  }
  els.tearhint.style.opacity = phase === 'sealed' ? 1 : 0;
  if (phase === 'sealed' || gone) drawTear();

  // the cards
  (O.cardEls || []).forEach((ce, i) => {
    const depth = i >= k ? i - k : (last - k) + 1 + i;
    let x = CARD_X, y = CARD_Y, s = 1, tr = 'none';
    if (phase === 'sliding') { y = 20 + i * 2; x = CARD_X + i; tr = `top 1.05s cubic-bezier(0.3, 0, 0.15, 1) ${i * 35}ms, left 1.05s ease`; }
    if (stacked || reveal) { x = CARD_X + depth * 2; y = 120 + depth * 3; tr = 'top 0.8s cubic-bezier(0.2, 0.8, 0.2, 1), left 0.8s cubic-bezier(0.2, 0.8, 0.2, 1)'; }
    const big = tier(O.cards[i].kind);
    if ((stacked || reveal) && flipped && i === k && O.hold !== i) s = big === 3 ? 1.16 : big === 2 ? 1.12 : k === last ? 1.08 : 1;
    const top = (stacked || reveal) && flipped && i === k && O.hold !== i;
    ce.el.style.left = `${x}px`;
    ce.el.style.top = `${y}px`;
    ce.el.style.transition = tr;
    ce.el.style.zIndex = 20 - depth;
    ce.el.classList.toggle('tc-tuck', (stacked || reveal) && flipped && i === k - 1);
    ce.el.classList.toggle('tc-tremble', phase === 'build' && i === O.hold);
    ce.el.classList.toggle('hard', phase === 'build' && i === O.hold && O.drama === 3);
    ce.scale.style.transform = `scale(${s})`;
    ce.turn.style.transform = `rotate(${top && cardFace(O.cards[i], ctx).land ? 90 : 0}deg)`;
    // Cards still to come stay face down if they'd give the game away: a big
    // card waiting for its build-up, or anything peeking out from under a
    // sideways card.
    const topLand = O.cards[k] && cardFace(O.cards[k], ctx).land;
    const hidden = O.hold === i || (i > k && (big >= 2 || topLand));
    ce.flip.style.transform = `rotateY(${flipped && !hidden ? 180 : 0}deg)`;
  });

  // a chase card waiting at the bottom of the pile
  const lastTier = n ? tier(O.cards[last].kind) : 0;
  const tease = lastTier && stacked && flipped && k === last - 1;
  const showing = n && flipped && (stacked || reveal) ? tier(O.cards[k].kind) : 0;
  const lvl = phase === 'build' || phase === 'reveal' ? O.drama : showing;
  const soft = n && O.cards[k]?.kind === 'tribute';
  els.halo.style.display = tease || phase === 'build' ? 'block' : 'none';
  els.halo.classList.toggle('big', phase === 'build' && O.drama === 3);
  els.halo.classList.toggle('white', phase === 'build' && soft);
  els.dim.style.opacity = (tease || lvl) && flipped && (stacked || reveal) ? [0, 0.55, 0.78, 0.95][Math.max(lvl, tease ? 1 : 0)] : 0;
  const lit = (phase === 'reveal' || stacked) && lvl >= 2 && O.hold === null;
  els.rays.className = `tc-rays${lit ? ` on t${lvl}${soft ? ' white' : ''}` : ''}`;
  els.banner.className = `tc-reveal-banner${lit ? ` on t${lvl}` : ''}`;
  els.banner.innerHTML = lit ? `<span class="${soft ? 'tc-silver' : 'tc-gold'}">${soft ? 'In memory' : lvl === 3 ? '1 of 1' : 'Legend'}</span>` : '';
  if (!lit && els.sparks.innerHTML && phase === 'stack' && lvl < 2) els.sparks.innerHTML = '';

  els.pile.disabled = !stacked;
  els.pile.setAttribute('aria-label', !flipped ? 'Turn the pile over' : k < last ? 'Next card' : 'See the whole pack');
  els.hint.textContent = !O.ready ? 'Getting your pack…'
    : phase === 'sealed' ? 'Tap the pack, or swipe across the top, to tear it open'
      : phase === 'tearing' || phase === 'sliding' || phase === 'dragging' ? ''
        : phase === 'build' ? (O.drama === 3 ? 'Something special…' : 'Wait for it…')
          : phase === 'reveal' ? ''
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
