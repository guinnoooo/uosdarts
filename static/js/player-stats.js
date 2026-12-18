// Everything the site knows about how a player has done: season stats,
// scoring and legs from live-scored matches, order of merit points and
// average by event as charts, every event this season, recent matches and
// honours. Drawn into a profile's Advanced Stats section, with a filter for
// just the last week, 2 weeks, month or 3 months.

import { sb, esc } from './db.js';
import { honoursFor, honoursHtml } from './history.js';

const REACHED = { winner: 'Winner', final: 'Final', semi: 'Semis', quarter: 'Quarters', last_16: 'Last 16',
  last_32: 'Last 32', last_64: 'Last 64', group: 'Groups' };
const reached = r => REACHED[r] ?? (r ? String(r).replace(/_/g, ' ') : '');
const day = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
const num = v => (v === null || v === undefined || v === '') ? '–' : v;
const KIND = { pc: 'PC', major: 'Major', event: 'Event', external: 'Away' };

const legPct = a => a && (a.legs_won + a.legs_lost) ? `${(a.legs_won / (a.legs_won + a.legs_lost) * 100).toFixed(1)}%` : '–';

// adv is the scoring breakdown when it's already here (a time filter);
// otherwise Leg win % fills in when it loads.
function statsHtml(d, slug, YAML, adv) {
  const y = YAML[slug] ?? {};
  const s = d.stats ?? {};
  const c = d.career ?? {};
  // Counts from before live scoring sit in the player's yaml file, and so
  // does a best checkout hit before then (high_checkout).
  const plus = (k) => (Number(y[k]) || 0) + (Number(s[k]) || 0);
  const tile = (label, value, note = '') => `<div class="pp-tile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  return `<div class="pp-tiles">
    ${tile('Average', num(c.avg))}
    ${tile('First 9', num(c.first9))}
    ${tile('Doubles', num(c.dbl_pct))}
    ${tile('180s', plus('hit_180s'))}
    ${tile('100+ outs', plus('checkouts_100_plus'))}
    ${tile('High out', num(Math.max(Number(y.high_checkout) || 0, Number(s.high_checkout) || 0) || s.high_checkout))}
    ${tile('Sheet legs', plus('sheet_legs'))}
    ${tile('PC wins', num(s.pc_wins ?? y.pc_wins), s.pc_best && s.pc_best !== 'Winner' ? `Best: ${esc(s.pc_best)}` : '')}
    <div class="pp-tile"><span>Leg win %</span><b data-leg-pct>${adv ? legPct(adv) : '…'}</b></div>
  </div>`;
}

// Their average at each event this season, oldest first, with the season
// average as a dashed line. One series, so no legend: the heading names it.
function chartHtml(events, seasonAvg) {
  const pts = events.filter(e => e.avg != null && e.day).map(e => ({ ...e, avg: Number(e.avg) }));
  if (pts.length < 2) return '';
  // Drawn at the width it's shown at, so the labels stay readable on a phone.
  const W = Math.max(300, Math.min(760, (document.getElementById('app')?.clientWidth || 640) - 40)), H = 220, L = 30, R = 8, T = 14, B = 24;
  const vals = pts.map(p => p.avg).concat(seasonAvg ? [Number(seasonAvg)] : []);
  const lo = Math.floor((Math.min(...vals) - 3) / 5) * 5, hi = Math.ceil((Math.max(...vals) + 3) / 5) * 5;
  const x = i => L + (pts.length === 1 ? 0 : i * (W - L - R) / (pts.length - 1));
  const y = v => T + (hi - v) * (H - T - B) / (hi - lo || 1);
  const ticks = [];
  for (let v = lo; v <= hi; v += (hi - lo > 30 ? 10 : 5)) ticks.push(v);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.avg).toFixed(1)}`).join('');
  const sa = seasonAvg ? Number(seasonAvg) : null;
  return `<figure class="pp-chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average at each event this season">
      ${ticks.map(v => `<g><line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pp-grid"/>
        <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="pp-axis">${v}</text></g>`).join('')}
      ${sa ? `<line x1="${L}" x2="${W - R}" y1="${y(sa)}" y2="${y(sa)}" class="pp-ref"/>
        <text x="${L + 4}" y="${y(sa) - 5}" class="pp-axis">Overall ${sa.toFixed(1)}</text>` : ''}
      <path d="${line}" class="pp-line"/>
      ${pts.map((p, i) => `<g class="pp-pt" tabindex="0" data-i="${i}">
        <circle cx="${x(i)}" cy="${y(p.avg)}" r="12" class="pp-hit"/>
        <circle cx="${x(i)}" cy="${y(p.avg)}" r="4.5" class="pp-dot"/>
        <title>${esc(p.name)}: ${p.avg.toFixed(2)}</title></g>`).join('')}
      <text x="${L}" y="${H - 6}" class="pp-axis">${esc(day(pts[0].day))}</text>
      <text x="${W - R}" y="${H - 6}" text-anchor="end" class="pp-axis">${esc(day(pts.at(-1).day))}</text>
    </svg>
    <figcaption class="pp-tip small muted">Tap a point to see the event.</figcaption>
  </figure>`;
}

// Their order of merit points building up through the season, a week at a
// time from the first OoM event, so a week with no points shows as a flat
// step and a hollow dot.
const DAY = 86400000;
const monday = d => { const t = new Date(`${String(d).slice(0, 10)}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.getTime(); };
function oomWeeks(events, from, to) {
  const dated = events.filter(e => Number(e.points) > 0 && e.day);
  if (!dated.length) return [];
  const start = monday(from ?? dated.map(e => e.day).sort()[0]);
  // Up to the latest week anyone scored points, so a PC they missed still shows.
  const end = Math.max(monday(to ?? dated.map(e => e.day).sort().at(-1)), ...dated.map(e => monday(e.day)));
  const weeks = [];
  let total = events.filter(e => Number(e.points) > 0 && !e.day).reduce((t, e) => t + Number(e.points), 0);
  for (let w = start; w <= end; w += 7 * DAY) {
    const inWeek = dated.filter(e => monday(e.day) === w);
    const pts = inWeek.reduce((t, e) => t + Number(e.points), 0);
    total += pts;
    weeks.push({ w, pts, total, names: inWeek.map(e => e.name), won: inWeek.filter(e => e.reached === 'winner').map(e => e.name) });
  }
  return weeks;
}
function oomHtml(events, oom, from, to) {
  const wk = oomWeeks(events, from, to);
  if (!wk.length || !wk.at(-1).total) return '';
  const W = Math.max(300, Math.min(760, (document.getElementById('app')?.clientWidth || 640) - 40)), H = 220, L = 46, R = 12, T = 14, B = 24;
  const top = wk.at(-1).total;
  const step = top > 4000 ? 1000 : top > 1600 ? 500 : 200;
  const hi = Math.ceil((top * 1.08) / step) * step;
  const x = i => L + (i + 1) * (W - L - R) / wk.length;   // the line starts from zero a week earlier
  const y = v => T + (hi - v) * (H - T - B) / (hi || 1);
  const ticks = [];
  for (let v = 0; v <= hi; v += step) ticks.push(v);
  const line = `M${L},${y(0)}` + wk.map((p, i) => `L${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join('');
  const label = i => new Date(wk[i].w).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `<figure class="pp-chart" data-chart="oom">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Order of merit points week by week">
      ${ticks.map(v => `<g><line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pp-grid"/>
        <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="pp-axis">${v.toLocaleString('en-GB')}</text></g>`).join('')}
      ${wk.map((p, i) => `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" class="pp-grid pp-week"/>`).join('')}
      <path d="${line}" class="pp-line"/>
      ${wk.map((p, i) => `<g class="pp-pt" tabindex="0" data-i="${i}">
        <circle cx="${x(i)}" cy="${y(p.total)}" r="12" class="pp-hit"/>
        <circle cx="${x(i)}" cy="${y(p.total)}" r="4.5" class="${p.pts ? 'pp-dot' : 'pp-dot pp-none'}"/>
        <title>w/c ${label(i)}: ${p.pts ? `+${p.pts}` : 'no points'}</title></g>`).join('')}
      <text x="${x(0)}" y="${H - 6}" text-anchor="middle" class="pp-axis">${esc(label(0))}</text>
      <text x="${W - R}" y="${H - 6}" text-anchor="end" class="pp-axis">${esc(label(wk.length - 1))}</text>
    </svg>
    <figcaption class="pp-tip small muted">${top.toLocaleString('en-GB')} points${oom ? ` · #${oom.rank} on the OoM` : ''}</figcaption>
  </figure>`;
}

// Advanced stats: from every leg scored live on the site, loaded the first
// time the box is opened. Visit bands only count scoring visits (left 51 or
// more, or a 100+ that wasn't a checkout; never a bust) and count upwards, so
// a 180 is also a 140+ and a 100+.
const pct = (n, of) => of ? `${(n / of * 100).toFixed(1)}%` : '–';
let dtwBars = [];
let legsShown = { won: true, lost: true };   // which towers the chart shows

function advancedHtml(a) {
  if (!a?.legs) return '<p class="muted small">No live-scored legs yet.</p>';
  const tile = (label, value, note = '') => `<div class="pp-tile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  // Legs of 501 won in that many darts or fewer.
  const dtw = (a.dtw ?? []).map(([d, n]) => [Number(d), Number(n)]);
  const won = dtw.reduce((t, [, n]) => t + n, 0);
  const within = max => { const n = dtw.filter(([d]) => d <= max).reduce((t, [, c]) => t + c, 0); return tile(`Legs in ≤${max} darts`, pct(n, won)); };
  return `<div class="pp-adv-cols">
      <div>
        ${tile('180 visits', pct(a.v180, a.visits))}
        ${tile('140+ visits', pct(a.v140, a.visits))}
        ${tile('100+ visits', pct(a.v100, a.visits))}
      </div>
      <div>${within(18)}${within(21)}${within(24)}</div>
    </div>
    <h3 class="honours-head pp-sub">Darts to win a leg</h3>
    <div class="pp-legs" data-legs-chart>${legsHtml(a)}</div>`;
}

// How many darts each 501 leg took to win: legs they won in gold (their
// darts), and legs they lost in red (the darts the winner took, so you can
// see what they're losing to),
// one bar per dart count up to 50 with everything over 50 at the end. Both
// can show at once: the shorter tower of each pair is drawn in front.
function legsHtml(a) {
  const map = rows => new Map((rows ?? []).map(([d, n]) => [Number(d), Number(n)]));
  const W_ = map(a.dtw), L_ = map(a.dtl);
  const show = legsShown;
  const toggles = `<div class="chips pp-legs-keys" role="group" aria-label="Show legs">
      <button type="button" class="chip pp-key-won${show.won ? ' on' : ''}" data-legs="won" aria-pressed="${show.won}"><i></i>Won</button>
      <button type="button" class="chip pp-key-lost${show.lost ? ' on' : ''}" data-legs="lost" aria-pressed="${show.lost}"><i></i>Lost</button></div>
    <p class="small muted pp-legs-how">Gold is legs they won, red is legs they lost.</p>`;
  const keys = [...(show.won ? W_.keys() : []), ...(show.lost ? L_.keys() : [])];
  const sum = m => [...m.values()].reduce((t, n) => t + n, 0);
  const mean = m => sum(m) ? [...m].reduce((t, [d, n]) => t + d * n, 0) / sum(m) : null;
  const line = [show.won && sum(W_) ? `${sum(W_)} won, ${mean(W_).toFixed(1)} darts on average` : null,
    show.lost && sum(L_) ? `${sum(L_)} lost, ${mean(L_).toFixed(1)} darts on average` : null].filter(Boolean).join('. ');
  if (!keys.length) return `${toggles}<p class="small muted">${show.won || show.lost ? 'No legs of 501 yet.' : 'Pick won or lost legs to show.'}</p>`;
  const lo = 9;   // the axis always runs 9 to 51+, so charts line up
  dtwBars = [];
  const over = m => [...m].filter(([d]) => d > 50).reduce((t, [, n]) => t + n, 0);
  for (let d = lo; d <= 50; d++) dtwBars.push({ label: String(d), darts: d, w: W_.get(d) ?? 0, l: L_.get(d) ?? 0 });
  dtwBars.push({ label: '51+', darts: 51, w: over(W_), l: over(L_) });
  const W = Math.max(300, Math.min(760, (document.getElementById('app')?.clientWidth || 640) - 40)), H = 200, L = 30, R = 8, T = 10, B = 24;
  const top = Math.max(1, ...dtwBars.map(b => Math.max(show.won ? b.w : 0, show.lost ? b.l : 0)));
  const step = top > 20 ? 10 : top > 8 ? 5 : top > 4 ? 2 : 1;
  const hi = Math.ceil(top / step) * step;
  const bw = (W - L - R) / dtwBars.length;
  const y = v => T + (hi - v) * (H - T - B) / (hi || 1);
  const ticks = [];
  for (let v = 0; v <= hi; v += step) ticks.push(v);
  const bar = (i, n, cls) => n ? `<rect x="${(L + i * bw + 1).toFixed(1)}" y="${y(n).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${(y(0) - y(n)).toFixed(1)}" rx="${Math.min(3, bw / 3).toFixed(1)}" class="pp-bar ${cls}"/>` : '';
  return `${toggles}<p class="small muted">${line}</p>
    <figure class="pp-chart" data-chart="dtw">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Darts taken to win each 501 leg: by them in legs they won, by their opponent in legs they lost">
      ${ticks.map(v => `<g><line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pp-grid"/>
        <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="pp-axis">${v}</text></g>`).join('')}
      ${dtwBars.map((b, i) => {
        const w = show.won ? b.w : 0, l = show.lost ? b.l : 0;
        // The taller tower first, so the shorter one sits in front of it.
        const pair = w >= l ? bar(i, w, 'pp-won') + bar(i, l, 'pp-lost') : bar(i, l, 'pp-lost') + bar(i, w, 'pp-won');
        return `<g class="pp-pt pp-col" tabindex="0" data-i="${i}">
          <rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" class="pp-hit"/>${pair}</g>`;
      }).join('')}
      ${dtwBars.map((b, i) => (b.darts % 3 === 0 && b.darts <= 48) || b.darts === 51
        ? `<text x="${(L + (i + .5) * bw).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="pp-axis">${b.label}</text>` : '').join('')}
    </svg>
    <figcaption class="pp-tip small muted">Tap a bar to see the legs.</figcaption>
  </figure>`;
}

// Events and matches show the latest five, with a link to show the rest.
const SHOW = 5;
const more = (i) => i >= SHOW ? ' class="pp-more"' : '';
const moreBtn = n => n > SHOW ? `<button class="link" data-act="pp-more" data-n="${n}">Show all ${n}</button>` : '';

function eventsHtml(events, none = 'No events this season yet.') {
  if (!events.length) return `<p class="muted">${none}</p>`;
  return `<div class="pp-list"><div class="pp-scroll"><table class="lb-table pp-events"><thead><tr>
      <th class="l">Event</th><th>Avg</th><th>W–L</th><th class="l">Reached</th></tr></thead>
    <tbody>${[...events].reverse().map((e, i) => `<tr${more(i)}>
      <td class="l">${esc(e.name)}<span class="muted small" style="display:block">${[e.kind === 'external' ? KIND.external : null, day(e.day)].filter(Boolean).join(' · ')}</span></td>
      <td>${e.avg != null ? Number(e.avg).toFixed(2) : '–'}</td>
      <td>${e.played != null ? `${e.won}–${e.played - e.won}` : '–'}</td>
      <td class="l">${esc(reached(e.reached))}${e.points ? `<span class="muted small" style="display:block">${Number(e.points)} pts</span>` : ''}</td></tr>`).join('')}</tbody></table></div>${moreBtn(events.length)}</div>`;
}

function matchesHtml(list, none = 'No matches on the site yet.') {
  if (!list.length) return `<p class="muted">${none}</p>`;
  return `<div class="pp-list"><table class="lb-table pp-matches"><tbody>${list.map((m, i) => `<tr${more(i)}>
      <td><span class="pp-res ${m.won ? 'pp-w' : 'pp-l'}">${m.won ? 'W' : 'L'}</span></td>
      <td class="l">v ${esc(m.opponent ?? '?')}<span class="muted small" style="display:block">${esc(m.event)} · <span style="white-space:nowrap">${day(m.at)}</span></span></td>
      <td class="pp-score"><b>${m.legs_for ?? 0}–${m.legs_against ?? 0}</b></td>
      <td class="muted small">${m.avg != null ? Number(m.avg).toFixed(2) : ''}</td></tr>`).join('')}</tbody></table>${moreBtn(list.length)}</div>`;
}

// The filters at the top: everything (this season's events, all
// live-scored legs) or just the last week, fortnight, month or 3 months, and
// friendlies in or out.
const RANGES = [[0, 'All'], [7, '1 week'], [14, '2 weeks'], [30, '1 month'], [91, '3 months']];
const LAST = { 7: 'last week', 14: 'last 2 weeks', 30: 'last month', 91: 'last 3 months' };
const views = new Map();   // slug -> { d, YAML, H, days, fr, cache }

function filtersHtml(days, fr) {
  const chip = (attr, val, label, on) => `<button type="button" class="chip${on ? ' on' : ''}" ${attr}="${val}" aria-pressed="${on}">${label}</button>`;
  return `<div class="pp-filters">
    <div class="chips pp-range" role="group" aria-label="Time period">${RANGES.map(([n, l]) => chip('data-days', n, l, n === days)).join('')}</div>
    <div class="chips pp-range" role="group" aria-label="Friendlies"><span class="pp-range-label">Friendlies</span>${chip('data-fr', 'in', 'Include', fr)}${chip('data-fr', 'out', 'Exclude', !fr)}</div>
  </div>`;
}

// What the OoM points chart draws: this season's weeks, or the stretch the
// time filter picked.
const today = () => new Date().toISOString().slice(0, 10);
const oomSrc = (d, base, days) => days ? { events: d.events, from: d.since, to: today(), oom: null }
  : { events: base.events, from: base.oom_from, to: base.oom_to, oom: base.oom };

// The panels. d is player_profile's answer (base), or player_period's for a
// filter (days, or friendlies out); H the history file (or null); YAML the
// counts from before live scoring.
function bodyHtml(d, slug, YAML, H, days, fr, base) {
  const last = LAST[days];
  const filtered = !!days || !fr;
  const what = [last ? `The ${last}` : null, fr ? null : 'No friendlies'].filter(Boolean).join(' · ');
  const o = oomSrc(d, base, days);
  const oomChart = oomHtml(o.events, o.oom, o.from, o.to);
  const avgChart = chartHtml(d.events, d.career?.avg);
  const honours = !days && H ? honoursHtml(honoursFor(H, slug), esc).replace('<details class="honours-box">', '<details class="honours-box" open>') : '';
  const note = t => `<span class="muted small">${t}</span>`;
  return `<section class="panel pp-scoring"><h2>${filtered ? `Stats ${note(what)}` : 'Season Stats'}</h2>${statsHtml(d, slug, days ? {} : YAML, filtered ? d.adv : null)}</section>
    <section class="panel pp-scoring"><h2>Scoring ${note(filtered ? `Live-scored legs · ${what}` : 'All live-scored legs')}</h2>
      <div data-adv>${filtered ? advancedHtml(d.adv) : '<p class="muted small">Loading…</p>'}</div></section>
    ${oomChart ? `<section class="panel"><h2>Order of merit points</h2>${oomChart}</section>` : ''}
    ${avgChart ? `<section class="panel"><h2>Average by event</h2>${avgChart}</section>` : ''}
    <section class="panel"><h2>Events</h2>${eventsHtml(d.events, last ? `No events in the ${last}.` : undefined)}</section>
    <section class="panel"><h2>${filtered ? 'Matches' : 'Recent matches'}</h2>${matchesHtml(d.matches, last ? `No matches in the ${last}.` : undefined)}</section>
    ${honours ? `<section class="panel">${honours}</section>` : ''}`;
}

export function playerStatsHtml(d, slug, YAML = {}, H = null) {
  const v = views.get(slug);
  views.set(slug, { d, YAML, H, days: 0, fr: true, cache: v?.d === d ? v.cache : new Map() });
  return `${filtersHtml(0, true)}<div data-pp-body>${bodyHtml(d, slug, YAML, H, 0, true, d)}</div>`;
}

// The Average, First 9 and Checkout at the top of the profile follow the
// friendlies filter (all time).
function fillHeader(career) {
  if (!career) return;
  for (const el of document.querySelectorAll('[data-pf-stat]')) {
    const v = career[el.dataset.pfStat];
    if (v != null) el.textContent = v;
  }
}

// Buttons, chart tips and the scoring panel, which loads its numbers now.
// The filters redraw everything under them.
export function wirePlayerStats(root, d, slug) {
  const v = views.get(slug) ?? { d, YAML: {}, H: null, days: 0, fr: true, cache: new Map() };
  views.set(slug, v);
  const box = root.querySelector('.pp-filters');
  if (box && !box.dataset.wired) {
    box.dataset.wired = '1';
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-days], [data-fr]');
      if (!b) return;
      const days = b.dataset.days != null ? Number(b.dataset.days) : v.days;
      const fr = b.dataset.fr != null ? b.dataset.fr === 'in' : v.fr;
      if (days === v.days && fr === v.fr) return;
      v.days = days; v.fr = fr;
      box.querySelectorAll('[data-days]').forEach(c => { const on = Number(c.dataset.days) === days; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
      box.querySelectorAll('[data-fr]').forEach(c => { const on = (c.dataset.fr === 'in') === fr; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
      const body = root.querySelector('[data-pp-body]');
      body.classList.add('pp-loading');
      const key = `${days}|${fr}`;
      let pd = !days && fr ? v.d : v.cache.get(key);
      if (!pd) {
        const { data, error } = await sb.rpc('player_period', { p_slug: slug, p_days: days || null, p_friendlies: fr });
        if (v.days !== days || v.fr !== fr) return;   // another chip was picked meanwhile
        body.classList.remove('pp-loading');
        if (error || !data) { body.innerHTML = `<p class="error">${esc(error?.message ?? 'Couldn\'t load those stats')}</p>`; return; }
        pd = data;
        v.cache.set(key, pd);
      }
      body.classList.remove('pp-loading');
      body.innerHTML = bodyHtml(pd, slug, v.YAML, v.H, days, fr, v.d);
      if (!days) fillHeader(pd.career);
      wireBody(body, pd, slug, days, !!days || !fr, v.d);
    });
  }
  wireBody(root, d, slug, 0, false, d);
}

function wireBody(root, d, slug, days, filtered, base) {
  const loadAdv = async () => {
    const box = root.querySelector('[data-adv]');
    if (!box) return;
    const { data: a, error: e } = await sb.rpc('player_advanced', { p_slug: slug });
    if (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    box.innerHTML = advancedHtml(a);
    const lp = root.querySelector('[data-leg-pct]');
    if (lp) lp.textContent = legPct(a);
    wireLegs(box, a);
  };
  // Won and lost buttons on the darts chart redraw it.
  const wireLegs = (box, a) => {
    const holder = box.querySelector('[data-legs-chart]');
    if (!holder) return;
    holder.querySelectorAll('.pp-chart').forEach(wireChart);
    holder.addEventListener('click', e => {
      const k = e.target.closest('[data-legs]')?.dataset.legs;
      if (!k) return;
      legsShown = { ...legsShown, [k]: !legsShown[k] };
      holder.innerHTML = legsHtml(a);
      holder.querySelectorAll('.pp-chart').forEach(wireChart);
    });
  };
  root.querySelectorAll('[data-act="pp-more"]').forEach(b => b.addEventListener('click', () => {
    const open = b.closest('.pp-list').classList.toggle('open');
    b.textContent = open ? 'Show fewer' : `Show all ${b.dataset.n}`;
  }));
  // Tap or hover a point to see what it was. Each chart has its own caption.
  const avgPts = d.events.filter(e => e.avg != null && e.day);
  const o = oomSrc(d, base, days);
  const tips = {
    oom: i => {
      const e = oomWeeks(o.events, o.from, o.to)[i];
      const wc = new Date(e.w).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      return e.pts
        ? `<b>${e.names.map(n => esc(n) + (e.won.includes(n) ? ' (won)' : '')).join(', ')}</b> · w/c ${wc} · +${e.pts.toLocaleString('en-GB')} points (${e.total.toLocaleString('en-GB')} total)`
        : `w/c ${wc} · <b>no points</b> (${e.total.toLocaleString('en-GB')} total)`;
    },
    avg: i => { const e = avgPts[i]; return `<b>${esc(e.name)}</b> · ${day(e.day)} · average <b>${Number(e.avg).toFixed(2)}</b>`; },
    dtw: i => {
      const b = dtwBars[i];
      return `<b>${b.label} darts</b>${[legsShown.won ? ` · <span class="pp-tw">${b.w} won</span>` : '', legsShown.lost ? ` · <span class="pp-tl">${b.l} lost</span>` : ''].join('')}`;
    },
  };
  function wireChart(fig) {
    const tip = tips[fig.dataset.chart ?? 'avg'];
    fig.querySelectorAll('.pp-pt').forEach(g => {
      const show = () => {
        fig.querySelectorAll('.pp-pt.on').forEach(x => x.classList.remove('on'));
        g.classList.add('on');
        fig.querySelector('.pp-tip').innerHTML = tip(Number(g.dataset.i));
      };
      g.addEventListener('click', show);
      g.addEventListener('mouseenter', show);
      g.addEventListener('focus', show);
    });
  }
  root.querySelectorAll('.pp-chart').forEach(fig => { if (!fig.closest('[data-legs-chart]')) wireChart(fig); });
  if (filtered) { const box = root.querySelector('[data-adv]'); if (box) wireLegs(box, d.adv); }
  else loadAdv();
}
