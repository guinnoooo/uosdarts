// Stats: every player ranked on every stat from live-scored matches, for
// any stretch of time. Leaders shows the top five on each
// stat, Table ranks everyone on whichever stat you sort by, and Compare puts
// two players side by side. Friendlies are left out unless you turn them on.

import { sb, esc } from '../db.js';

const app = document.getElementById('app');
const SEASON = app.dataset.season;
let YAML = {};
try {
  YAML = JSON.parse(document.getElementById('yaml-players')?.textContent || '{}') ?? {};
  if (typeof YAML === 'string') YAML = JSON.parse(YAML);   // if the page wrote it as a string
} catch { YAML = {}; }

const PERIODS = [['all', 'All time'], ['season', 'This season'], ['91', '3 months'], ['30', '1 month'], ['14', '2 weeks'], ['7', '1 week']];
const MINS = [0, 5, 10, 25, 50, 100];

// Every stat. v works it out from a row; lower means smaller is better;
// fmt is how it shows. Rates need at least a few legs to mean anything, so
// the min legs filter applies to everyone.
const ratio = (a, b, k = 100) => b ? a / b * k : null;
const f2 = v => v == null ? '–' : Number(v).toFixed(2);
const f1 = v => v == null ? '–' : Number(v).toFixed(1);
const pc = v => v == null ? '–' : `${Number(v).toFixed(1)}%`;
const n0 = v => v == null ? '–' : Number(v).toLocaleString('en-GB');
const M = [
  // Scoring
  { k: 'avg', g: 'scoring', l: '3-dart average', s: 'Avg', v: r => r.avg, fmt: f2 },
  { k: 'first9', g: 'scoring', l: 'First 9 average', s: 'F9', v: r => r.first9, fmt: f2 },
  { k: 'best_match', g: 'scoring', l: 'Best match average', s: 'Best', v: r => r.best_match, fmt: f2 },
  { k: 'tons', g: 'scoring', l: '100+ visits', s: '100+', v: r => (r.c100 ?? 0) + (r.c140 ?? 0) + (r.c180 ?? 0), fmt: n0 },
  { k: 'c140p', g: 'scoring', l: '140+ visits', s: '140+', v: r => (r.c140 ?? 0) + (r.c180 ?? 0), fmt: n0 },
  { k: 'c180', g: 'scoring', l: '180s', s: '180s', v: r => r.c180 ?? 0, fmt: n0 },
  { k: 's100pct', g: 'scoring', l: '100+ visit %', s: '100+%', v: r => ratio(r.s100, r.svis), fmt: pc, note: 'Of scoring visits (left 51 or more)' },
  { k: 's140pct', g: 'scoring', l: '140+ visit %', s: '140+%', v: r => ratio(r.s140, r.svis), fmt: pc, note: 'Of scoring visits' },
  { k: 'tons_leg', g: 'scoring', l: '100+ visits per leg', s: 'Tons/leg', v: r => ratio((r.c100 ?? 0) + (r.c140 ?? 0) + (r.c180 ?? 0), r.legs, 1), fmt: v => v == null ? '–' : Number(v).toFixed(2) },
  { k: 'c180_leg', g: 'scoring', l: 'Legs with a 180', s: '180 legs%', v: r => ratio(r.legs180, r.legs_live ?? r.legs), fmt: pc },
  // Legs
  { k: 'legs', g: 'legs', l: 'Legs played', s: 'Legs', v: r => r.legs ?? 0, fmt: n0 },
  { k: 'legs_won', g: 'legs', l: 'Legs won', s: 'Won', v: r => r.legs_won ?? 0, fmt: n0 },
  { k: 'leg_pct', g: 'legs', l: 'Leg win %', s: 'Leg%', v: r => ratio(r.legs_won, r.legs), fmt: pc },
  { k: 'hold_pct', g: 'legs', l: 'Hold %', s: 'Hold%', v: r => ratio(r.held, r.held_of), fmt: pc, note: 'Legs won when throwing first' },
  { k: 'break_pct', g: 'legs', l: 'Break %', s: 'Break%', v: r => ratio(r.broke, r.broke_of), fmt: pc, note: 'Legs won when throwing second' },
  { k: 'best_leg', g: 'legs', l: 'Best leg', s: 'Best leg', v: r => r.best_leg, fmt: v => v == null ? '–' : `${v} darts`, lower: true, note: 'Fewest darts to win a leg of 501' },
  { k: 'dtw', g: 'legs', l: 'Darts per leg won', s: 'Darts', v: r => r.dtw, fmt: f1, lower: true, note: 'Legs of 501' },
  { k: 'l15', g: 'legs', l: '15 darters or better', s: '≤15', v: r => r.l15 ?? 0, fmt: n0 },
  { k: 'l18', g: 'legs', l: '18 darters or better', s: '≤18', v: r => r.l18 ?? 0, fmt: n0 },
  { k: 'l21', g: 'legs', l: 'Sheet legs (21 darts or fewer)', s: '≤21', v: r => r.l21 ?? 0, fmt: n0 },
  { k: 'l21pct', g: 'legs', l: 'Sheet leg %', s: '≤21%', v: r => ratio(r.l21_live ?? r.l21, r.legs_won_live ?? r.legs_won), fmt: pc, note: 'Of legs won' },
  // Checkouts
  { k: 'co_pct', g: 'checkout', l: 'Checkout %', s: 'CO%', v: r => r.co_pct, fmt: pc, note: 'Legs won per dart at a double' },
  { k: 'dad_per', g: 'checkout', l: 'Darts at a double per checkout', s: 'DaD', v: r => r.dad_per, fmt: f1, lower: true },
  { k: 'hico', g: 'checkout', l: 'Highest checkout', s: 'High', v: r => r.hico, fmt: n0 },
  { k: 'co100', g: 'checkout', l: '100+ checkouts', s: '100+ CO', v: r => r.co100 ?? 0, fmt: n0 },
  { k: 'avgco', g: 'checkout', l: 'Average checkout', s: 'Avg CO', v: r => r.avgco, fmt: f1 },
  // Matches
  { k: 'played', g: 'matches', l: 'Matches played', s: 'Played', v: r => r.played ?? 0, fmt: n0 },
  { k: 'won', g: 'matches', l: 'Matches won', s: 'Won', v: r => r.won ?? 0, fmt: n0 },
  { k: 'match_pct', g: 'matches', l: 'Match win %', s: 'Win%', v: r => ratio(r.won, r.played), fmt: pc },
  { k: 'events', g: 'matches', l: 'Events played', s: 'Events', v: r => r.events ?? 0, fmt: n0 },
  { k: 'opponents', g: 'matches', l: 'Different opponents', s: 'Opps', v: r => r.opponents ?? 0, fmt: n0 },
  // Honours
  { k: 'pts', g: 'honours', l: 'OoM points', s: 'Points', v: r => r.pts ?? 0, fmt: n0 },
  { k: 'titles', g: 'honours', l: 'Titles', s: 'Titles', v: r => r.titles ?? 0, fmt: n0 },
  { k: 'finals', g: 'honours', l: 'Finals reached', s: 'Finals', v: r => r.finals ?? 0, fmt: n0 },
];
const BY = Object.fromEntries(M.map(m => [m.k, m]));
const GROUPS = [['scoring', 'Scoring'], ['legs', 'Legs'], ['checkout', 'Checkouts'], ['matches', 'Matches'], ['honours', 'Honours']];
const LEADERS = ['avg', 'first9', 'best_match', 'c180', 'tons', 's100pct', 'leg_pct', 'hold_pct', 'break_pct', 'best_leg', 'dtw', 'l21',
  'co_pct', 'hico', 'co100', 'match_pct', 'won', 'pts', 'titles'];

// What's picked, kept in the address so a view can be shared.
const q = new URLSearchParams(location.search);
const S = {
  view: ['leaders', 'table', 'compare'].includes(q.get('view')) ? q.get('view') : 'leaders',
  period: PERIODS.some(([k]) => k === q.get('period')) ? q.get('period') : 'season',
  min: MINS.includes(Number(q.get('min'))) && q.get('min') !== null ? Number(q.get('min')) : 10,
  sort: BY[q.get('sort')] ? q.get('sort') : 'avg',
  dir: q.get('dir') === 'worst' ? 'worst' : 'best',
  fr: q.get('fr') === 'in' ? 'in' : 'out',
  pc: q.get('pc') === 'only' ? 'only' : 'all',
  group: GROUPS.some(([k]) => k === q.get('group')) ? q.get('group') : 'scoring',
  a: q.get('a') || '', b: q.get('b') || '',
};
const cache = new Map();

function saveUrl() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(S)) if (v !== '' && v != null) p.set(k, v);
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

async function load() {
  const key = `${S.period}|${S.fr}|${S.pc}`;
  if (cache.has(key)) return cache.get(key);
  // PCs only leaves friendlies out anyway, so the friendlies filter hides.
  const args = { p_kind: S.pc === 'only' ? 'pc' : S.fr === 'in' ? 'all' : 'competitive' };
  if (S.period === 'season') args.p_season = SEASON;
  else if (S.period !== 'all') args.p_days = Number(S.period);
  const { data, error } = await sb.rpc('stats_table', args);
  if (error) throw error;
  const rows = data ?? [];
  // All time and this season also count what players did before live
  // scoring (this season's early PCs), kept in their yaml files, as their
  // profiles do: 180s, 100+ checkouts, sheet legs and a best checkout.
  if (S.period === 'all' || S.period === 'season') rows.forEach(r => {
    const y = YAML[r.slug];
    if (!y) return;
    r.c180 = (r.c180 ?? 0) + (Number(y.hit_180s) || 0);
    r.co100 = (r.co100 ?? 0) + (Number(y.checkouts_100_plus) || 0);
    r.l21_live = r.l21;   // Sheet leg % only uses legs scored live
    r.l21 = (r.l21 ?? 0) + (Number(y.sheet_legs) || 0);
    const h = Number(y.high_checkout) || 0;
    if (h > (r.hico ?? 0)) r.hico = h;
  });
  cache.set(key, rows);
  return rows;
}

// Ranked on one stat, best first, with ties sharing a place. Players with
// nothing for it go to the bottom unranked.
function ranked(rows, m) {
  const withV = rows.map(r => ({ r, v: m.v(r) }));
  const has = withV.filter(x => x.v != null && Number.isFinite(x.v)).sort((x, y) => m.lower ? x.v - y.v : y.v - x.v);
  let place = 0;
  has.forEach((x, i) => { if (i === 0 || x.v !== has[i - 1].v) place = i + 1; x.rank = place; });
  return [...has, ...withV.filter(x => x.v == null || !Number.isFinite(x.v))];
}

const chips = (name, list, cur) => `<div class="chips st-chips" role="group" data-set="${name}">${list.map(([k, l]) =>
  `<button type="button" class="chip${String(k) === String(cur) ? ' on' : ''}" data-v="${k}" aria-pressed="${String(k) === String(cur)}">${l}</button>`).join('')}</div>`;
const who = r => `<a href="/player/?p=${encodeURIComponent(r.slug)}">${esc(r.name)}</a>`;

function controlsHtml() {
  return `<div class="st-controls">
    <div class="st-tabs" role="tablist">${[['leaders', 'Leaders'], ['table', 'Table'], ['compare', 'Compare']].map(([k, l]) =>
      `<button type="button" role="tab" class="st-tab${S.view === k ? ' on' : ''}" data-view="${k}" aria-selected="${S.view === k}">${l}</button>`).join('')}</div>
    <div class="st-filter"><span class="st-label">Time</span>${chips('period', PERIODS, S.period)}</div>
    <div class="st-filter"><span class="st-label">Matches</span>${chips('pc', [['all', 'All'], ['only', 'PCs only']], S.pc)}</div>
    ${S.pc === 'only' ? '' : `<div class="st-filter"><span class="st-label">Friendlies</span>${chips('fr', [['out', 'Exclude'], ['in', 'Include']], S.fr)}</div>`}
    <div class="st-filter"><span class="st-label">Min legs</span>${chips('min', MINS.map(n => [n, n ? `${n}+` : 'Any']), S.min)}</div>
  </div>`;
}

function leadersHtml(rows) {
  return `<div class="st-leaders">${LEADERS.map(k => {
    const m = BY[k];
    const top = ranked(rows, m).filter(x => x.rank).slice(0, 5);
    if (!top.length || (!m.lower && !top[0].v)) return '';
    return `<section class="st-card">
      <button type="button" class="st-card-head" data-sort="${k}"><b>${m.l}</b><span>All ›</span></button>
      ${m.note ? `<p class="st-note">${m.note}</p>` : ''}
      <ol>${top.map((x, i) => `<li class="${i ? '' : 'first'}"><span class="st-rank">${x.rank}</span><span class="st-name">${who(x.r)}</span><b>${m.fmt(x.v)}</b></li>`).join('')}</ol>
    </section>`;
  }).join('')}</div>`;
}

function tableHtml(rows) {
  const m = BY[S.sort];
  // Columns stay in the same order whatever you sort by; the sorted one is
  // highlighted, and scrolled into view on a phone (showSorted).
  const cols = M.filter(c => c.g === S.group);
  // Best first, or worst first after a second tap. Ranks stay the same
  // either way, and players with nothing for the stat stay at the bottom.
  let list = ranked(rows, m);
  if (S.dir === 'worst') { const has = list.filter(x => x.rank); list = [...has.reverse(), ...list.filter(x => !x.rank)]; }
  const arrow = S.dir === 'worst' ? ' ▲' : ' ▼';
  return `${chips('group', GROUPS, S.group)}
    <div class="st-sortline">
      <span class="st-label">Sort by</span>
      <select data-sortsel aria-label="Sort by">${GROUPS.map(([g, gl]) => `<optgroup label="${gl}">${M.filter(c => c.g === g).map(c =>
        `<option value="${c.k}"${c.k === S.sort ? ' selected' : ''}>${c.l}</option>`).join('')}</optgroup>`).join('')}</select>
      <button type="button" class="st-dir" data-dir>${S.dir === 'worst' ? 'Worst first' : 'Best first'}${arrow}</button>
    </div>
    ${m.note ? `<p class="st-note st-sortnote">${m.l}: ${m.note.toLowerCase()}</p>` : ''}
    <div class="st-scroll"><table class="st-table">
      <thead><tr><th class="st-rk">#</th><th class="st-pl l">Player</th>
        ${cols.map(c => `<th class="${c.k === m.k ? 'on' : ''}" data-sort="${c.k}" title="${esc(c.l)}">${c.s}${c.k === m.k ? arrow : ''}</th>`).join('')}</tr></thead>
      <tbody>${list.map(x => `<tr${x.rank && x.rank <= 3 ? ' class="top"' : ''}>
        <td class="st-rk">${x.rank ?? '–'}</td><td class="st-pl l">${who(x.r)}</td>
        ${cols.map(c => `<td class="${c.k === m.k ? 'on' : ''}">${c.fmt(c.v(x.r))}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">${list.length} players. Tap a column to sort by it, and again to flip it.</p>`;
}

function compareHtml(rows) {
  const byName = [...rows].sort((x, y) => x.name.localeCompare(y.name));
  const pick = (k, cur) => `<select data-cmp="${k}" aria-label="Player ${k === 'a' ? 1 : 2}"><option value="">Pick a player…</option>
    ${byName.map(r => `<option value="${esc(r.slug)}"${r.slug === cur ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>`;
  const A = rows.find(r => r.slug === S.a), B = rows.find(r => r.slug === S.b);
  let body = '<p class="muted">Pick two players to compare them on every stat.</p>';
  if (A && B) {
    body = GROUPS.map(([g, gl]) => `<h3 class="st-cmp-group">${gl}</h3>
      <div class="st-cmp-rows">${M.filter(m => m.g === g).map(m => {
        const list = ranked(rows, m);
        const rk = r => list.find(x => x.r === r)?.rank;
        const a = m.v(A), b = m.v(B);
        const better = a == null || b == null || a === b ? 0 : (m.lower ? a < b : a > b) ? 1 : 2;
        const top = Math.max(Math.abs(a ?? 0), Math.abs(b ?? 0)) || 1;
        // For lower-is-better stats the bar is the other way round: shorter
        // is better, so the bars show how good, not how big.
        const len = v => v == null ? 0 : m.lower ? Math.max(8, (Math.min(a ?? Infinity, b ?? Infinity) / v) * 100) : Math.max(0, v / top * 100);
        return `<div class="st-cmp-row">
          <div class="st-cmp-val a${better === 1 ? ' win' : ''}"><b>${m.fmt(a)}</b>${rk(A) ? `<small>#${rk(A)}</small>` : ''}<i style="width:${len(a).toFixed(1)}%"></i></div>
          <div class="st-cmp-label">${m.l}</div>
          <div class="st-cmp-val b${better === 2 ? ' win' : ''}"><b>${m.fmt(b)}</b>${rk(B) ? `<small>#${rk(B)}</small>` : ''}<i style="width:${len(b).toFixed(1)}%"></i></div>
        </div>`;
      }).join('')}</div>`).join('');
  } else if ((S.a && !A) || (S.b && !B)) {
    body = '<p class="muted">One of those players has nothing for these filters. Try a longer time or lower min legs.</p>';
  }
  return `<div class="st-cmp-pick">${pick('a', S.a)}<span class="muted">v</span>${pick('b', S.b)}</div>${body}`;
}

let gen = 0;
async function render() {
  const g = ++gen;
  saveUrl();
  const body = app.querySelector('[data-st-body]');
  if (body) body.classList.add('st-loading');
  else app.innerHTML = `${controlsHtml()}<div data-st-body><p class="muted">Loading…</p></div>`;
  let rows;
  try { rows = await load(); } catch (err) {
    if (g === gen) app.querySelector('[data-st-body]').innerHTML = `<p class="error">${esc(err.message ?? String(err))}</p>`;
    return;
  }
  if (g !== gen) return;
  rows = rows.filter(r => (r.legs ?? 0) >= S.min);
  app.querySelector('.st-controls').outerHTML = controlsHtml();
  const el = app.querySelector('[data-st-body]');
  el.classList.remove('st-loading');
  const scroll = app.querySelector('.st-scroll')?.scrollLeft ?? 0;
  el.innerHTML = !rows.length ? '<p class="muted">Nobody has played enough legs for these filters.</p>'
    : S.view === 'leaders' ? leadersHtml(rows) : S.view === 'table' ? tableHtml(rows) : compareHtml(rows);
  showSorted(scroll);
}

// Keeps the table where it was scrolled, unless the sorted column is out of
// sight past the player names, then scrolls just enough to show it.
function showSorted(left) {
  const box = app.querySelector('.st-scroll');
  const th = box?.querySelector('th.on');
  if (!th) return;
  box.scrollLeft = left;
  const name = box.querySelector('th.st-pl');
  const from = box.scrollLeft + (name ? name.offsetLeft + name.offsetWidth : 0);
  const to = box.scrollLeft + box.clientWidth;
  if (th.offsetLeft < from) box.scrollLeft = th.offsetLeft - (name ? name.offsetLeft + name.offsetWidth : 0);
  else if (th.offsetLeft + th.offsetWidth > to) box.scrollLeft = th.offsetLeft + th.offsetWidth - box.clientWidth;
}

app.addEventListener('click', e => {
  const tab = e.target.closest('[data-view]');
  if (tab) { S.view = tab.dataset.view; render(); return; }
  const chip = e.target.closest('[data-set] [data-v]');
  if (chip) {
    const set = chip.closest('[data-set]').dataset.set;
    S[set] = set === 'min' ? Number(chip.dataset.v) : chip.dataset.v;
    if (set === 'group' && !M.some(m => m.g === S.group && m.k === S.sort)) S.sort = M.find(m => m.g === S.group).k;
    render();
    return;
  }
  if (e.target.closest('[data-dir]')) { S.dir = S.dir === 'worst' ? 'best' : 'worst'; render(); return; }
  const sort = e.target.closest('[data-sort]');
  if (sort) {
    // Tapping the column already sorted on flips it to worst first and back.
    S.dir = sort.matches('th') && sort.dataset.sort === S.sort && S.view === 'table' ? (S.dir === 'worst' ? 'best' : 'worst') : 'best';
    S.sort = sort.dataset.sort;
    S.group = BY[S.sort].g;
    S.view = 'table';
    render();
    if (sort.closest('.st-card')) app.scrollIntoView({ behavior: 'smooth' });
  }
});
app.addEventListener('change', e => {
  if (e.target.matches('[data-sortsel]')) { S.sort = e.target.value; S.group = BY[S.sort].g; S.dir = 'best'; render(); }
  if (e.target.matches('[data-cmp]')) { S[e.target.dataset.cmp] = e.target.value; render(); }
});

render();
