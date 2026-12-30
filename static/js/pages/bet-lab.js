// The Bet Lab (super admins): make up matches, see the whole book on them,
// put bet builders and accas together, and play the matches out to see what
// happens. It's priced by the same code as real matches (builder.js), from
// the same figures (super_lab_match). Nothing is saved: no matches, no bets,
// no tokens.

import { sb, esc, toast, showLoadError } from '../db.js';
import { oomScores, matchChance } from '../winprob.js';
import { matchPrices, decimalOf, fewDarts } from '../prices.js';
import { matchBook, marketGroups, outcomeOf, linkOf, cameIn } from '../builder.js';
import { pickLabel } from '../markets.js';
import { niceFraction } from '../betting.js';

const app = document.getElementById('app');
const S = { players: [], form: { p1: '', p2: '', legs: 3 }, matches: [], picks: [], stake: 100, chances: true, open: new Set(), lines: new Set(), result: null, many: null, busy: false };
const KEEP = 'uosdarts:betlab';

const pc = p => (p >= 0.995 ? '>99%' : p < 0.01 ? `${(100 * p).toFixed(1)}%` : `${Math.round(100 * p)}%`);
const fairOdds = p => (1 / p).toFixed(2);

// ---------------------------------------------------------------- matches

// A player typed in the form: a real one by name, or an average to invent one.
function who(text) {
  const t = text.trim();
  if (/^\d+(\.\d+)?$/.test(t)) {
    const avg = Number(t);
    if (avg < 20 || avg > 100) throw new Error('An invented player needs an average from 20 to 100');
    return { id: null, avg, name: `${avg} average` };
  }
  const p = S.players.find(x => x.name.toLowerCase() === t.toLowerCase());
  if (!p) throw new Error(t ? `There's no player called ${t}` : 'Pick both players');
  return { id: p.id, name: p.name };
}

// An invented player has thrown plenty at their average, with the first nine
// and doubles that go with it, and has no results.
const invented = avg => ({ avg, first9: avg * 1.15, dbl_pct: Math.max(5, Math.min(45, 0.5 * avg - 8.5)), darts: 5000 });

async function addMatch(p1, p2, legs) {
  let a = who(p1), b = who(p2);
  if (a.id && a.id === b.id) throw new Error('Pick two different players');
  if (a.name === b.name) { a = { ...a, name: `${a.name} (1)` }; b = { ...b, name: `${b.name} (2)` }; }
  const { data, error } = await sb.rpc('super_lab_match', { p_p1: a.id, p_p2: b.id });
  if (error) throw new Error(error.message);
  const pv = { ...data.preview };
  if (a.avg) pv.p1 = invented(a.avg);
  if (b.avg) pv.p2 = invented(b.avg);
  if (a.id && b.id) pv.oom = oomScores(data.oom ?? [], a.name, b.name);
  const row = { legs_to_win: legs, start_score: 501, sets_to_win: null, player1_id: a.id ?? 'made-up-1', player2_id: b.id ?? 'made-up-2' };
  const names = [a.name, b.name], prices = matchPrices(pv, row);
  const m = { id: crypto.randomUUID(), typed: [p1, p2, legs], names, legs, row, prices, players: [a.id, b.id], few: fewDarts(pv),
    win: matchChance(pv, row), book: matchBook(pv, row, data.figs ?? {}, names, prices) };
  S.matches.push(m);
  S.open.add(m.id);
  return m;
}

// The matches (not the picks) are remembered while the tab is open.
function keep() {
  try { sessionStorage.setItem(KEEP, JSON.stringify(S.matches.map(m => m.typed))); } catch { /* just not remembered */ }
}

const title = m => `${m.names[0]} v ${m.names[1]}`;
const matchOf = x => S.matches.find(m => m.id === x.match);
const found = x => { const m = matchOf(x), o = outcomeOf(m.book.markets, x, m.names, m.prices); return o && x.market === 'win' ? { ...o, p: x.pick === '1' ? m.win : 1 - m.win } : o; };

// ---------------------------------------------------------------- the bet

const same = (x, y) => x.match === y.match && x.market === y.market && x.pick === y.pick && (x.line ?? null) === (y.line ?? null);

// The picks match by match, each group priced as the site would, and the
// whole bet: { groups, error, link, text, decimal, chance, multiplied }.
function bet() {
  if (!S.picks.length) return null;
  const groups = S.matches.map(m => ({ m, picks: S.picks.filter(x => x.match === m.id) })).filter(g => g.picks.length).map(g => {
    const os = g.picks.map(found);
    const one = g.picks.length === 1;
    const r = one ? { price: os[0].price, decimal: os[0].decimal, chance: os[0].p } : g.m.book.price(g.picks);
    return { ...g, os, one, ...r, multiplied: os.reduce((t, o) => t * o.decimal, 1) };
  });
  const bad = groups.find(g => g.error);
  if (bad) return { groups, error: bad.error };
  const link = groups.length > 1 ? linkOf(groups.map(g => ({ players: g.m.players, form: g.m.book.form(g.picks) }))) : 1;
  const product = Math.round(groups.reduce((t, g) => t * g.decimal, 1) / link * 10000) / 10000;
  const odds = groups.length > 1 ? niceFraction(product) : { text: groups[0].price, decimal: groups[0].decimal };
  return { groups, link, ...odds, chance: Math.min(1, groups.reduce((t, g) => t * g.chance, 1) * link), multiplied: groups.reduce((t, g) => t * g.multiplied, 1) };
}

// Plays every match once (or for one bet, n times). Each game is one of those
// the prices came from, picked as often as its weight says.
const playAll = () => new Map(S.matches.map(m => [m.id, m.book.play?.(Math.random()) ?? null]));
const landed = (x, games) => { const g = games.get(x.match); return g ? cameIn({ ...x, fav: found(x)?.fav }, g) : null; };

function playMany(b, n = 10000) {
  const hit = b.groups.map(g => ({ m: g.m, picks: g.picks.map((x, i) => ({ ...x, fav: g.os[i].fav })) }));
  let won = 0;
  for (let k = 0; k < n; k++) if (hit.every(g => { const game = g.m.book.play(Math.random()); return g.picks.every(x => cameIn(x, game)); })) won++;
  return { n, won, back: won * b.decimal / n, linked: b.link > 1 };
}

// ---------------------------------------------------------------- drawing

function pickBtn(m, x, label, price, p) {
  const on = S.picks.some(y => same(x, y));
  const g = S.result?.get(m.id), hit = g ? cameIn(x, g) : null;
  return `<button class="odds-pick small-pick mk-pick${on ? ' on' : ''}${hit ? ' lab-hit' : ''}" data-pick="${esc(JSON.stringify(x))}">
    <span class="odds-name">${esc(label)}${S.chances ? `<small>${pc(p)}</small>` : ''}</span><b>${esc(price)}</b></button>`;
}

function marketHtml(m, mk) {
  const row = at => at.outcomes.map(o => pickBtn(m, { match: m.id, market: mk.key, pick: o.pick, line: at.line ?? null, fav: mk.fav ?? null }, o.label, o.price, o.p)).join('');
  const rest = (mk.lines ?? []).filter(l => l.line !== mk.line), key = `${m.id}:${mk.key}`;
  return `<div class="ob-mk"><span class="ob-mk-title">${esc(mk.title)}</span>
    <div class="mk-picks${mk.multi ? ' mk-multi' : ''}">${row(mk)}</div>
    ${rest.length ? `<details class="mk-lines" data-lines="${key}"${S.lines.has(key) ? ' open' : ''}><summary>Other lines</summary><div class="mk-picks">${rest.map(row).join('')}</div></details>` : ''}</div>`;
}

const pair = (g, f) => `${f(0)} / ${f(1)}`;
function resultHtml(m) {
  const g = S.result?.get(m.id);
  if (!g) return '';
  return `<div class="lab-result"><b>${esc(m.names[0])} ${g.legs[0]}–${g.legs[1]} ${esc(m.names[1])}</b>
    <span class="muted small">Averages ${pair(g, k => g.avg[k].toFixed(1))} · 100+ ${pair(g, k => g.tons[k])} · 140+ ${g.x140} · 180s ${g.x180} · highest checkouts ${pair(g, k => g.out[k] || '–')} · fastest leg ${g.best} darts</span></div>`;
}

function matchHtml(m) {
  const groups = marketGroups(m.book.markets);
  return `<details class="ob-group" data-match="${m.id}"${S.open.has(m.id) ? ' open' : ''}>
    <summary><span class="ob-group-name">${esc(title(m))}</span><span class="ob-group-meta">First to ${m.legs}</span></summary>
    <div class="lab-body">
      ${resultHtml(m)}
      ${m.few ? '<p class="muted small">One of them hasn\'t thrown enough darts for the other markets, so only the winner is offered, as on the site.</p>' : ''}
      <div class="ob-mk"><span class="ob-mk-title">Winner</span><div class="mk-picks">${[0, 1].map(k => pickBtn(m, { match: m.id, market: 'win', pick: String(k + 1), line: null }, m.names[k], m.prices[k], k ? 1 - m.win : m.win)).join('')}</div></div>
      ${groups.map(([name, list]) => `<h4 class="mk-head">${name}</h4>${list.map(mk => marketHtml(m, mk)).join('')}`).join('')}
      <p><button class="link" data-drop="${m.id}">Remove this match</button></p>
    </div>
  </details>`;
}

function betHtml() {
  const b = bet();
  if (!b) return '<div class="panel lab-bet"><h3>Your bet</h3><p class="muted">Tap prices below. Several from one match make a bet builder, and different matches make an acca.</p></div>';
  const tick = x => { const r = S.result ? landed(x, S.result) : null; return r == null ? '' : `<span class="${r ? 'lab-yes' : 'lab-no'}">${r ? '✓' : '✕'}</span>`; };
  const legs = b.groups.map(g => `<li class="lab-leg">
      <div class="lab-leg-top"><b>${g.one ? esc(title(g.m)) : `Bet builder · ${esc(title(g.m))}`}</b><span class="acca-price">${esc(g.price ?? '–')}</span></div>
      <ul>${g.os.map((o, i) => `<li><span>${tick(g.picks[i])} ${esc(o.mk ? pickLabel(o.mk, o) : `${o.label} to win`)}</span><span class="muted small">${esc(o.price)} · ${pc(o.p)}</span>
        <button class="link" data-out="${S.picks.findIndex(x => same(x, g.picks[i]))}" aria-label="Take out">✕</button></li>`).join('')}</ul>
      ${g.error ? `<p class="lab-no small">${esc(g.error)}</p>` : g.one ? '' : `<p class="muted small">Multiplied it would be ${g.multiplied.toFixed(2)}, here ${g.decimal.toFixed(2)}. Fair ${fairOdds(g.chance)} (${pc(g.chance)}).</p>`}</li>`).join('');
  let total = '';
  if (!b.error) {
    const won = S.result ? S.picks.every(x => landed(x, S.result)) : null;
    const returns = Math.floor(S.stake * b.decimal);
    total = `<dl class="lab-sums">
        <div><dt>Odds</dt><dd>${esc(b.text)}</dd></div>
        <div><dt>Decimal</dt><dd>${b.decimal.toFixed(2)}</dd></div>
        <div><dt>Fair odds</dt><dd>${fairOdds(b.chance)}</dd></div>
        <div><dt>Chance</dt><dd>${pc(b.chance)}</dd></div>
        <div><dt>Bookie's edge</dt><dd>${Math.round(100 * (1 - b.chance * b.decimal))}%</dd></div>
        <div><dt>Just multiplied</dt><dd>${b.multiplied.toFixed(2)}</dd></div>
      </dl>
      ${b.link > 1 ? `<p class="muted small">Cut by ${b.link.toFixed(2)}× because a player's scoring is backed in more than one match.</p>` : ''}
      <label class="lab-stake">Stake <input type="number" min="10" value="${S.stake}" data-stake inputmode="numeric"></label>
      <p>Returns <b data-returns>${returns.toLocaleString('en-GB')}</b></p>
      ${won == null ? '' : `<p class="${won ? 'lab-yes' : 'lab-no'}"><b>${won ? `Won: ${returns.toLocaleString('en-GB')} back` : 'Lost'}</b></p>`}
      ${S.many ? `<p class="small">Played ${S.many.n.toLocaleString('en-GB')} times: came in ${(100 * S.many.won / S.many.n).toFixed(1)}%, giving back ${S.many.back.toFixed(2)} per token staked.${S.many.linked ? ' The matches are played separately here, so this misses the extra chance the cut allows for.' : ''}</p>` : ''}`;
  }
  return `<div class="panel lab-bet"><div class="acca-head"><h3>${b.groups.length > 1 ? `${b.groups.length}-fold acca` : b.groups[0].one ? 'Your bet' : 'Bet builder'}</h3><button class="link" data-clear>Clear</button></div>
    <ul class="lab-legs">${legs}</ul>${total}
    ${b.error ? '' : '<div class="row"><button data-many>Play it 10,000 times</button></div>'}</div>`;
}

function render() {
  const f = S.form;
  app.innerHTML = `<div class="admin-head"><h1>Bet Lab</h1><a href="/super/" class="muted small">Super Admin</a></div>
    <p class="muted">Made-up matches, priced exactly as real ones. Nothing here is saved or uses tokens.</p>
    <form class="panel lab-form" data-form>
      <label>Player 1<input list="lab-players" name="p1" value="${esc(f.p1)}" placeholder="Name, or an average" autocomplete="off"></label>
      <label>Player 2<input list="lab-players" name="p2" value="${esc(f.p2)}" placeholder="Name, or an average" autocomplete="off"></label>
      <label>First to<select name="legs">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option${n === f.legs ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <button class="primary" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Pricing…' : 'Add match'}</button>
      <datalist id="lab-players">${S.players.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
      <p class="muted small">Type a number, like 45, to invent a player with that average.</p>
    </form>
    ${S.matches.length ? `${betHtml()}
      <div class="lab-tools"><button class="primary" data-play>${S.result ? 'Play again' : 'Play the matches'}</button>
        ${S.result ? '<button data-unplay>Clear results</button>' : ''}
        <label><input type="checkbox" data-chances${S.chances ? ' checked' : ''}> Show chances</label></div>
      ${S.matches.map(matchHtml).join('')}` : ''}`;
}

// ---------------------------------------------------------------- events

// Anything that changes the bet makes the old 10,000 plays out of date.
function changed() { S.many = null; render(); }

app.addEventListener('submit', async e => {
  if (!e.target.matches('[data-form]')) return;
  e.preventDefault();
  if (S.busy) return;
  const d = new FormData(e.target);
  S.form = { p1: String(d.get('p1')), p2: String(d.get('p2')), legs: Number(d.get('legs')) };
  S.busy = true; render();
  try {
    await addMatch(S.form.p1, S.form.p2, S.form.legs);
    S.form = { ...S.form, p1: '', p2: '' };
    S.result = null;
    keep();
  } catch (err) { toast(err.message); }
  S.busy = false; changed();
});

app.addEventListener('click', e => {
  const t = s => e.target.closest(s);
  const p = t('[data-pick]');
  if (p) {
    const x = JSON.parse(p.dataset.pick);
    S.picks = S.picks.some(y => same(x, y)) ? S.picks.filter(y => !same(x, y)) : [...S.picks.filter(y => y.match !== x.match || y.market !== x.market), x];
    changed();
  } else if (t('[data-out]')) { S.picks.splice(Number(t('[data-out]').dataset.out), 1); changed(); }
  else if (t('[data-clear]')) { S.picks = []; changed(); }
  else if (t('[data-drop]')) {
    const id = t('[data-drop]').dataset.drop;
    S.matches = S.matches.filter(m => m.id !== id);
    S.picks = S.picks.filter(x => x.match !== id);
    keep(); changed();
  } else if (t('[data-play]')) { S.result = playAll(); render(); }
  else if (t('[data-unplay]')) { S.result = null; render(); }
  else if (t('[data-many]')) { const b = bet(); if (b && !b.error) { S.many = playMany(b); render(); } }
});

app.addEventListener('change', e => {
  if (e.target.matches('[data-chances]')) { S.chances = e.target.checked; render(); }
});

app.addEventListener('input', e => {
  if (e.target.matches('[data-stake]')) {
    S.stake = Math.max(0, Math.floor(Number(e.target.value) || 0));
    app.querySelector('[data-returns]').textContent = Math.floor(S.stake * bet().decimal).toLocaleString('en-GB');
  } else if (e.target.closest('[data-form]')) S.form[e.target.name] = e.target.name === 'legs' ? Number(e.target.value) : e.target.value;
});

app.addEventListener('toggle', e => {
  const set = e.target.dataset?.match ? S.open : e.target.dataset?.lines ? S.lines : null;
  if (set) set[e.target.open ? 'add' : 'delete'](e.target.dataset.match ?? e.target.dataset.lines);
}, true);

// ---------------------------------------------------------------- start

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/bet-lab/'); return; }
  const [role, players] = await Promise.all([sb.rpc('my_admin_role'), sb.from('players').select('id, name, is_team').order('name')]);
  if (role.error || players.error) throw role.error ?? players.error;
  if (role.data !== 'super') { app.innerHTML = '<div class="panel narrow center"><h2>Bet Lab</h2><p class="muted">This page is for super admins.</p></div>'; return; }
  S.players = players.data.filter(p => !p.is_team);
  let had = [];
  try { had = JSON.parse(sessionStorage.getItem(KEEP) || '[]'); } catch { /* start empty */ }
  for (const [p1, p2, legs] of had) await addMatch(p1, p2, legs).catch(() => {});
  render();
}
start().catch(err => showLoadError(app, err));
