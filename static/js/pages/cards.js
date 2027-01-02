// Trading cards: the cards home page, the pack shop and the pack opening,
// the market, trades, and the super admin pages. Each is its own address
// (/cards/, /cards/packs/ and so on) served by this one script. The cards in
// a pack are rolled by the database (card_open_pack) the moment a pack is
// opened; this page only plays the opening.

import { sb, esc, toast, toUsername, showLoadError } from '../db.js';
import { loadCardImages } from '../card-images.js';
import { drawTrades } from './cards-trades.js';
import { drawSbc } from './cards-sbc.js';
import { drawTree } from './cards-tree.js';
import { drawLab } from './cards-lab.js';
import { drawGive } from './cards-give.js';
import { navHTML, wireNav, setNavTokens, refreshNav, updateBalance } from '../cards-nav.js';
import { PACKS, packName, CHASE, SHAPED, KINDS, KIND_LABEL, prestigeName, FILTER_DEFS, rank, loadStats, packHTML, packArt, cardHTML, cardFace, portraitFace, cardBack, qsPrice, rarity } from '../cards.js';

const app = document.getElementById('app');
const ctx = { stats: {}, owner: '' };

// ------------------------------------------------------------ the shop

async function loadInner() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace(`/account/?next=${encodeURIComponent(location.pathname)}`); return; }
  // Everything the page needs at once, rather than one request after another.
  const [{ data: role }, { data: me }, stats] = await Promise.all([sb.rpc('my_admin_role'), sb.rpc('my_account'), loadStats(), loadCardImages()]);
  isSuper = role === 'super';
  // The name on the card is the account's username, never an email address.
  ctx.owner = String(me?.display_name || toUsername(session.user.email)).split('@')[0];
  ctx.stats = stats;
  // Super admins keep the card list in step with the roster. Nothing on the
  // page waits for it.
  if (isSuper) sb.rpc('card_sync_roster').then(() => {});
  drawShop();
}

// Which page this is, from its address.
const PAGES = { '/cards/': 'home', '/cards/packs/': 'packs', '/cards/market/': 'market', '/cards/trades/': 'trades', '/cards/sbc/': 'sbc', '/cards/drop-rates/': 'odds', '/cards/flash-sales/': 'flash', '/cards/christmas-tree/': 'tree', '/cards/card-lab/': 'lab', '/cards/give/': 'give', '/cards/draft/': 'draft', '/cards/squad-battles/': 'squads', '/cards/throwing-lab/': 'throw', '/cards/career/': 'career' };
const PATHS = Object.fromEntries(Object.entries(PAGES).map(([p, k]) => [k, p]));
// Old links used /cards/?tab=market and so on.
const oldTab = new URLSearchParams(location.search).get('tab');
if (oldTab && PATHS[oldTab]) location.replace(PATHS[oldTab]);
const tab = PAGES[location.pathname] || 'home';
let isSuper = false;

async function drawShop() {
  const page = (tab === 'odds' || tab === 'flash' || tab === 'lab' || tab === 'throw' || tab === 'give') && !isSuper ? 'home' : tab;
  const titles = { home: 'Trading Cards', packs: 'Open Packs', market: 'Market', trades: 'Trades', sbc: 'Squad Building Challenges', odds: 'Drop Rates', flash: 'Flash Sales', tree: 'Christmas Tree', lab: 'Card Lab', give: 'Give', draft: 'Draft', squads: 'Squad Battles', throw: 'Throwing Lab', career: 'Career' };
  app.innerHTML = `${FILTER_DEFS}<div class="tc-page tc-scope">
    ${navHTML(page, { isSuper })}
    <h1 class="cn-title">${titles[page]}</h1>
    <div data-panel></div>
  </div>`;
  wireNav(app);
  const panel = app.querySelector('[data-panel]');
  if (page === 'home') { drawHome(panel); return; }
  if (page === 'odds') { drawOdds(panel); return; }
  if (page === 'flash') { drawFlash(panel); return; }
  if (page === 'market') { drawMarket(panel); return; }
  if (tab === 'trades') { drawTrades(panel, ctx); return; }
  if (page === 'sbc') { drawSbc(panel, ctx, isSuper); return; }
  if (page === 'tree') { drawTree(panel, ctx, isSuper); return; }
  if (page === 'lab') { drawLab(panel, ctx); return; }
  if (page === 'give') { drawGive(panel); return; }
  // Draft, Squad Battles, the Throwing Lab and Career bring their own script and styles, fetched
  // only on their own pages.
  if (page === 'draft' || page === 'squads' || page === 'throw' || page === 'career') {
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `/css/${page}.css${new URL(import.meta.url).search}` });
    const styled = new Promise(done => { css.onload = done; css.onerror = done; });
    document.head.append(css);
    if (page === 'draft') { const [{ drawDraft }] = await Promise.all([import('./cards-draft.js'), styled]); drawDraft(panel, ctx); return; }
    if (page === 'throw') { const [{ drawThrowLab }] = await Promise.all([import('./cards-throw.js'), styled]); drawThrowLab(panel, ctx); return; }
    if (page === 'career') { const [{ drawCareer }] = await Promise.all([import(`./cards-career.js${new URL(import.meta.url).search}`), styled]); drawCareer(panel); return; }
    const [{ drawSquads }] = await Promise.all([import('./cards-squads.js'), styled]);
    drawSquads(panel, ctx);
    return;
  }
  panel.innerHTML = '<p class="muted">Loading the packs…</p>';
  const { data: shop, error } = await sb.rpc('card_shop');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  qsPrices = shop?.quicksell || {};
  const bal = Number(shop?.tokens ?? 0), prices = shop?.prices || {}, open = !!shop?.packs_open;
  const hidden = shop?.hidden || [], sales = shop?.sales || [];
  // Hidden packs a super admin can still open while they're being tested.
  const testing = shop?.testing || [];
  // The server's clock, so a countdown is right even if the phone's isn't.
  const skew = shop?.now ? Date.parse(shop.now) - Date.now() : 0;
  // A sale you can still use: live, and under its limit per person.
  const saleFor = k => sales.find(s => s.pack === k && (!s.per_user || s.mine < s.per_user));
  const cost = k => Number(saleFor(k) ? saleFor(k).price : prices[k] ?? 0);
  const can = k => open && (!!saleFor(k) || !hidden.includes(k) || testing.includes(k)) && cost(k) <= bal;
  // Hidden packs only show while they're on a flash sale (or to a super
  // admin testing them).
  const packs = SHOP_PACKS().filter(k => !hidden.includes(k) || testing.includes(k) || sales.some(s => s.pack === k));
  const saleInfo = s => {
    const bits = [];
    if (s.stock) bits.push(`${tokens(s.stock - s.sold)} of ${tokens(s.stock)} left`);
    if (s.per_user) bits.push(`${s.per_user} each${s.mine ? ` (you've had ${s.mine})` : ''}`);
    return bits.join(' · ');
  };
  // Packs on a flash sale, and seasonal packs like Christmas, get their own
  // row at the top, above the usual packs.
  const onSale = packs.filter(k => sales.some(s => s.pack === k) || PACKS[k].seasonal), regular = packs.filter(k => !onSale.includes(k));
  const item = k => {
    const sale = sales.find(s => s.pack === k), use = saleFor(k), normal = Number(prices[k] ?? 0);
    return `
      <div class="tc-shop-item${sale ? ' tc-onsale' : PACKS[k].seasonal ? ' tc-onsale tc-seasonal-item' : ''}">
        ${sale ? `<div class="tc-flash"><b>Flash sale</b>${sale.ends_at ? `<span data-ends="${Date.parse(sale.ends_at) - skew}"></span>` : ''}</div>` : PACKS[k].seasonal ? `<div class="tc-flash tc-seasonal"><b>${esc(PACKS[k].seasonal)}</b></div>` : ''}
        <button class="tc-reset" data-open="${k}" aria-label="Open a ${esc(packName(k))}">
          <div class="tc-pack-wrap"><div class="tc-pack-scale"><div class="tc-bob">${packHTML(k)}</div></div></div>
          <div class="tc-floor" aria-hidden="true"></div>
        </button>
        <h2>${esc(packName(k))}</h2>
        <p>${esc(PACKS[k].blurb)}</p>
        ${sale ? `<p class="tc-flash-info">${saleInfo(sale)}</p>` : ''}
        ${hidden.includes(k) && testing.includes(k) ? '<p class="tc-flash-info">Testing: only super admins can see this pack</p>' : ''}
        <button class="tc-btn gold" data-open="${k}"${can(k) ? '' : ' disabled'}>${!use && hidden.includes(k) && !testing.includes(k) ? 'Sale limit reached' : `${open ? 'Open' : 'Soon'} · ${use && use.price < normal && !hidden.includes(k) ? `<s>${tokens(normal)}</s> ` : ''}${cost(k) ? `${tokens(cost(k))} tokens` : 'Free'}`}</button>
        ${open && can(k) === false && cost(k) > bal ? `<p class="muted small">You need ${tokens(cost(k) - bal)} more tokens</p>` : ''}
        ${isSuper ? `<button class="tc-btn small" data-test="${k}">Test open</button><p class="muted small">Free, and nothing is kept</p>` : ''}
      </div>`;
  };
  panel.innerHTML = `${open ? '' : '<div class="tc-banner"><span><b>Coming soon</b> · Packs go on sale shortly. Prices are below so you can save up.</span></div>'}
    ${giftsOf(shop).map(g => `<div class="tc-banner tc-pickwait tc-giftwait"><span><b>${esc(g.name)}</b> · a ${g.count}-card pack made just for you${withIt(g)}${g.note ? `: ${esc(g.note)}` : ''}</span><button class="tc-btn gold small" data-gift="${g.id}">Open</button></div>`).join('')}
    ${Object.keys(shop?.vouchers || {}).length ? `<div class="tc-banner tc-pickwait"><span><b>Free packs</b> from the daily wheel, ready to open.</span><span class="tc-freepacks">${Object.entries(shop.vouchers).filter(([k]) => PACKS[k]).map(([k, n]) => `<button class="tc-btn gold small" data-free="${k}">Open ${esc(packName(k))}${n > 1 ? ` (${n})` : ''}</button>`).join('')}</span></div>` : ''}
    ${shop?.pick ? '<div class="tc-banner tc-pickwait"><span><b>Your Player Pick is waiting.</b> Choose which card to keep.</span><button class="tc-btn gold small" data-resume>Choose</button></div>' : ''}
    ${onSale.length ? `<div class="tc-shop tc-shop-sales">${onSale.map(item).join('')}</div>` : ''}
    <div class="tc-shop">${regular.map(item).join('')}</div>`;
  panel.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.open;
    if (can(k)) openPack(k, saleFor(k)?.id || null);
  }));
  panel.querySelectorAll('[data-test]').forEach(b => b.addEventListener('click', () => openPack(b.dataset.test, null, null, false, true)));
  panel.querySelectorAll('[data-free]').forEach(b => b.addEventListener('click', () => openPack(b.dataset.free, null, null, true)));
  panel.querySelectorAll('[data-gift]').forEach(b => b.addEventListener('click', () => {
    const g = giftsOf(shop).find(x => String(x.id) === b.dataset.gift);
    if (g.players) chooseStar(g); else openPack('gift', null, null, false, false, g);
  }));
  panel.querySelector('[data-resume]')?.addEventListener('click', () => openPack('pick', null, shop.pick.cards));
  // Count each sale down, and reload the shop when one runs out.
  clearInterval(flashTick);
  const ends = [...panel.querySelectorAll('[data-ends]')];
  if (ends.length) {
    const tickNow = () => {
      if (!panel.isConnected || tab !== 'packs') { clearInterval(flashTick); return; }
      for (const el of ends) {
        const left = Math.max(0, Number(el.dataset.ends) - Date.now());
        el.textContent = `Ends in ${clock(left)}`;
        if (left <= 0) { clearInterval(flashTick); if (!O) drawShop(); return; }
      }
    };
    tickNow();
    flashTick = setInterval(tickNow, 1000);
  }
}

let flashTick = null;
// Packs sold in the shop: all of them but the one-off gift pack.
const SHOP_PACKS = () => Object.keys(PACKS).filter(k => k !== 'gift');
// What each kind of card quick sells for, from the shop.
let qsPrices = {};

// ------------------------------------------------------------ cards home

async function drawHome(panel) {
  panel.innerHTML = '<p class="muted">Loading…</p>';
  const [shopR, dailyR, tradesR, sbcR] = await Promise.all([sb.rpc('card_shop'), sb.rpc('card_daily'), sb.rpc('card_trades'), sb.rpc('card_sbc_list')]);
  // Squad Building Challenges running now, with tiers still to do.
  const sbcs = (sbcR.data || []).filter(x => x.live);
  const ends = at => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  const shop = shopR.data || {}, daily = dailyR.data, trades = tradesR.data?.trades || [];
  const offers = trades.filter(t => t.open && !t.mine && t.valid).length;
  const left = daily ? (daily.login.claimed ? 0 : 1) + (daily.wheel.spun ? 0 : 1) + (daily.hl && daily.hl.done ? 0 : 1) : 0;
  const sales = (shop.sales || []).filter(x => PACKS[x.pack]);
  const free = Object.entries(shop.vouchers || {}).filter(([k, n]) => PACKS[k] && n > 0);
  const prices = Object.entries(shop.prices || {}).filter(([k]) => PACKS[k] && !(shop.hidden || []).includes(k)).map(([, v]) => Number(v));
  const from = prices.length ? Math.min(...prices) : 0;
  const banners = [
    shop.pick && '<a class="cn-banner" href="/cards/packs/"><b>Your Player Pick is waiting.</b> Choose which card to keep.</a>',
    ...giftsOf(shop).map(g => `<a class="cn-banner gold" href="/cards/packs/"><b>A pack just for you:</b> ${esc(g.name)}, ${g.count} card${g.count === 1 ? '' : 's'}${withIt(g)}${g.note ? `. ${esc(g.note)}` : ''}</a>`),
    shop.draft === 'live' && shop.drafts && `<a class="cn-banner gold" href="/cards/draft/"><b>You have ${shop.drafts} free draft${shop.drafts === 1 ? '' : 's'}.</b> Pick a team of six and play for packs</a>`,
    free.length && `<a class="cn-banner" href="/cards/packs/"><b>Free packs to open:</b> ${free.map(([k, n]) => `${n > 1 ? `${n} × ` : ''}${esc(packName(k))}`).join(', ')}</a>`,
    ...sbcs.map(x => `<a class="cn-banner" href="/cards/sbc/"><b>${esc(x.title)} is live.</b> ${x.tiers.filter(t => t.done).length} of ${x.tiers.length} tiers done. Ends ${esc(ends(x.ends_at))}</a>`),
    shop.christmas && '<a class="cn-banner xmas" href="/cards/christmas-tree/"><b>Christmas is here:</b> a Christmas pack in the shop, and the tree to decorate</a>',
    ...sales.map(x => `<a class="cn-banner hot" href="/cards/packs/"><b>Flash sale:</b> ${esc(packName(x.pack))} for ${tokens(x.price)} tokens${x.stock ? `, ${tokens(x.stock - x.sold)} left` : ''}</a>`),
  ].filter(Boolean).join('');
  const tile = (href, title, sub, badge = '', cls = '') => `<a class="cn-tile${cls}" href="${href}">
      <b>${title}</b><span>${sub}</span>${badge ? `<em class="tc-tabcount">${badge}</em>` : ''}</a>`;
  panel.innerHTML = `${banners ? `<div class="cn-banners">${banners}</div>` : ''}
    <h2 class="cn-sub cn-first">Your cards</h2>
    <div class="cn-tiles">
      ${tile('/cards/packs/', 'Open Packs', sales.length ? 'Flash sale on now' : from ? `From ${tokens(from)} tokens` : 'Standard, Premium and Gold', free.length ? free.reduce((t, [, n]) => t + n, 0) : '', ' gold')}
      ${tile('/collection/', 'My Collection', 'Your cards, prestige and quick sell')}
      ${tile('/cards/market/', 'Market', 'Buy and sell cards with tokens')}
      ${tile('/cards/trades/', 'Trades', offers ? `${offers} offer${offers === 1 ? '' : 's'} waiting` : 'Swap cards with anyone', offers || '')}
    </div>
    <h2 class="cn-sub">Play</h2>
    <div class="cn-tiles">
      ${daily ? tile('/daily/', 'Daily Games', left ? `${left} to play today` : 'All played. Back tomorrow', left || '') : ''}
      ${shop.squads ? tile('/cards/squad-battles/', 'Squad Battles', shop.squads === 'live' ? 'Play other people with your own cards' : 'Not open yet: only super admins see this') : ''}
      ${shop.career ? tile('/cards/career/', 'Career', shop.career === 'live' ? 'Play a whole UoS darts career' : 'Not open yet: only super admins see this') : ''}
      ${shop.draft ? tile('/cards/draft/', 'Draft', shop.draft === 'live' ? 'Pick a team of six and win packs' : 'Not open yet: only super admins see this', shop.draft === 'live' && shop.drafts || '') : ''}
      ${tile('/cards/sbc/', 'SBCs', sbcs.length ? `${sbcs.length} running now` : 'None running right now', sbcs.length || '')}
    </div>
    ${isSuper ? `<h2 class="cn-sub">Admin</h2><div class="cn-tiles">
      ${tile('/cards/drop-rates/', 'Drop Rates', 'Odds, pack prices, quick sell and the wheel')}
      ${tile('/cards/flash-sales/', 'Flash Sales', 'Run a sale, show or hide packs')}
      ${tile('/cards/card-lab/', 'Card Lab', 'Try new card designs before they go in packs')}
      ${tile('/cards/throwing-lab/', 'Throwing Lab', 'Try the throwing game with any card')}
      ${tile('/cards/give/', 'Give', 'Custom packs, cards, free packs or tokens for a player')}
    </div>` : ''}`;
}
// 1:02:05 or 4:09, from milliseconds.
function clock(ms) {
  const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// ------------------------------------------------------------ flash sales (super admins)

async function drawFlash(panel) {
  panel.innerHTML = '<p class="muted">Loading flash sales…</p>';
  const { data, error } = await sb.rpc('super_flash_list');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const hidden = data.hidden || [];
  const skew = Date.parse(data.now) - Date.now();
  const when = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const status = s => s.live ? (s.ends_at ? `Live · ends in <span data-ends="${Date.parse(s.ends_at) - skew}"></span>` : 'Live')
    : s.ended_at ? `Ended early ${when(s.ended_at)}` : s.stock && s.sold >= s.stock ? 'Sold out' : 'Finished';
  panel.innerHTML = `<div class="tc-flashadmin">
    <section>
      <h3>Start a flash sale</h3>
      <p class="muted small">Starts straight away. Set how many packs, how long it runs, or both: it ends at whichever comes first. A hidden pack can be sold this way without showing it in the shop.</p>
      <form data-flashform class="tc-flashform">
        <label>Pack <select name="pack">${SHOP_PACKS().map(k => `<option value="${k}">${esc(packName(k))}${hidden.includes(k) ? ' (hidden)' : ''}</option>`).join('')}</select></label>
        <label>Price in tokens <input name="price" type="number" min="0" step="1" inputmode="numeric" required></label>
        <label>Packs for sale <input name="stock" type="number" min="1" step="1" inputmode="numeric" placeholder="No limit"></label>
        <label>Minutes <input name="minutes" type="number" min="1" max="10080" step="1" inputmode="numeric" placeholder="Until sold out"></label>
        <label>Limit per person <input name="per_user" type="number" min="1" step="1" inputmode="numeric" placeholder="No limit"></label>
        <button class="tc-btn gold" type="submit">Start sale</button>
      </form>
    </section>
    <section>
      <h3>Sales</h3>
      ${data.sales.length ? `<div class="tc-flashlist">${data.sales.map(s => `
        <div class="tc-flashrow${s.live ? ' live' : ''}">
          <div><b>${esc(PACKS[s.pack] ? packName(s.pack) : s.pack)} · ${tokens(s.price)} tokens</b>
            <span class="small">${status(s)}</span>
            <span class="small muted">${tokens(s.sold)}${s.stock ? ` of ${tokens(s.stock)}` : ''} sold to ${s.buyers} ${s.buyers === 1 ? 'person' : 'people'} · ${tokens(s.takings)} tokens taken${s.per_user ? ` · ${s.per_user} each` : ''} · started ${when(s.starts_at)}</span></div>
          ${s.live ? `<button class="tc-btn small" data-end="${s.id}">End now</button>` : ''}
        </div>`).join('')}</div>` : '<p class="muted">No flash sales yet.</p>'}
    </section>
    <section>
      <h3>Packs in the shop</h3>
      <p class="muted small">A hidden pack can't be bought except in a flash sale.</p>
      <div class="tc-flashvis">${SHOP_PACKS().map(k => `
        <label><input type="checkbox" data-show="${k}"${hidden.includes(k) ? '' : ' checked'}> ${esc(packName(k))}</label>`).join('')}</div>
    </section>
  </div>`;

  const form = panel.querySelector('[data-flashform]');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(form);
    const num = n => (f.get(n) === '' ? null : Math.floor(Number(f.get(n))));
    const b = form.querySelector('button');
    b.disabled = true;
    const { error: err } = await sb.rpc('super_flash_start', {
      p_pack: f.get('pack'), p_price: num('price'), p_stock: num('stock'), p_minutes: num('minutes'), p_per_user: num('per_user'),
    });
    if (err) { toast(err.message); b.disabled = false; return; }
    toast('Flash sale started', false);
    drawFlash(panel);
  });
  panel.querySelectorAll('[data-end]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('End this flash sale now?')) return;
    const { error: err } = await sb.rpc('super_flash_end', { p_sale: Number(b.dataset.end) });
    if (err) { toast(err.message); return; }
    drawFlash(panel);
  }));
  panel.querySelectorAll('[data-show]').forEach(c => c.addEventListener('change', async () => {
    const { error: err } = await sb.rpc('super_set_pack_hidden', { p_pack: c.dataset.show, p_hidden: !c.checked });
    if (err) { toast(err.message); c.checked = !c.checked; return; }
    toast(`${packName(c.dataset.show)} ${c.checked ? 'shown in' : 'hidden from'} the shop`, false);
  }));
  clearInterval(flashTick);
  const ends = [...panel.querySelectorAll('[data-ends]')];
  if (ends.length) {
    const tickNow = () => {
      if (!panel.isConnected || tab !== 'flash') { clearInterval(flashTick); return; }
      for (const el of ends) el.textContent = clock(Math.max(0, Number(el.dataset.ends) - Date.now()));
    };
    tickNow();
    flashTick = setInterval(tickNow, 1000);
  }
}

// ------------------------------------------------------------ drop rates

const GROUPS = {
  price: ['Pack prices', 'Tokens it costs to open each pack. Whole numbers.'],
  std: ['Normal cards', 'Every card in a Standard pack, the first four in a Premium pack and the first three in a Christmas pack.'],
  xmas: ['Christmas card', 'The fourth card of a Christmas pack, always one of the Christmas cards.'],
  xmas5: ['Christmas last card', 'The fifth card of a Christmas pack: a Christmas Series, Bauble, Snow Globe or special card.'],
  xd: ['Christmas Day cards', 'The first four cards of a Christmas Day pack and the first twelve of a Christmas Day Jumbo.'],
  xdhi: ['Christmas Day Holo or better', 'The last card of a Christmas Day pack and the thirteenth and fourteenth of a Jumbo. The last card of a Jumbo is always a special card.'],
  hi: ['Holo or better', 'The last card of a Premium pack, the last two of a Jumbo, the first two of a Gold pack, and all four in a Player Pick.'],
  chase: ['Special cards', 'Once a special card is drawn, which kind it is. Each kind\'s share is split evenly between its cards that are still available, so one Tribute drops as often as one 1 of 1.'],
  wheel: ['Daily wheel', 'How likely each slice of the daily wheel spin is. Every slice is drawn the same size and players aren\'t shown these chances. The two Standard pack and two 50 token slices are separate slices.'],
  quicksell: ['Quick sell prices', 'Tokens a player gets for selling one copy straight back. A Prestige I pays 3 times this and a Prestige II 9 times. 0 stops that kind being quick sold.'],
};

async function drawOdds(panel) {
  panel.innerHTML = '<p class="muted">Loading…</p>';
  const [{ data, error }, { data: shop }] = await Promise.all([sb.rpc('card_get_odds'), sb.rpc('card_shop')]);
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  let salesOn = !!shop?.packs_open;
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
    panel.innerHTML = `<div class="tc-sales">
        <div><b>Pack sales are ${salesOn ? 'on' : 'off'}</b><br><span class="muted small">${salesOn ? 'Everyone can buy packs.' : 'Nobody can buy packs, super admins included. Everything else on cards works.'}</span></div>
        <button class="tc-btn${salesOn ? '' : ' gold'}" data-sales>${salesOn ? 'Stop pack sales' : 'Open pack sales'}</button>
      </div>
      ${data.season2 && !data.season2.live ? `<div class="tc-sales">
        <div><b>Season 2 is ready</b><br><span class="muted small">${data.season2.cards} new cards are waiting. Launching puts them in every pack and switches to the Season 2 drop rates. Season 1 cards stay in the pool.</span></div>
        <button class="tc-btn gold" data-season2>Launch Season 2</button>
      </div>` : ''}
      <div class="tc-odds">${Object.keys(GROUPS).map(g => `
      <section><h3>${GROUPS[g][0]}</h3><p>${GROUPS[g][1]}</p>
        <table><tbody>${odds.filter(o => o.grp === g).map(o => {
          const kind = o.key.replace(/^chase_/, '');
          const n = g === 'chase' ? counts[kind] || 0 : 0;
          const each = g === 'chase' && n ? `${pct(100 * share(g, o.key) / n)} each of ${n}` : g === 'chase' ? 'none left' : '';
          if (g === 'price' || g === 'quicksell') {
            return `<tr><td>${esc(o.label)}</td>
              <td><input type="number" min="0" step="1" inputmode="numeric" data-key="${esc(o.key)}" value="${val[o.key]}" aria-label="${esc(o.label)} ${g === 'price' ? 'price' : 'quick sell price'} in tokens"></td>
              <td>tokens</td><td></td></tr>`;
          }
          return `<tr><td>${esc(o.label)}</td>
            <td><input type="number" min="0" step="any" inputmode="decimal" data-key="${esc(o.key)}" value="${val[o.key]}" aria-label="${esc(GROUPS[g][0])}: ${esc(o.label)} weight"></td>
            <td data-pct="${esc(o.key)}">${pct(100 * share(g, o.key))}</td><td>${each}</td></tr>`;
        }).join('')}</tbody></table>
      </section>`).join('')}</div>
      <div class="tc-odds-summary" data-summary></div>
      <div class="tc-odds-actions">
        <button class="tc-btn gold" data-save>Save</button>
        <button class="tc-btn" data-defaults>Back to the defaults</button>
      </div>
      <p class="muted small" style="margin-top: 12px">The numbers are weights, shared out within each box, so they don't need to add up to 100. Changes apply to the next pack anyone opens.</p>`;
    summary();
    panel.querySelectorAll('[data-key]').forEach(inp => inp.addEventListener('input', () => {
      const v = Number(inp.value);
      val[inp.dataset.key] = Number.isFinite(v) && v >= 0 ? v : 0;
      odds.forEach(o => { const cell = panel.querySelector(`[data-pct="${o.key}"]`); if (cell) cell.textContent = pct(100 * share(o.grp, o.key)); });
      summary();
    }));
    panel.querySelector('[data-save]').addEventListener('click', save);
    panel.querySelector('[data-sales]').addEventListener('click', async e => {
      if (!confirm(salesOn ? 'Stop pack sales for everyone?' : 'Open pack sales to everyone? Players can spend tokens on packs straight away.')) return;
      e.currentTarget.disabled = true;
      const { error: err } = await sb.rpc('super_set_packs_open', { p_open: !salesOn });
      if (err) { toast(err.message); e.currentTarget.disabled = false; return; }
      salesOn = !salesOn;
      toast(salesOn ? 'Pack sales are on' : 'Pack sales are off', false);
      render();
    });
    panel.querySelector('[data-season2]')?.addEventListener('click', async e => {
      if (!confirm('Launch Season 2 now? The new cards go into every pack straight away and the drop rates change. This can\'t be undone from here.')) return;
      e.currentTarget.disabled = true;
      const { data: res, error: err } = await sb.rpc('card_launch_season2');
      if (err) { toast(err.message); e.currentTarget.disabled = false; return; }
      toast(`Season 2 is live: ${res.cards} new cards`, false);
      drawOdds(panel);
    });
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
    for (const g of Object.keys(GROUPS).filter(x => x !== 'price' && x !== 'quicksell')) {
      if (!odds.some(o => o.grp === g && val[o.key] > 0)) { toast(`${GROUPS[g][0]} needs at least one weight above zero`); return; }
    }
    const btn = panel.querySelector('[data-save]');
    btn.disabled = true;
    const { error: e } = await sb.rpc('card_set_odds', { p_odds: val });
    btn.disabled = false;
    if (e) { toast(e.message); return; }
    toast('Drop rates and prices saved', false);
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
      <p class="muted small">${esc(KIND_LABEL[c.kind] || c.kind)}${c.prestige ? ` · ${prestigeName(c.prestige)}` : ''}${c.serial && c.print_run > 1 ? ` · #${c.serial} of ${c.print_run}` : ''}</p>
      ${facts}
      <div class="tc-mk-actions">${actions}</div>`;
  };

  const sel = list.find(l => l.id === MK.sel);
  if (data.tokens != null) setNavTokens(data.tokens);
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
      ${list.length ? `<div class="tc-mk-grid tc-still" style="--box: ${BOX}px">${list.map(tile).join('')}</div>` : `<p class="muted tc-mk-empty">${v.empty}</p>`}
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

// Gift packs waiting to be opened. One with a Christmas Star in it comes with
// the players to choose from.
// The tokens and free drafts that come with one: " with 500 tokens".
const extrasOf = g => [g?.tokens > 0 && `${tokens(g.tokens)} tokens`, g?.drafts > 0 && `${g.drafts} free draft${g.drafts === 1 ? '' : 's'}`].filter(Boolean);
const withIt = g => (extrasOf(g).length ? ` with ${extrasOf(g).join(' and ')}` : '');
const giftsOf = shop => [...(shop?.gifts || []), ...(shop?.star_gifts || [])];

// The star in a gift pack can be any player: they pick, then the pack opens.
function chooseStar(g) {
  const m = document.createElement('div');
  m.className = 'tt-modal tc-scope';
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-label', 'Pick a player for your Christmas Star');
  m.innerHTML = `<div class="tt-modal-in"><p class="tt-modal-title">Pick a player for your Christmas Star</p>
    <div class="tt-starpick">
      <div class="tt-starlist">
        <input type="search" class="tt-search" placeholder="Search players" aria-label="Search players" data-search>
        <div class="tt-players" data-players role="listbox" aria-label="Players"></div>
      </div>
      <div class="tt-preview" data-preview></div>
    </div>
    <div class="tt-actions"><button class="tc-btn" data-close>Not yet</button><button class="tc-btn gold" data-claim disabled>Pick a player</button></div></div>`;
  document.body.appendChild(m);
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const list = m.querySelector('[data-players]'), claim = m.querySelector('[data-claim]');
  let chosen = null;
  const fill = q => {
    const shown = g.players.filter(p => norm(p.name).includes(norm(q)));
    list.innerHTML = shown.length
      ? shown.map(p => `<button class="tc-reset tt-player" role="option" data-slug="${esc(p.slug)}" aria-selected="${p === chosen}">${esc(p.name)}</button>`).join('')
      : '<p class="muted small">No players match.</p>';
  };
  fill('');
  m.querySelector('[data-search]').addEventListener('input', e => fill(e.target.value.trim()));
  m.addEventListener('keydown', e => { if (e.key === 'Escape') m.remove(); });
  m.addEventListener('click', e => {
    if (e.target === m || e.target.closest('[data-close]')) { m.remove(); return; }
    const b = e.target.closest('[data-slug]');
    if (!b) return;
    chosen = g.players.find(p => p.slug === b.dataset.slug);
    list.querySelectorAll('[data-slug]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    m.querySelector('[data-preview]').innerHTML = cardHTML({ id: `star:${chosen.slug}`, kind: 'star', player_slug: chosen.slug, name: chosen.name, info: {} }, ctx, window.innerWidth < 640 ? 0.6 : 0.8);
    claim.textContent = `Choose ${chosen.name}`;
    claim.disabled = false;
  });
  claim.addEventListener('click', () => {
    if (!chosen || !confirm(`Make your Christmas Star ${chosen.name}? You only get one.`)) return;
    m.remove();
    openPack('gift', null, null, false, false, { ...g, star: chosen.slug });
  });
}

// preset: a Player Pick already opened but not chosen from, shown straight
// at the choosing step. test: a super admin trying a pack out; it opens as
// normal but nothing is paid for or kept (card_test_open). gift: a one-off
// pack a super admin made for this player ({ id, name, count }, and the star
// they chose if it has one).
function openPack(kind, sale = null, preset = null, free = false, test = false, gift = null) {
  closeOpening();
  if (gift) Object.assign(PACKS.gift, { name: gift.name, count: gift.count });
  const C = clips();
  const root = document.createElement('div');
  root.className = 'tc-open tc-scope';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', `Opening a ${packName(kind)}`);
  root.innerHTML = `${FILTER_DEFS}
    <div class="tc-open-top"><p data-hint></p><button class="tc-btn small" data-skip>Skip</button></div>
    <div class="tc-stage-wrap" data-wrap><div class="tc-stage" data-stage>
      <div data-dim aria-hidden="true" style="position: absolute; inset: -400px; background: rgba(0,0,0,0.6); opacity: 0; transition: opacity 0.8s ease; pointer-events: none; z-index: 5"></div>
      <div data-halo class="tc-halo" aria-hidden="true" style="display: none; position: absolute; left: ${CARD_X - 52}px; top: 70px; width: 330px; height: 400px; border-radius: 40px; background: radial-gradient(ellipse at center, rgba(255,210,100,0.55) 0%, rgba(255,210,100,0.12) 55%, rgba(255,210,100,0) 72%); filter: blur(12px); z-index: 6; pointer-events: none"></div>
      <div data-packshadow aria-hidden="true" style="position: absolute; left: ${PACK_X + 6}px; top: ${PACK_Y + 14}px; width: 248px; height: 380px; z-index: 1; border-radius: 10px; box-shadow: 0 26px 34px rgba(0,0,0,0.6); will-change: transform; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s; pointer-events: none"></div>
      <div data-packback style="position: absolute; left: ${PACK_X}px; top: ${PACK_Y}px; width: 260px; height: 390px; z-index: 2; will-change: transform; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s">
        <div style="position: absolute; inset: 0; clip-path: ${C.back}; background: linear-gradient(180deg, #e3e6eb 0%, #9aa0aa 3%, #5d6270 8%, ${PACKS[kind].seal} 16%, #0d0b12 100%)"></div>
      </div>
      <div data-cards></div>
      <div data-packfront style="position: absolute; left: ${PACK_X}px; top: ${PACK_Y}px; width: 260px; height: 390px; z-index: 30; will-change: transform; transition: transform 0.75s cubic-bezier(0.5, 0, 0.75, 0.3), opacity 0.6s ease 0.15s">
        <button class="tc-reset tc-bob" data-tear aria-label="Tear open the pack" disabled style="position: relative; width: 260px; height: 390px">
          <div style="position: absolute; inset: 0; clip-path: ${C.front}; overflow: hidden">
            ${packArt(kind)}
            <svg class="tc-ov" data-torn width="260" height="80" aria-hidden="true" style="opacity: 0; will-change: transform"><polyline points="${C.line}" fill="none" stroke="#f4f5f7" stroke-width="2.6" stroke-dasharray="320" style="stroke-dashoffset: 320"></polyline><polyline points="${C.line}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1" stroke-dasharray="2 3" transform="translate(0 2.5)"></polyline></svg>
          </div>
          <div data-shadow aria-hidden="true" style="position: absolute; left: 0; top: 0; width: 70px; height: 18px; border-radius: 50%; background: radial-gradient(ellipse at center, rgba(0,0,0,0.55), rgba(0,0,0,0) 70%); opacity: 0; pointer-events: none; will-change: transform"></div>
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
      <button class="tc-btn" data-qsall hidden>Quick sell all</button>
      <button class="tc-btn gold" data-again>Open another</button>
    </div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';
  document.body.classList.add('tc-opening');
  document.documentElement.classList.add('tc-opening');

  O = { kind, sale, test, gift, root, cards: [], els: {}, phase: 'sealed', tearT: 0, flipped: false, k: 0, timers: [], ready: false };
  const $ = s => root.querySelector(s);
  O.els = {
    hint: $('[data-hint]'), wrap: $('[data-wrap]'), stage: $('[data-stage]'), dim: $('[data-dim]'), halo: $('[data-halo]'),
    back: $('[data-packback]'), packShadow: $('[data-packshadow]'), front: $('[data-packfront]'), tear: $('[data-tear]'), torn: $('[data-torn]'),
    line: $('[data-torn] polyline'), strip: $('[data-strip]'), segs: [...root.querySelectorAll('[data-seg]')], shadow: $('[data-shadow]'),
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
  // Pictures on the pack and cards never get dragged off by the browser.
  root.addEventListener('dragstart', e => e.preventDefault());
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
  $('[data-again]').addEventListener('click', () => openPack(kind, sale, null, free, test));
  if (test) $('a[href="/collection/"]').hidden = true;
  if (gift) $('[data-again]').hidden = true;
  root.addEventListener('keydown', e => { if (e.key === 'Escape') closeOpening(); });
  fit();
  render();

  const got = preset ? Promise.resolve({ data: preset })
    : test ? sb.rpc('card_test_open', { p_pack: kind })
    : gift?.star ? sb.rpc('card_open_star_gift', { p_id: gift.id, p_player: gift.star })
    : gift ? sb.rpc('card_open_gift', { p_id: gift.id })
    : sb.rpc('card_open_pack', free ? { p_pack: kind, p_free: true } : sale ? { p_pack: kind, p_sale: sale } : { p_pack: kind });
  got.then(({ data, error }) => {
    // It's paid for now, even if the opening has already been closed.
    if (!error) updateBalance();
    if (!O || O.root !== root) return;
    if (error) { toast(error.message || 'Could not open the pack'); closeOpening(); return; }
    O.pick = data?.[0]?.pick_id || null;
    // Commonest first, so the rarest card is the last one turned over (see
    // rarity in cards.js: 1 of 1s, Superfractors and Diamonds last).
    O.cards = (data || []).slice().sort((a, b) => rarity(b) - rarity(a));
    buildCards();
    // Wait (up to 2.5s) until every picture in the pack and on its cards is
    // loaded and decoded, so none of that work lands in the middle of the tear.
    const imgs = [...root.querySelectorAll('img')].map(i => { i.loading = 'eager'; return i.decode().catch(() => {}); });
    Promise.race([Promise.all(imgs), new Promise(r => setTimeout(r, 2500))]).then(() => {
      if (!O || O.root !== root) return;
      O.ready = true;
      O.els.tear.disabled = false;
      if (preset) { showResults(); return; }
      render();
    });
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

// A pack bigger than this only keeps the cards near the top of its pile on
// the page: 100 of them, each its own 3D layer, is more than a phone can hold.
const BIG_PACK = 20;
const inPile = i => O.cards.length <= BIG_PACK || (i >= O.k - 6 && i <= O.k + 8);

const pileCard = c => `
    <div data-card class="tc-still" style="position: absolute; left: 0; top: 0; width: 222px; height: 311px; transform-origin: 0 0; --x: ${CARD_X}px; --y: ${CARD_Y}px; transform: translate(var(--x), var(--y)); will-change: transform">
      <div data-scale style="width: 222px; height: 311px; transform-origin: 0 0; transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1); perspective: 1000px; filter: drop-shadow(0 10px 14px rgba(0,0,0,0.45))">
        <div data-turn style="width: 222px; height: 311px; transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) 0.15s; transform-style: preserve-3d">
          <div class="flip" data-flip>
            <div class="side">${cardBack()}</div>
            <div class="side front"><div class="tc-design" style="--s: 0.74">${portraitFace(c, ctx)}</div></div>
          </div>
        </div>
      </div>
    </div>`;

// Puts the cards that should be in the pile on the page, and takes away the
// ones it has gone well past. cardEls has a gap for each card not there.
function buildCards() {
  O.cardEls = O.cardEls || [];
  O.cards.forEach((c, i) => {
    const has = O.cardEls[i];
    if (!inPile(i)) { if (has) { has.el.remove(); delete O.cardEls[i]; } return; }
    if (has) return;
    O.els.cardsBox.insertAdjacentHTML('beforeend', pileCard(c));
    const el = O.els.cardsBox.lastElementChild;
    const ce = O.cardEls[i] = { el, scale: el.querySelector('[data-scale]'), turn: el.querySelector('[data-turn]'), flip: el.querySelector('[data-flip]') };
    // One joining a pile that's already face up goes in that way, rather than
    // turning over underneath it.
    if (O.flipped) { ce.flip.style.transition = 'none'; requestAnimationFrame(() => requestAnimationFrame(() => { ce.flip.style.transition = ''; })); }
  });
}

function later(fn, ms) { O.timers.push(setTimeout(fn, ms)); }

// The strip is a chain of thin pieces, each inside the one to its right, so
// bending every joint the tear has passed makes the strip curl as it peels.
function segChain(C, kind) {
  let html = '';
  C.segs.forEach((g, i) => {
    html = `<div data-seg class="tc-still" style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; will-change: transform; transform-origin: ${g.x1.toFixed(1)}px ${yAt(g.x1).toFixed(1)}px">
      <div data-skin style="position: absolute; left: 0; top: 0; width: 260px; height: 70px; clip-path: ${g.clip}; overflow: hidden">${packArt(kind, { sheen: false, photo: false })}
        <div data-dark style="position: absolute; inset: 0; background: #000; opacity: 0; will-change: opacity"></div>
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
    // A black layer fading in, not a brightness filter: the phone can fade a
    // layer without painting the strip again every frame.
    seg.querySelector('[data-dark]').style.opacity = cum ? Math.max(0, Math.min(0.4, cum / 260) - 0.06).toFixed(3) : 0;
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
  const me = O, t0 = performance.now(), dur = 850 * (1 - from) + 150;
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

  // the pack
  els.tear.classList.toggle('tc-bob', phase === 'sealed');
  // The wrapper's moving foil stops once the tear starts, so the phone only
  // has to move the strip.
  els.front.classList.toggle('tc-still', phase !== 'sealed');
  els.front.classList.toggle('tc-rip', phase === 'tearing');
  els.back.classList.toggle('tc-rip', phase === 'tearing');
  els.packShadow.classList.toggle('tc-rip', phase === 'tearing');
  for (const el of [els.front, els.back, els.packShadow]) {
    el.style.transform = gone ? 'translateY(520px) rotate(6deg)' : 'none';
    el.style.opacity = gone ? 0 : 1;
  }
  els.tearhint.style.opacity = phase === 'sealed' ? 1 : 0;
  if (phase === 'sealed' || gone) drawTear();

  // the cards
  if (n > BIG_PACK && stacked) buildCards();
  const shapedTop = stacked && flipped && O.cards[k] && SHAPED.includes(O.cards[k].kind);
  (O.cardEls || []).forEach((ce, i) => {
    const depth = i >= k ? i - k : (last - k) + 1 + i;
    let x = CARD_X, y = CARD_Y, s = 1, tr = 'none';
    if (phase === 'sliding') { y = 20 + i * 2; x = CARD_X + i; tr = `transform 1.05s cubic-bezier(0.3, 0, 0.15, 1) ${i * 35}ms`; }
    // A big pack's pile only shows its top few cards' edges.
    if (stacked) { x = CARD_X + Math.min(depth, 6) * 2; y = 120 + Math.min(depth, 6) * 3; tr = 'transform 0.8s cubic-bezier(0.2, 0.8, 0.2, 1)'; }
    if (stacked && k === last && flipped && i === last) s = 1.08;
    const top = stacked && flipped && i === k;
    // Moved with transform, not left/top, so the phone only shifts layers.
    const tuck = stacked && flipped && i === k - 1;
    // The card going to the back starts its swing from where it sat on top,
    // and only the swing moves it: a slide as well would play it twice.
    if (tuck && !ce.el.classList.contains('tc-tuck')) {
      ce.el.style.setProperty('--fx', ce.el.style.getPropertyValue('--x'));
      ce.el.style.setProperty('--fy', ce.el.style.getPropertyValue('--y'));
    }
    ce.el.style.setProperty('--x', `${x}px`);
    ce.el.style.setProperty('--y', `${y}px`);
    ce.el.style.transition = tuck ? 'none' : tr;
    ce.el.style.zIndex = 25 - Math.min(depth, 19);
    ce.el.classList.toggle('tc-tuck', tuck);
    // Only the card face up on top moves. The rest are hidden under the pack
    // or the pile, and a moving foil there still costs the phone every frame.
    ce.el.classList.toggle('tc-still', !(stacked && flipped && i === k));
    ce.scale.style.transform = `scale(${s})`;
    // A card that isn't a full rectangle (a Bauble) is shown on its own: the
    // rest of the pile fades out once the card before it has tucked away.
    ce.scale.classList.toggle('tc-under-shaped', shapedTop && i !== k);
    ce.turn.style.transform = `rotate(${top && cardFace(O.cards[i], ctx).land ? 90 : 0}deg)`;
    // Cards still to come stay face down while a sideways card is on top, so
    // they can't peek out from under it.
    const topLand = O.cards[k] && cardFace(O.cards[k], ctx).land;
    const hidden = i > k && topLand;
    ce.flip.style.transform = `rotateY(${flipped && !hidden ? 180 : 0}deg)`;
    // Face up, the back is taken away, so a card that isn't a full rectangle
    // (a Bauble) never shows the back through it.
    ce.flip.toggleAttribute('data-up', flipped && !hidden);
  });

  // a chase card waiting at the bottom of the pile
  const chaseLast = n && CHASE.includes(O.cards[last].kind);
  const tease = chaseLast && stacked && flipped && k === last - 1;
  els.halo.style.display = tease ? 'block' : 'none';
  els.dim.style.opacity = chaseLast && stacked && flipped && k >= last - 1 ? 0.55 : 0;

  els.pile.disabled = !stacked;
  els.pile.setAttribute('aria-label', !flipped ? 'Turn the pile over' : k < last ? 'Next card' : 'See the whole pack');
  els.hint.textContent = !O.ready ? 'Getting your pack…'
    : phase === 'sealed' ? 'Tap the pack, or swipe across the top, to tear it open'
      : phase === 'tearing' || phase === 'sliding' || phase === 'dragging' ? ''
        : !flipped ? 'Tap the pile to turn it over'
          : k < last - 1 ? `Tap for the next card (${k + 1} of ${n})`
            : k === last - 1 ? 'One card left…'
              : 'Tap to see the whole pack';
}

// The cards to show at the end, each with how many. Only a big pack puts
// copies together, and numbered cards always stay on their own.
function together(cards) {
  if (O.big == null) O.big = cards.length > BIG_PACK;
  if (!O.big) return cards.map(c => [c, 1]);
  const by = new Map();
  for (const c of cards) { const k = c.serial ? `${c.id}#${c.serial}` : c.id; if (by.has(k)) by.get(k)[1] += 1; else by.set(k, [c, 1]); }
  return [...by.values()];
}

function showResults() {
  if (!O) return;
  if (!O.ready) { closeOpening(); return; }
  O.timers.forEach(clearTimeout);
  O.timers = [];
  O.phase = 'results';
  O.els.wrap.style.display = 'none';
  O.root.querySelector('[data-skip]').style.visibility = 'hidden';
  O.els.hint.textContent = O.test ? `Test ${packName(O.kind)}: nothing was kept` : `Your ${packName(O.kind)}`;
  const s = window.innerWidth < 640 ? 0.46 : 0.6;
  // The pile has done its job. In a big pack, copies of the same card are
  // shown once with how many there are, and the foils hold still.
  O.els.cardsBox.innerHTML = '';
  O.cardEls = [];
  O.els.results.classList.toggle('tc-still', O.cards.length > BIG_PACK);
  O.els.results.innerHTML = (extrasOf(O.gift).length ? `<p class="tc-came">Plus ${extrasOf(O.gift).join(' and ')}</p>` : '') + together(O.cards).map(([c, count], i) => `
    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px; animation-delay: ${Math.min(i, 20) * 90}ms">
      <div style="position: relative">${cardHTML(c, ctx, s)}${count > 1 ? `<span class="tc-count">×${count}</span>` : ''}</div>
      <div style="font-size: 13px; color: #a7a39a; text-align: center">${esc(KIND_LABEL[c.kind] || c.kind)}${c.serial && c.print_run > 1 ? ` · ${c.serial} of ${c.print_run}` : ''}</div>
    </div>`).join('');
  O.els.results.classList.add('on');
  if (O.pick) { choosePick(s); return; }
  O.els.actions.classList.add('on');
  offerQuickSell();
  O.root.querySelector('[data-again]').focus({ preventScroll: true });
}

// "Quick sell all": sells every card the pack gave straight back, at the
// quick sell prices. Kinds priced at 0 can't be quick sold, so they're left.
function offerQuickSell() {
  const me = O;
  const b = O.root.querySelector('[data-qsall]');
  const worth = c => qsPrice(qsPrices, c);
  const sell = O.cards.filter(c => c.pull_id && worth(c) > 0);
  const total = sell.reduce((t, c) => t + worth(c), 0);
  b.hidden = !sell.length;
  if (!sell.length) return;
  b.disabled = false;
  b.textContent = `Quick sell all · ${tokens(total)} tokens`;
  b.onclick = async () => {
    const special = sell.filter(c => !['base', 'foil', 'holo'].includes(c.kind));
    const named = special.map(c => `${c.name} (${KIND_LABEL[c.kind] || c.kind}${c.serial && c.print_run > 1 ? ` #${c.serial}` : ''})`);
    const left = O.cards.length - sell.length;
    if (!confirm(`Sell ${sell.length === O.cards.length ? 'every card in this pack' : `${sell.length} of these cards`} straight back for ${tokens(total)} tokens?`
      + `${named.length ? `\n\nThat includes ${named.length > 12 ? `${named.slice(0, 12).join(', ')} and ${named.length - 12} more special cards` : named.join(', ')}.` : ''}${left ? `\n\n${left} card${left === 1 ? '' : 's'} can't be quick sold and will be kept.` : ''}\n\nThey're gone for good.`)) return;
    b.disabled = true;
    const { data, error } = await sb.rpc('card_quicksell', { p_pulls: sell.map(c => c.pull_id) });
    if (O !== me) return;
    if (error) { toast(error.message); b.disabled = false; return; }
    toast(`Sold ${data.sold} card${data.sold === 1 ? '' : 's'} for ${tokens(data.tokens)} tokens`, false);
    b.hidden = true;
    setNavTokens(data.balance);
    const gone = new Set(sell.map(c => c.pull_id));
    O.cards = O.cards.filter(c => !gone.has(c.pull_id));
    O.els.hint.textContent = `Sold for ${tokens(data.tokens)} tokens`;
    O.els.results.innerHTML = O.cards.length
      ? together(O.cards).map(([c, count]) => `<div style="display: flex; flex-direction: column; align-items: center; gap: 8px"><div style="position: relative">${cardHTML(c, ctx, window.innerWidth < 640 ? 0.46 : 0.6)}${count > 1 ? `<span class="tc-count">×${count}</span>` : ''}</div><div style="font-size: 13px; color: #a7a39a">Kept</div></div>`).join('')
      : `<p class="muted" style="grid-column: 1 / -1; text-align: center">${data.sold} card${data.sold === 1 ? '' : 's'} sold. You have ${tokens(data.balance)} tokens.</p>`;
  };
}

// A Player Pick: tap a card, then keep it. The other three go back.
function choosePick(s) {
  const me = O;
  O.els.hint.textContent = 'Choose one card to keep';
  O.els.results.classList.add('tc-picking');
  O.els.results.innerHTML = O.cards.map(c => `
    <button class="tc-reset tc-pickcard" data-pickpull="${c.pull_id}" aria-pressed="false">
      ${cardHTML(c, ctx, s)}
      <span>${esc(KIND_LABEL[c.kind] || c.kind)}${c.serial && c.print_run > 1 ? ` · ${c.serial} of ${c.print_run}` : ''}</span>
    </button>`).join('');
  const bar = document.createElement('div');
  bar.className = 'tc-results-actions on';
  bar.innerHTML = '<button class="tc-btn gold" data-keep disabled>Pick a card</button>';
  O.els.actions.before(bar);
  const keep = bar.querySelector('[data-keep]');
  let chosen = null;
  O.els.results.querySelectorAll('[data-pickpull]').forEach(b => b.addEventListener('click', () => {
    chosen = Number(b.dataset.pickpull);
    O.els.results.querySelectorAll('[data-pickpull]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const c = O.cards.find(x => x.pull_id === chosen);
    keep.textContent = `Keep ${c.name}`;
    keep.disabled = false;
  }));
  keep.addEventListener('click', async () => {
    keep.disabled = true;
    const { data, error } = await sb.rpc('card_pick_choose', { p_pick: me.pick, p_pull: chosen });
    if (O !== me) return;
    if (error) { toast(error.message); keep.disabled = false; return; }
    bar.remove();
    O.pick = null;
    O.cards = [data];
    O.els.results.classList.remove('tc-picking');
    O.els.hint.textContent = `You kept ${data.name}`;
    O.els.results.innerHTML = `<div style="display: flex; flex-direction: column; align-items: center; gap: 8px">${cardHTML(data, ctx, s * 1.4)}
      <div style="font-size: 13px; color: #a7a39a">${esc(KIND_LABEL[data.kind] || data.kind)}${data.serial && data.print_run > 1 ? ` · ${data.serial} of ${data.print_run}` : ''}</div></div>`;
    O.els.actions.classList.add('on');
    offerQuickSell();
  });
}

function closeOpening() {
  if (!O) return;
  O.timers.forEach(clearTimeout);
  O.root.remove();
  O = null;
  document.body.style.overflow = '';
  document.body.classList.remove('tc-opening');
  document.documentElement.classList.remove('tc-opening');
  // The balance has changed, so redraw the shop under the opening.
  refreshNav();
  if (tab === 'packs') drawShop();
}

async function load() {
  try {
    await loadInner();
  } catch (e) {
    showLoadError(app, e);
  }
}

load();
