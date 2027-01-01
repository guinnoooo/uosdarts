// Trading cards between accounts. Offer some of your cards (and tokens if you
// like) for some of theirs. Nothing is held while an offer is open: the
// database checks it all again when they accept, and voids an offer that can
// no longer go through.

import { updateBalance } from '../cards-nav.js';
import { sb, esc, toast } from '../db.js';
import { KINDS, KIND_LABEL, prestigeName, cardHTML, cardFace } from '../cards.js';

const tokens = n => Number(n).toLocaleString('en-GB');
const ago = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// What the trades tab is showing, kept while you move about.
// side: which collection the builder is showing. dir: whether the tokens are
// added to your side ('give') or asked of them ('ask').
const T = { view: 'list', with: null, withName: '', mine: [], theirs: [], pick: { mine: {}, theirs: {} }, kind: { mine: '', theirs: '' }, tokens: 0, side: 'theirs', dir: 'give' };

// A card shrunk to a set width, portrait or landscape.
function small(c, ctx, w) {
  const land = cardFace(c, ctx).land;
  return cardHTML(c, ctx, land ? w / 420 : w / 300);
}

const what = c => `${esc(KIND_LABEL[c.kind] || c.kind)}${c.prestige ? ` · ${prestigeName(c.prestige)}` : ''}${c.serial && c.print_run > 1 ? ` · #${c.serial}` : ''}`;

export async function drawTrades(panel, ctx) {
  if (T.view === 'new') { drawNew(panel, ctx); return; }
  panel.innerHTML = '<p class="muted">Loading your trades…</p>';
  const { data, error } = await sb.rpc('card_trades');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const all = data.trades || [];
  const incoming = all.filter(t => t.open && !t.mine), outgoing = all.filter(t => t.open && t.mine), past = all.filter(t => !t.open);
  const w = window.innerWidth < 640 ? 64 : 84;

  const side = (cards, owner) => cards.length
    ? `<div class="tc-tside">${cards.map(c => `<div class="tc-tcard">${small(c, { ...ctx, owner }, w)}<span>${esc(c.name)}<br>${what(c)}</span></div>`).join('')}</div>`
    : '<p class="muted small">No cards</p>';
  const row = t => {
    const them = t.mine ? t.to_name : t.from_name;
    const give = t.cards.filter(c => c.side === 'give'), want = t.cards.filter(c => c.side === 'want');
    // Seen from your side: what you get and what you give.
    const get = t.mine ? want : give, lose = t.mine ? give : want;
    const getTokens = t.mine ? t.ask_tokens : t.tokens, loseTokens = t.mine ? t.tokens : t.ask_tokens;
    const status = { accepted: 'Done', declined: 'Declined', cancelled: 'Cancelled', void: 'Couldn\'t go through' }[t.status] || '';
    return `<article class="tc-trade${t.open ? '' : ' closed'}">
      <header><b>${t.mine ? `To ${esc(them)}` : `From ${esc(them)}`}</b><span class="muted small">${t.open ? ago(t.created_at) : `${status} · ${ago(t.closed_at || t.created_at)}`}</span></header>
      <div class="tc-tsides">
        <div><h4>You get${getTokens ? ` <em>+${tokens(getTokens)} tokens</em>` : ''}</h4>${side(get, them)}</div>
        <div><h4>You give${loseTokens ? ` <em>${tokens(loseTokens)} tokens</em>` : ''}</h4>${side(lose, ctx.owner)}</div>
      </div>
      ${t.open && !t.valid ? '<p class="small tc-twarn">Some of these cards or tokens have moved since the offer was made, so it can\'t go through.</p>' : ''}
      ${t.open && t.valid && !t.mine && !t.affordable ? `<p class="small tc-twarn">You need ${tokens(t.ask_tokens)} tokens to accept this.</p>` : ''}
      ${t.open ? `<footer>${t.mine
        ? `<button class="tc-btn small" data-cancel="${t.id}">Cancel offer</button>`
        : `<button class="tc-btn small" data-decline="${t.id}">Decline</button>${t.valid ? `<button class="tc-btn gold small" data-accept="${t.id}"${t.affordable ? '' : ' disabled'}>Accept</button>` : ''}`}</footer>` : ''}
    </article>`;
  };

  panel.innerHTML = `<div class="tc-trades">
      <div class="tc-trades-head"><p class="muted small">Swap cards with anyone, and add or ask for tokens if you like. Free copies and cards on the market can't be traded.</p>
        <button class="tc-btn gold" data-new>New trade</button></div>
      <h3>Offers to you</h3>${incoming.length ? incoming.map(row).join('') : '<p class="muted">No offers right now.</p>'}
      <h3>Your offers</h3>${outgoing.length ? outgoing.map(row).join('') : '<p class="muted">You haven\'t offered any trades.</p>'}
      ${past.length ? `<h3>Past trades</h3>${past.map(row).join('')}` : ''}
    </div>`;

  panel.querySelector('[data-new]').addEventListener('click', () => { T.view = 'new'; T.with = null; T.pick = { mine: {}, theirs: {} }; T.tokens = 0; T.dir = 'give'; T.side = 'theirs'; drawTrades(panel, ctx); });
  const act = async (b, fn, args, done) => {
    b.disabled = true;
    const { data: r, error: e } = await sb.rpc(fn, args);
    if (e) { toast(e.message); b.disabled = false; return; }
    if (r && r.ok === false) toast(r.message);
    else toast(done, false);
    updateBalance();
    drawTrades(panel, ctx);
  };
  panel.querySelectorAll('[data-accept]').forEach(b => b.addEventListener('click', () => {
    if (confirm('Accept this trade? The cards and tokens swap straight away.')) act(b, 'card_trade_respond', { p_trade: Number(b.dataset.accept), p_accept: true }, 'Trade done. The cards are in your collection');
  }));
  panel.querySelectorAll('[data-decline]').forEach(b => b.addEventListener('click', () => act(b, 'card_trade_respond', { p_trade: Number(b.dataset.decline), p_accept: false }, 'Offer declined')));
  panel.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => act(b, 'card_trade_cancel', { p_trade: Number(b.dataset.cancel) }, 'Offer cancelled')));
}

// Open offers made to you that can still go through, for the tab's badge.
export async function incomingCount() {
  const { data } = await sb.rpc('card_trades');
  return (data?.trades || []).filter(t => t.open && !t.mine && t.valid).length;
}

// ------------------------------------------------------------ making an offer

// Copies of the same card at the same level are shown once with a count.
// Tapping one adds another copy to the trade, and past the last copy goes
// back to none.
function group(list) {
  const out = new Map();
  for (const c of list) {
    const k = `${c.id}|${c.prestige || 0}|${c.serial || ''}`;
    if (!out.has(k)) out.set(k, { ...c, key: k, pulls: [] });
    out.get(k).pulls.push(c.pull);
  }
  return [...out.values()];
}

async function drawNew(panel, ctx) {
  if (!T.with) {
    panel.innerHTML = '<p class="muted">Loading…</p>';
    const { data: people, error } = await sb.rpc('card_trade_people');
    if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
    panel.innerHTML = `<div class="tc-trades">
      <button class="tc-btn small" data-back>Back to trades</button>
      <h3>Who do you want to trade with?</h3>
      <label class="tc-tfield">Find someone <input type="search" data-find placeholder="Username" autocomplete="off"></label>
      <div class="tc-people" data-people></div>
    </div>`;
    const list = panel.querySelector('[data-people]');
    const show = q => {
      const hits = people.filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()));
      list.innerHTML = hits.length ? hits.map(p => `<button class="tc-reset tc-person" data-who="${esc(p.id)}" data-name="${esc(p.name)}"><b>${esc(p.name)}</b><span>${p.cards ? `${tokens(p.cards)} card${p.cards === 1 ? '' : 's'}` : 'No cards yet'}</span></button>`).join('')
        : '<p class="muted">Nobody by that name.</p>';
      list.querySelectorAll('[data-who]').forEach(b => b.addEventListener('click', () => { T.with = b.dataset.who; T.withName = b.dataset.name; T.pick = { mine: {}, theirs: {} }; drawNew(panel, ctx); }));
    };
    show('');
    panel.querySelector('[data-find]').addEventListener('input', e => show(e.target.value.trim()));
    panel.querySelector('[data-back]').addEventListener('click', () => { T.view = 'list'; drawTrades(panel, ctx); });
    return;
  }

  panel.innerHTML = '<p class="muted">Loading both collections…</p>';
  const [mine, theirs, shop] = await Promise.all([sb.rpc('card_trade_cards'), sb.rpc('card_trade_cards', { p_user: T.with }), sb.rpc('card_shop')]);
  const err = mine.error || theirs.error;
  if (err) { panel.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  T.mine = group(mine.data || []);
  T.theirs = group(theirs.data || []);
  const balance = Number(shop.data?.tokens || 0);
  const phone = window.innerWidth < 640;
  const w = phone ? 92 : 110;

  const grid = (who, list, owner) => {
    const kinds = KINDS.slice().reverse().filter(k => list.some(c => c.kind === k));
    const k = kinds.includes(T.kind[who]) ? T.kind[who] : '';
    const shown = list.filter(c => !k || c.kind === k);
    return `<div class="tc-filters">
        <button class="tc-filter${k ? '' : ' on'}" data-kind="${who}|">All<span>${list.length}</span></button>
        ${kinds.map(x => `<button class="tc-filter${k === x ? ' on' : ''}" data-kind="${who}|${x}">${esc(KIND_LABEL[x])}</button>`).join('')}
      </div>
      ${shown.length ? `<div class="tc-tgrid tc-still">${shown.map(c => {
        const n = T.pick[who][c.key] || 0;
        return `<div class="tc-slot">
          <button class="tc-reset tc-tpick${n ? ' on' : ''}" data-pick="${who}|${esc(c.key)}" aria-pressed="${!!n}" aria-label="${esc(c.name)}, ${what(c)}${c.pulls.length > 1 ? `, ${n} of ${c.pulls.length} picked` : ''}">
            ${small(c, { ...ctx, owner }, w)}${c.pulls.length > 1 ? `<span class="tc-count">${n ? `${n}/` : '×'}${c.pulls.length}</span>` : n ? '<span class="tc-count">✓</span>' : ''}
          </button>
          <div class="tc-meta"><b>${esc(c.name)}</b><span>${what(c)}</span></div>
        </div>`;
      }).join('')}</div>` : `<p class="muted">${who === 'mine' ? 'You have no cards you can trade.' : 'They have no cards they can trade.'}</p>`}`;
  };

  // Picks are kept per side, so a card you both own isn't picked on both.
  const picked = who => T[who].reduce((t, c) => t + (T.pick[who][c.key] || 0), 0);
  const render = () => {
    const g = picked('mine'), wnt = picked('theirs');
    const give = T.dir === 'give' ? T.tokens : 0, ask = T.dir === 'ask' ? T.tokens : 0;
    const tab = (who, label, n) => `<button role="tab" class="${T.side === who ? 'on' : ''}" aria-selected="${T.side === who}" data-side="${who}">${label}${n ? `<span class="tc-tabcount">${n}</span>` : ''}</button>`;
    panel.innerHTML = `<div class="tc-trades">
      <div class="tc-tbuild-head"><h3>Trade with ${esc(T.withName)}</h3><button class="tc-btn small" data-back>Pick someone else</button></div>
      <div class="tc-tabs tc-ttabs" role="tablist">${tab('theirs', 'Their cards', wnt)}${tab('mine', 'Your cards', g)}</div>
      <p class="muted small">${T.side === 'theirs' ? 'Tap the cards you want from them.' : 'Tap the cards you\'ll give them.'}</p>
      ${T.side === 'theirs' ? grid('theirs', T.theirs, T.withName) : grid('mine', T.mine, ctx.owner)}
      <div class="tc-tsend">
        <div class="tc-tok">
          <div class="tc-own" role="group" aria-label="Tokens">
            <button class="tc-reset${T.dir === 'give' ? ' on' : ''}" data-dir="give" aria-pressed="${T.dir === 'give'}">Add tokens</button>
            <button class="tc-reset${T.dir === 'ask' ? ' on' : ''}" data-dir="ask" aria-pressed="${T.dir === 'ask'}">Ask for tokens</button>
          </div>
          <input type="number" min="0" step="1" inputmode="numeric" data-tokens value="${T.tokens || ''}" placeholder="0" aria-label="${T.dir === 'give' ? 'Tokens you add' : 'Tokens you ask for'}">
        </div>
        <p class="small">You give <b>${g}</b> card${g === 1 ? '' : 's'}${give ? ` and <b>${tokens(give)}</b> tokens` : ''}. You get <b>${wnt}</b> card${wnt === 1 ? '' : 's'}${ask ? ` and <b>${tokens(ask)}</b> tokens` : ''}.</p>
        <button class="tc-btn gold" data-send${g + wnt ? '' : ' disabled'}>Send offer</button>
      </div>
    </div>`;
    const keep = fn => () => { const y = window.scrollY; fn(); render(); window.scrollTo(0, y); };
    panel.querySelector('[data-back]').addEventListener('click', () => { T.with = null; drawNew(panel, ctx); });
    panel.querySelectorAll('[data-side]').forEach(b => b.addEventListener('click', () => { T.side = b.dataset.side; render(); }));
    panel.querySelectorAll('[data-dir]').forEach(b => b.addEventListener('click', keep(() => { T.dir = b.dataset.dir; })));
    panel.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => {
      const [who, k] = b.dataset.kind.split('|');
      T.kind[who] = k;
      render();
    }));
    panel.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', keep(() => {
      const i = b.dataset.pick.indexOf('|');
      const who = b.dataset.pick.slice(0, i), key = b.dataset.pick.slice(i + 1);
      const c = T[who].find(x => x.key === key);
      const n = T.pick[who][key] || 0;
      T.pick[who][key] = n >= c.pulls.length ? 0 : n + 1;
    })));
    panel.querySelector('[data-tokens]').addEventListener('change', keep(() => {
      const v = Math.floor(Number(panel.querySelector('[data-tokens]').value));
      T.tokens = Number.isFinite(v) && v > 0 ? Math.min(v, 10000000) : 0;
    }));
    panel.querySelector('[data-send]').addEventListener('click', async e => {
      const take = who => T[who].flatMap(c => c.pulls.slice(0, T.pick[who][c.key] || 0));
      if (give > balance) { toast(`You only have ${tokens(balance)} tokens`); return; }
      const b = e.currentTarget;
      b.disabled = true;
      const { error: er } = await sb.rpc('card_trade_offer', { p_to: T.with, p_give: take('mine'), p_want: take('theirs'), p_tokens: give, p_ask: ask });
      if (er) { toast(er.message); b.disabled = false; return; }
      toast(`Offer sent to ${T.withName}`, false);
      updateBalance();
      T.view = 'list';
      T.with = null;
      drawTrades(panel, ctx);
    });
  };
  render();
}
