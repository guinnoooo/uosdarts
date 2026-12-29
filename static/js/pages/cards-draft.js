// Draft: pick a captain from five cards, then fill a squad of six from offers
// of five, and play a knockout from the Round of 16 to the Final against
// computer teams. A game is ten matches like a UDUK one: two trebles and two
// doubles of 701, then six singles of 501, all best of three, with a team
// decider if it finishes 5–5. The database does all of
// it (draft_start, draft_pick, draft_play): it makes the offers, rates the
// cards and plays the legs, and never sends a card's rating here, only the
// team's. This page shows the choices and plays back who won each leg.
//
// Only loaded on /cards/draft/, with its own stylesheet, so no other page
// carries it.

import { sb, esc, toast } from '../db.js';
import { KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, cardBack, packName, rarity } from '../cards.js';

let S = null;       // the state from the database
let ctx = null;
let panel = null;
let busy = false;
let show = null;    // a game being played back: { game, squad, rating, at, timer }
let dealt = '';     // the offer already dealt out, so a redraw doesn't deal it again
let rated = 0;      // the draft whose team rating has been counted up

const SIZE = 6;
const ROUNDS = ['Round of 16', 'Quarter-final', 'Semi-final', 'Final'];
// How far a draft got, by its wins.
const REACHED = ['Out in the Round of 16', 'Out in the Quarter-final', 'Out in the Semi-final', 'Runner-up', 'Champions'];
const SHORT = ['R16', 'QF', 'SF', 'F', 'W'];
// How long each beat of a game lasts, in milliseconds.
const LEG = 1200, MATCH = 1700, DECIDER = 3000;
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
const TIERS = { gold: ['Gold pick', 'All five are strong cards'], elite: ['Elite pick', 'All five are among the best in Draft'] };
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

function render() {
  const d = S.draft;
  const body = show ? gameView() : !d || d.status === 'done' ? (d ? endView(d) : '') + introView(!!d) : d.status === 'picking' ? pickView(d) : readyView(d);
  panel.innerHTML = `<div class="dr">
    ${!S.live && !show ? '<p class="tc-lab-note">Test mode: only super admins can see this page. Drafts are free and nothing is won.</p>' : ''}
    ${body}
  </div>`;
  wire();
}

// ------------------------------------------------------------ before a draft

const ladder = (at = -1) => `<ol class="dr-ladder">${S.rewards.map((r, i) => `<li class="${i === at ? 'on' : ''}"><b>${REACHED[i]}</b><span>${esc(prize(r))}</span></li>`).join('')}</ol>`;

function introView(again) {
  return `<section class="dr-intro">
    ${again ? '' : `<ul class="dr-rules">
      <li>Pick a captain, then five more players, each from five cards.</li>
      <li>Rarer cards play better than the same player's Base card.</li>
      <li>Each game is two trebles and two doubles of 701, then six singles of 501, all best of three. At 5–5 it's a team decider: one leg of 1001.</li>
      <li>Everyone plays a treble and a single. Your first four picks play the doubles too.</li>
      <li>Win four games to win the Draft. Lose one and you're out.</li>
      <li>The cards aren't yours to keep.</li>
    </ul>`}
    <button class="tc-btn gold" data-start>${S.live ? `${again ? 'Draft again' : 'Start a draft'} · ${fmt(S.entry)} tokens` : again ? 'New test draft' : 'Start a test draft'}</button>
    ${again ? '' : `<h2 class="cn-sub">Prizes</h2>${ladder()}`}
    ${S.past.length ? `<h2 class="cn-sub">Your last drafts</h2><ul class="dr-past">${S.past.map(p => `<li class="${p.wins === 4 ? 'won' : ''}"><b>${SHORT[p.wins]}</b><span>Team ${p.rating}</span></li>`).join('')}</ul>` : ''}
    ${S.super ? '<h2 class="cn-sub">Admin</h2><p class="muted small">Works out every player\'s hidden rating again from the latest stats, and adds any new cards to Draft. Ratings don\'t change until you press it.</p><button class="tc-btn small" data-refresh>Update ratings</button>' : ''}
  </section>`;
}

// ------------------------------------------------------------ picking

// The five cards are dealt face down, then turned over one at a time with the
// rarest last. They can't be picked until they've all been turned.
function pickView(d) {
  const n = d.squad.length, key = d.offer.map(c => c.id).join();
  const deal = key !== dealt && !calm();
  const w = wide();
  const order = d.offer.map((c, i) => i).sort((a, b) => rarity(d.offer[b]) - rarity(d.offer[a]));
  return `<div class="dr-head"><h2>${n ? `Pick ${n + 1} of ${SIZE}` : 'Pick your captain'}</h2>${scrapBtn()}</div>
    ${squadStrip(d)}
    ${TIERS[d.tier] ? `<p class="dr-tier ${d.tier}"><b>${TIERS[d.tier][0]}</b> ${TIERS[d.tier][1]}</p>` : ''}
    <div class="dr-offer${deal ? ' dealing' : ''}" style="--w: ${w}px">${d.offer.map((c, i) => `<button class="tc-reset dr-choice${SPECIAL(c) ? ' special' : ''}" data-pick="${esc(c.id)}" style="--i: ${i}; --f: ${order.indexOf(i)}" aria-label="Pick ${esc(c.name)}, ${esc(typeName(c))}">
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
  const g = d.games[i];
  return `<li class="${g ? (g.won ? 'won' : 'lost') : i === d.wins && d.status === 'playing' ? 'next' : ''}">
    <span>${r}</span><b>${g ? score(g) : i === d.wins && d.status === 'playing' ? 'Next' : '–'}</b>
    ${g ? `<button class="tc-linkbtn" data-watch="${i}">Watch</button>` : ''}</li>`;
}).join('')}</ol>`;
const score = g => `${g.for}–${g.against}${g.decider ? '*' : ''}`;
const deciderNote = d => (d.games.some(g => g.decider) ? '<p class="muted small">* settled by the team decider</p>' : '');

function readyView(d) {
  return `<div class="dr-head"><h2>${ROUNDS[d.wins]}</h2>${scrapBtn()}</div>
    <div class="dr-ready">${ring(d.rating)}<div>${squadStrip(d)}</div></div>
    <button class="tc-btn gold" data-play>Play the ${ROUNDS[d.wins]}</button>
    ${bracket(d)}${deciderNote(d)}
    <h3 class="cn-sub">Prizes</h3>${ladder(d.wins)}`;
}

function endView(d) {
  return `<section class="dr-end${d.wins === 4 ? ' champions' : ''}">
    <h2>${REACHED[d.wins]}</h2>
    <p class="dr-prize">${d.test ? 'You would have won' : 'You won'}: <b>${esc(prize(d.reward))}</b></p>
    ${!d.test ? '<p><a href="/cards/packs/">Open your packs</a></p>' : ''}
    ${bracket(d)}${deciderNote(d)}
    <div class="dr-ready">${ring(d.rating)}<div>${squadStrip(d)}</div></div>
  </section>`;
}

// ------------------------------------------------------------ a game

// A computer team is named after its first player.
const oppName = g => `Team ${last(g.opp[0].name)}`;

// Where the playback has got to: match m (one past the last is the decider, two
// past is the result) with n legs of it shown.
function watch(i) {
  clearTimeout(show?.timer);
  const d = S.draft;
  show = { game: d.games[i], squad: d.squad, rating: d.rating, m: 0, n: 0, timer: 0 };
  render();
  panel.scrollIntoView({ block: 'start' });
  show.timer = setTimeout(step, LEG);
}

const pips = (legs, n, side) => `<span class="dr-pips">${[0, 1].map(i => {
  const won = legs.slice(0, n).filter(l => l.w === side).length;
  return `<i class="${i < won ? 'on' : ''}${i === won - 1 && legs[n - 1]?.w === side ? ' new' : ''}"></i>`;
}).join('')}</span>`;

function gameView() {
  const g = show.game, { m, n } = show, total = g.matches.length, over = m > total, done = g.matches.slice(0, m);
  const us = done.filter(x => x.for === 2).length, them = done.length - us;
  return `<div class="dr-head"><h2>${ROUNDS[g.no - 1]}</h2>${over ? '' : '<button class="tc-linkbtn" data-skip>Skip to the result</button>'}</div>
    <div class="dr-board">
      <div><span>Your team</span><small>Rated ${show.rating}</small></div>
      <b data-score>${us}–${them}</b>
      <div><span>${esc(oppName(g))}</span><small>Rated ${g.opp_rating}</small></div>
    </div>
    <div class="dr-stage" data-stage>${stage()}</div>
    <ol class="dr-sheet">${g.matches.map((x, i) => (x.kind !== g.matches[i - 1]?.kind ? `<li class="head">${x.kind}</li>` : '') + sheetRow(x, i)).join('')}
      ${g.decider && m >= total ? `<li class="${over ? (g.won ? 'won' : 'lost') : 'now'}"><span>Your team</span><b>${over ? (g.won ? '1–0' : '0–1') : '1001'}</b><span>${esc(oppName(g))}</span></li>` : ''}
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
  if (m > total) {
    const title = g.won ? (g.no === 4 ? 'Champions' : `Through to the ${ROUNDS[g.no]}`) : g.no === 4 ? 'Runner-up' : 'Knocked out';
    return `<div class="dr-verdict ${g.won ? 'good' : 'bad'}"><b>${title}</b>
      <span>${g.decider ? `5–5, then ${g.won ? 'your team' : esc(oppName(g))} won the decider in ${g.decider.d} darts` : `${g.for}–${g.against}`}</span>
      <button class="tc-btn gold" data-on>${g.won && g.no < 4 ? 'Carry on' : 'See your prize'}</button></div>`;
  }
  if (m === total) {
    return `<div class="dr-verdict"><b>5–5. Team decider</b><span>One leg of 1001, everyone throwing</span></div>`;
  }
  const x = g.matches[m], a = show.squad.slice(x.from, x.to), b = g.opp.slice(x.from, x.to), leg = x.legs[n - 1], fin = n === x.legs.length;
  const w = [104, 78, 66][a.length - 1] * (innerWidth > 760 || a.length === 1 ? 1 : .84);
  const side = (cs, s) => `<div class="dr-side${leg ? (leg.w === s ? ' took' : ' dropped') : ''}${fin ? (((s === 1) === (x.for === 2)) ? ' winner' : ' loser') : ''}">
      <span class="dr-hand">${cs.map(c => `<span class="dr-card tc-still">${fit(c, w)}</span>`).join('')}</span><b>${esc(names(cs))}</b>${pips(x.legs, n, s)}</div>`;
  // Three names are too long for the middle, so a pair or a three goes by its team.
  const who = one => (a.length === 1 ? `${(one ? a : b)[0].name} wins` : `${one ? 'Your team' : oppName(g)} wins`), nth = i => g.matches.slice(0, i + 1).filter(y => y.kind === x.kind).length;
  const say = !leg ? `${x.kind} ${nth(m)} of ${nth(total)}`
    : fin ? `${who(x.for === 2)} ${Math.max(x.for, x.against)}–${Math.min(x.for, x.against)}`
      : `${who(leg.w === 1)} leg ${n} in ${leg.d} darts`;
  return `${side(a, 1)}<p class="dr-say" aria-live="polite">${esc(say)}</p>${side(b, 2)}`;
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
  // The match is over: on to the next, the decider, or the result.
  show.m += show.m === g.matches.length - 1 && !g.decider ? 2 : 1;
  show.n = 0;
  render();
  if (show.m <= g.matches.length) show.timer = setTimeout(step, show.m === g.matches.length ? DECIDER : LEG);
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
  on('[data-play]', async () => { if (await act('draft_play')) watch(S.draft.games.length - 1); });
  on('[data-watch]', b => watch(Number(b.dataset.watch)));
  on('[data-skip]', () => { clearTimeout(show.timer); show.m = show.game.matches.length + 1; render(); });
  on('[data-on]', () => { stop(); render(); });
  on('[data-scrap]', async () => { if (await act('draft_scrap')) render(); });
  on('[data-refresh]', async () => {
    const { data, error } = await sb.rpc('draft_refresh');
    if (error) toast(error.message); else toast(`Ratings updated for ${data} cards`, false);
  });
}
