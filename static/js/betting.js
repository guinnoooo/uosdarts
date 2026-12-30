// Token betting: the signed-in account and the bet slip, shared by the match,
// tournament, odds and futures pages.
//
// Bets go through the place-bet edge function, which prices them again on the
// server with the same model. The page sends the price it showed; if the
// server's price is different nothing is placed and the slip shows the new
// price to accept.

import { sb, esc, toast } from './db.js';

let ACCOUNT;   // undefined: not loaded yet; null: no account

// The signed-in user's account (tokens, name), or null if they haven't got one.
export async function loadAccount(force = false) {
  if (ACCOUNT !== undefined && !force) return ACCOUNT;
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { ACCOUNT = null; return null; }
  const { data, error } = await sb.rpc('my_account');
  ACCOUNT = error ? null : data ?? null;
  return ACCOUNT;
}
export const account = () => ACCOUNT;

export const fmtTokens = n => Number(n ?? 0).toLocaleString('en-GB');
const ladderValue = f => (f === 'Evens' ? 1 : f.split('/').reduce((a, b) => a / b));
export const returnsFor = (stake, price) => Math.floor((Number(stake) || 0) * (ladderValue(price) + 1));
// Decimal odds of a price on the ladder (6/4 -> 2.5), and of several multiplied (an acca).
const decimalOf = f => Math.round((ladderValue(f) + 1) * 10000) / 10000;
const accaDecimal = sels => Math.round(sels.reduce((t, x) => t * decimalOf(x.price), 1) * 10000) / 10000;
// An acca's odds as a fraction, rounded down (never up) to one that reads
// cleanly: X/1, X/2, X/3 or X/5 under 5/1, X/1 or X/2 up to 10/1, whole
// numbers above that, 1/X under 1/5. The database rounds the same way
// (nice_fraction in migration 085), so the slip shows what the bet pays.
export function niceFraction(dec) {
  const f = dec - 1;
  let num = 0, den = 1, best = -1;
  for (const b of [1, 2, 3, 5]) {
    if ((f >= 10 && b > 1) || (f >= 5 && b > 2)) continue;
    const a = Math.floor(f * b + 1e-7);
    if (a / b > best + 1e-9) { best = a / b; num = a; den = b; }
  }
  if (num === 0 && f > 0) { num = 1; den = Math.ceil(1 / f - 1e-7); }
  return { num, den, text: num === den ? 'Evens' : `${num}/${den}`, decimal: Math.round((1 + num / den) * 10000) / 10000 };
}
const accaOdds = sels => (sels.length > 1 ? niceFraction(accaDecimal(sels)) : { text: sels[0]?.price ?? '', decimal: accaDecimal(sels) });
// The betslip's odds: a match's picks at their own price, or the bet
// builder's when there's more than one, all multiplied. { wait } while a
// builder is being priced, { error } when one can't be.
function listOdds() {
  const parts = slipGroups().map(g => (g.length > 1 ? builderFor(g) : { price: g[0].price }));
  const bad = parts.find(p => p.error);
  if (bad) return { error: bad.error, text: '', decimal: 0 };
  if (parts.some(p => !p.price)) return { wait: true, text: '…', decimal: 0 };
  const link = slipLink();
  if (link == null) return { wait: true, text: '…', decimal: 0 };
  return link > 1 ? { ...niceFraction(Math.round(accaDecimal(parts) / link * 10000) / 10000), linked: true } : accaOdds(parts);
}
const slipReturns = s => (s.kind === 'sels' ? Math.floor((Number(s.stake) || 0) * accaOdds(s.sels).decimal) : returnsFor(s.stake, s.price));

const loginLink = () => `/account/?next=${encodeURIComponent(location.pathname + location.search)}`;

// What goes under the pick on an open slip: stake, returns and the buttons,
// or why this person can't bet. slip: { kind, match_id | tournament_id |
// future_id | boost_id, side | player_id, selection, title, price, stake, note }.
function slipBody(slip) {
  const a = ACCOUNT;
  if (a === undefined) return '<p class="muted small">Loading…</p>';
  if (!a) return `<p class="small"><a href="${loginLink()}">Log in</a> to bet.</p>`;
  if (a.banned) return '<p class="small">Blocked from betting.</p>';
  if (a.can_bet === false) return '<p class="small">Admins can\'t bet.</p>';
  return `<div class="slip-row">
      <label>Stake <input type="number" inputmode="numeric" min="10" step="10" data-slip-stake value="${esc(slip.stake ?? '')}" placeholder="Tokens"></label>
      <span class="slip-returns">Returns <b data-slip-ret>${fmtTokens(slipReturns(slip))}</b></span>
    </div>
    ${slip.note ? `<p class="small slip-note">${esc(slip.note)}</p>` : ''}
    <div class="row">
      <button class="primary" data-slip="place">${slip.note ? 'Place at the new price' : 'Place bet'}</button>
      ${slip.accaable ? `<button data-slip="acca">${accaHas(slip.sels[0]) ? 'In your betslip' : 'Add to betslip'}</button>` : ''}
      <span class="muted small">You have ${fmtTokens(a.tokens)} tokens</span>
    </div>`;
}

// The betslip lives at the bottom of the page: one bar with how many
// selections and the odds, which opens up to take the stake. Match picks are
// a list (one selection is a single, more are every-pick-must-win); a future,
// superboost or tournament winner pick is its own single alongside it.
let SLIP_UI = { slip: null };
let SLIP_OPEN = false;
function slipPanelHtml(slip, withList) {
  if (!slip || !SLIP_OPEN) return '';
  const sub = slip.title ?? slip.sels?.[0]?.title ?? '';
  return `<div class="acca-panel slip-panel">
      <div class="acca-head"><h3>${withList ? 'Single bet' : 'Betslip'}</h3>${withList ? '' : '<button class="link" data-betslip="close">Hide</button>'}</div>
      <ul class="acca-list"><li>
        <div><b>${esc(slip.selection)}</b>${sub ? `<span class="muted small">${esc(sub)}</span>` : ''}</div>
        <span class="acca-price">${esc(slip.price)}</span>
        <button class="link" data-slip="cancel" aria-label="Remove">✕</button></li></ul>
      ${slipBody(slip)}
    </div>`;
}

// Once a bet is placed it's confirmed in the same spot, and stays until closed.
// { picks: [{ label, sub, price }], price, stake, returns }
let CONFIRMED = null;
function confirmedHtml() {
  const c = CONFIRMED;
  if (!c) return '';
  return `<div class="acca-panel bet-confirmed">
      <div class="acca-head"><h3>✓ Bet confirmed</h3><button class="link" data-confirmed="close">Close</button></div>
      <ul class="acca-list">${c.picks.map(x => `<li>
        <div><b>${esc(x.label)}</b>${x.sub ? `<span class="muted small">${esc(x.sub)}</span>` : ''}</div>
        <span class="acca-price">${esc(x.price)}</span></li>`).join('')}</ul>
      <p class="bet-confirmed-sum">${c.picks.length > 1 ? `Odds <b>${esc(c.price)}</b> · ` : ''}Stake <b>${fmtTokens(c.stake)}</b> · Returns <b>${fmtTokens(c.returns)}</b></p>
    </div>`;
}

// Everything docked at the bottom: a confirmed bet, then the betslip.
export function betBarHtml(slip = null) {
  if (SLIP_UI.slip !== slip) { SLIP_UI = { slip }; if (slip && !ACCA.length) SLIP_OPEN = false; }
  const n = ACCA.length + (slip ? 1 : 0);
  if (!n) SLIP_OPEN = false;   // emptied (placed, cleared, removed): the next pick starts folded
  let inner = confirmedHtml();
  if (n && !SLIP_OPEN) {
    // Odds only when they mean one bet: the list's combined odds, or the single's price.
    const odds = slip && ACCA.length ? '' : slip ? slip.price : listOdds().text;
    inner += `<button class="acca-open" data-betslip="open">
      <span>Betslip · ${n} selection${n === 1 ? '' : 's'}</span>${odds ? `<b>${esc(odds)}</b>` : ''}</button>`;
  } else if (n) {
    inner += accaInnerHtml(!!slip) + slipPanelHtml(slip, ACCA.length > 0);
  }
  return inner ? `<div class="acca-bar">${inner}</div>` : '';
}

// The signed-in user's bets on one match (or one tournament's outright).
export async function myBetsOn({ matchId = null, tournamentId = null }) {
  if (!ACCOUNT) return [];
  const { data, error } = await sb.rpc('my_bets_on', { p_match: matchId, p_tournament: tournamentId });
  return error ? [] : data ?? [];
}

const STATUS = { open: 'Open', won: 'Won', lost: 'Lost', void: 'Bet void', cancelled: 'Cancelled', cashed_out: 'Cashed out' };
const hhmm = d => new Date(d).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
export const statusText = b => `${STATUS[b.status] ?? b.status}${b.status === 'won' || b.status === 'cashed_out' ? ` +${fmtTokens(b.payout)}`
  : b.status === 'open' ? ` · to win ${fmtTokens(b.returns)}` : ''}`;
// Futures: free to cancel for 12 hours, then cash out at the current price less a fee.
export const cancelButton = b => (b.can_cancel
  ? `<button class="link" data-cancelbet="${b.id}">Cancel${b.free_cancel_until ? ` (till ${hhmm(b.free_cancel_until)})` : ''}</button>`
  : b.cash_out != null ? `<button class="link cash-out" data-cashout="${b.id}" data-value="${b.cash_out}">Cash out ${fmtTokens(b.cash_out)}</button>` : '');

// Cash out a futures bet at the value shown. If the price has moved, the
// new value is offered instead. Returns true once it's done.
export async function cashOut(btn) {
  let value = Number(btn.dataset.value);
  if (!confirm(`Cash out for ${fmtTokens(value)} tokens?`)) return false;
  btn.disabled = true;
  for (let tries = 0; tries < 2; tries++) {
    const { data, error } = await sb.rpc('cash_out_bet', { p_bet: Number(btn.dataset.cashout), p_value: value });
    if (error) { toast(error.message); btn.disabled = false; return false; }
    if (!data?.changed) {
      if (ACCOUNT && data?.tokens != null) ACCOUNT.tokens = data.tokens;
      toast(`Cashed out for ${fmtTokens(data.value)} tokens`, false);
      return true;
    }
    value = Number(data.value);
    if (!confirm(`Price moved. Cash out for ${fmtTokens(value)}?`)) { btn.disabled = false; return true; }
  }
  btn.disabled = false;
  return false;
}

// One bet as a ticket. Built to look good in a screenshot: what was backed,
// the odds, the stake and the return, the result, and the site's name.
const dayTime = d => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const LEG_MARK = { won: '✓', lost: '✕', void: '–', open: '·' };
export function betCard(b, { context = null } = {}) {
  const st = b.status;
  const badge = STATUS[st] ?? st;
  const [label, value] = st === 'won' ? ['Paid', b.payout]
    : st === 'cashed_out' ? ['Cashed out', b.payout]
    : st === 'void' || st === 'cancelled' ? ['Returned', b.stake]
    : st === 'lost' ? ['Returns', 0]
    : ['To return', b.returns];
  const wom = b.kind === 'boost' && String(b.market ?? '').startsWith('#WhatOddsMikey');
  const boostWas = b.kind === 'boost' && !wom ? String(b.market ?? '').match(/\(was (.+)\)/)?.[1] ?? null : null;
  const builder = b.kind === 'acca' && b.market === 'Bet builder';
  const ctx = builder ? `Bet builder · ${matchTitle(b.legs?.length ? b.legs : [{ title: '' }])}` : b.kind === 'acca' ? 'GuinnessBet acca' : wom ? 'GuinnessBet #WhatOddsMikey' : b.kind === 'boost' ? 'GuinnessBet superboost' : context ?? ([b.market, b.tournament && !String(b.market ?? '').includes(b.tournament) ? b.tournament : null].filter(Boolean).join(' · ')
    || document.title.split(' · ')[0].trim());
  const shareable = b.status === 'won' || b.status === 'cashed_out';
  const shareData = shareable ? esc(JSON.stringify({ selection: b.kind === 'acca' ? b.market : b.selection,
    market: b.kind === 'acca' ? null : wom ? '#WhatOddsMikey' : b.kind === 'boost' ? 'Superboost' : ctx, price: b.price, stake: b.stake, paid: b.payout,
    boost: b.kind === 'boost' && !wom, was: boostWas, cashedOut: b.status === 'cashed_out', legs: b.kind === 'acca' ? (b.legs ?? []).map(l => ({ label: l.label, title: l.title, price: l.builder ? '' : l.price })) : null })) : '';
  const actions = [cancelButton(b), shareable ? `<button class="link" data-sharebet="${shareData}">Share</button>` : ''].filter(Boolean).join(' ');
  return `<article class="betcard betcard-${esc(st)}">
    <header class="betcard-top">
      <span class="betcard-ctx">${esc(ctx || 'Bet')}</span>
      <span class="betcard-badge">${esc(badge)}</span>
    </header>
    ${b.kind === 'acca' && b.legs?.length
      ? `<div class="betcard-sel"><span>${esc(b.market ?? `${b.legs.length}-fold acca`)}</span><span class="betcard-odds">${esc(b.price)}</span></div>
         <ul class="betcard-legs">${b.legs.map((l, i) => `<li class="leg-${esc(l.status)}"><span class="leg-mark" aria-hidden="true">${LEG_MARK[l.status] ?? ''}</span>
           <span><b>${esc(l.label)}</b>${builder ? '' : `<small>${esc(l.title)}</small>`}</span><span class="leg-price">${esc(l.builder ? (builder || b.legs[i - 1]?.grp === l.grp ? '' : `Builder ${l.builder}`) : l.price)}</span></li>`).join('')}</ul>`
      : `<div class="betcard-sel"><span>${esc(b.selection)}</span><span class="betcard-odds">${boostWas ? `<s class="betcard-was">${esc(boostWas)}</s>` : ''}${esc(b.price)}</span></div>`}
    <div class="betcard-nums">
      <div><span>Stake</span><b>${fmtTokens(b.stake)}</b></div>
      <div><span>${label}</span><b>${fmtTokens(value)}</b></div>
    </div>
    <footer class="betcard-foot"><span>${b.placed_at ? dayTime(b.placed_at) : ''}</span><span class="betcard-brand">uosdarts.com</span></footer>
    ${actions ? `<div class="betcard-actions">${actions}</div>` : ''}
  </article>`;
}

// A Share button on a winning bet card makes a picture of it.
document.addEventListener('click', async e => {
  const btn = e.target.closest?.('[data-sharebet]');
  if (!btn) return;
  e.preventDefault();
  let b; try { b = JSON.parse(btn.dataset.sharebet); } catch { return; }
  const { betWinCard, share } = await import('./share-card.js');
  await share(await betWinCard(b), { filename: 'guinnessbet-win.png', title: 'GuinnessBet', text: `${b.selection} at ${b.price}`, url: 'https://uosdarts.com/odds/' });
});

export function myBetsHtml(list) {
  if (!list?.length) return '';
  const net = betsNet(list);
  const open = list.some(b => b.status === 'open');
  const result = net === null || open ? ''
    : `<p class="bets-net ${net >= 0 ? 'bet-won' : 'bet-lost'}">${net >= 0 ? `You won ${fmtTokens(net)}` : `You lost ${fmtTokens(-net)}`} tokens</p>`;
  return `<div class="my-bets"><h3>Your bets</h3>${result}<div class="betcards">${list.map(b => betCard(b)).join('')}</div></div>`;
}

async function placeBet(slip) {
  // Superboosts and futures are priced by hand, so the database checks the price itself.
  if (slip.kind === 'boost') {
    const { data, error } = await sb.rpc('place_boost_bet', { p_boost: slip.boost_id, p_price: slip.price, p_stake: Number(slip.stake) });
    if (error) throw new Error(error.message);
    return data;
  }
  if (slip.kind === 'future') {
    const { data, error } = await sb.rpc('place_future_bet', { p_selection: slip.future_id, p_price: slip.price, p_stake: Number(slip.stake) });
    if (error) throw new Error(error.message);
    return data;
  }
  if (slip.kind === 'sels') return invoke(selsBody(slip.sels, { stake: Number(slip.stake) }));
  const body = {
    kind: slip.kind, price: slip.price, stake: Number(slip.stake),
    ...(slip.kind === 'match' ? { match_id: slip.match_id, side: slip.side } : { tournament_id: slip.tournament_id, player_id: slip.player_id }),
  };
  return invoke(body);
}

async function invoke(body) {
  const { data, error } = await sb.functions.invoke('place-bet', { body });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error ?? msg; } catch { /* not JSON */ }
    if (/failed to send/i.test(msg)) msg = 'Betting isn\'t switched on yet';
    throw new Error(msg);
  }
  return data;
}

const selsBody = (sels, extra) => ({
  kind: 'sels', sels: sels.map(x => ({ match_id: x.match_id, market: x.market, pick: x.pick, line: x.line ?? null })),
  prices: sels.map(x => x.price),
  builders: Object.fromEntries(slipGroups(sels).filter(g => g.length > 1).map(g => [g[0].match_id, builderFor(g).price])),
  link: sels === ACCA ? slipLink() ?? 1 : 1, ...extra,
});

// New prices from the server, onto the picks they belong to. Returns a note
// if any moved.
function applyPrices(sels, prices, builders, link) {
  const linkMoved = sels === ACCA && link != null && link !== (slipLink() ?? 1);
  if (sels === ACCA && link != null) LINK = { sig: linkSig(), link };
  const moved = sels.filter((x, i) => prices?.[i] && prices[i] !== x.price && !builders?.[x.match_id]);
  for (const g of slipGroups(sels)) {
    const b = builders?.[g[0].match_id];
    if (!b || g.length < 2) continue;
    const had = builderFor(g).price;
    if (b.price && had && b.price !== had) moved.push({ label: 'Bet builder', price: b.price });
    BUILT.set(g[0].match_id, { sig: sigOf(g), ...b });
  }
  sels.forEach((x, i) => { if (prices?.[i]) x.price = prices[i]; });
  if (!moved.length && linkMoved) return `The odds are now ${listOdds().text}.`;
  return moved.length ? `Price${moved.length > 1 ? 's' : ''} moved: ${moved.map(x => `${x.label} now ${x.price}`).join(', ')}.` : null;
}

// Asks the server for the price as soon as a slip opens. It wakes the
// betting server up (the first request after a quiet spell is the slow one)
// and catches a moved price before the person presses Place.
export async function quoteSlip(slip, ctx) {
  if (slip.kind === 'future' || slip.kind === 'boost') return;
  if (slip.kind === 'sels') {
    try {
      const data = await invoke(selsBody(slip.sels, { quote: true }));
      if (ctx.slip() !== slip) return;
      const note = applyPrices(slip.sels, data?.prices);
      if (note) { slip.price = slip.sels[0].price; slip.note = note; ctx.render(); }
    } catch { /* the bet itself will check again */ }
    return;
  }
  const body = { kind: slip.kind, quote: true,
    ...(slip.kind === 'match' ? { match_id: slip.match_id, side: slip.side } : { tournament_id: slip.tournament_id, player_id: slip.player_id }) };
  try {
    const { data } = await sb.functions.invoke('place-bet', { body });
    if (data?.price && ctx.slip() === slip && data.price !== slip.price) {
      slip.price = data.price;
      slip.note = `Price moved to ${data.price}.`;
      ctx.render();
    }
  } catch { /* the bet itself will check again */ }
}

// The result of someone's bets on a finished match: tokens back minus staked.
export function betsNet(list) {
  const settled = (list ?? []).filter(b => b.status === 'won' || b.status === 'lost');
  if (!settled.length) return null;
  return settled.reduce((t, b) => t + Number(b.payout) - Number(b.stake), 0);
}

// Handles clicks and typing inside a slip, and Cancel on a bet. Returns true
// if the event was one of those. ctx: { slip: () => current slip,
// set: s => store it, render: () => redraw, changed: async () => after a bet
// is placed or cancelled }.
export async function slipEvent(e, ctx) {
  const stakeBox = e.target.closest?.('[data-slip-stake]');
  if (stakeBox && e.type === 'input') {
    const s = ctx.slip();
    if (!s) return true;
    s.stake = stakeBox.value;
    const ret = document.querySelector('[data-slip-ret]');
    if (ret) ret.textContent = fmtTokens(slipReturns(s));
    return true;
  }
  if (e.target.closest?.('[data-confirmed]') && e.type === 'click') { CONFIRMED = null; ctx.render(); return true; }
  const bar = e.target.closest?.('[data-betslip]');
  if (bar && e.type === 'click') {
    SLIP_OPEN = bar.dataset.betslip === 'open';
    if (SLIP_OPEN) { loadAccount().then(ctx.render, ctx.render); refreshList(ctx); }
    ctx.render();
    return true;
  }
  if (await accaEvent(e, ctx)) return true;
  const co = e.target.closest?.('[data-cashout]');
  if (co && e.type === 'click') {
    if (await cashOut(co)) { await Promise.all([loadAccount(true), ctx.changed?.()]); ctx.render(); }
    return true;
  }
  const cancel = e.target.closest?.('[data-cancelbet]');
  if (cancel && e.type === 'click') {
    if (!confirm('Cancel this bet?')) return true;
    cancel.disabled = true;
    const { error } = await sb.rpc('cancel_bet', { p_bet: Number(cancel.dataset.cancelbet) });
    if (error) { toast(error.message); cancel.disabled = false; return true; }
    toast('Bet cancelled', false);
    await Promise.all([loadAccount(true), ctx.changed?.()]);
    ctx.render();
    return true;
  }
  const btn = e.target.closest?.('[data-slip]');
  if (!btn || e.type !== 'click') return false;
  const s = ctx.slip();
  if (btn.dataset.slip === 'cancel' || !s) { ctx.set(null); ctx.render(); return true; }
  if (btn.dataset.slip === 'acca') {
    if (s.sels?.[0]) { accaAdd(s.sels[0]); toast(`Added to your betslip (${ACCA.length} selection${ACCA.length === 1 ? '' : 's'})`, false); }
    ctx.set(null); ctx.render();
    return true;
  }

  const stake = Math.floor(Number(s.stake));
  if (!(stake >= 10)) { toast('The smallest bet is 10 tokens'); return true; }
  btn.disabled = true;
  try {
    const r = await placeBet({ ...s, stake });
    if (r?.changed && s.kind === 'sels') {
      s.note = applyPrices(s.sels, r.prices) ?? 'Prices moved.';
      s.price = s.sels[0].price;
      ctx.render();
      return true;
    }
    if (r?.changed) {
      if (!r.price) { toast('That price has been taken off'); ctx.set(null); ctx.render(); await ctx.changed?.(); ctx.render(); return true; }
      s.price = r.price;
      s.note = `Price moved to ${r.price}.`;
      ctx.render();
      return true;
    }
    CONFIRMED = { picks: [{ label: s.selection, sub: s.title ?? s.sels?.[0]?.title ?? '', price: s.price }],
      price: s.price, stake, returns: slipReturns({ ...s, stake }) };
    ctx.set(null);
    // The reply carries the new balance, so only the bet list needs fetching.
    if (ACCOUNT && r?.tokens != null) ACCOUNT.tokens = r.tokens;
    ctx.render();
    await ctx.changed?.();
    ctx.render();
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
  }
  return true;
}

// ---------------------------------------------------------------- accas
//
// Picks from match markets (no futures), kept in this browser until placed,
// so they can be collected across match pages. Different matches make an
// acca. Several from one match make a bet builder, which has a price of its
// own (builder.js) instead of the picks' multiplied. One pick per market:
// another from the same market replaces it.
// Each pick: { match_id, market, pick, line, label, title, price }.

const ACCA_KEY = 'uosdarts:acca';
let ACCA = (() => {
  try { const v = JSON.parse(localStorage.getItem(ACCA_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
})();
let ACCA_UI = { open: false, stake: 100, note: null, busy: false };
const saveAcca = () => { try { localStorage.setItem(ACCA_KEY, JSON.stringify(ACCA)); } catch { /* private mode */ } };

export const accaPicks = () => ACCA;
const samePick = (x, y) => x.match_id === y.match_id && x.market === y.market && x.pick === y.pick && (x.line ?? null) === (y.line ?? null);
export const accaHas = sel => !!sel && ACCA.some(x => samePick(x, sel));

// The picks match by match, in the order the matches were first added.
function slipGroups(sels = ACCA) {
  const out = new Map();
  for (const x of sels) out.set(x.match_id, [...(out.get(x.match_id) ?? []), x]);
  return [...out.values()];
}
const matchTitle = g => g[0].title.split(': ')[0];

// Builder prices, by match, for the picks they were worked out for. A page
// that has the match's figures prices it on the spot (setBuilderPricer);
// anywhere else the betting server is asked.
const BUILT = new Map();
let PRICER = null;
export const setBuilderPricer = p => { PRICER = p; };   // { price(match, picks), link(groups) }, null when it can't
const sigOf = g => g.map(x => `${x.market}/${x.pick}/${x.line ?? ''}`).join('|');
function builderFor(g) {
  const id = g[0].match_id, sig = sigOf(g);
  const had = BUILT.get(id);
  if (had?.sig === sig) return had;
  let b = null;
  try { b = PRICER?.price(id, g) ?? null; } catch { /* ask the server */ }
  const now = { sig, ...(b ?? { wait: true }) };
  BUILT.set(id, now);
  if (!b) askBuilder(g, sig);
  return now;
}
// How much an acca's odds come down because a player's scoring is backed in
// more than one of its matches (linkOf in builder.js). null while the server
// is being asked.
const RESULT = ['win', 'cs', 'hcap', 'legs', 'first'];
let LINK = { sig: '', link: 1 };
const linkSig = () => slipGroups().map(g => `${g[0].match_id}:${sigOf(g)}`).join(';');
function slipLink() {
  const groups = slipGroups().filter(g => g.some(x => !RESULT.includes(x.market)));
  const ids = groups.flatMap(g => g[0].players ?? []);
  if (new Set(ids).size === ids.length) return 1;
  const sig = linkSig();
  if (LINK.sig === sig) return LINK.link;
  let link = null;
  try { link = PRICER?.link(groups) ?? null; } catch { /* ask the server */ }
  LINK = { sig, link };
  if (link == null) askLink(sig);
  return link;
}
async function askLink(sig) {
  let link = 1;   // if it can't say now, placing the bet checks again
  try { link = (await invoke({ kind: 'sels', quote: true, sels: ACCA.map(x => ({ match_id: x.match_id, market: x.market, pick: x.pick, line: x.line ?? null })) }))?.link ?? 1; } catch { /* as above */ }
  if (LINK.sig === sig) { LINK = { sig, link }; redrawBar(); }
}
function redrawBar() {
  const bar = document.querySelector('.acca-bar');
  if (bar) bar.outerHTML = betBarHtml(SLIP_UI.slip);
}

async function askBuilder(g, sig) {
  const id = g[0].match_id;
  let b;
  try { b = (await invoke({ kind: 'sels', quote: true, sels: g.map(x => ({ match_id: id, market: x.market, pick: x.pick, line: x.line ?? null })) }))?.builders?.[id]; } catch (err) { b = { error: err.message }; }
  if (BUILT.get(id)?.sig !== sig) return;   // the picks have changed since
  BUILT.set(id, { sig, ...(b ?? { error: 'No price for those picks' }) });
  redrawBar();
}

export function accaAdd(sel) {
  ACCA = [...ACCA.filter(x => x.match_id !== sel.match_id || x.market !== sel.market), { ...sel }];
  ACCA_UI.note = null;
  saveAcca();
}
// Tapping a price on the Odds page: in the acca if it wasn't, out if it was.
export function accaToggle(sel) {
  if (accaHas(sel)) ACCA = ACCA.filter(x => !samePick(x, sel));
  else ACCA = [...ACCA.filter(x => x.match_id !== sel.match_id || x.market !== sel.market), { ...sel }];
  ACCA_UI.note = null;
  saveAcca();
}
function accaRemove(i) { ACCA = ACCA.filter((_, j) => j !== i); saveAcca(); }

// The acca's bar along the bottom of the page, and its slip when it's opened.
export const accaBarHtml = () => betBarHtml(null);
function accaInnerHtml() {
  if (!ACCA.length) return '';
  const odds = listOdds();
  const dec = odds.decimal;
  const groups = slipGroups();
  const a = ACCOUNT;
  const can = a && !a.banned && a.can_bet !== false;
  return `<div class="acca-panel">
      <div class="acca-head"><h3>Betslip</h3><button class="link" data-betslip="close">Hide</button></div>
      <ul class="acca-list">${groups.map(g => {
        const row = (x, sub) => `<div><b>${esc(x.label)}${x.market === 'win' && !sub ? ' to win' : ''}</b>${sub ? `<span class="muted small">${esc(sub)}</span>` : ''}</div>`;
        const out = x => `<button class="link" data-acca="remove" data-i="${ACCA.indexOf(x)}" aria-label="Remove ${esc(x.label)}">✕</button>`;
        if (g.length === 1) return `<li>${row(g[0], g[0].title)}<span class="acca-price">${esc(g[0].price)}</span>${out(g[0])}</li>`;
        const b = builderFor(g);
        return `<li class="bb-head"><div><b>Bet builder</b><span class="muted small">${esc(matchTitle(g))}</span></div><span class="acca-price">${esc(b.price ?? (b.error ? '–' : '…'))}</span></li>
          ${g.map(x => `<li class="bb-pick">${row(x, '')}${out(x)}</li>`).join('')}
          ${b.error ? `<li class="bb-error">${esc(b.error)}</li>` : ''}`;
      }).join('')}</ul>
      ${ACCA.length > 1 ? `<p class="acca-total">Odds <b>${esc(odds.text || '–')}</b> <span class="muted small">(every pick has to win)</span></p>${odds.linked ? '<p class="muted small">Shorter than multiplying, as you\'ve backed a player\'s scoring in more than one match.</p>' : ''}` : ''}
      ${ACCA_UI.note ? `<p class="small slip-note">${esc(ACCA_UI.note)}</p>` : ''}
      ${!a ? `<p class="small"><a href="${loginLink()}">Log in</a> to bet.</p>`
        : !can ? '<p class="small">This account can\'t bet.</p>'
        : `<div class="slip-row">
            <label>Stake <input type="number" inputmode="numeric" min="10" step="10" data-acca-stake value="${esc(ACCA_UI.stake ?? '')}" placeholder="Tokens"></label>
            <span class="slip-returns">Returns <b data-acca-ret>${fmtTokens(Math.floor((Number(ACCA_UI.stake) || 0) * dec))}</b></span>
          </div>
          <div class="row">
            <button class="primary" data-acca="place" ${ACCA_UI.busy || odds.error || odds.wait ? 'disabled' : ''}>${ACCA_UI.note ? 'Place at the new prices' : 'Place bet'}</button>
            <button data-acca="clear">Clear</button>
            <span class="muted small">You have ${fmtTokens(a.tokens)} tokens</span>
          </div>`}
    </div>`;
}

// Takes out any pick whose match has started (or can't be bet on any more),
// so a slip built before a game began doesn't fail at Place. Returns a note
// naming what went, or null.
async function pruneAcca() {
  if (!ACCA.length) return null;
  const ids = [...new Set(ACCA.map(x => x.match_id))];
  const blocked = new Set((await Promise.all(ids.map(async id => {
    const { data } = await sb.rpc('match_bet_block', { p_match: id });
    return data ? id : null;
  }))).filter(Boolean));
  if (!blocked.size) return null;
  const gone = ACCA.filter(x => blocked.has(x.match_id));
  ACCA = ACCA.filter(x => !blocked.has(x.match_id)); saveAcca();
  return `Taken out, the match has started: ${gone.map(x => x.title ? `${x.label} (${x.title})` : x.label).join(', ')}.`;
}

// As the betslip opens: drop picks whose match has started, then fresh
// prices, so a stale pick shows up before Place.
function refreshList(ctx) {
  if (!ACCA.length) return;
  pruneAcca().then(async gone => {
    if (gone) { ACCA_UI.note = gone; if (!ACCA.length) toast(gone); ctx.render(); }
    if (!ACCA.length) return;
    const d = await invoke(selsBody(ACCA, { quote: true }));
    const note = applyPrices(ACCA, d?.prices, d?.builders, d?.link);
    if (note) { ACCA_UI.note = [gone, note].filter(Boolean).join(' '); saveAcca(); ctx.render(); }
  }).catch(err => { ACCA_UI.note = err.message; ctx.render(); });
}

async function accaEvent(e, ctx) {
  const box = e.target.closest?.('[data-acca-stake]');
  if (box && e.type === 'input') {
    ACCA_UI.stake = box.value;
    const ret = document.querySelector('[data-acca-ret]');
    if (ret) ret.textContent = fmtTokens(Math.floor((Number(box.value) || 0) * listOdds().decimal));
    return true;
  }
  const btn = e.target.closest?.('[data-acca]');
  if (!btn || e.type !== 'click') return false;
  const act = btn.dataset.acca;
  if (act === 'remove') {
    accaRemove(Number(btn.dataset.i)); ACCA_UI.note = null; ctx.render();
  } else if (act === 'clear') {
    if (confirm('Clear your betslip?')) { ACCA = []; saveAcca(); ACCA_UI = { open: false, stake: ACCA_UI.stake, note: null, busy: false }; if (!SLIP_UI.slip) SLIP_OPEN = false; ctx.render(); }
  } else if (act === 'place') {
    const stake = Math.floor(Number(ACCA_UI.stake));
    if (!(stake >= 10)) { toast('The smallest bet is 10 tokens'); return true; }
    ACCA_UI.busy = true; ctx.render();
    try {
      // A game in it may have started since it was built: take it out and
      // show the new odds rather than placing something different.
      const gone = await pruneAcca();
      if (gone) {
        ACCA_UI.note = `${gone} Check the odds and place again.`;
        if (!ACCA.length) toast(gone);
        ACCA_UI.busy = false; ctx.render();
        return true;
      }
      const r = await invoke(selsBody(ACCA, { stake }));
      if (r?.changed) {
        ACCA_UI.note = applyPrices(ACCA, r.prices, r.builders, r.link) ?? 'Prices moved.';
        saveAcca();
      } else {
        const o = listOdds();
        CONFIRMED = { picks: slipGroups().flatMap(g => g.map(x => ({ label: g.length > 1 && x.market === 'win' ? `${x.label} to win` : x.label, sub: x.title, price: g.length > 1 ? '' : x.price }))),
          price: r.price ?? o.text, stake, returns: Math.floor(stake * Number(r.decimal ?? o.decimal)) };
        if (ACCOUNT && r?.tokens != null) ACCOUNT.tokens = r.tokens;
        ACCA = []; saveAcca();
        ACCA_UI = { open: false, stake, note: null, busy: false };
        await ctx.changed?.();
      }
    } catch (err) { toast(err.message); }
    ACCA_UI.busy = false;
    ctx.render();
  }
  return true;
}
