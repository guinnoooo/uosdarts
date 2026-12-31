// Chopmaster: a drinking knockout run by Sam Wilkins. Each round has a
// 12-hour window; the Chopmaster sends a video of a chop at some point in it
// and the first so many to reply go through, the first reply becoming the
// next Chopmaster. The last two have a final with no Chopmaster: someone
// outside sends the chop and the first reply wins. Everyone sees who's still in, live. Sam and super admins
// get the controls to record replies and move the rounds on (all the rules
// are kept by the database; this page only shows them and asks).

import { sb, esc, toast, showLoadError } from '../db.js';

const app = document.getElementById('app');
const TZ = 'Europe/London';
const initials = n => String(n || '?').trim().split(/\s+/).filter(Boolean).map((w, i, a) => (i === 0 || i === a.length - 1 ? w[0] : '')).join('').toUpperCase() || '?';
let S = null;        // the state from chop_state
let raw = '';        // the last state as text, to skip redrawing when nothing changed
let skew = 0;        // server clock minus this device's clock
let poll = null;
let tick = null;
let busy = false;

async function load() {
  try {
    await refresh();
    poll = setInterval(() => { if (!document.hidden && !busy) refresh(); }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy) refresh(); });
  } catch (e) {
    showLoadError(app, e);
  }
}

async function refresh(force) {
  const { data, error } = await sb.rpc('chop_state');
  if (error) throw error;
  skew = Date.parse(data.now) - Date.now();
  const text = JSON.stringify({ ...data, now: null });
  if (!force && text === raw) return;
  raw = text;
  S = data;
  draw();
}

const now = () => Date.now() + skew;

// "4pm Thu 25 Dec", in UK time.
function when(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: false })
    .formatToParts(new Date(t)).map(x => [x.type, x.value]));
  const h = Number(p.hour) % 24, m = p.minute;
  const time = m === '00' && h === 0 ? 'midnight' : m === '00' && h === 12 ? 'midday' : `${h % 12 || 12}${m !== '00' ? `:${m}` : ''}${h < 12 ? 'am' : 'pm'}`;
  return `${time} ${p.weekday} ${p.day} ${p.month}`;
}

function left(ms) {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`;
}

// UK time for a datetime-local input, and back.
function londonOffset(t) {
  const d = new Date(t);
  return (Date.parse(d.toLocaleString('en-US', { timeZone: TZ })) - Date.parse(d.toLocaleString('en-US', { timeZone: 'UTC' }))) / 60000;
}
function toInput(t) {
  const d = new Date(Date.parse(t) + londonOffset(Date.parse(t)) * 60000);
  return d.toISOString().slice(0, 16);
}
function fromInput(v) {
  const guess = Date.parse(v + ':00Z');
  return new Date(guess - londonOffset(guess) * 60000).toISOString();
}

// The site's own photo where there is one; player-photos.js swaps in a
// profile picture, and fills the initials for anyone without a photo.
function photo(p, cls = '') {
  const blank = `<span class="ch-photo ch-blank ${cls}"${p?.slug ? ` data-photo-slug="${esc(p.slug)}"` : ''}>${esc(initials(p?.name))}</span>`;
  if (!p?.slug) return blank;
  return `<img class="ch-photo ${cls}" loading="lazy" decoding="async" src="/images/players/${esc(p.slug)}.jpg" alt=""
    onerror="this.onerror=null;this.outerHTML=this.dataset.blank" data-blank="${esc(blank)}">`;
}

const nameOf = p => p ? (p.slug ? `<a href="/player/?p=${esc(p.slug)}">${esc(p.name)}</a>` : esc(p.name)) : '?';

// Their price on GuinnessBet, while they're still in and the market's open.
const odds = p => p?.price && !p.result && S.market_open && p.out == null
  ? `<a class="ch-odds" href="/futures/?market=${S.config.futures_market}" aria-label="${esc(p.name)} to win, ${esc(p.price)}">${esc(p.price)}</a>` : '';

function derive() {
  const people = new Map(S.people.map(p => [p.id, p]));
  const rounds = S.rounds;
  const cur = rounds.find(r => !r.closed_at) || null;
  const last = rounds[rounds.length - 1] || null;
  const replies = cur ? S.replies.filter(x => x.round === cur.n) : [];
  // In reply order, then the Chopmaster, then anyone whose order isn't known
  // (A to Z).
  const rank = x => x.ord ?? (cur && x.person === cur.chopmaster ? 1e6 : 2e6);
  const through = replies.map(x => ({ ...x, p: people.get(x.person) }))
    .sort((a, b) => rank(a) - rank(b) || String(a.p?.name).localeCompare(String(b.p?.name)));
  const replied = new Set(replies.map(x => x.person));
  const waiting = cur ? S.people.filter(p => p.out == null && !replied.has(p.id)) : [];
  const first = replies.find(x => x.ord === 1);
  return { people, rounds, cur, last, through, waiting, first: first ? people.get(first.person) : null };
}

function draw() {
  const D = derive();
  const { cur } = D;
  const m = S.can_manage;
  app.innerHTML = `<div class="ch">
    <h1>Chopmaster</h1>
    <p class="muted ch-sub">Run by Sam Wilkins.</p>
    ${cur ? hero(D) : over(D)}
    ${m && cur ? controls(D) : ''}
    ${cur ? `
      <h2>${cur.final ? 'Winner' : `Through to ${cur.places === 2 ? 'the final' : `round ${cur.n + 1}`}`} <span class="ch-count">${D.through.length}/${cur.places}</span></h2>
      ${D.through.length ? `<ol class="ch-list">${D.through.map(x => throughRow(x, cur, m)).join('')}</ol>` : '<p class="muted">Nobody yet.</p>'}
      <h2>Still to reply <span class="ch-count">${unknownCount(D) + D.waiting.length}</span></h2>
      ${D.waiting.length ? `<ul class="ch-list">${D.waiting.map(p => waitRow(p, m)).join('')}</ul>` : ''}
      ${unknownCount(D) ? `<p class="muted ch-note">${unknownCount(D) === 1 ? '1 other hasn\'t' : `${unknownCount(D)} others haven't`} replied yet.</p>` : ''}
      ${!D.waiting.length && !unknownCount(D) ? '<p class="muted">Everyone still in has replied.</p>' : ''}` : ''}
    ${road(D)}
    ${outList(D, m)}
    <h2>How it works</h2>
    <ul class="ch-rules">
      <li>Each round has a ${S.config.window_hours}-hour window, then ${S.config.break_hours} hours off.</li>
      <li>The Chopmaster sends a video of a chop during their window.</li>
      <li>A chop is 440ml of beer, cider or wine. No spirits.</li>
      <li>The first replies go through, as many as the round allows. Everyone else is out.</li>
      <li>The first reply is the next Chopmaster. The Chopmaster goes through automatically.</li>
      <li>The last two play a final with no Chopmaster. Someone outside the competition sends the video, and the first to reply wins.</li>
    </ul>
  </div>`;
  wire(D);
  // Keep the current round in view on the road.
  const strip = app.querySelector('.ch-road'), here = strip?.querySelector('.now');
  if (here) strip.scrollLeft = here.offsetLeft - strip.offsetLeft - (strip.clientWidth - here.offsetWidth) / 2;
  clearInterval(tick);
  tick = setInterval(ticker, 1000);
  ticker();
}

function unknownCount(D) {
  // Round 1 started with more than are on the list: those not named.
  const named = D.through.length + D.waiting.length;
  return D.cur ? Math.max(0, D.cur.entrants - named - S.people.filter(p => p.out === D.cur.n).length) : 0;
}

function hero(D) {
  const { cur, people } = D;
  const cm = people.get(cur.chopmaster);
  const t = now(), start = Date.parse(cur.starts_at), end = Date.parse(cur.ends_at);
  const state = t < start ? 'soon' : t < end ? 'open' : 'shut';
  const pct = Math.min(100, Math.round(D.through.length / cur.places * 100));
  const last2 = S.people.filter(p => p.out == null || p.out === cur.n);
  return `<section class="ch-hero ${state}">
    ${cur.final ? `<div class="ch-who">
      <div>
        <p class="ch-label">The final</p>
        <p class="ch-name">${last2.map(nameOf).join(' v ')}</p>
        <p class="ch-round">No Chopmaster this time. Someone outside the competition sends the chop, and the first to reply wins.</p>
      </div>
    </div>` : `<div class="ch-who">
      ${photo(cm, 'big')}
      <div>
        <p class="ch-label">${state === 'soon' ? 'Next' : ''} Chopmaster</p>
        <p class="ch-name">${cm ? nameOf(cm) : 'To be decided'}</p>
        <p class="ch-round">Round ${cur.n} · ${cur.places} go through · ${cur.entrants} in</p>
      </div>
    </div>`}
    <div class="ch-window">
      <span class="badge ${state === 'open' ? 'live' : state === 'soon' ? 'ready' : 'done'}">${state === 'open' ? 'Window open' : state === 'soon' ? 'Coming up' : 'Window closed'}</span>
      <span class="ch-times">${when(cur.starts_at)} to ${when(cur.ends_at)}</span>
      <span class="ch-left" data-left></span>
    </div>
    ${cur.final ? '' : `<div class="ch-bar" role="img" aria-label="${D.through.length} of ${cur.places} places taken"><span style="width: ${pct}%"></span></div>
    <p class="ch-places"><b>${D.through.length}</b> of ${cur.places} places taken${cur.places > D.through.length ? `, ${cur.places - D.through.length} left` : ''}</p>`}
    ${D.first ? `<p class="ch-next">First reply${cur.final ? ', so the winner' : cur.places === 2 ? '' : ', so next Chopmaster'}: <b>${nameOf(D.first)}</b></p>` : ''}
    ${S.market_open ? `<p class="ch-bet"><a href="/futures/?market=${S.config.futures_market}">Bet on who wins Chopmaster</a></p>` : ''}
  </section>`;
}

function over(D) {
  const left = S.people.filter(p => p.out == null);
  if (!D.last) return '<p class="muted">Chopmaster hasn\'t started yet.</p>';
  const firstLast = S.replies.find(x => x.round === D.last.n && x.ord === 1);
  return `<section class="ch-hero done">
    <p class="ch-label">It's over</p>
    <p class="ch-name">${left.length === 1 ? `${nameOf(left[0])} wins` : `Last ${left.length} standing`}</p>
    ${left.length > 1 ? `<ul class="ch-list">${left.map(p => `<li class="ch-row">${photo(p)}<span class="ch-n">${nameOf(p)}${firstLast && firstLast.person === p.id ? '<span class="ch-tag">Replied first</span>' : ''}</span></li>`).join('')}</ul>` : ''}
  </section>`;
}

function throughRow(x, cur, m) {
  const isCm = x.person === cur.chopmaster && x.ord == null;
  return `<li class="ch-row${x.ord === 1 ? ' first' : ''}">
    <span class="ch-pos">${x.ord ?? ''}</span>${photo(x.p)}
    <span class="ch-n">${nameOf(x.p)}${isCm ? '<span class="ch-tag">Chopmaster</span>' : x.ord === 1 ? `<span class="ch-tag gold">${cur.final ? 'Winner' : cur.places === 2 ? 'Replied first' : 'Next Chopmaster'}</span>` : ''}</span>${odds(x.p)}
    ${m ? `<span class="ch-acts">${!isCm ? `${x.ord !== 1 ? `<button class="small" data-first="${x.person}">Make first</button>` : ''}<button class="small" data-unreply="${x.person}" aria-label="Take back ${esc(x.p?.name)}'s reply">Undo</button>` : ''}<button class="small" data-out="${x.person}">Out</button></span>` : ''}
  </li>`;
}

function waitRow(p, m) {
  return `<li class="ch-row">
    ${photo(p)}<span class="ch-n">${nameOf(p)}</span>${odds(p)}
    ${m ? `<span class="ch-acts"><button class="small primary" data-reply="${p.id}">Replied</button><button class="small" data-out="${p.id}">Out</button></span>` : ''}
  </li>`;
}

function road(D) {
  const sch = S.config.schedule;
  const cur = D.cur ? D.cur.n : sch.length + 1;
  return `<h2>Places each round</h2>
    <ol class="ch-road">${sch.map((n, i) => `<li class="${i + 1 < cur ? 'past' : i + 1 === cur ? 'now' : ''}"><span>${n === 1 ? 'Final' : `Round ${i + 1}`}</span><b>${n}</b></li>`).join('')}</ol>`;
}

function outList(D, m) {
  const byRound = new Map();
  for (const p of S.people) if (p.out != null) byRound.set(p.out, [...(byRound.get(p.out) || []), p]);
  if (!byRound.size) return '';
  return `<h2>Out <span class="ch-count">${[...byRound.values()].reduce((t, l) => t + l.length, 0)}</span></h2>
    ${[...byRound].sort((a, b) => b[0] - a[0]).map(([n, list]) => `
      <p class="ch-outhead">Round ${n}</p>
      <ul class="ch-list out">${list.map(p => `<li class="ch-row">${photo(p)}<span class="ch-n">${nameOf(p)}</span>
        ${m ? `<span class="ch-acts">${D.cur ? `<button class="small" data-back="${p.id}">Put back</button>` : ''}<button class="small" data-remove="${p.id}" aria-label="Remove ${esc(p.name)} from Chopmaster">Remove</button></span>` : ''}</li>`).join('')}</ul>`).join('')}
    ${m ? '<p class="muted ch-note">Put back returns them to this round. Remove deletes them from Chopmaster.</p>' : ''}`;
}

// Sam's controls. Replies are recorded by tapping Replied on each name in the
// order they come in.
function controls(D) {
  const { cur } = D;
  const still = S.people.filter(p => p.out == null);
  const closed = S.rounds.filter(r => r.closed_at);
  const nextCm = D.first;
  return `<section class="panel ch-run">
    <h2>Run it</h2>
    <p class="muted ch-note">Tap <b>Replied</b> ${cur.final ? 'on whoever replies first. They win.' : `in the order replies come in.${cur.places === 2 ? '' : ' The first is the next Chopmaster.'}`}</p>
    ${cur.final ? '' : `<form class="ch-add" data-add>
      <label>Add someone<input name="name" list="ch-players" placeholder="Name" autocomplete="off" required></label>
      <label class="ch-check"><input type="checkbox" name="replied" checked> They've replied</label>
      <button>Add</button>
      <datalist id="ch-players">${(S.players || []).map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
    </form>`}
    <details class="ch-edit">
      <summary>Change this round</summary>
      <form class="grid-form" data-edit>
        <label>Window starts (UK time)<input type="datetime-local" name="starts" value="${toInput(cur.starts_at)}" required></label>
        ${cur.final ? '' : `<label>Go through<input type="number" name="places" min="1" value="${cur.places}" required></label>
        <label>Chopmaster<select name="cm"><option value="">To be decided</option>${still.map(p => `<option value="${p.id}"${p.id === cur.chopmaster ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`}
        <button>Save</button>
      </form>
      <p class="muted ch-note">The window lasts ${S.config.window_hours} hours.</p>
    </details>
    <div class="ch-runbtns">
      <button class="primary" data-close>End ${cur.final ? 'the final' : `round ${cur.n}`}</button>
      ${closed.length ? `<button data-undo>Undo ending round ${closed[closed.length - 1].n}</button>` : ''}
    </div>
    <p class="muted ch-note">${cur.final ? 'Ending the final puts out the one who didn\'t reply first, and that ends Chopmaster.'
      : `Ending the round puts out everyone still in who hasn't replied. ${cur.places === 2
        ? `The final then starts ${S.config.break_hours} hours after this window, with no Chopmaster.`
        : `Round ${cur.n + 1} then starts ${S.config.break_hours} hours after this window, ${nextCm ? `with ${esc(nextCm.name)} as Chopmaster` : 'with the first reply as Chopmaster'}${S.config.schedule[cur.n] ? `, and ${S.config.schedule[cur.n]} go through` : ''}.`}`}</p>
  </section>`;
}

async function act(fn, args, done) {
  if (busy) return;
  busy = true;
  try {
    const { data, error } = await sb.rpc(fn, args);
    if (error) { toast(error.message); return; }
    if (done) await done(data);
    await refresh(true);
  } finally {
    busy = false;
  }
}

function wire(D) {
  app.querySelectorAll('[data-reply]').forEach(b => b.addEventListener('click', () => act('chop_reply', { p_person: Number(b.dataset.reply) })));
  app.querySelectorAll('[data-unreply]').forEach(b => b.addEventListener('click', () => act('chop_unreply', { p_person: Number(b.dataset.unreply) })));
  app.querySelectorAll('[data-first]').forEach(b => b.addEventListener('click', () => act('chop_make_first', { p_person: Number(b.dataset.first) })));
  // Replied and Out save straight away; Undo and Put back take them back.
  app.querySelectorAll('[data-out]').forEach(b => b.addEventListener('click', () => act('chop_set_out', { p_person: Number(b.dataset.out), p_out: true })));
  app.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => {
    const p = D.people.get(Number(b.dataset.remove));
    if (confirm(`Remove ${p.name} from Chopmaster altogether? This can't be undone.`)) act('chop_remove_person', { p_person: p.id });
  }));
  app.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => act('chop_set_out', { p_person: Number(b.dataset.back), p_out: false })));
  app.querySelector('[data-close]')?.addEventListener('click', () => {
    const n = D.waiting.length;
    if (confirm(`End ${D.cur.final ? 'the final' : `round ${D.cur.n}`}? ${n ? `${n} still to reply ${n === 1 ? 'goes' : 'go'} out.` : 'Everyone still in has replied.'}`)) act('chop_close_round', {});
  });
  app.querySelector('[data-undo]')?.addEventListener('click', () => {
    if (confirm('Undo ending the last round? Everyone it put out comes back in.')) act('chop_undo_close', {});
  });
  app.querySelector('[data-add]')?.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, name = f.name.value.trim();
    const pl = (S.players || []).find(p => p.name.toLowerCase() === name.toLowerCase());
    const replied = f.replied.checked;
    act('chop_add_person', { p_name: name, p_player: pl ? pl.id : null }, async id => {
      if (replied) { const { error } = await sb.rpc('chop_reply', { p_person: id }); if (error) toast(error.message); }
    });
  });
  app.querySelector('[data-edit]')?.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    act('chop_edit_round', { p_starts: fromInput(f.starts.value), p_places: f.places ? Number(f.places.value) : 1, p_chopmaster: f.cm?.value ? Number(f.cm.value) : null }, () => toast('Saved', false));
  });
}

function ticker() {
  const el = app.querySelector('[data-left]');
  const cur = S && S.rounds.find(r => !r.closed_at);
  if (!el || !cur) return;
  const t = now(), start = Date.parse(cur.starts_at), end = Date.parse(cur.ends_at);
  const state = t < start ? 'soon' : t < end ? 'open' : 'shut';
  if (state !== (app.querySelector('.ch-hero')?.classList.contains('open') ? 'open' : app.querySelector('.ch-hero')?.classList.contains('soon') ? 'soon' : 'shut')) { draw(); return; }
  el.textContent = state === 'soon' ? `Opens in ${left(start - t)}` : state === 'open' ? `${left(end - t)} left` : cur.final ? 'Waiting for Sam to confirm who won' : 'Waiting for Sam to confirm who\'s through';
}

load();
