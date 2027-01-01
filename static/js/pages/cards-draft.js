// Draft: pick a captain from five cards, then fill a squad of six from offers
// of five, and play a knockout from the Round of 16 to the Final against
// computer teams. A game is eleven matches like a UDUK one: two trebles and
// three doubles of 701, then six singles of 501, all best of three. The database does all of
// it (draft_start, draft_pick, draft_play): it makes the offers, rates the
// cards and plays the legs, and never sends a card's rating here, only the
// team's. This page shows the choices and plays back who won each leg.
//
// Only loaded on /cards/draft/, with its own stylesheet, so no other page
// carries it.

import { sb, esc, toast } from '../db.js';
import { setNavTokens } from '../cards-nav.js';
import { KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, cardBack, packName } from '../cards.js';

let S = null;       // the state from the database
let ctx = null;
let panel = null;
let busy = false;
let show = null;    // a game being played back: { game, squad, rating, m, n, timer }
let dealt = '';     // the offer already dealt out, so a redraw doesn't deal it again
let best = null;    // the leaderboard, fetched when a page that shows it is drawn
let rated = 0;      // the draft whose team rating has been counted up

const SIZE = 6;
const ROUNDS = ['Round of 16', 'Quarter-final', 'Semi-final', 'Final'];
// How far a draft got, by its wins.
const REACHED = ['Out in the Round of 16', 'Out in the Quarter-final', 'Out in the Semi-final', 'Runner-up', 'Champions'];
const SHORT = ['R16', 'QF', 'SF', 'F', 'W'];
// How long each beat of a game lasts, in milliseconds.
const LEG = 1200, MATCH = 2200;
// How wide the five cards are: small enough on a phone to see all of them.
const wide = () => (innerWidth > 760 ? 150 : 98);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const fmt = n => Number(n).toLocaleString('en-GB');
const typeName = c => (c.kind === 'refractor' ? REFRACTOR_TIERS[(c.info || {}).tier]?.label
  : c.kind === 'gem' && GEM_TIERS[(c.info || {}).tier] ? `${GEM_TIERS[c.info.tier].label} Gem` : '') || KIND_LABEL[c.kind] || c.kind;
const prize = r => [...Object.entries(r.packs || {}).map(([k, n]) => `${n > 1 ? `${n} × ` : ''}${packName(k)}`), r.tokens ? `${fmt(r.tokens)} tokens` : ''].filter(Boolean).join(' + ');
const last = n => n.split(' ').slice(-1)[0];
// Who's in a match: one full name, or surnames for a pair or a three.
const names = cs => (cs.length === 1 ? cs[0].name : `${cs.slice(0, -1).map(c => last(c.name)).join(', ')} & ${last(cs[cs.length - 1].name)}`);
// A card fitted to a width: Moments lie on their side.
const fit = (c, w) => cardHTML(c, ctx, cardFace(c, ctx).land ? w / 420 : w / 300);
// Base, Foil, Holo and Christmas are the everyday cards; the rest get a glow.
const SPECIAL = c => !['base', 'foil', 'holo', 'xmas'].includes(c.kind);

export async function drawDraft(el, context) {
  panel = el;
  ctx = context;
  panel.innerHTML = '<p class="muted">Loading…</p>';
  const { data, error } = await sb.rpc('draft_state');
  if (error) { panel.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  S = data;
  render();
}

async function act(fn, args) {
  if (busy) return false;
  busy = true;
  panel.querySelectorAll('button').forEach(b => { b.disabled = true; });
  const { data, error } = await sb.rpc(fn, args);
  busy = false;
  if (error) { toast(error.message); render(); return false; }
  S = data;
  return true;
}

// Today's free draft goes first (it's gone at midnight), then any saved ones.
function freeNote() {
  const saved = S.free - (S.daily === 'ready' ? 1 : 0);
  const some = `${saved} free draft${saved === 1 ? '' : 's'}`;
  const note = S.daily === 'ready' ? `<b>Today's free draft</b> is ready. Use it before midnight.${saved ? ` You have ${some} saved too.` : ''}`
    : saved ? `<b>${some}</b> left. After that it's ${fmt(S.entry)} tokens each.` : '';
  const next = S.daily === 'used' ? 'You get another free draft tomorrow.' : '';
  return note || next ? `<p class="dr-free">${[note, next].filter(Boolean).join(' ')}</p>` : '';
}

function render() {
  const d = S.draft;
  const body = show ? gameView() : !d || d.status === 'done' ? (d ? endView(d) : '') + introView(!!d) : d.status === 'picking' ? pickView(d) : readyView(d);
  panel.innerHTML = `<div class="dr">
    ${!S.live && S.super && !show ? '<p class="tc-lab-note">Test mode: only super admins can see this page. Drafts are free and nothing is won.</p>' : ''}
    ${body}
  </div>`;
  // What's been spent or won, at the top. Not while a game is being watched: a
  // prize going in would give away the result.
  if (!show) setNavTokens(S.tokens, S.live ? S.free : null);
  wire();
  if (panel.querySelector('[data-best]')) loadBest();
}

// ------------------------------------------------------------ before a draft

const ladder = (at = -1) => `<ol class="dr-ladder">${S.rewards.map((r, i) => `<li class="${i === at ? 'on' : ''}"><b>${REACHED[i]}</b><span>${esc(prize(r))}</span></li>`).join('')}</ol>`;

function introView(again) {
  return `<section class="dr-intro">
    ${again ? '' : `<ul class="dr-rules">
      <li>Pick a captain, then five more players, each from five cards.</li>
      <li>You can only have each player once, whatever the card.</li>
      <li>Rarer cards play better than the same player's Base card.</li>
      <li>Each game is two trebles and three doubles of 701, then six singles of 501, all best of three.</li>
      <li>Everyone plays a treble, a double and a single. Your picks pair up in order: 1 and 2, 3 and 4, 5 and 6.</li>
      <li>Win four games to win the Draft. Lose one and you're out.</li>
      <li>The cards aren't yours to keep.</li>
    </ul>`}
    ${!S.live && !S.super ? '<p class="muted">Draft is closed for now.</p>' : `<button class="tc-btn gold" data-start>${S.live ? `${again ? 'Draft again' : 'Start a draft'} · ${S.free ? 'Free' : `${fmt(S.entry)} tokens`}` : again ? 'New test draft' : 'Start a test draft'}</button>`}
    ${S.live ? freeNote() : ''}
    ${again ? '' : `<h2 class="cn-sub">Prizes</h2>${ladder()}`}
    <div data-best></div>
    ${S.past.length ? `<h2 class="cn-sub">Your last drafts</h2><ul class="dr-past">${S.past.map(p => `<li class="${p.wins === 4 ? 'won' : ''}"><b>${SHORT[p.wins]}</b><span>Team ${p.rating}</span></li>`).join('')}</ul>` : ''}
    ${S.super ? `<h2 class="cn-sub">Admin</h2>
      <p class="muted small">${S.live ? 'Draft is open to everyone. If you close it, anyone partway through can still finish.' : 'Only super admins can play Draft until you open it.'}</p>
      <button class="tc-btn small${S.live ? '' : ' gold'}" data-live>${S.live ? 'Close Draft' : 'Open Draft to everyone'}</button>
      <p class="muted small">Every player's hidden rating is worked out again each Monday from the latest stats, and new cards are added. This does it now.</p><button class="tc-btn small" data-refresh>Update ratings</button>` : ''}
  </section>`;
}

// The ten best-rated teams anyone has drafted. It's its own request, after the
// page is up, so Draft doesn't wait for it. Each opens to show its cards.
async function loadBest() {
  if (!best) {
    const { data, error } = await sb.rpc('draft_top');
    if (error) return;
    best = data || [];
  }
  const box = panel.querySelector('[data-best]');
  if (!box || !best.length) return;
  box.innerHTML = `<h2 class="cn-sub">Best drafts ever</h2>
    <ol class="dr-best">${best.map((b, i) => `<li class="${b.mine ? 'mine' : ''}"><details data-i="${i}"${i ? '' : ' open'}>
      <summary><i>${i + 1}</i><b class="dr-brating">${b.rating}</b><span><b>${esc(b.name)}</b><small>${REACHED[b.wins]}</small></span></summary>
      <div data-six></div>
    </details></li>`).join('')}</ol>`;
  const cards = el => {
    const six = el.querySelector('[data-six]');
    if (!el.open || six.innerHTML) return;
    const w = Math.min(104, Math.floor((six.clientWidth - 42) / 3));
    six.innerHTML = `<ol class="dr-six" style="--w: ${w}px">${best[el.dataset.i].squad.map((c, i) => `<li><span class="dr-card tc-still">${fit(c, w)}</span><b>${esc(c.name)}</b><span class="dr-type">${i ? '' : 'Captain · '}${esc(typeName(c))}</span></li>`).join('')}</ol>`;
  };
  box.querySelectorAll('details').forEach(el => { cards(el); el.addEventListener('toggle', () => cards(el)); });
}

// ------------------------------------------------------------ picking

// The five cards are dealt face down, then turned over one at a time from
// left to right. They can't be picked until they've all been turned.
function pickView(d) {
  const n = d.squad.length, key = d.offer.map(c => c.id).join();
  const deal = key !== dealt && !calm();
  const w = wide();
  return `<div class="dr-head"><h2>${n ? `Pick ${n + 1} of ${SIZE}` : 'Pick your captain'}</h2>${scrapBtn()}</div>
    ${squadStrip(d)}
    <div class="dr-offer${deal ? ' dealing' : ''}" style="--w: ${w}px">${d.offer.map((c, i) => `<button class="tc-reset dr-choice${SPECIAL(c) ? ' special' : ''}" data-pick="${esc(c.id)}" style="--i: ${i}" aria-label="Pick ${esc(c.name)}, ${esc(typeName(c))}">
      <span class="dr-card">
        ${deal ? `<span class="dr-back" aria-hidden="true"><span class="tc-card" style="--s: ${w / 300}"><span class="tc-design">${cardBack()}</span></span></span>` : ''}
        <span class="dr-front tc-still">${fit(c, w)}</span>
      </span>
      <span class="dr-label"><b>${esc(c.name)}</b><span class="dr-type">${esc(typeName(c))}</span></span>
    </button>`).join('')}</div>`;
}

const scrapBtn = () => (S.draft?.test && S.super ? '<button class="tc-linkbtn" data-scrap>Scrap this draft</button>' : '');

function squadStrip(d) {
  const slots = Array.from({ length: SIZE }, (_, i) => d.squad[i]);
  return `<ol class="dr-squad">${slots.map((c, i) => (c ? `<li class="${i === d.squad.length - 1 && d.status === 'picking' ? 'new' : ''}">
      <span class="dr-card tc-still">${fit(c, 50)}</span>
      <span class="dr-sname">${esc(last(c.name))}</span>
    </li>` : '<li class="empty"><span class="dr-blank"></span></li>')).join('')}</ol>`;
}

// The team's rating out of 100, as a ring that fills.
const ring = (n, label = 'Team rating') => `<div class="dr-ring" style="--n: ${n}" role="img" aria-label="${label} ${n} out of 100"><b data-count="${n}">${n}</b><span>${label}</span></div>`;

// Counts the team rating up the first time it's shown.
function countUp(d) {
  const el = panel.querySelector('.dr-ring'), num = el?.querySelector('[data-count]');
  if (!num || rated === d.id || calm()) return;
  rated = d.id;
  const to = Number(num.dataset.count), t0 = performance.now();
  const tick = t => {
    if (!num.isConnected) return;
    const k = Math.min(1, (t - t0) / 1100), v = Math.round(to * (1 - (1 - k) ** 3));
    num.textContent = v;
    el.style.setProperty('--n', v);
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------ between games

// The four rounds, with how each went so far.
const bracket = d => `<ol class="dr-rounds">${ROUNDS.map((r, i) => {
  const g = d.games[i], next = i === d.wins && d.status === 'playing';
  return `<li class="${g ? (g.won ? 'won' : 'lost') : next ? 'next' : ''}"><span>${r}</span><b>${g ? `${g.for}–${g.against}` : next ? 'Next' : '–'}</b></li>`;
}).join('')}</ol>`;
const replays = d => (d.games.length ? `<p class="dr-replays">Watch again: ${d.games.map((g, i) => `<button class="tc-linkbtn" data-watch="${i}">${ROUNDS[i]}</button>`).join(' ')}</p>` : '');

// The team as one panel, made to be screenshotted: whose it is, its rating, all
// six cards and how it's done. It fits on a phone's screen.
function poster(d, title) {
  const w = Math.min(124, Math.floor((panel.clientWidth - 40) / 3));
  return `<section class="dr-poster${d.wins === 4 ? ' champions' : ''}" style="--w: ${w}px">
    <header><div><p>${esc(ctx.owner)}</p><h2>${title}</h2></div>${ring(d.rating)}</header>
    <ol class="dr-six">${d.squad.map((c, i) => `<li><span class="dr-card tc-still">${fit(c, w)}</span><b>${esc(c.name)}</b><span class="dr-type">${i ? '' : 'Captain · '}${esc(typeName(c))}</span></li>`).join('')}</ol>
    ${d.games.length ? bracket(d) : ''}
    <footer>uosdarts.com</footer>
  </section>`;
}

function readyView(d) {
  return `<button class="tc-btn gold dr-go" data-play>Play the ${ROUNDS[d.wins]}</button>
    ${poster(d, 'Draft team')}
    ${replays(d)}
    <h3 class="cn-sub">Prizes</h3>${ladder(d.wins)}
    <p>${scrapBtn()}</p>`;
}

function endView(d) {
  return `<section class="dr-end">
    ${poster(d, REACHED[d.wins])}
    <p class="dr-prize">${d.test ? 'You would have won' : 'You won'}: <b>${esc(prize(d.reward))}</b></p>
    ${!d.test ? '<p><a href="/cards/packs/">Open your packs</a></p>' : ''}
    ${replays(d)}
  </section>`;
}

// ------------------------------------------------------------ a game

// A computer team is named after its first player.
const oppName = g => `Team ${last(g.opp[0].name)}`;

// Where the playback has got to: match m (-1 is the line-ups before it starts, one past the last is the result) with n legs of it shown.
function watch(i) {
  clearTimeout(show?.timer);
  const d = S.draft;
  show = { game: d.games[i], squad: d.squad, rating: d.rating, m: -1, n: 0, timer: 0 };
  render();
  panel.scrollIntoView({ block: 'start' });
}

// Both teams, six against six, before the first match. It waits for the button,
// so there's time to look (or take a screenshot).
function lineups() {
  const g = show.game, big = panel.clientWidth > 640;
  const w = big ? Math.min(118, Math.floor((panel.clientWidth - 130) / 6)) : Math.floor((panel.clientWidth - 72) / 4);
  const side = (cs, name, rating, cls) => `<div class="dr-lineup ${cls}"><b>${esc(name)}</b><span class="dr-type">Rated ${rating}</span>
      <ol>${cs.map(c => `<li><span class="dr-card tc-still">${fit(c, w)}</span><span class="dr-sname">${esc(last(c.name))}</span></li>`).join('')}</ol></div>`;
  return `<div class="dr-head"><h2>${ROUNDS[g.no - 1]}</h2><button class="tc-linkbtn" data-skip>Skip to the result</button></div>
    <section class="dr-versus" style="--w: ${w}px">
      ${side(show.squad, ctx.owner, show.rating, 'us')}<i>v</i>${side(g.opp, oppName(g), g.opp_rating, 'them')}
      <footer>Draft ${ROUNDS[g.no - 1]} · uosdarts.com</footer>
    </section>
    <button class="tc-btn gold dr-go" data-go>Start the game</button>`;
}

const pips = (legs, n, side) => `<span class="dr-pips">${[0, 1].map(i => {
  const won = legs.slice(0, n).filter(l => l.w === side).length;
  return `<i class="${i < won ? 'on' : ''}${i === won - 1 && legs[n - 1]?.w === side ? ' new' : ''}"></i>`;
}).join('')}</span>`;

function gameView() {
  if (show.m < 0) return lineups();
  const g = show.game, { m, n } = show, total = g.matches.length, over = m >= total, done = g.matches.slice(0, m);
  const us = done.filter(x => x.for === 2).length, them = done.length - us;
  return `<div class="dr-head"><h2>${ROUNDS[g.no - 1]}</h2>${over ? '' : '<button class="tc-linkbtn" data-skip>Skip to the result</button>'}</div>
    <div class="dr-board">
      <div><span>Your team</span><small>Rated ${show.rating}</small></div>
      <b data-score>${us}–${them}</b>
      <div><span>${esc(oppName(g))}</span><small>Rated ${g.opp_rating}</small></div>
    </div>
    <div class="dr-stage" data-stage>${stage()}</div>
    <ol class="dr-sheet">${g.matches.map((x, i) => (x.kind !== g.matches[i - 1]?.kind ? `<li class="head">${x.kind}</li>` : '') + sheetRow(x, i)).join('')}
    </ol>
    <p class="muted small">Trebles and doubles are 701, singles 501, all best of three. The small numbers are three-dart averages.</p>`;
}

function sheetRow(x, i) {
  const { game: g, squad, m } = show, played = i < m;
  return `<li class="${played ? (x.for === 2 ? 'won' : 'lost') : i === m ? 'now' : ''}">
    <span>${esc(names(squad.slice(x.from, x.to)))}${played ? `<small>${x.avg[0]}</small>` : ''}</span>
    <b>${played ? `${x.for}–${x.against}` : 'v'}</b>
    <span>${esc(names(g.opp.slice(x.from, x.to)))}${played ? `<small>${x.avg[1]}</small>` : ''}</span></li>`;
}

// The match being played: both sides' cards, the legs won so far, and what just
// happened.
function stage() {
  const g = show.game, { m, n } = show, total = g.matches.length;
  if (m === total) {
    const title = g.won ? (g.no === 4 ? 'Champions' : `Through to the ${ROUNDS[g.no]}`) : g.no === 4 ? 'Runner-up' : 'Knocked out';
    return `<div class="dr-verdict ${g.won ? 'good' : 'bad'}"><b>${title}</b>
      <span>${g.for}–${g.against}</span>
      <button class="tc-btn gold" data-on>${g.won && g.no < 4 ? 'Carry on' : 'See your prize'}</button></div>`;
  }
  const x = g.matches[m], a = show.squad.slice(x.from, x.to), b = g.opp.slice(x.from, x.to), leg = x.legs[n - 1], fin = n === x.legs.length;
  const w = [104, 78, 66][a.length - 1] * (innerWidth > 760 || a.length === 1 ? 1 : .84);
  const side = (cs, s) => `<div class="dr-side${leg ? (leg.w === s ? ' took' : ' dropped') : ''}${fin ? (((s === 1) === (x.for === 2)) ? ' winner' : ' loser') : ''}">
      <span class="dr-hand">${cs.map(c => `<span class="dr-card tc-still">${fit(c, w)}</span>`).join('')}</span><b>${esc(names(cs))}</b>${pips(x.legs, n, s)}</div>`;
  // Three names are too long for the middle, so a pair or a three goes by its team.
  const who = one => (a.length === 1 ? `${(one ? a : b)[0].name} wins` : `${one ? 'Your team' : oppName(g)} wins`), nth = i => g.matches.slice(0, i + 1).filter(y => y.kind === x.kind).length;
  const say = !leg ? `${x.kind} ${nth(m)} of ${nth(total)}`
    : fin ? `${who(x.for === 2)} ${Math.max(x.for, x.against)}–${Math.min(x.for, x.against)}` : `${who(leg.w === 1)} leg ${n}`;
  // How many darts the leg took, the last one of the match included.
  const how = leg ? `${fin ? `Leg ${n} in ` : 'In '}${leg.d} darts` : '';
  return `${side(a, 1)}<p class="dr-say" aria-live="polite">${fin ? `<b>${esc(say)}</b>` : esc(say)}${how ? `<small>${how}</small>` : ''}</p>${side(b, 2)}`;
}

// One beat: the next leg, or the next match. Only what changed is redrawn, so
// the cards sit still while a match is on.
function step() {
  if (!show || !panel.isConnected) return;
  const g = show.game, x = g.matches[show.m];
  if (x && show.n < x.legs.length) {
    show.n++;
    const el = panel.querySelector('[data-stage]'), next = document.createElement('div');
    next.innerHTML = stage();
    el.querySelectorAll('.dr-side').forEach((s, i) => {
      const t = next.querySelectorAll('.dr-side')[i];
      s.className = t.className;
      s.querySelector('.dr-pips').replaceWith(t.querySelector('.dr-pips'));
    });
    el.querySelector('.dr-say').replaceWith(next.querySelector('.dr-say'));
    show.timer = setTimeout(step, show.n === x.legs.length ? MATCH : LEG);
    return;
  }
  // The match is over: on to the next, or the result.
  show.m++;
  show.n = 0;
  render();
  if (show.m < g.matches.length) show.timer = setTimeout(step, LEG);
}

function stop() {
  clearTimeout(show?.timer);
  show = null;
}

// ------------------------------------------------------------ buttons

function wire() {
  const on = (sel, fn) => panel.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
  const d = S.draft;
  // Once every card is face up, the offer can be picked from.
  const dealing = panel.querySelector('.dr-offer.dealing');
  if (dealing) {
    dealt = d.offer.map(c => c.id).join();
    setTimeout(() => {
      dealing.classList.remove('dealing');
      dealing.querySelectorAll('.dr-back').forEach(b => b.remove());
    }, 2150);
  }
  if (!show && d && (d.status === 'playing')) countUp(d);
  on('[data-start]', async () => { if (await act('draft_start')) { render(); panel.scrollIntoView({ block: 'start' }); } });
  on('[data-pick]', async b => {
    if (b.closest('.dealing')) return;
    b.classList.add('picked');
    b.closest('.dr-offer').classList.add('chosen');
    const seen = new Promise(r => { setTimeout(r, calm() ? 0 : 450); });
    if (await act('draft_pick', { p_card: b.dataset.pick })) { await seen; render(); panel.scrollIntoView({ block: 'start' }); }
  });
  on('[data-play]', async () => { if (await act('draft_play')) { best = null; watch(S.draft.games.length - 1); } });
  on('[data-watch]', b => watch(Number(b.dataset.watch)));
  on('[data-go]', () => { show.m = 0; render(); panel.scrollIntoView({ block: 'start' }); show.timer = setTimeout(step, LEG); });
  on('[data-skip]', () => { clearTimeout(show.timer); show.m = show.game.matches.length; render(); });
  on('[data-on]', () => { stop(); render(); panel.querySelector('.dr').scrollIntoView({ block: 'start' }); });
  on('[data-scrap]', async () => { if (await act('draft_scrap')) render(); });
  on('[data-live]', async () => {
    if (!confirm(S.live ? 'Close Draft? Nobody will be able to start a new one.' : `Open Draft to everyone? Each one will cost ${fmt(S.entry)} tokens and win real prizes.`)) return;
    const { data, error } = await sb.rpc('super_draft_live', { p_live: !S.live });
    if (error) { toast(error.message); return; }
    S.live = data;
    toast(data ? 'Draft is open' : 'Draft is closed', false);
    render();
  });
  on('[data-refresh]', async () => {
    const { data, error } = await sb.rpc('draft_refresh');
    if (error) toast(error.message); else toast(`Ratings updated for ${data} cards`, false);
  });
}
