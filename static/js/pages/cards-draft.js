// Draft: pick a captain from five cards, then fill a squad of five from
// offers of five, and play up to four games against computer squads. The
// database does all of it (draft_start, draft_pick, draft_play): it makes the
// offers, rates the cards and throws the darts, and never sends a rating
// here. This page shows the choices and plays back the legs.
//
// Only loaded on /cards/draft/, with its own stylesheet, so no other page
// carries it.

import { sb, esc, toast } from '../db.js';
import { KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, packName } from '../cards.js';

let S = null;       // the state from the database
let ctx = null;
let panel = null;
let busy = false;
let show = null;    // a game being played back: { game, leg, visit, timer }

const SIZE = 5;
const fmt = n => Number(n).toLocaleString('en-GB');
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const typeName = c => (c.kind === 'refractor' ? REFRACTOR_TIERS[(c.info || {}).tier]?.label
  : c.kind === 'gem' && GEM_TIERS[(c.info || {}).tier] ? `${GEM_TIERS[c.info.tier].label} Gem` : '') || KIND_LABEL[c.kind] || c.kind;
const signed = n => (n > 0 ? `+${n}` : String(n));
const prize = r => [...Object.entries(r.packs || {}).map(([k, n]) => `${n > 1 ? `${n} × ` : ''}${packName(k)}`), r.tokens ? `${fmt(r.tokens)} tokens` : ''].filter(Boolean).join(' + ');
// A card fitted to a width: Moments and Rivalries lie on their side.
const fit = (c, w) => cardHTML(c, ctx, cardFace(c, ctx).land ? w / 420 : w / 300);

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
    ${!S.live ? '<p class="tc-lab-note">Test mode: only super admins can see this page. Drafts are free and nothing is won.</p>' : ''}
    ${body}
  </div>`;
  wire();
}

// ------------------------------------------------------------ before a draft

const ladder = (wins = -1) => `<ol class="dr-ladder">${S.rewards.map((r, i) => `<li class="${i === wins ? 'on' : ''}"><b>${plural(i, 'win')}</b><span>${esc(prize(r))}</span></li>`).join('')}</ol>`;

function introView(again) {
  return `<section class="dr-intro">
    ${again ? '' : `<ul class="dr-rules">
      <li>Pick a captain, then four more players, each from five cards.</li>
      <li>Cards that go together get chemistry and play better. Links to your captain count double.</li>
      <li>Each game is five legs, one per player. Win three to go through.</li>
      <li>Lose a game and your draft is over. Four wins is the most you can get.</li>
      <li>The cards aren't yours to keep.</li>
    </ul>`}
    <button class="tc-btn gold" data-start>${S.live ? `${again ? 'Draft again' : 'Start a draft'} · ${fmt(S.entry)} tokens` : again ? 'New test draft' : 'Start a test draft'}</button>
    ${again ? '' : `<h2 class="cn-sub">Prizes</h2>${ladder()}`}
    ${S.past.length ? `<h2 class="cn-sub">Your last drafts</h2><p class="dr-past">${S.past.map(p => `<span>${p.wins}</span>`).join('')}<small class="muted">wins, newest first</small></p>` : ''}
    ${S.super ? '<h2 class="cn-sub">Admin</h2><p class="muted small">Ratings stay fixed until you update them from the latest stats.</p><button class="tc-btn small" data-refresh>Update ratings</button>' : ''}
  </section>`;
}

// ------------------------------------------------------------ picking

function pickView(d) {
  const n = d.squad.length;
  return `<div class="dr-head"><h2>${n ? `Pick ${n + 1} of ${SIZE}` : 'Pick your captain'}</h2>${scrapBtn()}</div>
    ${n ? squadStrip(d) : ''}
    <div class="dr-offer">${d.offer.map(c => `<button class="tc-reset dr-choice" data-pick="${esc(c.id)}" aria-label="Pick ${esc(c.name)}, ${esc(typeName(c))}">
      <span class="dr-card tc-still">${fit(c, 150)}</span>
      <b>${esc(c.name)}</b><span class="dr-type">${esc(typeName(c))}</span>
      ${linkTags(c.links, d.squad)}
    </button>`).join('')}</div>`;
}

function linkTags(links, squad) {
  if (!links?.length) return '';
  return `<span class="dr-tags">${links.map(l => `<span class="dr-tag${l.pts < 0 ? ' bad' : ''}">${signed(l.pts)} ${esc(l.label)}: ${esc(squad[l.with]?.name || '')}</span>`).join('')}</span>`;
}

const scrapBtn = () => (S.draft?.test && S.super ? '<button class="tc-linkbtn" data-scrap>Scrap this draft</button>' : '');

function squadStrip(d) {
  const slots = Array.from({ length: SIZE }, (_, i) => d.squad[i]);
  return `<ol class="dr-squad">${slots.map((c, i) => (c ? `<li>
      <span class="dr-card tc-still">${fit(c, 62)}</span>
      <span class="dr-sname">${esc(c.name.split(' vs ').map(n => n.split(' ').slice(-1)[0]).join(' v '))}</span>
      <span class="dr-chem${d.chem[i] < 0 ? ' bad' : d.chem[i] ? ' good' : ''}" title="Chemistry">${signed(d.chem[i])}</span>
    </li>` : '<li class="empty"><span class="dr-blank"></span></li>')).join('')}</ol>`;
}

// ------------------------------------------------------------ between games

function chemList(d) {
  if (!d.links.length) return '<p class="muted small">No chemistry in this squad.</p>';
  return `<ul class="dr-links">${d.links.map(l => `<li><b class="${l.pts < 0 ? 'bad' : 'good'}">${signed(l.pts * (l.i === 0 ? 2 : 1))}</b> ${esc(d.squad[l.i].name)} and ${esc(d.squad[l.j].name)}: ${esc(l.label)}</li>`).join('')}</ul>`;
}

const results = d => (d.games.length ? `<ul class="dr-results">${d.games.map((g, i) => `<li><b class="${g.won ? 'good' : 'bad'}">${g.won ? 'Won' : 'Lost'} ${g.for}–${g.against}</b> v ${esc(oppName(g))} <button class="tc-linkbtn" data-watch="${i}">Watch again</button></li>`).join('')}</ul>` : '');

function readyView(d) {
  return `<div class="dr-head"><h2>Game ${d.wins + 1} of 4</h2>${scrapBtn()}</div>
    ${squadStrip(d)}
    <button class="tc-btn gold" data-play>Play game ${d.wins + 1}</button>
    ${results(d)}
    <h3 class="cn-sub">Chemistry</h3>${chemList(d)}
    <h3 class="cn-sub">Prizes</h3>${ladder(d.wins)}`;
}

function endView(d) {
  return `<section class="dr-end">
    <h2>${d.wins === 4 ? 'Four wins out of four' : plural(d.wins, 'win')}</h2>
    <p class="dr-prize">${d.test ? 'You would have won' : 'You won'}: <b>${esc(prize(d.reward))}</b></p>
    ${!d.test && Object.keys(d.reward.packs || {}).length ? '<p><a href="/cards/packs/">Open your packs</a></p>' : ''}
    ${results(d)}
    ${squadStrip(d)}
  </section>`;
}

// ------------------------------------------------------------ a game

// A computer squad is named after its first player.
const oppName = g => `${g.opp[0].name.split(' ')[0]}'s five`;

function watch(i) {
  clearTimeout(show?.timer);
  show = { game: S.draft.games[i], squad: S.draft.squad, leg: 0, visit: 0, timer: 0 };
  render();
  step();
}

// How many visits each side has had by `n` visits into a leg.
function sides(leg, n) {
  const lead = Math.ceil(n / 2), other = Math.floor(n / 2);
  return leg.first === 1 ? [lead, other] : [other, lead];
}
const total = leg => leg.a.length + leg.b.length;
const sum = l => l.reduce((t, x) => t + x, 0);
const average = (scores, darts) => (darts ? (sum(scores) / darts * 3).toFixed(1) : '–');

function gameView() {
  const g = show.game, k = Math.min(show.leg, SIZE - 1), leg = g.legs[k], over = show.leg >= SIZE;
  const done = g.legs.slice(0, show.leg);
  const score = [done.filter(l => l.won).length, done.filter(l => !l.won).length];
  const us = show.squad[k], them = g.opp[k];
  return `<div class="dr-head"><h2>Game ${g.no}</h2><button class="tc-linkbtn" data-skip>${over ? '' : 'Skip to the result'}</button></div>
    <p class="dr-score"><span>Your squad</span><b>${score[0]}–${score[1]}</b><span>${esc(oppName(g))}</span></p>
    ${over ? `<p class="dr-verdict ${g.won ? 'good' : 'bad'}">${g.won ? (g.no === 4 ? 'You won all four' : 'You go through') : 'Your draft is over'}</p>
      <button class="tc-btn gold" data-on>${g.won && g.no < 4 ? 'Carry on' : 'See your prize'}</button>`
      : `<div class="dr-leg">
        ${[us, them].map((c, s) => `<div class="dr-side">
          <span class="dr-card tc-still">${fit(c, 104)}</span>
          <span class="dr-sname">${esc(c.name)}</span>
          <b class="dr-rem" data-rem="${s}">501</b>
          <span class="dr-last" data-last="${s}">&nbsp;</span>
        </div>`).join('')}
      </div>`}
    <ol class="dr-legs">${g.legs.map((l, i) => `<li class="${i === show.leg ? 'now' : ''}">
      <span>${esc(show.squad[i].name)}</span>
      ${i < show.leg ? `<b><i class="${l.won ? 'good' : ''}">${average(l.a, l.darts[0])}</i> <em>${l.won ? 'won' : 'lost'}</em> <i class="${l.won ? '' : 'good'}">${average(l.b, l.darts[1])}</i></b>` : '<b class="muted">v</b>'}
      <span>${esc(g.opp[i].name)}</span></li>`).join('')}</ol>
    ${show.leg ? '<p class="muted small">Numbers are three-dart averages for the leg.</p>' : ''}`;
}

// One visit at a time: only the two scores change, not the whole page.
function step() {
  if (!show || !panel.isConnected || show.leg >= SIZE) return;
  const leg = show.game.legs[show.leg], n = show.visit;
  const [a, b] = sides(leg, n);
  [[leg.a, a], [leg.b, b]].forEach(([scores, upto], s) => {
    const rem = panel.querySelector(`[data-rem="${s}"]`), last = panel.querySelector(`[data-last="${s}"]`);
    if (!rem) return;
    rem.textContent = 501 - sum(scores.slice(0, upto));
    last.textContent = upto ? `Scored ${scores[upto - 1]}` : '\u00a0';
    // Whose visit it is next.
    rem.closest('.dr-side').classList.toggle('on', n < total(leg) && (n % 2 === 0) === (leg.first === s + 1));
  });
  if (n >= total(leg)) {
    show.timer = setTimeout(() => { show.leg++; show.visit = 0; render(); step(); }, 1100);
    return;
  }
  show.visit++;
  show.timer = setTimeout(step, 230);
}

function stop() {
  clearTimeout(show?.timer);
  show = null;
}

// ------------------------------------------------------------ buttons

function wire() {
  const on = (sel, fn) => panel.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
  on('[data-start]', async () => { if (await act('draft_start')) render(); });
  on('[data-pick]', async b => {
    b.classList.add('picked');
    if (await act('draft_pick', { p_card: b.dataset.pick })) { render(); panel.scrollIntoView({ block: 'start' }); }
  });
  on('[data-play]', async () => { if (await act('draft_play')) watch(S.draft.games.length - 1); });
  on('[data-watch]', b => watch(Number(b.dataset.watch)));
  on('[data-skip]', () => { clearTimeout(show.timer); show.leg = SIZE; render(); });
  on('[data-on]', () => { stop(); render(); });
  on('[data-scrap]', async () => { if (await act('draft_scrap')) render(); });
  on('[data-refresh]', async () => {
    const { data, error } = await sb.rpc('draft_refresh');
    if (error) toast(error.message); else toast(`Ratings updated for ${data} cards`, false);
  });
}
