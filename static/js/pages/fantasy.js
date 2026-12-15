// Fantasy darts: five starters, each in a role, and one bench player, within a
// budget. Points come from every PC and major in the week. All the rules
// are checked again in the database (fantasy_save).

import { sb, esc, toast } from '../db.js';
import { loadAccount } from '../betting.js';

const app = document.getElementById('app');
const S = { team: null, market: [], board: [], squad: [null, null, null, null, null, null], name: '', q: '', view: null, open: null, pick: null, sort: 'price', dir: -1 };

// The five roles, then the bench. Slot order matters: it's what's saved.
const ROLES = [
  { name: 'Captain', note: 'Double points' },
  { name: 'Power Scorer', note: 'Triple for 180s and 140+' },
  { name: 'Big Finisher', note: 'Triple for 100+ checkouts' },
  { name: 'Dark Horse', note: 'Triple for upset wins' },
  { name: 'Europa Specialist', note: 'Also scores in the Europa' },
  { name: 'Bench', note: 'Covers a starter who doesn\'t play' },
];

// The OoM photo, or their initials if there isn't one.
const initials = n => esc(String(n ?? '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
const photo = (slug, name, cls = 'fx-photo') => slug
  ? `<img class="${cls}" src="/images/players/${esc(slug)}.jpg" alt="" loading="lazy" decoding="async"
      onerror="this.onerror=null;this.outerHTML='&lt;span class=&quot;${cls} fx-initials&quot;&gt;${initials(name)}&lt;/span&gt;'">`
  : `<span class="${cls} fx-initials">${initials(name)}</span>`;

// Prices in millions, the fantasy football way: 14.0 shows as £14.0m.
const money = n => { const v = Number(n ?? 0); return `${v < 0 ? '−' : ''}£${Math.abs(v).toFixed(1)}m`; };
const when = d => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// Three chips, each once a season, one a week.
const CHIPS = [
  ['triple_captain', 'Triple Captain', 'Captain scores x3'],
  ['bench_boost', 'Bench Boost', 'Bench scores too'],
  ['wildcard', 'Wildcard', 'Free changes this week'],
];
const CHIP_NAME = Object.fromEntries(CHIPS.map(([k, n]) => [k, n]));
const gwLabel = d => `w/c ${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
const byId = id => S.market.find(p => p.id === id);

async function load() {
  // Fills in who was the underdog for any finished match that still needs it
  // (for the Dark Horse role). Harmless if it fails. Each device asks at most
  // every 15 minutes, so a busy page doesn't start the server function on
  // every visit.
  if (!S.asked) {
    S.asked = true;
    let last = 0;
    try { last = Number(localStorage.getItem('uosdarts:prematch') || 0); } catch { /* private mode */ }
    if (Date.now() - last > 15 * 60 * 1000) {
      try { localStorage.setItem('uosdarts:prematch', String(Date.now())); } catch { /* private mode */ }
      sb.functions.invoke('place-bet', { body: { kind: 'prematch' } }).catch(() => null);
    }
  }
  const [acc, market, board, gws, pts] = await Promise.all([loadAccount(), sb.rpc('fantasy_market'), sb.rpc('fantasy_leaderboard'), sb.rpc('fantasy_gws'), sb.rpc('fantasy_scoring_list')]);
  S.points = pts.data ?? [];
  S.market = market.data ?? [];
  S.curGw = (gws.data ?? []).filter(g => g.locks_at && new Date(g.locks_at) <= new Date()).map(g => g.gw).at(-1) ?? null;
  S.board = board.data ?? [];
  S.account = acc;
  if (acc) {
    const [{ data }, chips] = await Promise.all([sb.rpc('fantasy_my_team'), sb.rpc('fantasy_my_chips')]);
    S.team = data;
    S.chips = chips.data ?? {};
    S.name = data?.name ?? acc.display_name ?? '';
    const sq = data?.squad ?? [];
    S.squad = [1, 2, 3, 4, 5, 6].map(n => sq.find(x => x.slot === n)?.player_id ?? null);
    for (const x of sq) if (!byId(x.player_id)) S.market.push({ id: x.player_id, name: x.name, slug: x.slug, price: x.price, season: 0, last: 0 });
  }
}

// Money works like FPL: kept players stay at what you paid, sold players
// go back at today's price and new ones are bought at today's price.
const prevMap = () => new Map((S.team?.previous ?? []).map(x => [x.player_id, x]));
const bank = () => {
  const prev = prevMap(), now = new Set(S.squad.filter(Boolean));
  let b = Number(S.team?.bank_before ?? S.team?.budget ?? 0);
  for (const [id, x] of prev) if (!now.has(id)) b += Number(x.price);
  for (const id of now) if (!prev.has(id)) b -= Number(byId(id)?.price ?? 0);
  return Math.round(b * 10) / 10;
};
const sellValue = id => { const x = prevMap().get(id); return Number(x ? x.price : byId(id)?.price ?? 0); };
const changes = () => {
  if (!S.team || S.team.first_squad) return 0;
  const prev = prevMap();
  return S.squad.filter(id => id && !prev.has(id)).length;
};

function gain(id) {
  const x = prevMap().get(id);
  const d = x ? Math.round((Number(x.price) - Number(x.bought)) * 10) / 10 : 0;
  return d ? ` <span class="small ${d > 0 ? 'fx-up' : 'fx-down'}">(${d > 0 ? '+' : '−'}£${Math.abs(d).toFixed(1)}m)</span>` : '';
}

function squadHtml() {
  const t = S.team;
  if (!S.account) return `<section class="panel"><div class="fan-head"><h2>Your team</h2>${scoringButton}</div><p><a href="/account/?next=/fantasy/">Log in</a> to pick a team.</p></section>`;
  // Between PCs (over a break, say) the team still shows, as it stands. It
  // carries over, and changes open once the next PC or major is on the
  // calendar.
  if (!t?.next_gw) {
    const sq = t?.squad ?? [];
    return `<section class="panel"><div class="fan-head"><h2>Your team</h2>${scoringButton}</div>
      ${sq.length ? `${t.name ? `<p class="fx-team-name"><b>${esc(t.name)}</b></p>` : ''}
      <ol class="fx-squad fx-locked">${ROLES.map((role, i) => {
        const x = sq.find(y => y.slot === i + 1);
        return `<li class="fx-slot${i === 5 ? ' bench' : ''}">${photo(x?.slug, x?.name ?? '?')}
          <span class="fx-role"><b>${role.name}</b><span class="muted small">${role.note}</span></span>
          <span class="fx-who"><b>${esc(x?.name ?? 'Empty')}</b>${x ? ` <span class="muted">${money(x.price)}</span>` : ''}</span></li>`;
      }).join('')}</ol>
      <p class="small muted">Your team carries over. Changes open once the next PC is on the calendar.</p>`
      : '<p class="muted">Teams open once the next PC is on the calendar.</p>'}
    </section>`;
  }
  const left = bank();
  const ch = changes();
  const chips = S.chips ?? {};
  const onNow = Object.keys(chips).find(k => chips[k] === t.next_gw);
  const free = t.free ?? 1;
  const over = onNow !== 'wildcard' && ch > free;
  const slot = (id, i) => {
    const p = byId(id);
    const role = ROLES[i];
    const sel = S.pick === i ? ' picking' : '';
    const head = `<span class="fx-role"><b>${role.name}</b><span class="muted small">${role.note}</span></span>`;
    if (!id) {
      return `<li class="fx-slot empty${sel}${i === 5 ? ' bench' : ''}" data-slot="${i}">${photo(null, '+', 'fx-photo')}${head}
        <span class="muted small">${S.pick !== null && S.squad[S.pick] && S.pick !== i ? 'Move here' : 'Tap to pick'}</span></li>`;
    }
    // While someone is being moved, every other filled role offers a swap.
    const swapping = S.pick !== null && S.squad[S.pick] && S.pick !== i;
    return `<li class="fx-slot${sel}${swapping ? ' swap-target' : ''}${i === 5 ? ' bench' : ''}" data-slot="${i}">
      ${photo(p?.slug, p?.name)}
      ${head}
      <span class="fx-who"><b>${esc(p?.name ?? '?')}</b> <span class="muted">${money(p?.price)}${gain(id)}</span></span>
      <span class="fx-slot-btns">
        <button class="link" data-move="${i}">${S.pick === i ? 'Cancel' : swapping ? 'Swap here' : 'Move'}</button>
        <button class="link" data-drop="${i}" title="Remove">✕</button>
      </span></li>`;
  };
  return `<section class="panel">
    <div class="fan-head"><h2>Your team</h2>${scoringButton}</div>
    <label>Team name <input id="fx-name" maxlength="30" value="${esc(S.name)}"></label>
    <p class="small muted">Locks ${when(t.locks_at)}</p>
    ${S.pick !== null && S.squad[S.pick] ? `<p class="small fx-hint">Tap a role to move ${esc(byId(S.squad[S.pick])?.name ?? 'them')}, or another player to swap them round.</p>` : ''}
    <ol class="fx-squad">${S.squad.map(slot).join('')}</ol>
    <p class="small"><b class="${left < 0 ? 'error' : ''}">${money(left)}</b> in the bank
      ${t.first_squad ? '' : ` · ${ch} change${ch === 1 ? '' : 's'}${onNow === 'wildcard' ? ' (free, Wildcard)' : over ? `, <span class="error">only ${free} free this week</span>` : ` (${free} free)`}`}</p>
    <button class="primary" data-act="save">Save team</button>
    ${!t.first_squad && ch > 0 ? '<button class="link" data-act="cancel-changes">Cancel changes</button>' : ''}
    ${S.team?.name ? `<div class="fx-chips">${CHIPS.map(([k, name, note]) => {
      const used = chips[k];
      const active = used && used === t.next_gw;
      const state = active ? `<button class="link" data-chip-cancel="${k}">Cancel</button>`
        : used ? `<span class="muted small">Used ${esc(gwLabel(used))}</span>`
        : `<button class="small-pick odds-pick" data-chip-play="${k}"${onNow ? ' disabled' : ''}>Play</button>`;
      return `<div class="fx-chip${active ? ' on' : ''}${used && !active ? ' used' : ''}"><b>${name}</b><span class="muted small">${active ? 'On this week' : note}</span>${state}</div>`;
    }).join('')}</div>` : ''}
  </section>`;
}

function marketHtml() {
  // Pick % only arrives once at least 5 teams exist.
  const showPick = S.market.some(p => p.picked != null);
  const q = S.q.toLowerCase();
  const key = S.sort === 'picked' && !showPick ? 'price' : S.sort;
  const val = p => key === 'name' ? p.name : Number(p[key] ?? 0);
  const list = (q ? S.market.filter(p => p.name.toLowerCase().includes(q)) : [...S.market]).sort((a, b) => {
    const x = val(a), y = val(b);
    const c = key === 'name' ? x.localeCompare(y) : x - y;
    return c * S.dir || a.name.localeCompare(b.name);
  });
  const inSquad = new Set(S.squad.filter(Boolean));
  const full = S.squad.every(Boolean);
  // Tap a heading to sort by it, tap again to flip the order.
  const th = (k, label, cls = '', title = '') => `<th class="${cls}"${title ? ` title="${title}"` : ''}><button class="fx-sort${key === k ? ' on' : ''}" data-sort="${k}">${label}${key === k ? (S.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<section class="panel">
    <h2>Players</h2>
    <input id="fx-q" placeholder="Search players" value="${esc(S.q)}" autocomplete="off">
    ${S.market.length ? `<table class="lb-table fx-market"><thead><tr>${th('name', 'Player', 'l')}${th('price', 'Price')}${th('season', 'Pts')}${showPick ? th('picked', 'Pick', '', 'Share of teams that have them') : ''}<th></th></tr></thead>
    <tbody>${list.map(p => `<tr>
      <td class="l"><span class="fx-name">${photo(p.slug, p.name, 'fx-thumb')}${S.curGw ? ptsBtn(p.id, p.name, S.curGw, 0) : esc(p.name)}</span></td><td>${money(p.price)}</td><td title="Season points (last week ${p.last})">${p.season}</td>${showPick ? `<td>${p.picked}%</td>` : ''}
      <td>${S.account && S.team?.next_gw ? (inSquad.has(p.id) ? '<span class="muted small">In</span>'
        : `<button class="small-pick odds-pick" data-add="${p.id}"${full ? ' disabled' : ''}>Add</button>`) : ''}</td>
    </tr>`).join('')}</tbody></table>` : '<p class="muted">Prices aren\'t set yet.</p>'}
  </section>`;
}

function historyHtml() {
  const h = S.team?.history ?? [];
  if (!h.length) return '';
  return `<section class="panel"><h2>Your weeks</h2>${h.map(teamWeekHtml).join('')}</section>`;
}

// One week of a team: a row per player with their role, name and points.
// Tapping a row opens how they scored. A dash is a player who didn't play.
function teamRowsHtml(w) {
  // A team made after this week's deadline has nobody in it until next week.
  if (!w.starters?.length) return '<p class="muted small fx-rows-note">No team this week. They joined after the deadline.</p>';
  const tc = w.chip === 'triple_captain';
  const row = (id, slug, name, role, roleNo, pts, captainTc) => `<li><button class="fx-row" data-fxp="${id}" data-name="${esc(name)}" data-gw="${w.gw}" data-role="${roleNo}"${captainTc ? ' data-tc="1"' : ''}>
      ${photo(slug, name, 'fx-thumb')}
      <span class="fx-row-text"><span class="fx-row-role">${esc(role)}</span><span class="fx-row-name">${esc(name)}</span></span>
      <span class="fx-row-pts">${pts}</span></button></li>`;
  const benchRole = w.bench_came_on ? ROLES.findIndex(r => r.name === w.bench_role) + 1 : 0;
  return `<ul class="fx-rows">
    ${w.starters.map(s => row(s.player_id, s.slug, s.name, s.role, s.slot, s.played ? s.points : '–', s.slot === 1 && tc)).join('')}
    ${w.bench_name ? row(w.bench_player_id, w.bench_slug, w.bench_name,
        w.bench_came_on ? `Bench, on as ${w.bench_role}` : w.bench_boost ? 'Bench Boost' : 'Bench', benchRole,
        w.bench_came_on ? w.bench_points : w.bench_boost ? w.bench_boost : '–', w.bench_came_on && w.bench_role === 'Captain' && tc) : ''}
  </ul>
  ${w.chip || w.hits ? `<p class="muted small fx-rows-note">${w.chip ? `<span class="fx-chip-tag">${esc(CHIP_NAME[w.chip] ?? w.chip)}</span>` : ''}${w.hits ? ` −${w.hits} for changes` : ''}</p>` : ''}`;
}

// Your own weeks fold away under a heading each.
function teamWeekHtml(w) {
  return `<details class="fx-week"><summary><b>${gwLabel(w.gw)}</b> · ${w.total} points</summary>${teamRowsHtml(w)}</details>`;
}

function boardHtml() {
  return `<section class="panel">
    <h2>Leaderboard</h2>
    ${S.board.length ? `<div class="fx-board-scroll"><table class="lb-table"><thead><tr><th></th><th class="l">Team</th><th>Points</th></tr></thead>
      <tbody>${S.board.map((r, i) => `<tr class="${r.me ? 'me' : ''}">
        <td class="muted">${i + 1}</td>
        <td class="l"><button class="link" data-view="${r.user_id}">${esc(r.name)}</button><span class="muted small lb-play">${esc(r.manager)}</span></td>
        <td><b>${r.total}</b></td></tr>
        ${S.open === r.user_id && S.view ? `<tr class="lb-team"><td colspan="3">${teamRowsHtml(S.view)}</td></tr>` : ''}`).join('')}</tbody></table></div>`
      : '<p class="muted">No teams yet.</p>'}
  </section>`;
}

const scoringButton = '<button class="link" data-act="scoring">Explain the scoring</button>';

// A player's name that opens their points for the week. role: the slot they
// played in (1-5), or 0 for no role (the market list).
const ptsBtn = (id, name, gw, role, tc = false) => id
  ? `<button class="link fx-pts-link" data-fxp="${id}" data-gw="${gw}" data-role="${role}"${tc ? ' data-tc="1"' : ''}>${esc(name)}</button>`
  : esc(name);

// Which scoring line each count in a player's week belongs to.
const DETAIL_KEY = { wins: 'win', legs: 'leg', '140+': 't140', '180s': 't180', '100+ outs': 'out100', titles: 'title',
  '50+ avg': 'avg50', '60+ avg': 'avg60', '70+ avg': 'avg70', '80+ avg': 'avg80',
  '19-21 darters': 'd21', '16-18 darters': 'd18', '15 or under': 'd15' };

// How one player scored in a week: each line as count × points, then what
// their role added. Built from the same counts the totals use.
function breakdownHtml(w, role, tc) {
  const countOf = (d, key) => Number(Object.entries(d ?? {}).find(([k]) => DETAIL_KEY[k] === key)?.[1] ?? 0);
  // In the order the scoring table lists them.
  const lines = (d) => S.points.map(v => [v, countOf(d, v.key)]).filter(([, n]) => n)
    .map(([v, n]) => `<tr><td>${esc(v.label)}${n > 1 ? ` × ${n}` : ''}</td><td>${n * v.points}</td></tr>`).join('');
  const m = w?.main, e = w?.europa;
  const base = m?.points ?? 0;
  const extra = [];
  if (role === 1) extra.push([tc ? 'Captain, Triple Captain (×3)' : 'Captain (×2)', base * (tc ? 2 : 1)]);
  if (role === 2) extra.push(['Power Scorer: 140+ and 180s triple', 2 * (m?.power ?? 0)]);
  if (role === 3) extra.push(['Big Finisher: 100+ checkouts triple', 2 * (m?.finish ?? 0)]);
  if (role === 4) extra.push([`Dark Horse: upset wins triple${m?.detail?.['upset wins'] ? ` (${m.detail['upset wins']})` : ''}`, 2 * (m?.dark ?? 0)]);
  const europa = role === 5 || role === 0 ? e : null;
  const total = base + extra.reduce((t, [, v]) => t + v, 0) + (role === 5 ? e?.points ?? 0 : 0);
  if (!m && !europa) return '<p class="muted">No matches yet this week.</p>';
  return `<table class="fx-points"><tbody>
    ${m ? `${lines(m.detail) || '<tr><td class="muted">Nothing scored yet</td><td>0</td></tr>'}
      ${extra.length || europa ? `<tr><th>PCs and majors</th><th class="r">${base}</th></tr>` : ''}` : ''}
    ${extra.map(([l, v]) => `<tr><td>${esc(l)}</td><td>+${v}</td></tr>`).join('')}
    ${europa ? `<tr><th colspan="2">Europa${role === 0 ? ' (counts for a Europa Specialist)' : ''}</th></tr>${lines(europa.detail) || '<tr><td class="muted">Nothing scored</td><td>0</td></tr>'}` : ''}
    </tbody></table>
    <p class="fx-bd-total">Total <b>${total}</b></p>`;
}

// What scores what, in a window over the page. The values come from the
// database, where a super admin sets them.
const scoringHtml = () => `<dialog id="fx-scoring" class="fx-dialog">
  <div class="fx-dialog-head"><h2>Scoring</h2><button class="link" data-act="close-scoring" aria-label="Close">✕</button></div>
  <p class="small muted">PCs and majors count. Europa matches only count for your Europa Specialist.</p>
  <table class="fx-points"><tbody>${S.points.map(x => `<tr><td>${esc(x.label)}</td><td>${x.points}</td></tr>`).join('')}</tbody></table>
  <p class="small muted">Averages: highest band only, per match.</p>
  <h3>Roles</h3>
  <ul class="small fx-rules">
    <li><b>Captain</b>: all their points double.</li>
    <li><b>Power Scorer</b>: 180s and 140+ score triple.</li>
    <li><b>Big Finisher</b>: 100+ checkouts score triple.</li>
    <li><b>Dark Horse</b>: wins as the underdog score triple, legs included.</li>
    <li><b>Europa Specialist</b>: also scores for their Europa matches.</li>
    <li><b>Bench</b>: plays the role of the first starter who doesn't play that week.</li>
  </ul>
  <h3>Rules</h3>
  <ul class="small fx-rules">
    <li>Teams lock at 6pm on Monday, or earlier if a PC or major starts first. Next week opens straight after.</li>
    <li>You get one free change a week. An unused one carries over, so you can have up to two saved. You can't make more changes than you have free.</li>
    <li>Changes only count once the team locks. Until then you can cancel them for nothing.</li>
    <li>Prices move a little each week with form.</li>
  </ul>
  <h3>Chips</h3>
  <ul class="small fx-rules">
    <li><b>Triple Captain</b>: your captain scores x3 instead of x2.</li>
    <li><b>Bench Boost</b>: your bench player scores too, if all five starters play.</li>
    <li><b>Wildcard</b>: unlimited free changes that week.</li>
    <li>Each chip once a season, one a week. Cancel any time before the deadline.</li>
  </ul>
</dialog>`;

// Redrawing the page swaps all its HTML, which would jump back to the top,
// scroll the leaderboard box back to first place and close any open weeks.
// Note all three first and put them back after.
function render() {
  const y = window.scrollY;
  const boardTop = app.querySelector('.fx-board-scroll')?.scrollTop ?? 0;
  const openWeeks = [...app.querySelectorAll('details')].map(d => d.open);
  app.innerHTML = `${squadHtml()}${historyHtml()}${boardHtml()}${marketHtml()}${scoringHtml()}
    <dialog id="fx-player" class="fx-dialog">
      <div class="fx-dialog-head"><h2 class="fx-bd-name"></h2><button class="link" data-act="close-scoring" aria-label="Close">✕</button></div>
      <p class="muted small fx-bd-sub"></p>
      <div class="fx-bd-body"></div>
    </dialog>
    <dialog id="fx-picker" class="fx-dialog">
      <div class="fx-dialog-head"><h2 class="fx-pick-role"></h2><button class="link" data-act="close-scoring" aria-label="Close">✕</button></div>
      <input id="fx-pq" type="search" placeholder="Search players" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="search">
      <div class="fx-pick-list"></div>
    </dialog>`;
  fitBoard();
  app.querySelectorAll('details').forEach((d, i) => { if (openWeeks[i]) d.open = true; });
  const board = app.querySelector('.fx-board-scroll');
  if (board) board.scrollTop = boardTop;
  window.scrollTo(0, y);
}

// The leaderboard box is exactly as tall as the top ten; the rest scroll.
function fitBoard() {
  const box = app.querySelector('.fx-board-scroll');
  if (!box) return;
  const rows = box.querySelectorAll('tbody > tr');
  if (rows.length <= 10) { box.style.maxHeight = 'none'; return; }
  const top = box.getBoundingClientRect().top;
  box.style.maxHeight = `${Math.ceil(rows[9].getBoundingClientRect().bottom - top) + 1}px`;
}

app.addEventListener('input', e => {
  if (e.target.id === 'fx-name') { S.name = e.target.value; return; }
  if (e.target.id === 'fx-pq') {
    S.pq = e.target.value;
    app.querySelector('#fx-picker .fx-pick-list').innerHTML = pickerRows();
    return;
  }
  if (e.target.id === 'fx-q') {
    S.q = e.target.value;
    render();
    const box = app.querySelector('#fx-q');
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
});

// The player picker: a window with a search box, opened by tapping a role.
function pickerRows() {
  const slot = S.picker;
  const q = (S.pq ?? '').toLowerCase();
  const taken = new Set(S.squad.filter((id, i) => id && i !== slot));
  const room = bank() + (S.squad[slot] ? sellValue(S.squad[slot]) : 0);
  const list = S.market.filter(p => !q || p.name.toLowerCase().includes(q));
  if (!list.length) return '<p class="muted small">No one matches.</p>';
  return list.map(p => {
    const over = Number(p.price) > room;
    const off = taken.has(p.id) || over;
    return `<button class="fx-pick-row${off ? ' off' : ''}" data-pickp="${p.id}"${off ? ' disabled' : ''}>
      ${photo(p.slug, p.name, 'fx-thumb')}<span class="fx-pick-name">${esc(p.name)}</span>
      <span class="muted small">${taken.has(p.id) ? 'In team' : over ? 'Over budget' : `${p.picked != null ? `${p.picked}% · ` : ''}${p.season} pts`}</span>
      <b>${money(p.price)}</b></button>`;
  }).join('');
}

// On a phone the window fills the screen and sits above the keyboard, so
// the search box and the list stay in view while typing.
const touch = matchMedia('(pointer: coarse)').matches;
function fitPicker() {
  const d = app.querySelector('#fx-picker');
  if (d && window.visualViewport) d.style.setProperty('--vvh', `${Math.round(visualViewport.height)}px`);
}
window.visualViewport?.addEventListener('resize', fitPicker);
window.visualViewport?.addEventListener('scroll', () => { if (app.querySelector('#fx-picker[open]')) window.scrollTo(0, window.scrollY); });

function openPicker(slot) {
  S.picker = slot;
  S.pq = '';
  const d = app.querySelector('#fx-picker');
  d.querySelector('.fx-pick-role').textContent = ROLES[slot].name;
  d.querySelector('#fx-pq').value = '';
  d.querySelector('.fx-pick-list').innerHTML = pickerRows();
  fitPicker();
  d.showModal();
  d.querySelector('.fx-pick-list').scrollTop = 0;
  // Opening the keyboard straight away on a phone hides the list; let them
  // see it first and tap the search box if they want it.
  if (!touch) d.querySelector('#fx-pq').focus();
}

// Enter in the search box: pick the only match, or just put the keyboard away.
app.addEventListener('keydown', e => {
  if (e.target.id !== 'fx-pq' || e.key !== 'Enter') return;
  e.preventDefault();
  const rows = [...app.querySelectorAll('#fx-picker .fx-pick-row:not(.off)')];
  if (rows.length === 1) rows[0].click();
  else e.target.blur();
});

app.addEventListener('click', async e => {
  const sortBtn = e.target.closest('[data-sort]');
  if (sortBtn) {
    const k = sortBtn.dataset.sort;
    if (S.sort === k) S.dir = -S.dir;
    else { S.sort = k; S.dir = k === 'name' ? 1 : -1; }
    render();
    return;
  }
  // Picking a role: tap Move on a player, then tap the role they should go to.
  const li = e.target.closest('[data-slot]');
  const b = e.target.closest('button');
  if (li && !b) {
    const to = Number(li.dataset.slot);
    if (S.pick !== null && S.pick !== to) {
      [S.squad[S.pick], S.squad[to]] = [S.squad[to], S.squad[S.pick]];
      S.pick = null;
      render();
    } else {
      openPicker(to);   // choose (or replace) who plays this role
    }
    return;
  }
  if (!b) return;
  if (b.dataset.fxp) {
    const role = Number(b.dataset.role), d = app.querySelector('#fx-player');
    d.querySelector('.fx-bd-name').textContent = b.dataset.name ?? b.textContent;
    d.querySelector('.fx-bd-sub').textContent = `${gwLabel(b.dataset.gw)}${role ? ` · ${ROLES[role - 1].name}` : ''}`;
    d.querySelector('.fx-bd-body').innerHTML = '<p class="muted">Loading…</p>';
    d.showModal();
    const { data, error } = await sb.rpc('fantasy_player_week', { p_player: b.dataset.fxp, p_gw: b.dataset.gw });
    d.querySelector('.fx-bd-body').innerHTML = error ? `<p class="error">${esc(error.message)}</p>` : breakdownHtml(data, role, !!b.dataset.tc);
    return;
  }
  if (b.dataset.act === 'scoring') { app.querySelector('#fx-scoring')?.showModal(); return; }
  if (b.dataset.act === 'close-scoring') { b.closest('dialog')?.close(); return; }
  if (b.dataset.pickp) {
    S.squad[S.picker] = b.dataset.pickp;
    S.pick = null;
    app.querySelector('#fx-picker')?.close();
    render();
    return;
  }
  if (b.dataset.add) {
    const i = S.pick !== null && !S.squad[S.pick] ? S.pick : S.squad.indexOf(null);
    if (i < 0) { toast('Squad full'); return; }
    S.squad[i] = b.dataset.add;
    S.pick = null;
    render();
    return;
  }
  if (b.dataset.drop) {
    S.squad[Number(b.dataset.drop)] = null;
    S.pick = null;
    render();
    return;
  }
  if (b.dataset.move) {
    const i = Number(b.dataset.move);
    // A second player tapped while one is being moved: swap the two roles.
    if (S.pick !== null && S.pick !== i && S.squad[S.pick]) {
      [S.squad[S.pick], S.squad[i]] = [S.squad[i], S.squad[S.pick]];
      S.pick = null;
    } else {
      S.pick = S.pick === i ? null : i;
    }
    render();
    return;
  }
  if (b.dataset.view) {
    const u = b.dataset.view;
    if (S.open === u) { S.open = null; S.view = null; render(); return; }
    // Before the first deadline only a super admin gets an answer back.
    const gw = S.curGw ?? S.team?.next_gw;
    if (!gw) { toast('Teams are shown once the first week starts'); return; }
    const { data, error } = await sb.rpc('fantasy_team_view', { p_user: u, p_gw: gw });
    if (error) { toast(error.message); return; }
    S.open = u; S.view = data;
    render();
    return;
  }
  if (b.dataset.chipPlay || b.dataset.chipCancel) {
    const k = b.dataset.chipPlay || b.dataset.chipCancel;
    const play = !!b.dataset.chipPlay;
    if (play && !confirm(`Play ${CHIP_NAME[k]} this week? You can cancel it until the deadline.`)) return;
    b.disabled = true;
    const { error } = await sb.rpc(play ? 'fantasy_play_chip' : 'fantasy_cancel_chip', { p_chip: k });
    b.disabled = false;
    if (error) { toast(error.message); return; }
    toast(play ? `${CHIP_NAME[k]} on for this week` : `${CHIP_NAME[k]} cancelled`, false);
    await load();
    render();
    return;
  }
  if (b.dataset.act === 'cancel-changes') {
    if (!confirm('Go back to last week\'s team? This week\'s changes will be undone and cost nothing.')) return;
    b.disabled = true;
    const { error } = await sb.rpc('fantasy_cancel_changes');
    b.disabled = false;
    if (error) { toast(error.message); return; }
    toast('Changes cancelled', false);
    await load();
    render();
    return;
  }
  if (b.dataset.act === 'save') {
    if (S.squad.some(x => !x)) { toast('Fill all five roles and the bench'); return; }
    const ch = changes();
    const wild = (S.chips ?? {}).wildcard === S.team?.next_gw;
    const free = S.team?.free ?? 1;
    if (!S.team?.first_squad && ch > free && !wild) { toast(`You only have ${free} free change${free === 1 ? '' : 's'} this week`); return; }
    b.disabled = true;
    const { data, error } = await sb.rpc('fantasy_save', { p_name: S.name, p_players: S.squad });
    b.disabled = false;
    if (error) { toast(error.message); return; }
    toast('Team saved', false);
    await load();
    render();
  }
});

load().then(render, err => { app.innerHTML = `<p class="error">${esc(err.message)}</p>`; });
