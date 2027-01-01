// Career mode: a UoS darts career from fresher to alumni. Plan each week's
// free days, then play it: Monday PCs, UDUK and the social on Wednesdays,
// Franny on Thursdays and the majors on Saturdays. Each match can be played
// dart by dart, played only on the finishes, or played out for you.
//
// The rules are in career/engine.js and the board in career/match.js. The save
// lives in career_saves (career_load, career_save). Only loaded on
// /cards/career/, with its own stylesheet.

import { sb, esc, toast } from '../db.js';
import { helpBtn, wireHelp } from '../help.js';
import * as E from '../career/engine.js';
import { playMatch } from '../career/match.js';

let S = null;        // the save
let feel = null;     // how the throwing game feels (card_settings 'throwing')
let panel = null;
let tab = 'week';
let running = false; // a week being played
let board = null;    // the match on screen, to stop if the page changes

const money = n => `£${Math.round(n).toLocaleString('en-GB')}`;
const num = n => Number(n).toLocaleString('en-GB');
const HELP = {
  week: ['Your week', ['Pick what each free day is for, then play the week.', 'Practice makes you better, work pays, study keeps you on your course and rest lifts your mood.', 'Skills slip a little in weeks you don\'t practise them.']],
  stats: ['Your stats', ['Scoring sets your average and finishing your checkout rate.', 'Social standing helps you get picked for UDUK and lifts your mood.', 'Academics below 40 at the summer exams fails the year.', 'Low mood puts you off your game. Below 25 you\'re in a rut.']],
  oom: ['Order of Merit', ['Points from every PC and major this season.', 'The top 16 on PC points play the Players Championship Finals.']],
  match: ['Playing a match', ['Every dart: you throw the whole match.', 'Finishes only: your scoring is played out, and you throw when you\'re on a checkout.', 'Sim: the whole match is played out for you.', 'A pint or two steadies the nerves. Too many doesn\'t.']],
};

async function save() {
  const { error } = await sb.rpc('career_save', { p_state: S });
  if (error) toast(error.message);
}

export async function drawCareer(root) {
  panel = root;
  panel.innerHTML = '<p class="muted">Loading your career…</p>';
  const { data, error } = await sb.rpc('career_load', { p_pool: false });
  if (error) { panel.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  feel = data.feel;
  S = data.save;
  if (S && S.v !== E.VERSION) S = null;
  if (!S) { intro(data.name); return; }
  draw();
}

// ----------------------------------------------------------------- starting

function intro(name) {
  panel.innerHTML = `<div class="cr-intro">
    <h2>Your UoS darts career</h2>
    <p>You're a fresher. Play Monday nights, get picked for UDUK, earn a Franny team and go after the majors, all while keeping up your degree, your money and your mood.</p>
    <label class="cr-field">Your name <input data-name maxlength="24" value="${esc(name || '')}" autocomplete="off"></label>
    <button class="tc-btn gold" data-start>Start your career</button>
  </div>`;
  panel.querySelector('[data-start]').addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = 'Getting the society together…';
    const { data, error } = await sb.rpc('career_load', { p_pool: true });
    if (error) { toast(error.message); b.disabled = false; return; }
    S = E.newCareer(panel.querySelector('[data-name]').value.trim() || name, data.pool || []);
    E.pickUduk(S);
    await save();
    draw();
  });
}

// --------------------------------------------------------------- the hub

function draw() {
  board?.leave();
  board = null;
  if (S.over) { finished(); return; }
  const tabs = [['week', 'Week'], ['oom', 'Order of Merit'], ['career', 'Career'], ['shop', 'Shop']];
  panel.innerHTML = `<div class="cr">
    <div class="cr-top">
      <div><b>${esc(S.name)}</b><span class="muted small">${E.yearName(S)} · Week ${S.week} · ${E.monthOf(S.week)}</span></div>
      <span class="cr-money">${money(S.stats.money)}</span>
    </div>
    <nav class="cr-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}" data-tab="${k}">${t}</button>`).join('')}</nav>
    <div data-body></div>
  </div>`;
  panel.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { if (running) return; tab = b.dataset.tab; draw(); }));
  const body = panel.querySelector('[data-body]');
  ({ week, oom, career, shop })[tab](body);
  wireHelp(panel, HELP);
}

function bar(label, v, note = '') {
  const cls = v < 25 ? 'low' : v >= 70 ? 'high' : '';
  return `<div class="cr-stat ${cls}"><span>${label}</span><i><b style="width:${Math.max(2, Math.round(v))}%"></b></i><em>${note || Math.round(v)}</em></div>`;
}
function statsBox() {
  const lv = E.yourLevel(S), st = S.stats;
  return `<div class="cr-stats">
    <h3 class="cn-sub">Stats ${helpBtn('stats')}</h3>
    ${bar('Scoring', st.scoring, `${lv.avg.toFixed(1)} avg`)}
    ${bar('Finishing', st.finishing, `${Math.round(lv.dbl * 100)}%`)}
    ${bar('Social', st.social)}
    ${E.isStudent(S) ? bar('Academics', st.academics) : ''}
    ${bar('Mood', st.mood)}
    ${E.inRut(S) ? '<p class="cr-note bad">You\'re in a rut. Rest, the social and a good result will help.</p>' : st.mood >= 75 ? '<p class="cr-note good">You\'re full of confidence.</p>' : ''}
  </div>`;
}

// ---------------------------------------------------------------- this week

function week(body) {
  if (S.day != null) { body.innerHTML = '<div data-run></div>'; runWeek(body.querySelector('[data-run]')); return; }
  const days = E.weekPlan(S);
  const opts = v => Object.entries(E.FOCUS).filter(([k]) => k !== 'study' || E.isStudent(S)).map(([k, f]) => `<option value="${k}"${v === k ? ' selected' : ''}>${f.name}</option>`).join('');
  const teams = [
    E.isStudent(S) ? (S.uduk ? `UDUK: Sheffield ${S.uduk}` : 'UDUK: not picked yet') : null,
    S.franny ? `Franny: ${esc(S.franny)}` : null,
  ].filter(Boolean);
  body.innerHTML = `${statsBox()}
    ${teams.length ? `<p class="cr-teams">${teams.join(' · ')}</p>` : ''}
    ${S.frannyOffer ? `<div class="cr-offer"><p><b>${esc(S.frannyOffer)}</b> want you in their Franny team. Matches are on Thursdays.</p>
      <button class="tc-btn gold small" data-offer="yes">Join them</button><button class="tc-btn small" data-offer="no">Not this year</button></div>` : ''}
    <h3 class="cn-sub">This week ${helpBtn('week')}</h3>
    <ol class="cr-days">${days.map(d => `<li>
      <b>${d.day}</b>
      <div>${d.on.filter(e => e.kind !== 'social').map(e => `<span class="cr-fix ${e.kind}">${esc(e.name)}</span>`).join('')}
        ${d.free ? `<select data-free="${d.i}" aria-label="${d.day}">${opts(S.plan[d.i] || 'rest')}</select>` : ''}
        ${d.on.some(e => e.kind === 'social') ? `<label class="cr-check"><input type="checkbox" data-social${S.social ? ' checked' : ''}> Wednesday social (${money(E.SOCIAL_COST)})</label>` : ''}</div>
    </li>`).join('')}</ol>
    <button class="tc-btn gold cr-go" data-go>Play the week</button>`;
  body.querySelectorAll('[data-free]').forEach(sel => sel.addEventListener('change', () => { S.plan[sel.dataset.free] = sel.value; }));
  body.querySelector('[data-social]')?.addEventListener('change', e => { S.social = e.target.checked; });
  body.querySelectorAll('[data-offer]').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.offer === 'yes') S.franny = S.frannyOffer;
    S.frannyOffer = null;
    await save();
    draw();
  }));
  body.querySelector('[data-go]').addEventListener('click', async () => {
    S.day = 0;
    S.weekLog = [];
    S.weekFrom = { ...S.stats };
    await save();
    draw();
  });
}

// Plays the week a day at a time, saving after each one.
async function runWeek(box) {
  if (running) return;
  running = true;
  const days = E.weekPlan(S);
  const log = () => { box.innerHTML = `<div class="cr-log">${(S.weekLog || []).map(l => `<p class="${l.cls || ''}"><b>${l.day}</b> ${esc(l.text)}</p>`).join('')}</div><div data-now></div>`; return box.querySelector('[data-now]'); };
  try {
    while (S.day < 7) {
      const d = days[S.day], now = log();
      const add = (text, cls) => S.weekLog.push({ day: d.day, text, cls });
      let played = false;
      for (const e of d.on) {
        if (e.kind === 'pc' || e.kind === 'major') await knockoutDay(now, d, e, add);
        else if (e.kind === 'uduk' || e.kind === 'franny') { await teamDay(now, d, e, add); played = played || e.kind === 'uduk'; }
        else if (e.kind === 'exam') { const x = E.sitExams(S); add(x.text, x.pass ? 'good' : 'bad'); }
      }
      if (d.free) add(E.doFree(S, S.plan[d.i] || 'rest'));
      if (d.on.some(e => e.kind === 'social')) add(E.doSocial(S, S.social, played));
      S.day++;
      await save();
    }
    endOfWeek(log());
  } finally {
    running = false;
  }
}

function endOfWeek(now) {
  const from = S.weekFrom || S.stats, st = S.stats;
  const fine = k => k === 'scoring' || k === 'finishing';
  const change = k => { const d = st[k] - from[k]; return Math.abs(d) < (fine(k) ? 0.05 : 0.5) ? '' : `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${k === 'money' ? money(d).replace('£-', '-£') : fine(k) ? d.toFixed(1) : Math.round(d)}</span>`; };
  now.innerHTML = `<div class="cr-summary"><h3 class="cn-sub">Week ${S.week} done</h3>
    <p class="cr-changes">${[['scoring', 'Scoring'], ['finishing', 'Finishing'], ['social', 'Social'], ['academics', 'Academics'], ['mood', 'Mood'], ['money', 'Money']].map(([k, n]) => (change(k) ? `${n} ${change(k)}` : '')).filter(Boolean).join(' · ') || 'Nothing much changed.'}</p>
    <button class="tc-btn gold" data-next>Next week</button></div>`;
  now.querySelector('[data-next]').addEventListener('click', async () => {
    E.endWeek(S);
    const news = [];
    if (S.week > E.WEEKS) {
      E.endYear(S);
      news.push(S.over ? 'Your career is over.' : `On to your ${E.yearName(S).toLowerCase()}.`);
    }
    if (!S.over) {
      const picked = E.pickUduk(S);
      if (picked !== undefined) news.push(picked ? `You've been picked for Sheffield ${picked}.` : 'You\'ve been left out of the UDUK teams.');
      if (!S.franny && !S.frannyOffer && (S.week === 4 || S.week === 16) && frannyWorthy()) S.frannyOffer = E.FRANNY_TEAMS[Math.floor(Math.random() * 3)];
    }
    S.day = null;
    S.weekLog = [];
    await save();
    draw();
    news.forEach(n => toast(n, false));
  });
}
// A Franny team asks you once you're good enough or well liked enough.
function frannyWorthy() {
  const better = S.people.filter(p => p.avg > E.yourLevel(S).avg).length;
  return better < 30 || S.stats.social >= 55;
}

// ------------------------------------------------------------ match nights

// Asks how to play a match: every dart, finishes only or sim, and (first
// match of the night) how many pints. Remembers the choice per competition.
function choose(now, { head, kind, opp, pints }) {
  return new Promise(done => {
    let beers = 0;
    const mode = S.modes[kind] || 'sim';
    now.innerHTML = `<div class="cr-choose">
      <p class="cr-head">${head} ${helpBtn('match')}</p>
      <p class="cr-vs">v <b>${esc(opp.name)}</b> <span class="muted">${opp.avg.toFixed(1)} avg. You're on ${E.yourLevel(S).avg.toFixed(1)}.</span></p>
      ${pints ? `<div class="cr-pints">Pints (${money(E.PINT)} each) <button class="tc-btn small" data-p="-1" aria-label="One fewer">−</button><b data-pn>0</b><button class="tc-btn small" data-p="1" aria-label="One more">+</button></div>` : ''}
      <div class="cr-modes">${[['all', 'Every dart'], ['fin', 'Finishes only'], ['sim', 'Sim it']].map(([k, t]) => `<button class="tc-btn${k === mode ? ' gold' : ''}" data-mode="${k}">${t}</button>`).join('')}</div>
    </div>`;
    wireHelp(now, HELP);
    now.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => {
      beers = Math.max(0, Math.min(4, beers + Number(b.dataset.p)));
      if (beers * E.PINT > S.stats.money) beers = Math.floor(S.stats.money / E.PINT);
      now.querySelector('[data-pn]').textContent = beers;
    }));
    now.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
      S.modes[kind] = b.dataset.mode;
      if (beers) S.stats.money -= beers * E.PINT;
      done({ mode: b.dataset.mode, beers });
    }));
  });
}

// One match, played the way chosen. Resolves with the result.
function match(now, { opp, legs, start = 501, mode, beers, title }) {
  if (mode === 'sim') {
    const r = E.playOut(E.botFor(E.yourLevel(S, beers)), E.botFor({ ...opp, avg: opp.avg + (Math.random() - 0.5) * 6 }), legs, start);
    return Promise.resolve({ ...r, won: r.legs[0] > r.legs[1] });
  }
  return new Promise(done => {
    board = playMatch(now, { s: S, opp, legs, start, mode, beers, feel, title, onDone: r => { board = null; done(r); } });
  });
}
const avgText = r => (r.darts?.[0] ? ` (${(r.points[0] / r.darts[0] * 3).toFixed(1)} avg)` : '');

// A PC or a major: a knockout, played round by round while you're in it.
async function knockoutDay(now, d, e, add) {
  const kind = e.kind === 'pc' ? 'pc' : 'major';
  const spec = e.kind === 'pc' ? { kind: 'pc', name: e.name, legs: 3, size: 64, points: { last_16: 200, quarter: 300, semi: 400, final: 700, winner: 1000 } } : { kind: 'major', ...E.MAJORS[S.week] };
  if (!S.ko || S.ko.day !== `${S.year}-${S.week}-${d.i}`) { S.ko = { ...E.knockout(S, spec), day: `${S.year}-${S.week}-${d.i}` }; S.ko.beers = null; }
  const ko = S.ko;
  while (ko.round > 1) {
    const mine = E.yourMatch(ko);
    let res = { won: false };
    if (mine) {
      const oppSlug = mine[0] === 'you' ? mine[1] : mine[0];
      if (oppSlug == null) res = { won: true };
      else {
        const opp = E.person(S, oppSlug), round = E.ROUND_NAME[{ 2: 'final', 4: 'semi', 8: 'quarter', 16: 'last_16', 32: 'last_32', 64: 'last_64', 128: 'last_128' }[ko.round]];
        const c = await choose(now, { head: `${d.day} · ${esc(e.name)} · ${round}`, kind, opp, pints: ko.beers == null });
        if (ko.beers == null) ko.beers = c.beers;
        res = await match(now, { opp, legs: spec.legs, mode: c.mode, beers: ko.beers, title: `${e.name} · ${round}` });
        E.afterMatch(S, res, kind === 'major');
        add(`${e.name} ${round}: ${res.won ? 'beat' : 'lost to'} ${opp.name} ${res.legs[0]}–${res.legs[1]}${avgText(res)}`, res.won ? 'good' : 'bad');
      }
    }
    E.playRound(S, ko, res);
    await save();
  }
  const reached = E.finishKnockout(S, ko);
  const pts = spec.points[reached] || 0;
  if (kind === 'pc') S.season.pcs++;
  if (reached === 'winner') {
    S.trophies.push({ year: S.year, name: e.name });
    if (kind === 'pc') S.season.pcWins++;
    S.stats.mood = Math.min(100, S.stats.mood + 8);
    S.stats.social = Math.min(100, S.stats.social + 2);
    add(`Won ${e.name}!${pts ? ` +${num(pts)} points` : ''}`, 'good');
  } else if (pts) add(`${e.name}: out in the ${E.ROUND_NAME[reached].toLowerCase()}, +${num(pts)} points`);
  S.ko = null;
}

// UDUK or Franny: you play one singles game, the rest is played out.
async function teamDay(now, d, e, add) {
  const kind = e.kind;
  const side = kind === 'uduk' ? E.udukOpponent(S) : E.frannyOpponent(S);
  const opp = { name: `${side.theirs}'s No. ${1 + Math.floor(Math.random() * 6)}`, avg: side.oppAvg, dbl: Math.max(0.06, (0.54 * side.oppAvg - 10.7) / 100) };
  const c = await choose(now, { head: `${d.day} · ${esc(e.name)} v ${esc(side.theirs)}`, kind, opp, pints: true });
  const res = await match(now, { opp, legs: 2, mode: c.mode, beers: c.beers, title: `${e.name} v ${side.theirs}` });
  E.afterMatch(S, res);
  const t = E.teamMatch(S, side, res);
  const us = kind === 'uduk' ? `Sheffield ${S.uduk}` : S.franny;
  if (kind === 'franny') {
    S.franTable[S.franny] = (S.franTable[S.franny] || 0) + (t.result === 'won' ? 2 : t.result === 'drew' ? 1 : 0);
  }
  add(`${us} ${t.result} ${t.won}–${t.lost} v ${t.theirs}. You ${res.won ? 'won' : 'lost'} your game ${res.legs[0]}–${res.legs[1]}${avgText(res)}`, t.result === 'won' ? 'good' : t.result === 'lost' ? 'bad' : '');
  if (t.result === 'won') S.stats.mood = Math.min(100, S.stats.mood + 2);
}

// ------------------------------------------------------------ other tabs

function oom(body) {
  const rows = E.oomTable(S), se = S.season;
  const me = rows.findIndex(r => r.slug === 'you');
  body.innerHTML = `<h3 class="cn-sub">Order of Merit ${helpBtn('oom')}</h3>
    ${rows.length > 1 ? `<table class="cr-table"><thead><tr><th class="n">#</th><th>Name</th><th class="n">Points</th></tr></thead><tbody>
      ${rows.slice(0, 25).map((r, i) => `<tr${r.slug === 'you' ? ' class="me"' : ''}><td class="n">${i + 1}</td><td>${esc(r.name)}</td><td class="n">${num(r.points)}</td></tr>`).join('')}
      ${me >= 25 ? `<tr class="me"><td class="n">${me + 1}</td><td>${esc(S.name)}</td><td class="n">${num(rows[me].points)}</td></tr>` : ''}
    </tbody></table>` : '<p class="muted">No points yet this season. The first PC is in week 2.</p>'}
    <h3 class="cn-sub">This season</h3>
    <p class="cr-season">Played ${se.played}, won ${se.won} · Legs ${se.legsFor}–${se.legsAgainst} · ${se.darts ? `${(se.points / se.darts * 3).toFixed(1)} average` : 'No average yet'} · ${se.oneEighties} × 180 · Best checkout ${se.best || '–'}</p>`;
}

function career(body) {
  body.innerHTML = `<h3 class="cn-sub">Trophies</h3>
    ${S.trophies.length ? `<ul class="cr-trophies">${S.trophies.map(t => `<li><b>${esc(t.name)}</b><span class="muted">Year ${t.year}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
    <h3 class="cn-sub">Past seasons</h3>
    ${S.years.length ? `<table class="cr-table"><thead><tr><th>Year</th><th class="n">OOM</th><th class="n">Avg</th><th>Teams</th></tr></thead><tbody>${S.years.map(y => `<tr><td>${esc(y.name)}</td><td class="n">${y.place || '–'}</td><td class="n">${y.season.darts ? (y.season.points / y.season.darts * 3).toFixed(1) : '–'}</td><td>${[y.uduk && `Sheffield ${y.uduk}`, y.franny].filter(Boolean).map(esc).join(', ') || '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Your first season is under way.</p>'}
    <p class="cr-restart"><button class="tc-linkbtn" data-restart>Start a new career</button></p>`;
  body.querySelector('[data-restart]').addEventListener('click', restart);
}

function shop(body) {
  const lvl = S.kit.darts, next = E.SHOP.darts.cost[lvl];
  body.innerHTML = `<p class="cr-money-big">${money(S.stats.money)}</p>
    <div class="cr-shop">
      <div><b>${E.SHOP.darts.name}</b><p class="muted small">${E.SHOP.darts.text} ${lvl ? `You've upgraded ${lvl} time${lvl > 1 ? 's' : ''}.` : ''}</p>
        ${next ? `<button class="tc-btn small" data-buy="darts"${S.stats.money < next ? ' disabled' : ''}>Buy for ${money(next)}</button>` : '<p class="small">You have the best darts going.</p>'}</div>
      <div><b>${E.SHOP.flights.name}</b><p class="muted small">${E.SHOP.flights.text} ${S.kit.flights ? `${S.kit.flights} week${S.kit.flights > 1 ? 's' : ''} left on yours.` : ''}</p>
        <button class="tc-btn small" data-buy="flights"${S.stats.money < E.SHOP.flights.cost[0] ? ' disabled' : ''}>Buy for ${money(E.SHOP.flights.cost[0])}</button></div>
      <div><b>Pints</b><p class="muted small">Bought on the night, ${money(E.PINT)} each. One or two help. Four doesn't.</p></div>
    </div>`;
  body.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.buy, cost = k === 'darts' ? E.SHOP.darts.cost[S.kit.darts] : E.SHOP.flights.cost[0];
    if (!cost || S.stats.money < cost) return;
    S.stats.money -= cost;
    if (k === 'darts') S.kit.darts++; else S.kit.flights = 6;
    await save();
    toast(k === 'darts' ? 'New darts bought' : 'Fresh flights on', false);
    draw();
  }));
}

function finished() {
  panel.innerHTML = `<div class="cr-intro">
    <h2>Career over</h2>
    <p>${esc(S.name)}, ${S.years.length} season${S.years.length === 1 ? '' : 's'} at UoS. Legacy score <b>${E.legacy(S)}</b>.</p>
    ${S.trophies.length ? `<ul class="cr-trophies">${S.trophies.map(t => `<li><b>${esc(t.name)}</b><span class="muted">Year ${t.year}</span></li>`).join('')}</ul>` : '<p class="muted">No trophies this time.</p>'}
    <button class="tc-btn gold" data-restart>Start a new career</button>
  </div>`;
  panel.querySelector('[data-restart]').addEventListener('click', restart);
}

async function restart() {
  if (!confirm('Start a new career? This one will be gone for good.')) return;
  const { error } = await sb.rpc('career_delete');
  if (error) { toast(error.message); return; }
  S = null;
  tab = 'week';
  drawCareer(panel);
}

export function leave() { board?.leave(); }
