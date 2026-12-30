// Odds: every upcoming match that can be bet on, grouped by event, for
// building an acca or a bet builder. Tap a price to put it in the betslip
// (tap again to take it out). The winner prices show straight away; the other markets for a match
// are only worked out when its "More markets" is opened.

import { sb, esc, matchLabel } from '../db.js';
import { oomScores, isThin } from '../winprob.js';
import { matchPrices, fewDarts } from '../prices.js';
import { pickLabel, legTitle } from '../markets.js';
import { matchBook, marketGroups, linkOf } from '../builder.js';
import { loadAccount, account, slipEvent, betBarHtml, accaHas, accaToggle, accaPicks, setBuilderPricer } from '../betting.js';

const app = document.getElementById('app');
const S = { matches: [], oom: [], boosts: [], slip: null, open: new Set(), more: new Set(), markets: new Map(), loaded: false, error: null };

const day = d => (d ? new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');

async function load() {
  const [board, boosts] = await Promise.all([sb.rpc('odds_board'), sb.rpc('open_boosts'), loadAccount().catch(() => null)]);
  if (board.error) { S.error = board.error.message; render(); return; }
  S.boosts = boosts.data ?? [];
  S.oom = board.data?.oom ?? [];
  S.matches = (board.data?.matches ?? []).map(m => {
    const pv = { ...m.preview, oom: oomScores(S.oom, m.name1, m.name2) };
    return { ...m, pv, prices: matchPrices(pv, m), thin: isThin(pv) };
  });
  // The first event starts open; the rest are folded up.
  const gs = groups();
  if (!S.loaded && gs.length) S.open.add(gs[0].id);
  S.loaded = true;
  render();
}

// Grouped by event, in the order the server sent them (soonest first). A
// comp with superboosts shows even before its matches are drawn.
function groups() {
  const out = new Map();
  const add = (id, name, starts) => {
    const key = id ?? 'boosts';
    if (!out.has(key)) out.set(key, { id: key, name, starts, list: [], boosts: [] });
    return out.get(key);
  };
  for (const b of S.boosts) add(b.tournament_id, b.tournament, b.starts_at).boosts.push(b);
  for (const m of S.matches) add(m.tournament_id, m.tournament, m.starts_at).list.push(m);
  return [...out.values()].sort((a, b) => (a.starts ? new Date(a.starts) : Infinity) - (b.starts ? new Date(b.starts) : Infinity));
}

// How many superboosts and #WhatOddsMikey bets an event has, for its header.
function boostCount(g) {
  const n = g.boosts.filter(b => b.kind !== 'request').length, w = g.boosts.length - n;
  return [n ? `${n} superboost${n === 1 ? '' : 's'}` : '', w ? `${w} #WhatOddsMikey` : ''].filter(Boolean).join(' · ');
}

// Superboosts: first in their comp. The old price struck through, the
// boosted one to tap. A single bet, not part of an acca. #WhatOddsMikey bets
// follow them, plain, with just their price.
function boostsHtml(g) {
  if (!g.boosts.length) return '';
  return `<div class="ob-boosts">${g.boosts.map(b => {
    const wom = b.kind === 'request';
    return `<div class="ob-boost${wom ? ' ob-wom' : ''}">
      <div class="ob-boost-top"><span class="ob-boost-tag">${wom ? '#WhatOddsMikey' : '⚡ Superboost'}</span>${b.max_stake ? `<span class="muted small">Max stake ${b.max_stake}</span>` : ''}</div>
      <div class="ob-boost-row">
        <div class="ob-boost-what"><b>${esc(b.title)}</b>${b.detail ? `<span class="muted small">${esc(b.detail)}</span>` : ''}</div>
        <button class="odds-pick ob-boost-pick${S.slip?.boost_id === b.id ? ' on' : ''}" data-boost="${b.id}">
          ${b.was && !wom ? `<s class="ob-was">${esc(b.was)}</s>` : ''}<b>${esc(b.price)}</b></button>
      </div>
    </div>`;
  }).join('')}</div>`;
}

const title = m => `${m.name1} v ${m.name2}`;

function bookFor(m) {
  if (!S.markets.has(m.id)) S.markets.set(m.id, matchBook(m.pv, m, m.figs ?? {}, [m.name1, m.name2], m.prices));
  return S.markets.get(m.id);
}
const byId = id => S.matches.find(x => x.id === id);
setBuilderPricer({
  price: (id, picks) => (byId(id) ? bookFor(byId(id)).price(picks) : null),
  link: groups => (groups.every(g => byId(g[0].match_id))
    ? linkOf(groups.map(g => ({ players: g[0].players, form: bookFor(byId(g[0].match_id)).form(g) }))) : null),
});

// One market: its main prices, with any other lines folded away under them.
function marketHtml(m, mk) {
  const row = at => at.outcomes.map(o => pickBtn({ match_id: m.id, market: mk.key, pick: o.pick, line: at.line ?? null, players: [m.player1_id, m.player2_id], label: pickLabel(mk, o), title: legTitle(title(m), mk), price: o.price },
    o.label, o.price, ' small-pick mk-pick')).join('');
  const rest = (mk.lines ?? []).filter(l => l.line !== mk.line);
  return `<div class="ob-mk">
    <span class="ob-mk-title">${esc(mk.title)}</span>
    <div class="mk-picks${mk.multi ? ' mk-multi' : ''}">${row(mk)}</div>
    ${rest.length ? `<details class="mk-lines"${accaPicks().some(x => x.match_id === m.id && x.market === mk.key && x.line !== mk.line) ? ' open' : ''}><summary>Other lines</summary><div class="mk-picks">${rest.map(row).join('')}</div></details>` : ''}
  </div>`;
}

function pickBtn(sel, name, price, extra = '') {
  const on = accaHas(sel);
  return `<button class="odds-pick ob-pick${on ? ' on' : ''}${extra}" data-add='${esc(JSON.stringify(sel))}' aria-pressed="${on}">
    <span class="odds-name">${esc(name)}</span><b>${esc(price)}</b></button>`;
}

// Players can't bet on their own match, in any market.
const myMatch = m => {
  const me = account()?.player_id;
  return !!me && [m.player1_id ?? m.counted_p1_id, m.player2_id ?? m.counted_p2_id].includes(me);
};

function matchCard(m) {
  const mine = myMatch(m);
  const win = n => mine
    ? `<div><span class="odds-name">${esc(n === 1 ? m.name1 : m.name2)}</span><b>${esc(m.prices[n - 1])}</b></div>`
    : pickBtn({ match_id: m.id, market: 'win', pick: String(n), players: [m.player1_id, m.player2_id], label: n === 1 ? m.name1 : m.name2, title: title(m), price: m.prices[n - 1] },
    n === 1 ? m.name1 : m.name2, m.prices[n - 1]);
  const open = S.more.has(m.id);
  const more = open ? bookFor(m).markets : null;
  const picked = accaPicks().find(x => x.match_id === m.id);
  return `<div class="ob-match${picked ? ' ob-picked' : ''}" data-card="${m.id}">
    <div class="ob-top">
      <span class="ob-round">${esc(matchLabel(m, m.ko_rounds))}${m.thin ? '<sup class="odds-star">*</sup>' : ''}</span>
      <a class="ob-link" href="/match/?id=${m.id}">Match page ›</a>
    </div>
    <div class="odds-row">${win(1)}${win(2)}</div>
    ${mine ? '<p class="muted small">You can\'t bet on your own match.</p>' : `<details class="ob-more" data-more="${m.id}"${open ? ' open' : ''}>
      <summary>More markets</summary>
      ${more ? (more.length ? marketGroups(more).map(([name, list]) => `<h4 class="mk-head">${name}</h4>${list.map(mk => marketHtml(m, mk)).join('')}`).join('') : `<p class="muted small">${fewDarts(m.pv) ? 'Not enough data for extra markets yet.' : 'No other markets for this match.'}</p>`) : ''}
    </details>`}
  </div>`;
}

function groupMeta(g) {
  const inAcca = accaPicks().filter(x => g.list.some(m => m.id === x.match_id)).length;
  return [esc(day(g.starts)), boostCount(g),
    g.list.length ? `${g.list.length} match${g.list.length === 1 ? '' : 'es'}` : '', inAcca ? `<b>${inAcca} in betslip</b>` : ''].filter(Boolean).join(' · ');
}

// A tap only changes one match's buttons, its event's count and the acca
// bar, so only those are redrawn (a full redraw with every event open is
// slow on a phone).
function refreshPicks(matchId) {
  const card = app.querySelector(`[data-card="${matchId}"]`);
  if (!card) { render(); return; }
  for (const btn of card.querySelectorAll('[data-add]')) {
    let on = false;
    try { on = accaHas(JSON.parse(btn.dataset.add)); } catch { /* leave it */ }
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  card.classList.toggle('ob-picked', accaPicks().some(x => x.match_id === matchId));
  const g = groups().find(x => x.list.some(m => m.id === matchId));
  const meta = g && app.querySelector(`[data-group="${g.id}"] .ob-group-meta`);
  if (meta) meta.innerHTML = groupMeta(g);
  const bar = app.querySelector('.acca-bar');
  const html = betBarHtml(S.slip);
  if (bar) { if (html) bar.outerHTML = html; else bar.remove(); } else if (html) app.insertAdjacentHTML('beforeend', html);
}

function render() {
  if (S.error) { app.innerHTML = `<p class="error">${esc(S.error)}</p>`; return; }
  if (!S.loaded) { app.innerHTML = '<p class="muted">Loading…</p>'; return; }
  const gs = groups();
  const thin = S.matches.some(m => m.thin);
  app.innerHTML = `
    <div class="ob-head">
      <h1>Odds</h1>
      <p class="muted">Pick from different matches for an acca, or a few from one match for a bet builder.</p>
    </div>
    ${gs.length ? gs.map(g => {
      return `<details class="ob-group" data-group="${g.id}"${S.open.has(g.id) ? ' open' : ''}>
        <summary>
          <span class="ob-group-name">${esc(g.name)}</span>
          <span class="ob-group-meta">${groupMeta(g)}</span>
        </summary>
        <div class="ob-list">${S.open.has(g.id) ? boostsHtml(g) + g.list.map(matchCard).join('') : ''}</div>
      </details>`;
    }).join('') : '<div class="card empty"><p>No matches to bet on right now.</p></div>'}
    ${thin ? '<p class="muted small odds-note">* Little data on a player, so these odds are rough</p>' : ''}
    ${betBarHtml(S.slip)}`;
}

// Opening and closing events and markets, kept across redraws.
app.addEventListener('toggle', e => {
  const g = e.target.closest?.('[data-group]');
  if (g && e.target === g) {
    const had = S.open.has(g.dataset.group);
    if (g.open && !had) { S.open.add(g.dataset.group); render(); }
    else if (!g.open && had) { S.open.delete(g.dataset.group); }
    return;
  }
  const d = e.target.closest?.('[data-more]');
  if (d && e.target === d) {
    const had = S.more.has(d.dataset.more);
    if (d.open && !had) { S.more.add(d.dataset.more); render(); }
    else if (!d.open && had) S.more.delete(d.dataset.more);
  }
}, true);

const ctx = { slip: () => S.slip, set: v => { S.slip = v; }, render: () => render(), changed: async () => { await loadAccount(true); } };
app.addEventListener('input', e => { slipEvent(e, ctx); });
app.addEventListener('click', async e => {
  const bb = e.target.closest('[data-boost]');
  if (bb) {
    const boost = S.boosts.find(x => x.id === Number(bb.dataset.boost));
    if (!boost) return;
    S.slip = S.slip?.boost_id === boost.id ? null
      : { kind: 'boost', boost_id: boost.id, selection: boost.title, title: boost.kind === 'request' ? '#WhatOddsMikey' : 'Superboost', price: boost.price, stake: S.slip?.stake ?? Math.min(100, boost.max_stake ?? 100) };
    render();
    return;
  }
  const b = e.target.closest('[data-add]');
  if (b) {
    let sel;
    try { sel = JSON.parse(b.dataset.add); } catch { return; }
    accaToggle(sel);
    refreshPicks(sel.match_id);
    return;
  }
  await slipEvent(e, ctx);
});

// Back on the page after a while: prices may have moved and matches started.
let last = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - last > 60000) { last = Date.now(); S.markets.clear(); load(); }
});

// A superboost whose closing time passes while the page is open comes off
// the board, and off the slip.
setInterval(() => {
  const now = new Date();
  const left = S.boosts.filter(b => !b.closes_at || new Date(b.closes_at) > now);
  if (left.length === S.boosts.length) return;
  if (S.slip?.boost_id && !left.some(b => b.id === S.slip.boost_id)) S.slip = null;
  S.boosts = left;
  render();
}, 15000);

render();
load();
