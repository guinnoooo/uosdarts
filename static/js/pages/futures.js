// Futures: Ham Cup winner, the Dartsity markets, Specials and any other
// categories the super admin adds. Prices are set by hand
// on the super admin page, and a bet keeps the price it was placed at.

import { sb, esc } from '../db.js';
import { loadAccount, account, betBarHtml, slipEvent, betCard } from '../betting.js';

const app = document.getElementById('app');
// ?market=<id> opens that market (the Chopmaster page links here).
const linked = Number(new URLSearchParams(location.search).get('market')) || null;
const S = { markets: [], bets: [], slip: null, all: new Set(), open: new Set(linked ? [linked] : []), betsOpen: new Set() };
const SHOW = 8;

const when = d => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function load() {
  const [board] = await Promise.all([sb.rpc('futures_board'), loadAccount()]);
  if (board.error) throw board.error;
  S.markets = board.data ?? [];
  await loadBets();
}

async function loadBets() {
  if (!account()) { S.bets = []; return; }
  const { data } = await sb.rpc('my_bets', { p_limit: 200 });
  S.bets = (data ?? []).filter(b => b.future_market && b.status !== 'cancelled');
}

const RESULT = { won: 'Won', lost: 'Lost', void: 'Void' };

// Decimal odds, to tell whether a price came in or went out.
const dec = p => { if (/^evens$/i.test(p ?? '')) return 2; const [a, b] = String(p ?? '').split('/').map(Number); return b ? 1 + a / b : null; };

// A small arrow for a price that moved in the last week: green when it came
// in (shorter), red when it went out (longer).
function moved(s) {
  const now = dec(s.price), was = dec(s.was);
  if (!now || !was || now === was) return '';
  const inward = now < was;
  return `<span class="fut-arrow ${inward ? 'in' : 'out'}" title="${inward ? 'In' : 'Out'} from ${esc(s.was)}"
    aria-label="${inward ? 'Shortened' : 'Drifted'} from ${esc(s.was)}">${inward ? '▼' : '▲'}</span>`;
}

// A matchup market: one row per pairing, A and their price on the left,
// B and theirs on the right. Each side is its own bet.
function matchupsHtml(list, cell) {
  const pairs = [];
  for (const s of list) {
    if (pairs.at(-1)?.[0].pair === s.pair && pairs.at(-1).length < 2) pairs.at(-1).push(s);
    else pairs.push([s]);
  }
  return `<div class="mu-list">${pairs.map(([a, b]) => `<div class="mu-row">
    <span class="mu-name">${esc(a.name)}</span><span class="mu-p">${cell(a)}</span>
    <span class="mu-v">v</span>
    ${b ? `<span class="mu-p">${cell(b)}</span><span class="mu-name r">${esc(b.name)}</span>` : ''}
  </div>`).join('')}</div>`;
}

function marketHtml(m) {
  const mine = S.bets.filter(b => b.future_market === m.id);
  const list = m.selections;
  const shown = S.all.has(m.id) ? list : list.slice(0, SHOW);
  const state = m.open ? (m.closes_at ? `Closes ${when(m.closes_at)}` : '')
    : m.status === 'suspended' ? 'Suspended' : m.status === 'settled' ? 'Settled' : 'Closed';
  const cell = s => {
    if (s.result) return `<span class="muted small">${RESULT[s.result]}</span>`;
    if (!s.price) return '';
    return moved(s) + (m.open
      ? `<button class="odds-pick small-pick${S.slip?.future_id === s.id ? ' on' : ''}" data-fbet="${s.id}"><b>${esc(s.price)}</b></button>`
      : `<b>${esc(s.price)}</b>`);
  };
  // Markets start folded. The header shows how many bets you have on it.
  const isOpen = S.open.has(m.id);
  const head = `<button class="fut-head" data-fopen="${m.id}" aria-expanded="${isOpen}">
      <span class="fut-title">${esc(m.title)}</span>
      <span class="fut-sum small muted">${[
        mine.length ? `<b class="fut-mine">${mine.length} bet${mine.length === 1 ? '' : 's'}</b>` : '',
        !m.open ? esc(state) : '',
      ].filter(Boolean).join(' · ')}</span>
    </button>`;
  if (!isOpen) return `<section class="panel outright fut-closed">${head}</section>`;
  return `<section class="panel outright">
    ${head}
    ${m.rules ? `<p class="muted small">${esc(m.rules)}</p>` : ''}
    ${m.link ? `<p class="small"><a href="${esc(m.link)}">See who's still in, live</a></p>` : ''}
    ${state ? `<p class="small">${esc(state)}</p>` : ''}
    ${mine.length ? `<details class="my-bets fut-mybets" data-fbets="${m.id}"${S.betsOpen.has(m.id) ? ' open' : ''}>
      <summary><h3>Your bets <span class="muted">${mine.length}</span></h3></summary>
      <div class="betcards">${mine.map(b => betCard(b)).join('')}</div></details>` : ''}
    ${!list.length ? '<p class="muted">No prices yet.</p>'
      : m.kind === 'matchup' ? matchupsHtml(list, cell)
      : `<table class="outright-list futures-list"><tbody>${shown.map(s => `<tr>
      <td class="l">${esc(s.name)}</td><td>${cell(s)}</td></tr>`).join('')}</tbody></table>
    ${list.length > SHOW ? `<button class="link" data-fall="${m.id}">${S.all.has(m.id) ? 'Show fewer' : `Show all ${list.length}`}</button>` : ''}`}
    ${m.open && m.kind === 'player' ? '<p class="muted small">Others available on request.</p>' : ''}
  </section>`;
}

// Markets come grouped by category, in the order the super admin set.
// With more than one category each gets a heading.
function render() {
  if (!S.markets.length) {
    app.innerHTML = '<section class="panel"><h2>Futures</h2><p class="muted">No markets open yet.</p></section>';
    return;
  }
  const groups = [];
  for (const m of S.markets) {
    const name = m.category ?? (m.kind === 'special' ? 'Specials' : 'Futures');
    if (groups.at(-1)?.name !== name) groups.push({ name, list: [] });
    groups.at(-1).list.push(m);
  }
  app.innerHTML = groups.map(g => `${groups.length > 1 ? `<h2 class="futures-group">${esc(g.name)}</h2>` : ''}${g.list.map(marketHtml).join('')}`).join('') + betBarHtml(S.slip);
}

const ctx = {
  slip: () => S.slip,
  set: v => { S.slip = v; },
  render,
  changed: async () => { await load(); },
};

app.addEventListener('input', e => { slipEvent(e, ctx); });
// Your bets on a market fold away; remember which are open across redraws.
app.addEventListener('toggle', e => {
  const d = e.target.closest?.('[data-fbets]');
  if (!d) return;
  const id = Number(d.dataset.fbets);
  if (d.open) S.betsOpen.add(id); else S.betsOpen.delete(id);
}, true);

app.addEventListener('click', async e => {
  const fold = e.target.closest('[data-fopen]');
  if (fold) {
    const id = Number(fold.dataset.fopen);
    if (S.open.has(id)) S.open.delete(id); else S.open.add(id);
    render();
    return;
  }
  const more = e.target.closest('[data-fall]');
  if (more) {
    const id = Number(more.dataset.fall);
    if (S.all.has(id)) S.all.delete(id); else S.all.add(id);
    render();
    return;
  }
  const pick = e.target.closest('[data-fbet]');
  if (pick) {
    const id = Number(pick.dataset.fbet);
    const m = S.markets.find(x => x.selections.some(s => s.id === id));
    const s = m?.selections.find(x => x.id === id);
    if (!s?.price) return;
    // In a matchup the slip says who they're up against, as the bet will.
    const opp = s.pair != null ? m.selections.find(x => x.pair === s.pair && x.id !== s.id) : null;
    // Tapping the same price again takes it off the slip.
    S.slip = S.slip?.future_id === id ? null
      : { kind: 'future', future_id: id, market: m.id, title: m.title, selection: opp ? `${s.name} (v ${opp.name})` : s.name, price: s.price, stake: S.slip?.stake ?? 100 };
    loadAccount().then(render, render);
    render();
    return;
  }
  await slipEvent(e, ctx);
});

// A market whose closing time passes while the page is open closes there and
// then, and a price for it comes off the slip, so nobody is offered a bet the
// database would turn down.
function expire() {
  let changed = false;
  for (const m of S.markets) {
    if (m.open && m.closes_at && new Date(m.closes_at) <= new Date()) {
      m.open = false;
      if (m.status === 'open') m.status = 'closed';
      if (S.slip?.market === m.id) S.slip = null;
      changed = true;
    }
  }
  if (changed) render();
}
setInterval(expire, 15000);

// Back on the page after a while: fetch the markets again.
let last = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - last > 60000) { last = Date.now(); load().then(render, () => {}); }
});

load().then(render, err => { app.innerHTML = `<p class="error">${esc(err.message)}</p>`; });
