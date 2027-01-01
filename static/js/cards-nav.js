// The menu bar at the top of every trading cards page: a dropdown of every
// section, and your token balance. Each section is its own page.

import { sb, esc } from './db.js';

export const SECTIONS = [
  { key: 'home', label: 'Cards Home', href: '/cards/' },
  { key: 'packs', label: 'Open Packs', href: '/cards/packs/' },
  { key: 'daily', label: 'Daily Games', href: '/daily/' },
  { key: 'collection', label: 'My Collection', href: '/collection/' },
  { key: 'market', label: 'Market', href: '/cards/market/' },
  { key: 'trades', label: 'Trades', href: '/cards/trades/' },
  { key: 'sbc', label: 'SBCs', href: '/cards/sbc/' },
  // Only shown when it's open, or to super admins (card_shop says so).
  { key: 'draft', label: 'Draft', href: '/cards/draft/', seasonal: true },
  { key: 'squads', label: 'Squad Battles', href: '/cards/squad-battles/', seasonal: true },
  // Only shown while the Christmas tree is up (card_shop says so).
  { key: 'tree', label: 'Christmas Tree', href: '/cards/christmas-tree/', seasonal: true },
];
export const ADMIN = [
  { key: 'odds', label: 'Drop Rates', href: '/cards/drop-rates/' },
  { key: 'flash', label: 'Flash Sales', href: '/cards/flash-sales/' },
  { key: 'lab', label: 'Card Lab', href: '/cards/card-lab/' },
  { key: 'throw', label: 'Throwing Lab', href: '/cards/throwing-lab/' },
  { key: 'give', label: 'Give', href: '/cards/give/' },
];

const all = () => [...SECTIONS, ...ADMIN];

export function navHTML(current, { isSuper = false } = {}) {
  const here = all().find(s => s.key === current) || SECTIONS[0];
  const item = s => `<a href="${s.href}" class="${s.key === current ? 'on' : ''}"${s.key === current ? ' aria-current="page"' : ''}${s.seasonal && s.key !== current ? ` data-navseason="${s.key}" hidden` : ''}>${esc(s.label)}<span class="tc-tabcount" data-navcount="${s.key}" hidden></span></a>`;
  return `<div class="cn-bar">
    <div class="cn-menu">
      <button class="cn-toggle" type="button" aria-expanded="false" aria-controls="cn-list" data-navtoggle>
        <span>${esc(here.label)}</span><span class="tc-tabcount" data-navcount="all" hidden></span><span class="cn-caret" aria-hidden="true">▾</span>
      </button>
      <nav class="cn-list" id="cn-list" aria-label="Trading cards" hidden>
        ${SECTIONS.map(item).join('')}
        ${isSuper ? `<p class="cn-group">Admin</p>${ADMIN.map(item).join('')}` : ''}
      </nav>
    </div>
    <span class="cn-bal"><b data-navtokens>…</b> tokens</span>
  </div>`;
}

// The balance and counts are fetched once per page load; pages that redraw
// often (the collection) just put them back.
let info = null;
let tokensNow = null;
let counts = null;
let xmasBonus = null;
let message = null;
function load() {
  if (!info) {
    info = Promise.all([sb.rpc('card_shop'), sb.rpc('card_trades'), sb.rpc('card_daily'), sb.rpc('card_message')]).then(([shop, trades, daily, msg]) => {
      message = msg.data || null;
      if (tokensNow == null && shop.data) tokensNow = Number(shop.data.tokens || 0);
      xmasBonus = shop.data?.xmas_bonus || null;
      const d = daily.data;
      return {
        tree: shop.data?.tree ? 0 : null,
        draft: shop.data?.draft ? Number(shop.data.draft === 'live' && shop.data.drafts || 0) : null,
        squads: shop.data?.squads ? 0 : null,
        christmas: shop.data?.christmas ? 0 : null,
        trades: (trades.data?.trades || []).filter(t => t.open && !t.mine && t.valid).length,
        daily: d ? (d.login.claimed ? 0 : 1) + (d.wheel.spun ? 0 : 1) + (d.hl && d.hl.done ? 0 : 1) : 0,
      };
    });
  }
  return info;
}

// One set of listeners closes whichever menu is on the page.
let listening = false;
function closeAll() {
  document.querySelectorAll('.cn-list').forEach(l => { l.hidden = true; });
  document.querySelectorAll('[data-navtoggle]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}

// Opens and closes the menu, and fills in the balance and the counts of
// things waiting: trade offers, and daily games still to play today.
export function wireNav(root) {
  const btn = root.querySelector('[data-navtoggle]');
  const list = root.querySelector('.cn-list');
  if (!btn || !list) return;
  btn.addEventListener('click', e => {
    e.stopPropagation();
    const open = list.hidden;
    closeAll();
    list.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  });
  if (!listening) {
    listening = true;
    document.addEventListener('click', e => { if (!e.target.closest('.cn-list')) closeAll(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });
  }
  load().then(c => {
    counts = c;
    if (message) { showMessage(message); message = null; }
    else if (xmasBonus) christmasBonus(xmasBonus);
    else if (c.christmas != null) christmasHello();
    // A seasonal page shows in the menu while it's running.
    root.querySelectorAll('[data-navseason]').forEach(a => { a.hidden = c[a.dataset.navseason] == null; });
    paint();
  });
}

// Puts the balance and the counts on whatever bar is on the page.
function paint() {
  if (tokensNow != null) document.querySelectorAll('[data-navtokens]').forEach(b => { b.textContent = tokensNow.toLocaleString('en-GB'); });
  if (!counts) return;
  const put = (key, n) => document.querySelectorAll(`[data-navcount="${key}"]`).forEach(el => { el.textContent = n || ''; el.hidden = !n; });
  let total = 0;
  for (const [key, n] of Object.entries(counts)) { put(key, n); total += n || 0; }
  put('all', total);
}

// Once Christmas is live, everyone gets a short hello the first time they
// open a cards page.
function christmasHello() {
  const key = 'uos-christmas-2026';
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; }
  if (document.querySelector('.tt-modal')) return;
  const m = document.createElement('div');
  m.className = 'tt-modal tc-scope';
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-label', 'Christmas is here');
  m.innerHTML = `<div class="tt-modal-in"><div class="tt-help">
    <p class="tt-modal-title">Christmas is here</p>
    <p>500 tokens have been added to your account.</p>
    <p>There's a Christmas pack in the shop, full of Christmas cards, Baubles and Snow Globes.</p>
    <p>Hang every Bauble on the Christmas tree to light the star and pick a Christmas Star card of anyone you like. Put Snow Globes on the shelf and the present left under the tree each night gets better.</p>
    <p>It all comes down at 5pm on 28 December. Merry Christmas!</p>
    <div class="tt-actions"><button class="tc-btn" data-close>Later</button><a class="tc-btn gold" href="/cards/christmas-tree/">See the tree</a></div>
  </div></div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') m.remove(); });
  m.querySelector('a').focus({ preventScroll: true });
}

// A message from a super admin: just their words and a button, shown once
// (marked read as it shows, so it doesn't come back on another device).
function showMessage(msg) {
  if (document.querySelector('.tt-modal')) return;
  const m = document.createElement('div');
  m.className = 'tt-modal tc-scope';
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-label', 'A message');
  m.innerHTML = `<div class="tt-modal-in"><div class="tt-help">
    <p class="tt-modal-title">${esc(msg.body)}</p>
    <div class="tt-actions"><button class="tc-btn gold" data-close>OK</button></div>
  </div></div>`;
  document.body.appendChild(m);
  sb.rpc('card_message_seen', { p_id: msg.id }).then(() => {}, () => {});
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') m.remove(); });
  m.querySelector('button').focus({ preventScroll: true });
}

// The Christmas Day loyalty bonus, shown once (the server remembers it's been
// read, so it shows on whichever device someone opens first).
function christmasBonus(b) {
  if (document.querySelector('.tt-modal')) return;
  const packs = Object.entries(b.packs || {}).filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} free ${k === 'xmasjumbo' ? 'Christmas Day Jumbo' : 'Christmas Day'} pack${n > 1 ? 's' : ''}`);
  const gift = [`${Number(b.tokens).toLocaleString('en-GB')} tokens`, ...packs];
  const list = gift.length > 1 ? `${gift.slice(0, -1).join(', ')} and ${gift[gift.length - 1]}` : gift[0];
  const m = document.createElement('div');
  m.className = 'tt-modal tc-scope';
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-label', 'Your Christmas bonus');
  m.innerHTML = `<div class="tt-modal-in"><div class="tt-help">
    <p class="tt-modal-title">Merry Christmas</p>
    <p>Thank you for a brilliant year, I've had loads of fun making this site and I appreciate the reception it's had.</p>
    <p>As a thank you, you're in the <b>${esc(b.name)}</b> tier and get ${list}.</p>
    <p>Season 3 is out too: Refractors, Precious Metal Gems and Big Drinkers are in every pack, and the Christmas Day packs are in the shop until midnight.</p>
    ${packs.length ? '<p>Your free packs are waiting in the shop, and they don\'t run out at midnight.</p>' : ''}
    <p class="tt-sign">Mikey</p>
    <div class="tt-actions"><button class="tc-btn" data-close>Later</button><a class="tc-btn gold" href="/cards/packs/">To the shop</a></div>
  </div></div>`;
  document.body.appendChild(m);
  sb.rpc('card_xmas_bonus_seen').then(() => {}, () => {});
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
  m.addEventListener('keydown', e => { if (e.key === 'Escape') m.remove(); });
  m.querySelector('a').focus({ preventScroll: true });
}

// Forgets the balance and counts, so the next menu drawn fetches them again
// (after opening a pack, say).
export function refreshNav() {
  info = null;
  tokensNow = null;
}

// Updates the balance shown in the bar after something changes it, and how
// many free drafts are left when that's known too.
export function setNavTokens(n, drafts) {
  tokensNow = Number(n || 0);
  if (drafts != null && counts?.draft != null) counts.draft = drafts;
  paint();
}

// Looks the balance up again, for anything that spends or wins tokens without
// being told what's left.
export async function updateBalance() {
  const { data } = await sb.rpc('card_shop');
  if (data) setNavTokens(data.tokens, data.draft === 'live' ? Number(data.drafts || 0) : null);
}

// Going back to a page the browser kept shows it as it was, so look again.
addEventListener('pageshow', e => { if (e.persisted && document.querySelector('[data-navtokens]')) updateBalance(); });
