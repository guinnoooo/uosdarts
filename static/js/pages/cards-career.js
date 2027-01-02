// Career mode: a UoS darts career from fresher to alumni. Plan each week's
// free days, then play it: Monday PCs, the Premier League on Tuesdays after
// Christmas, UDUK and the social on Wednesdays, Franny on Thursdays and the
// majors on Saturdays. Each match can be played dart by dart, played only
// on the finishes, or played out for you, and practice can be done by hand.
//
// The rules are in career/engine.js, the board in career/match.js and the
// practice drills in career/drills.js. The save lives in career_saves
// (career_load, career_save). Only loaded on /cards/career/, with its own
// stylesheet.

import { sb, esc, toast } from '../db.js';
import { helpBtn, wireHelp } from '../help.js';
// The career files carry a version, bumped with each change to them, so a
// browser never mixes a new page with an old cached engine.
import * as E from '../career/engine.js?v=6';
import { playMatch } from '../career/match.js?v=6';
import { runDrill } from '../career/drills.js?v=6';

let S = null;        // the save
let feel = null;     // how the throwing game feels (card_settings 'throwing')
let panel = null;
let tab = 'week';
let running = false; // a week being played
let board = null;    // the match or drill on screen, to stop if the page changes
let dbg = false;     // super admins see the numbers behind everything

const money = n => `£${Math.round(n).toLocaleString('en-GB')}`;
const num = n => Number(n).toLocaleString('en-GB');
const HELP = {
  week: ['Your week', ['Pick what each free day is for, then play the week.', 'Practice makes you better. Do it yourself for a bigger gain if it goes well, or let it play out.', 'Work needs a job at one of the venues: ask in the Shop.', 'Skills slip a little in weeks you don\'t practise them.']],
  stats: ['Your stats', ['Scoring sets your average and finishing your checkout rate.', 'Social standing lifts your mood.', 'Academics below 40 at the summer exams fails the year.', 'Low mood puts you off your game. Below 25 you\'re in a rut.']],
  captains: ['Captains', ['Captains pick the UDUK teams, make Franny offers and choose who gets a Franny singles game. They go on your average, how well they know you and your recent form.', 'Socials help with all of them. Spend the night with one to get on with them faster.', 'Winning for their team helps too.']],
  uduk: ['UDUK teams', ['The A team is six players, the B team a squad of eight and the C team a squad of ten.', 'A night is two trebles, three doubles and six singles. Six of the squad play each kind, so in a bigger squad you might only play one or two games.', 'Nobody walks into a team. Play well and Sheffield C will call you up, then keep winning to move up to B and then A. Lose a run of games and you can be dropped.', 'In the summer you can apply to captain a team for the next season. Captains pick their own squad.']],
  oom: ['Order of Merit', ['Points from every PC and the singles majors this season.', 'The top 16 on PC points play the Players Championship Finals.', 'The top 24 after Christmas play the Premier League.']],
  match: ['Playing a match', ['Every dart: you throw the whole match.', 'Finishes only: your scoring is played out, and you throw when you\'re on a finish.', 'Sim: the whole match is played out for you.', 'Up to five pints help. After that each one might help more, or might leave you shaky.']],
  pl: ['Premier League', ['Eight groups of six, drawn at random. You play everyone in your group once over eight legs: two points a win, one a draw.', 'The top two in each group go to finals night, and third plays fourth for the last place. Group winners get a bye through the first round.']],
  franny: ['Franny', ['The Sheffield Franchise League, on Thursdays: home and away, 22 nights. Two doubles and five singles, each best of three.', 'Everyone in the team gets a game. The best two in the squad play a singles and a doubles, the next three a singles, and the rest a doubles.', 'Two points for a win and one for losing 4–3. The bottom two in the Elite swap with the top two in Division 2 each summer.']],
};

async function save() {
  const { error } = await sb.rpc('career_save', { p_state: S });
  if (error) toast(error.message);
}

// The help buttons are wired once: wiring again on every redraw opened a
// popup for each time, so "Got it" only closed the top one.
let helpWired = false;
export async function drawCareer(root) {
  panel = root;
  if (!helpWired) { wireHelp(panel, HELP); helpWired = true; }
  panel.innerHTML = '<p class="muted">Loading your career…</p>';
  const { data, error } = await sb.rpc('career_load', { p_pool: false });
  if (error) { panel.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  feel = data.feel;
  dbg = !!data.super;
  S = data.save;
  const old = S && S.v !== E.VERSION;
  if (old) S = null;
  if (!S) { intro(data.name, old); return; }
  draw();
}

// ----------------------------------------------------------------- starting

function intro(name, old) {
  panel.innerHTML = `<div class="cr-intro">
    <h2>Your UoS darts career</h2>
    ${old ? '<p class="cr-note">Career mode has changed a lot since your last career, so it\'s starting again.</p>' : ''}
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
    await save();
    draw();
  });
}

// --------------------------------------------------------------- the hub

function draw() {
  board?.leave();
  board = null;
  if (S.over) { finished(); return; }
  const tabs = [['week', 'Week'], ['calendar', 'Calendar'], ['teams', 'Teams'], ['oom', 'Order of Merit'], ['career', 'Career'], ['shop', 'Shop']];
  panel.innerHTML = `<div class="cr">
    <div class="cr-top">
      <div><b>${esc(S.name)}</b><span class="muted small">${E.yearName(S)} · Week ${S.week} · ${E.monthOf(S.week)}</span></div>
      <span class="cr-right"><span class="cr-ovr" title="Overall"><b>${E.overall(S)}</b><i>OVR</i></span><span class="cr-money">${money(S.stats.money)}</span></span>
    </div>
    <nav class="cr-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}" data-tab="${k}">${t}</button>`).join('')}</nav>
    <div data-body></div>
  </div>`;
  panel.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { if (running) return; tab = b.dataset.tab; draw(); }));
  ({ week, teams, calendar, oom, career, shop })[tab](panel.querySelector('[data-body]'));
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
    ${dbg ? `<div class="cr-dbg"><p>Overall ${E.overall(S)}: the card rating that plays at your average (${E.yourLevel(S).avg.toFixed(1)}), plus a point for each 1% your checkout rate is above a typical player's at that average</p>${E.levelWorking(S).map(l => `<p>${esc(l)}</p>`).join('')}<p>Form ${S.form.toFixed(1)} (±2 a UDUK game, ±1 Franny, +1 to +3 for a PC quarter-final or better; ×0.8 a week)</p></div>` : ''}
    ${E.inRut(S) ? '<p class="cr-note bad">You\'re in a rut. Rest, socials and a good result will help.</p>' : st.mood >= 75 ? '<p class="cr-note good">You\'re full of confidence.</p>' : ''}
  </div>`;
}
// Everyone you could spend time with: captains first, then closest first.
// For invites, each says how likely they are to say yes.
function peopleOpts(v, { none = 'Nobody in particular', invite = false } = {}) {
  const caps = E.allCaptains(S);
  const label = p => {
    const c = E.inviteChance(S, p.slug), b = Math.round(E.relOf(S, p.slug));
    return `${p.name}${caps.includes(p.slug) ? ' (captain)' : ''}${invite ? ` · ${E.inviteWord(c)}${dbg ? ` ${Math.round(c * 100)}%` : ''}` : dbg ? ` · bond ${b}` : ''}`;
  };
  const opt = p => `<option value="${esc(p.slug)}"${v === p.slug ? ' selected' : ''}>${esc(label(p))}</option>`;
  const all = E.byBond(S);
  return `<option value="">${none}</option><optgroup label="Captains">${all.filter(p => caps.includes(p.slug)).map(opt).join('')}</optgroup><optgroup label="Everyone else">${all.filter(p => !caps.includes(p.slug)).map(opt).join('')}</optgroup>`;
}

// ---------------------------------------------------------------- this week

function week(body) {
  if (S.day != null) { body.innerHTML = '<div data-run></div>'; runWeek(body.querySelector('[data-run]')); return; }
  const days = E.weekPlan(S);
  const focus = v => Object.entries(E.FOCUS)
    .filter(([k]) => (k !== 'study' || E.isStudent(S)) && (k !== 'work' || S.job))
    .map(([k, t]) => `<option value="${k}"${v === k ? ' selected' : ''}>${t}</option>`).join('');
  const drills = v => Object.entries(E.DRILLS).map(([k, d]) => `<option value="${k}"${v === k ? ' selected' : ''}>${d.name}</option>`).join('');
  const teams = [
    E.isStudent(S) ? (S.uduk ? `UDUK: Sheffield ${S.uduk}` : 'UDUK: not picked') : null,
    S.franny ? `Franny: ${esc(S.franny)}` : null,
    S.job ? `Job: ${esc(E.JOBS[S.job].name)}` : null,
  ].filter(Boolean);
  const socials = days.some(d => d.on.some(e => e.kind === 'social'));
  body.innerHTML = `${S.news?.length || S.newsWhy?.length ? `<div class="cr-news">${(S.news || []).map(n => `<p>${esc(n)}</p>`).join('')}${dbg ? (S.newsWhy || []).map(n => `<p class="cr-dbgline">${esc(n)}</p>`).join('') : ''}</div>` : ''}
    ${statsBox()}
    ${teams.length ? `<p class="cr-teams">${teams.join(' · ')}</p>` : ''}
    ${S.frannyOffer ? `<div class="cr-offer"><p><b>${esc(S.frannyOffer)}</b> want you in their Franny team. Matches are on Thursdays.</p>
      <button class="tc-btn gold small" data-offer="yes">Join them</button><button class="tc-btn small" data-offer="no">Not this year</button></div>` : ''}
    <h3 class="cn-sub">This week ${helpBtn('week')}</h3>
    <ol class="cr-days">${days.map(d => {
      const f = d.free && S.plan[d.i] && (S.plan[d.i] !== 'work' || S.job) ? S.plan[d.i] : 'rest';
      const social = d.on.find(e => e.kind === 'social');
      return `<li>
        <b>${d.day}</b>
        <div>${d.on.filter(e => e.kind !== 'social').map(e => `<span class="cr-fix ${e.kind}">${esc(e.name)}</span>`).join('')}
          ${d.free ? `<select data-free="${d.i}" aria-label="${d.day}">${focus(f)}</select>` : ''}
          ${d.free && f === 'practise' ? `<span class="cr-sub"><select data-drill="${d.i}" aria-label="What to practise">${drills(S.drill[d.i] || 'scoring')}</select>
            <select data-how="${d.i}" aria-label="How"><option value="sim"${S.how[d.i] !== 'me' ? ' selected' : ''}>Sim it</option><option value="me"${S.how[d.i] === 'me' ? ' selected' : ''}>Do it myself</option></select></span>` : ''}
          ${d.free && (f === 'practise' || f === 'study') ? `<select class="cr-with" data-with="${d.i}" aria-label="Ask someone along">${peopleOpts(S.with?.[d.i] || '', { none: 'On my own', invite: true })}</select>` : ''}
          ${social ? `<label class="cr-check"><input type="checkbox" data-social="${social.sat ? 'sat' : 'wed'}"${(social.sat ? S.satSocial : S.social) ? ' checked' : ''}> ${esc(social.name)}</label>` : ''}</div>
      </li>`;
    }).join('')}</ol>
    ${socials ? `<label class="cr-mate">At socials, spend time with <select data-mate>${peopleOpts(S.mate)}</select></label>
      <p class="cr-tip">Whoever you spend the night with always comes along. Captains are worth getting to know: they pick the teams, and the captains change as people graduate, so it's worth knowing the players who might take over too.</p>` : ''}
    ${captainPicks()}
    ${capsCard()}
    <button class="tc-btn gold cr-go" data-go>Play the week</button>`;
  body.querySelectorAll('[data-free]').forEach(sel => sel.addEventListener('change', () => { S.plan[sel.dataset.free] = sel.value; draw(); }));
  body.querySelectorAll('[data-drill]').forEach(sel => sel.addEventListener('change', () => { S.drill[sel.dataset.drill] = sel.value; }));
  body.querySelectorAll('[data-how]').forEach(sel => sel.addEventListener('change', () => { S.how[sel.dataset.how] = sel.value; }));
  body.querySelectorAll('[data-social]').forEach(c => c.addEventListener('change', () => { if (c.dataset.social === 'sat') S.satSocial = c.checked; else S.social = c.checked; }));
  body.querySelector('[data-mate]')?.addEventListener('change', e => { S.mate = e.target.value; });
  body.querySelectorAll('[data-with]').forEach(sel => sel.addEventListener('change', () => { S.with = S.with || {}; S.with[sel.dataset.with] = sel.value; }));
  wirePicks(body);
  body.querySelectorAll('[data-offer]').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.offer === 'yes') E.joinFranny(S, S.frannyOffer);
    else { S.declined.push(S.frannyOffer); S.frannyOffer = null; }
    await save();
    draw();
  }));
  body.querySelector('[data-go]').addEventListener('click', async () => {
    S.day = 0;
    S.weekLog = [];
    S.news = [];
    S.newsWhy = [];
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
  const log = () => { box.innerHTML = `<div class="cr-log">${(S.weekLog || []).map(l => `<p class="${l.cls || ''}">${l.cls === 'dbg' ? '' : `<b>${l.day}</b> `}${esc(l.text)}</p>`).join('')}</div><div data-now></div>`; return box.querySelector('[data-now]'); };
  try {
    while (S.day < 7) {
      const d = days[S.day], now = log();
      const add = (text, cls) => { S.weekLog.push({ day: d.day, text, cls }); workings(d.day); };
      const workings = day => { const n = E.takeNotes(); if (dbg) n.forEach(t => S.weekLog.push({ day, text: t, cls: 'dbg' })); };
      let played = false;
      for (const e of d.on) {
        if (e.kind === 'pc' || e.kind === 'major') { await knockoutDay(now, d, e, add); played = true; }
        else if (e.kind === 'pl') { await plDay(now, d, add); played = true; }
        else if (e.kind === 'uduk' || e.kind === 'cup' || e.kind === 'franny') { await teamDay(now, d, e, add); played = true; if (e.kind === 'franny') d.franny = true; }
        else if (e.kind === 'exam') { const x = E.sitExams(S); add(x.text, x.pass ? 'good' : 'bad'); }
      }
      elsewhere(d, add);
      if (d.free) await freeDay(now, d, add);
      for (const e of d.on.filter(x => x.kind === 'social')) add(E.doSocial(S, e.sat ? S.satSocial : S.social, S.mate, played));
      workings(d.day);
      S.day++;
      const cash = panel.querySelector('.cr-money');
      if (cash) cash.textContent = money(S.stats.money);
      await save();
    }
    endOfWeek(log());
  } finally {
    running = false;
  }
}

// What happens around the society that you're not part of that day.
function elsewhere(d, add) {
  const w = S.week;
  // Cup ties for the A and B teams you're not playing for.
  if (d.i === 2 && E.CUP[w]) {
    for (const t of ['A', 'B']) {
      if (S.cup[t] !== 'in' || (t === S.uduk && E.isStudent(S))) continue;
      const r = E.simCup(S, t);
      S.cup[t] = r === 'won' ? (w === 23 ? 'won' : 'in') : 'out';
      add(`Sheffield ${t} ${r === 'won' ? (w === 23 ? 'won the UDUK Cup' : `are through the cup ${E.CUP[w].toLowerCase()}`) : `went out of the cup in the ${E.CUP[w].toLowerCase()}`}`);
    }
  }
  // Franny fixtures without your team.
  if (d.i === 3 && E.frannyRound(w) >= 0 && !d.franny) E.frannyNight(S);
  // Premier League finals night when you're not there.
  if (d.i === 5 && E.MAJORS[w]?.pl && S.pl && !E.plQualified(S)) {
    const who = E.plFinalsWithoutYou(S);
    if (who) add(`${who} won the Premier League`);
  }
}

// A free day. Practice or study can be with someone, if they say yes: the
// session counts 25% more and you get on better.
async function freeDay(now, d, add) {
  const f = S.plan[d.i] || 'rest', who = (f === 'practise' || f === 'study') && S.with?.[d.i];
  let boost = 1;
  if (who && S.people.some(p => p.slug === who)) {
    const name = E.nameOf(S, who), yes = E.invite(S, who, f === 'study' ? 'studying' : 'practice');
    add(yes ? `${name} said yes to ${f === 'study' ? 'studying' : 'practising'} together` : `${name} couldn't make it (mood −2)`, yes ? 'good' : 'bad');
    if (yes) boost = 1.25;
  }
  if (f !== 'practise') { add(E.doFree(S, f, boost)); return; }
  const kind = S.drill[d.i] || 'scoring';
  if (S.how[d.i] !== 'me') { add(`Practised ${E.DRILLS[kind].name.toLowerCase()} (${E.doPractice(S, kind, (0.8 + Math.random() * 0.4) * boost)})`); return; }
  const score = await new Promise(done => { board = runDrill(now, { s: S, kind, feel, onDone: done }); });
  board = null;
  const worth = E.drillWorth(S, kind, score);
  const word = worth >= 1.4 ? 'A brilliant session' : worth >= 1.05 ? 'A good session' : worth >= 0.75 ? 'An ordinary session' : 'A poor session';
  const what = kind === 'scoring' ? `${score} in nine darts` : kind === 'doubles' ? `${score} of 12 doubles` : `${score} of 3 finishes`;
  add(`${word} on ${E.DRILLS[kind].name.toLowerCase()}, ${what} (${E.doPractice(S, kind, worth * boost)})`, worth >= 1.05 ? 'good' : worth < 0.75 ? 'bad' : '');
}

function endOfWeek(now) {
  const from = S.weekFrom || S.stats, st = S.stats;
  const fine = k => k === 'scoring' || k === 'finishing';
  const change = k => { const d = st[k] - from[k]; return (fine(k) ? Math.abs(d) < 0.05 : Math.round(d) === 0) ? '' : `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${k === 'money' ? money(d).replace('£-', '-£') : fine(k) ? d.toFixed(1) : Math.round(d)}</span>`; };
  now.innerHTML = `<div class="cr-summary"><h3 class="cn-sub">Week ${S.week} done</h3>
    <p class="cr-changes">${[['scoring', 'Scoring'], ['finishing', 'Finishing'], ['social', 'Social'], ['academics', 'Academics'], ['mood', 'Mood'], ['money', 'Money']].map(([k, n]) => (change(k) ? `${n} ${change(k)}` : '')).filter(Boolean).join(' · ') || 'Nothing much changed.'}</p>
    <button class="tc-btn gold" data-next>Next week</button></div>`;
  now.querySelector('[data-next]').addEventListener('click', async () => {
    E.endWeek(S);
    const news = [];
    if (S.week > E.WEEKS) {
      E.endYear(S);
      news.push(...(S.news || []));
      news.unshift(S.over ? 'Your career is over.' : `On to your ${E.yearName(S).toLowerCase()}.`);
    }
    if (!S.over) {
      const moved = E.udukWeek(S);
      if (moved) news.push(moved);
      if (E.frannyOfferWeek(S)) news.push(`${S.frannyOffer} have asked you to join them.`);
      if (S.week === E.PL_WEEKS[0] && !S.pl) { E.setupPL(S); news.push('The Premier League draw is out. Group games are on Tuesdays for the next five weeks.'); }
    }
    S.day = null;
    S.weekLog = [];
    S.news = news;
    S.newsWhy = dbg ? E.takeNotes() : (E.takeNotes(), []);
    await save();
    draw();
  });
}

// ------------------------------------------------------------ match nights

// Asks how to play a match: every dart, finishes only or sim, and (first
// match of the night) how many pints. Remembers the choice per competition.
function choose(now, { head, kind, opp, partner, pints }) {
  return new Promise(done => {
    let beers = 0;
    const mode = S.modes[kind] || 'sim';
    now.innerHTML = `<div class="cr-choose">
      <p class="cr-head">${head} ${helpBtn('match')}</p>
      <p class="cr-vs">${partner ? `With <b>${esc(partner.name)}</b>, v` : 'v'} <b>${esc(opp.name)}</b> <span class="muted">${opp.avg.toFixed(1)} avg. You're on ${E.yourLevel(S).avg.toFixed(1)}.</span></p>
      ${dbg ? `<p class="cr-dbgline">Pints: 1 to 5 give +1, +2, +2.8, +3.4, +3.8 average in all. Each from the 6th is a coin flip every game: +0.6, or −2.2 and 30% more sway.</p>` : ''}
      ${pints ? `<div class="cr-pints">Pints (${money(E.PINT)} each) <button class="tc-btn small" data-p="-1" aria-label="One fewer">−</button><b data-pn>0</b><button class="tc-btn small" data-p="1" aria-label="One more">+</button></div>` : ''}
      <div class="cr-modes">${[['all', 'Every dart'], ['fin', 'Finishes only'], ['sim', 'Sim it']].map(([k, t]) => `<button class="tc-btn${k === mode ? ' gold' : ''}" data-mode="${k}">${t}</button>`).join('')}</div>
    </div>`;
    now.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => {
      beers = Math.max(0, Math.min(E.MAX_PINTS, beers + Number(b.dataset.p)));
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

// One match, played the way chosen. The pints are rolled for each game.
// One match, played the way chosen. The pints are rolled for each game, and
// partners you get on with help: see E.bondBuff.
function match(now, { opp, opp2, partner, partners, opps, legs = 3, total = 0, start = 501, mode, beers = 0, title, team = [] }) {
  partners = partners || (partner ? [partner] : []);
  opps = opps || [opp, ...(opp2 ? [opp2] : [])];
  const bond = E.bondBuff(S, partners.map(p => p.slug)) + E.bondBuff(S, team, false);
  if (bond) E.note(`Bonds: ${bond >= 0 ? '+' : ''}${bond.toFixed(1)} average (partners ${partners.map(p => `${p.name} ${Math.round(E.relOf(S, p.slug))}`).join(', ') || 'none'}${team.length ? `, team average bond ${Math.round(team.reduce((t, x) => t + E.relOf(S, x), 0) / team.length)}` : ''})`);
  const p = E.pintsFor(beers), level = E.yourLevel(S, p.avg + bond);
  if (mode === 'sim') {
    const them = x => x && E.botFor({ ...x, avg: x.avg + (Math.random() - 0.5) * 6 });
    const r = E.playOut([E.botFor(level), ...partners.map(E.botFor)], opps.map(them), { legs, total, start, bounce: [E.bounceOf(S), E.THEIR_BOUNCE] });
    return Promise.resolve({ ...r, won: r.legs[0] > r.legs[1] });
  }
  return new Promise(done => {
    board = playMatch(now, { s: S, partners, opps, legs, total, start, mode, level, sway: p.sway, beers, feel, title, onDone: r => { board = null; done(r); } });
  });
}
const avgText = r => (r.darts?.[0] ? ` (${(r.points[0] / r.darts[0] * 3).toFixed(1)} avg)` : '');
const score = r => `${r.legs[0]}–${r.legs[1]}`;

// A PC or a major: a knockout, played round by round while you're in it.
// Premier League finals night starts with the play-offs and a first round.
async function knockoutDay(now, d, e, add) {
  const kind = e.kind === 'pc' ? 'pc' : 'major', stamp = `${S.year}-${S.week}-${d.i}`;
  const spec = e.kind === 'pc' ? { kind: 'pc', key: 'pc', name: e.name, legs: E.PC_LEGS, size: 32, exact: true, points: E.PC_POINTS, easy: S.year === 1 && !S.pcs } : { kind: 'major', ...E.MAJORS[S.week] };
  if (!S.ko || S.ko.day !== stamp) {
    let ko;
    if (spec.pl) { ko = await finalsNight(now, d, e, add); if (!ko) return; }
    else ko = E.knockout(S, spec, spec.finals ? E.oomTable(S, true).slice(0, 16).map(r => r.slug) : null);
    S.ko = ko;
    S.ko.day = stamp;
    S.ko.beers = S.nightBeers ?? null;
    if (spec.pairs) add(`You've been drawn with ${E.nameOf(S, S.ko.partner)} for ${e.name}`);
    if (kind === 'pc') S.pcs = (S.pcs || 0) + 1;
    workings(d.day);
  }
  const ko = S.ko;
  while (ko.round > 1) {
    const mine = E.yourMatch(ko);
    let res = { won: false };
    if (mine) {
      const other = mine[0] === 'you' ? mine[1] : mine[0];
      if (other == null) res = { won: true };
      else {
        const round = E.ROUND_NAME[E.roundOf(ko)], them = E.sideOf(S, ko, other), legs = E.legsNow(ko);
        const opp = them.members ? E.person(S, them.members[0]) : them, opp2 = them.members ? E.person(S, them.members[1]) : null;
        const partner = ko.sides ? E.person(S, ko.partner) : null;
        const c = await choose(now, { head: `${d.day} · ${esc(e.name)} · ${round} · first to ${legs}`, kind, opp: them.members ? them : opp, partner, pints: ko.beers == null });
        if (ko.beers == null) ko.beers = c.beers;
        res = await match(now, { opp, opp2, partner, legs, mode: c.mode, beers: ko.beers, title: `${e.name} · ${round}` });
        E.afterMatch(S, res, kind === 'major');
        add(`${e.name} ${round}: ${res.won ? 'beat' : 'lost to'} ${them.name} ${score(res)}${avgText(res)}`, res.won ? 'good' : 'bad');
      }
    }
    E.playRound(S, ko, res);
    await save();
  }
  const reached = E.finishKnockout(S, ko), pts = spec.points[reached] || 0;
  if (spec.pl) S.pl.result = reached;
  if (reached === 'winner') {
    S.trophies.push({ year: S.year, name: spec.pairs ? `${e.name} with ${E.nameOf(S, ko.partner)}` : spec.pl ? 'Premier League' : e.name });
    S.stats.mood = Math.min(100, S.stats.mood + 8);
    S.stats.social = Math.min(100, S.stats.social + 2);
    E.note('Winning it: mood +8, social +2');
    add(`Won ${e.name}!${pts ? ` +${num(pts)} points` : ''}`, 'good');
  } else {
    if (pts) add(`${e.name}: out in the ${E.ROUND_NAME[reached].toLowerCase()}, +${num(pts)} points`);
    if (kind === 'major') { const w = E.winnerOf(S, ko); if (w) add(`${w} won ${e.name}`); }
  }
  workings(d.day);
  S.ko = null;
  S.nightBeers = null;
  function workings(day) { const n = E.takeNotes(); if (dbg) n.forEach(t => S.weekLog.push({ day, text: t, cls: 'dbg' })); }
}

// Premier League finals night up to the last 16: the third v fourth
// play-offs (first to 3), then the seconds and play-off winners in a first
// round (first to 3). Group winners have a bye. Returns the last 16, or null
// if you're out.
async function finalsNight(now, d, e, add) {
  const place = E.plPlace(S);
  const play = async (round, other, legs) => {
    const opp = E.person(S, other);
    const c = await choose(now, { head: `${d.day} · ${esc(e.name)} · ${round} · first to ${legs}`, kind: 'major', opp, pints: S.nightBeers == null });
    if (S.nightBeers == null) S.nightBeers = c.beers;
    const res = await match(now, { opp, legs, mode: c.mode, beers: S.nightBeers, title: `${e.name} · ${round}` });
    E.afterMatch(S, res, true);
    add(`${e.name} ${round}: ${res.won ? 'beat' : 'lost to'} ${opp.name} ${score(res)}${avgText(res)}`, res.won ? 'good' : 'bad');
    return res;
  };
  const po = E.plPlayoffs(S), mine = po.find(m => m.includes('you'));
  const poRes = mine ? await play('Play-off', mine[0] === 'you' ? mine[1] : mine[0], 3) : null;
  const poWin = E.quickRound(S, po, 3, poRes);
  const r1 = E.pairUp([...E.plSeconds(S), ...poWin]), r1mine = r1.find(m => m.includes('you'));
  let r1Res = null;
  if (place === 1) add('You won your group, so you have a bye to the last 16');
  else if (r1mine) r1Res = await play('First round', r1mine[0] === 'you' ? r1mine[1] : r1mine[0], 3);
  const r1Win = E.quickRound(S, r1, 3, r1Res);
  const ko = E.knockoutFrom(E.PL_FINALS, E.plWinners(S).map((w, i) => [w, r1Win[i]]));
  if (!ko.pairs.some(p => p.includes('you'))) {
    S.pl.result = poRes && !poRes.won ? 'Play-off' : 'First round';
    while (ko.round > 1) E.playRound(S, ko, { won: false });
    const w = E.winnerOf(S, ko);
    if (w) add(`${w} won the Premier League`);
    S.nightBeers = null;
    return null;
  }
  return ko;
}

// A Premier League night: your group game over eight legs, then the rest of
// the round is played out.
async function plDay(now, d, add) {
  const r = E.plRound(S.week), other = E.plOpponent(S, r);
  let legs = [4, 4];
  if (other) {
    const opp = E.person(S, other);
    const c = await choose(now, { head: `${d.day} · Premier League · Round ${r + 1}`, kind: 'pl', opp, pints: true });
    const res = await match(now, { opp, total: 8, mode: c.mode, beers: c.beers, title: `Premier League · Round ${r + 1}` });
    E.afterMatch(S, res);
    legs = res.legs;
    add(`Premier League: ${res.legs[0] === res.legs[1] ? 'drew with' : res.won ? 'beat' : 'lost to'} ${opp.name} ${score(res)}${avgText(res)}`, res.won ? 'good' : res.legs[0] < res.legs[1] ? 'bad' : '');
  }
  E.plPlayRound(S, r, legs);
  if (r === 4) add(E.plQualified(S) ? `You finished ${ordinal(E.plPlace(S))} in your group and you're off to finals night` : `You finished ${ordinal(E.plPlace(S))} in your group. That's your Premier League done.`);
  if (r === 4 && !E.plQualified(S)) S.pl.result = 'group';
}
const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

// A UDUK night: you play the games the captain puts you in (trebles,
// doubles and singles, all first to two), and the rest are played out.
async function teamDay(now, d, e, add) {
  const fr = e.kind === 'franny', cup = e.kind === 'cup';
  const night = fr ? E.frannyNightPlan(S) : E.udukNight(S, S.uduk, cup);
  const mine = {}, team = night.mates.map(p => p.slug).filter(Boolean);
  let beers = null;
  const lines = [];
  for (const [i, g] of night.games.entries()) {
    if (!g.ours.includes('you')) continue;
    const partners = g.ours.filter(x => x !== 'you').map(x => E.person(S, x)), opps = g.theirs;
    const kind = g.type === 'single' ? 'singles' : g.type === 'double' ? 'doubles' : 'trebles';
    const c = await choose(now, { head: `${d.day} · ${esc(e.name)}${fr ? '' : ` v ${esc(night.theirs)}`} · ${kind}${g.start === 701 ? ' (701)' : ''}`, kind: fr ? 'franny' : cup ? 'cup' : 'uduk', opp: { name: opps.map(p => p.name).join(' & '), avg: opps.reduce((t, p) => t + p.avg, 0) / opps.length }, partner: partners.length ? { name: partners.map(p => p.name).join(' & ') } : null, pints: beers == null });
    if (beers == null) beers = c.beers;
    const res = await match(now, { partners, opps, legs: 2, start: g.start, mode: c.mode, beers, title: `${e.name} · ${kind}`, team });
    E.afterMatch(S, res, cup);
    mine[i] = res.won;
    lines.push(`${kind} ${res.won ? 'won' : 'lost'} ${score(res)}${avgText(res)}`);
  }
  const t = fr ? E.frannyResult(S, night, mine) : E.udukResult(S, night, mine);
  const played = Object.keys(mine).length, wins = Object.values(mine).filter(Boolean).length;
  const caps = fr ? S.caps.franny[S.franny] : S.caps.uduk[S.uduk], us = fr ? S.franny : `Sheffield ${S.uduk}`;
  if (played) {
    E.addForm(S, (fr ? 1 : 2) * (wins / played * 2 - 1), `won ${wins} of ${played} for ${us}`);
    caps.filter(c => c !== 'you').forEach(cp => E.nudge(S, cp, wins * 2 >= played ? 2 : -1, wins * 2 >= played ? 'you played well for their team' : 'a poor night for their team'));
  }
  // Playing together brings a squad closer.
  team.forEach(x => E.nudge(S, x, 0.5));
  if (cup) {
    const last = S.week === 23;
    S.cup[S.uduk] = t.result === 'won' ? (last ? 'won' : 'in') : 'out';
    if (t.result === 'won' && last) S.trophies.push({ year: S.year, name: `UDUK Cup with Sheffield ${S.uduk}` });
  }
  add(`${us} ${t.result} ${t.won}–${t.lost} v ${t.theirs}. ${played ? `You: ${lines.join(', ')}` : 'You weren\'t picked for any games this week'}`, t.result === 'won' ? 'good' : 'bad');
  if (t.result === 'won') S.stats.mood = Math.min(100, S.stats.mood + (cup ? 4 : 2));
  if (cup && S.cup[S.uduk] === 'won') add(`Sheffield ${S.uduk} won the UDUK Cup!`, 'good');
}

// As a captain, you pick the team. UDUK: the squad for the week, from anyone
// the teams above don't need. Franny: who sits out, and your own game.
function captainPicks() {
  const out = [];
  const t = S.capt?.uduk;
  if (t && E.isStudent(S) && E.weekPlan(S).some(d => d.on.some(e => e.kind === 'uduk' || e.kind === 'cup'))) {
    const need = E.UDUK_SIZE[t] - 1, pool = E.udukPool(S, t).slice(0, 24);
    if (!S.udukPick?.length) S.udukPick = pool.slice(0, need).map(p => p.slug);
    out.push(`<div class="cr-picks" data-upick><h3 class="cn-sub">Pick Sheffield ${t}</h3><p class="muted small">You and ${need} more. <b data-ucount>${S.udukPick.length}</b> picked.</p>
      ${pool.map(p => `<label class="cr-check"><input type="checkbox" value="${esc(p.slug)}"${S.udukPick.includes(p.slug) ? ' checked' : ''}> ${esc(p.name)} <span class="muted small">${p.avg.toFixed(1)} avg${dbg ? ` · bond ${Math.round(E.relOf(S, p.slug))}` : ''}</span></label>`).join('')}</div>`);
  }
  const f = S.capt?.franny;
  if (f && S.franny === f && E.weekPlan(S).some(d => d.on.some(e => e.kind === 'franny'))) {
    const squad = E.rosterOf(S, f), pick = S.franPick || (S.franPick = { game: 'singles', partner: '', rest: squad.at(-1)?.slug || '' });
    const opts = (v, first) => `${first}${squad.map(p => `<option value="${esc(p.slug)}"${v === p.slug ? ' selected' : ''}>${esc(p.name)} (${p.avg.toFixed(1)})</option>`).join('')}`;
    out.push(`<div class="cr-picks" data-fpick><h3 class="cn-sub">Pick ${esc(f)}</h3>
      <label class="cr-mate">Your game <select data-fgame><option value="singles"${pick.game === 'singles' ? ' selected' : ''}>Singles</option><option value="doubles"${pick.game === 'doubles' ? ' selected' : ''}>Doubles</option><option value="both"${pick.game === 'both' ? ' selected' : ''}>Singles and doubles</option></select></label>
      ${pick.game !== 'singles' ? `<label class="cr-mate">Partner <select data-fpartner>${opts(pick.partner, '<option value="">Whoever\'s free</option>')}</select></label>` : ''}
      <label class="cr-mate">Sits out <select data-frest>${opts(pick.rest, '<option value="">Nobody</option>')}</select></label></div>`);
  }
  return out.join('');
}
function wirePicks(body) {
  const u = body.querySelector('[data-upick]');
  u?.querySelectorAll('input').forEach(c => c.addEventListener('change', () => {
    const need = E.UDUK_SIZE[S.capt.uduk] - 1;
    const on = [...u.querySelectorAll('input:checked')].map(x => x.value);
    if (on.length > need) { c.checked = false; toast(`Sheffield ${S.capt.uduk} is you and ${need} more`); return; }
    S.udukPick = on;
    u.querySelector('[data-ucount]').textContent = on.length;
  }));
  const f = body.querySelector('[data-fpick]');
  f?.querySelector('[data-fgame]')?.addEventListener('change', e => { S.franPick.game = e.target.value; draw(); });
  f?.querySelector('[data-fpartner]')?.addEventListener('change', e => { S.franPick.partner = e.target.value; });
  f?.querySelector('[data-frest]')?.addEventListener('change', e => { S.franPick.rest = e.target.value; });
  body.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', async () => {
    const [kind, team] = b.dataset.apply.split(':');
    const r = E.applyCaptain(S, kind, team);
    const why = E.takeNotes();
    await save();
    toast(r.text, !r.ok);
    if (dbg && why.length) setTimeout(() => toast(why.join(' '), false), 1800);
    draw();
  }));
}

// In the summer, applications for next season's captains.
function capsCard() {
  if (!E.capsOpen(S)) return '';
  const next = S.capNext || {}, asked = S.capApplied || {};
  const student = !S.alumni && S.year + 1 <= S.course;
  const line = (kind, team, name) => {
    const c = E.capChance(S, kind, team), word = c >= 0.5 ? 'a good chance' : c >= 0.25 ? 'an outside chance' : 'a long shot';
    return `<div><span><b>${esc(name)}</b><em>${word}${dbg ? ` · ${Math.round(c * 100)}%` : ''}</em></span><button class="tc-btn small" data-apply="${kind}:${esc(team)}"${asked[kind] ? ' disabled' : ''}>Apply</button></div>`;
  };
  const rows = [];
  if (next.uduk) rows.push(`<p>You'll captain <b>Sheffield ${next.uduk}</b> next season.</p>`);
  else if (student && !asked.uduk) rows.push(...E.UDUK_TEAMS.map(t => line('uduk', t, `Sheffield ${t}`)));
  else if (asked.uduk) rows.push(`<p class="muted small">You applied for Sheffield ${asked.uduk}.</p>`);
  if (next.franny) rows.push(`<p>You'll captain <b>${esc(next.franny)}</b> next season.</p>`);
  else if (S.franny && !asked.franny) rows.push(line('franny', S.franny, S.franny));
  else if (asked.franny) rows.push(`<p class="muted small">You applied for ${esc(asked.franny)}.</p>`);
  if (!rows.length) return '';
  return `<div class="cr-offer"><h3 class="cn-sub">Captains for next season</h3><p class="muted small">One application each for UDUK and Franny. A captain stays with their team all season and picks the squad.${dbg ? ' Chance = 15% + half of (social − 50)% + half of (their captain\'s bond − 50)% + 4% a point of average against the team + 15% if you play for it.' : ''}</p><div class="cr-jobs">${rows.join('')}</div></div>`;
}

// ------------------------------------------------------------ other tabs

function relRow(slug, role) {
  if (slug === 'you') return `<div class="cr-cap"><span><b>You</b><em>${esc(role)}</em></span><em class="muted small">Captain</em></div>`;
  const v = E.relOf(S, slug), word = v >= 75 ? 'Rates you' : v >= 55 ? 'Friendly' : v >= 35 ? 'Knows you' : 'Barely knows you';
  return `<div class="cr-cap"><span><b>${esc(E.nameOf(S, slug))}</b><em>${esc(role)}</em></span>${bar('', v, word)}</div>`;
}
function teams(body) {
  const cupWord = t => ({ in: 'still in', out: 'out', won: 'winners' })[S.cup[t]];
  const pl = S.pl;
  const table = d => `<p class="cr-group">${E.LEAGUE[d].name}</p><table class="cr-table"><thead><tr><th class="n">#</th><th>Team</th><th class="n">P</th><th class="n">W</th><th class="n">L</th><th class="n">+/−</th><th class="n">Pts</th></tr></thead><tbody>
    ${E.leagueTable(S, d).map((t, i) => { const r = S.lg.table[t]; return `<tr class="${t === S.franny ? 'me' : E.FRANNY_TEAMS.includes(t) ? 'uni' : ''}${(d === 'elite' && i === 9) || (d === 'div2' && i === 1) ? ' cut' : ''}"><td class="n">${i + 1}</td><td>${esc(t)}</td><td class="n">${r.P}</td><td class="n">${r.W}</td><td class="n">${r.L}</td><td class="n">${r.F - r.A}</td><td class="n">${r.Pts}</td></tr>`; }).join('')}
  </tbody></table>`;
  // The selection sums as they'd be worked out this week, without changing anything.
  const why = () => {
    if (!dbg) return '';
    E.takeNotes();
    if (E.isStudent(S)) E.udukWeek({ ...S });
    if (!S.franny) E.frannyOfferWeek({ ...S, frannyOffer: null, declined: [...S.declined] });
    return `<div class="cr-dbg">${E.takeNotes().map(n => `<p>${esc(n)}</p>`).join('')}</div>`;
  };
  body.innerHTML = `<h3 class="cn-sub">Captains ${helpBtn('captains')}</h3>
    ${E.UDUK_TEAMS.map(t => relRow(S.caps.uduk[t][0], `Sheffield ${t}`)).join('')}
    ${E.FRANNY_TEAMS.flatMap(t => S.caps.franny[t].map(c => relRow(c, t))).join('')}
    ${dbg ? '<p class="cr-dbgline">Captains start at 40. A social is +1 each (+4 more for the one you spend it with), skipping one −0.5, a win for their team +2, a defeat −1. They drift 3% back towards 40 each week. Each point over 50 adds 0.18 to how they rate you.</p>' : ''}
    <h3 class="cn-sub">Closest to you</h3>
    ${E.byBond(S).slice(0, 8).map(p => relRow(p.slug, `${p.avg.toFixed(1)} avg`)).join('')}
    <p class="cr-tip">Partners and teammates you get on with play better alongside you.${dbg ? ' Each partner adds (bond − 50) × 0.03 average; a team night adds (the squad\'s average bond − 50) × 0.02.' : ''}</p>
    <h3 class="cn-sub">UDUK ${helpBtn('uduk')}</h3>
    <p>${E.isStudent(S) ? (S.uduk ? `You play for <b>Sheffield ${S.uduk}</b>.` : 'You\'re not in a team yet.') : 'Alumni can\'t play UDUK.'} UDUK Cup: Sheffield A ${cupWord('A')}, Sheffield B ${cupWord('B')}.</p>
    ${why()}
    <h3 class="cn-sub">Franny ${helpBtn('franny')}</h3>
    ${S.franny ? `<p>You play for <b>${esc(S.franny)}</b> with ${S.fran[S.franny].map(x => esc(E.nameOf(S, x))).join(', ')}.</p>` : '<p class="muted small">You\'re not in a Franny team yet.</p>'}
    ${table('elite')}${table('div2')}
    ${pl ? `<h3 class="cn-sub">Premier League ${helpBtn('pl')}</h3>
      ${Object.keys(pl.groups).map(g => `<p class="cr-group">Group ${g}</p><table class="cr-table"><thead><tr><th>Player</th><th class="n">P</th><th class="n">+/−</th><th class="n">Pts</th></tr></thead><tbody>
        ${E.plSorted(S, g).map((x, i) => { const r = pl.table[x]; return `<tr class="${x === 'you' ? 'me' : ''}${i === 1 || i === 3 ? ' cut' : ''}"><td>${esc(E.nameOf(S, x))}</td><td class="n">${r.P}</td><td class="n">${r.LF - r.LA}</td><td class="n">${r.Pts}</td></tr>`; }).join('')}
      </tbody></table>`).join('')}` : ''}`;
}

// Every week of the year, with what's on: yours, and the society's.
function calendar(body) {
  const rows = [];
  for (let w = 1; w <= E.WEEKS; w++) {
    const plan = E.weekPlan({ ...S, week: w }), on = plan.flatMap(d => d.on.map(e => ({ ...e, day: d.day })));
    const majors = E.MAJORS[w];
    const extra = [];
    if (!on.some(e => e.kind === 'major') && majors) extra.push(`Sat ${majors.name}${majors.finals ? ' (top 16 on PC points)' : majors.pl ? ' (Premier League qualifiers)' : ''}`);
    if (E.CUP[w] && !on.some(e => e.kind === 'cup')) extra.push(`Wed UDUK Cup ${E.CUP[w].toLowerCase()} (A and B teams)`);
    if (w >= E.PL_WEEKS[0] && w <= E.PL_WEEKS[1] && !on.some(e => e.kind === 'pl')) extra.push(`Tue Premier League round ${w - E.PL_WEEKS[0] + 1}`);
    if (w === E.PL_WEEKS[0] - 1) extra.push('Premier League draw at the end of the week');
    if (w === E.EXAM_WEEK) extra.push('Exams');
    if (w >= 28) extra.push('Captaincy applications open');
    const items = [...on.filter(e => e.kind !== 'social' || e.sat).map(e => `<span class="cr-fix ${e.kind}">${e.day} ${esc(e.name)}</span>`), ...extra.map(x => `<span class="cr-fix other">${esc(x)}</span>`)];
    rows.push(`<li class="${w === S.week ? 'now' : w < S.week ? 'past' : ''}"><b>${w}</b><div><span class="muted small">${E.monthOf(w)}${E.onBreak(w) ? ' · holidays' : ''}</span>${items.join('') || '<span class="muted small">Nothing on</span>'}</div></li>`);
  }
  body.innerHTML = `<h3 class="cn-sub">${E.yearName(S)}</h3><ol class="cr-cal">${rows.join('')}</ol>`;
  body.querySelector('.cr-cal .now')?.scrollIntoView({ block: 'center' });
}

function oom(body) {
  const rows = E.oomTable(S), se = S.season;
  const me = rows.findIndex(r => r.slug === 'you');
  body.innerHTML = `<h3 class="cn-sub">Order of Merit ${helpBtn('oom')}</h3>
    ${rows.length > 1 ? `<table class="cr-table"><thead><tr><th class="n">#</th><th>Name</th><th class="n">Points</th></tr></thead><tbody>
      ${rows.slice(0, 25).map((r, i) => `<tr${r.slug === 'you' ? ' class="me"' : ''}><td class="n">${i + 1}</td><td>${esc(r.name)}</td><td class="n">${num(r.points)}</td></tr>`).join('')}
      ${me >= 25 ? `<tr class="me"><td class="n">${me + 1}</td><td>${esc(S.name)}</td><td class="n">${num(rows[me].points)}</td></tr>` : ''}
    </tbody></table>` : '<p class="muted">No points yet this season. The first PC is in week 2.</p>'}
    <h3 class="cn-sub">This season</h3>
    <p class="cr-season">Played ${se.played}, won ${se.won} · Legs ${se.legsFor}–${se.legsAgainst} · ${se.darts ? `${(se.points / se.darts * 3).toFixed(1)} average` : 'No average yet'} · ${se.oneEighties} × 180 · Best checkout ${se.best || '–'}${se.bounces ? ` · ${se.bounces} bounce-out${se.bounces > 1 ? 's' : ''}` : ''}</p>`;
}

function career(body) {
  body.innerHTML = `<h3 class="cn-sub">Trophies</h3>
    ${S.trophies.length ? `<ul class="cr-trophies">${S.trophies.map(t => `<li><b>${esc(t.name)}</b><span class="muted">Year ${t.year}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
    <h3 class="cn-sub">Past seasons</h3>
    ${S.years.length ? `<table class="cr-table"><thead><tr><th>Year</th><th class="n">OOM</th><th class="n">OVR</th><th class="n">Avg</th><th>Teams</th></tr></thead><tbody>${S.years.map(y => `<tr><td>${esc(y.name)}</td><td class="n">${y.place || '–'}</td><td class="n">${y.overall ?? '–'}</td><td class="n">${y.season.darts ? (y.season.points / y.season.darts * 3).toFixed(1) : '–'}</td><td>${[y.uduk && `Sheffield ${y.uduk}`, y.franny].filter(Boolean).map(esc).join(', ') || '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Your first season is under way.</p>'}
    <p class="cr-restart"><button class="tc-linkbtn" data-restart>Start a new career</button></p>`;
  body.querySelector('[data-restart]').addEventListener('click', restart);
}

function shop(body) {
  const next = E.SHOP.darts[S.kit.darts], fl = E.SHOP.flights, pt = E.SHOP.points;
  const stamp = `${S.year}-${S.week}`;
  body.innerHTML = `<p class="cr-money-big">${money(S.stats.money)}</p>
    <div class="cr-shop">
      <div><b>${next ? next.name : 'Pro darts'}</b><p class="muted small">${next ? next.text : 'You have the best darts going.'}</p>
        ${next ? `<button class="tc-btn small" data-buy="darts"${S.stats.money < next.cost ? ' disabled' : ''}>Buy for ${money(next.cost)}</button>` : ''}</div>
      <div><b>${fl.name}</b><p class="muted small">${fl.text}${S.kit.flights ? ` ${S.kit.flights} week${S.kit.flights > 1 ? 's' : ''} left on yours.` : ''}</p>
        <button class="tc-btn small" data-buy="flights"${S.stats.money < fl.cost ? ' disabled' : ''}>Buy for ${money(fl.cost)}</button></div>
      <div><b>${pt.name}</b><p class="muted small">${S.kit.points ? 'You have them.' : pt.text}</p>
        ${S.kit.points ? '' : `<button class="tc-btn small" data-buy="points"${S.stats.money < pt.cost ? ' disabled' : ''}>Buy for ${money(pt.cost)}</button>`}</div>
      <div><b>Pints</b><p class="muted small">Bought on the night, ${money(E.PINT)} each.</p></div>
    </div>
    <h3 class="cn-sub">Bar work</h3>
    ${S.job ? `<p>You work at <b>${esc(E.JOBS[S.job].name)}</b> for ${money(E.JOBS[S.job].pay)} a shift. Pick "Work a shift" on a free day.</p><p><button class="tc-linkbtn" data-quit>Leave the job</button></p>`
      : `<p class="muted small">You need a job before you can work. You can ask one venue a week.</p>
        <div class="cr-jobs">${Object.entries(E.JOBS).map(([k, j]) => `<div><span><b>${esc(j.name)}</b><em>${money(j.pay)} a shift${dbg ? ` · ${Math.round(E.jobChance(S, k) * 100)}% chance (${Math.round(j.chance * 100)}% + social ÷ 250)` : ''}</em></span><button class="tc-btn small" data-ask="${k}"${S.asked === stamp ? ' disabled' : ''}>Ask</button></div>`).join('')}</div>`}`;
  body.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.buy, cost = k === 'darts' ? E.SHOP.darts[S.kit.darts]?.cost : E.SHOP[k].cost;
    if (!cost || S.stats.money < cost) return;
    S.stats.money -= cost;
    if (k === 'darts') S.kit.darts++;
    else if (k === 'flights') S.kit.flights = fl.weeks;
    else S.kit.points = true;
    await save();
    toast({ darts: 'New darts bought', flights: 'Fresh flights on', points: 'New points fitted' }[k], false);
    draw();
  }));
  body.querySelectorAll('[data-ask]').forEach(b => b.addEventListener('click', async () => {
    const r = E.askForJob(S, b.dataset.ask);
    await save();
    toast(r.text, !r.ok);
    const why = E.takeNotes();
    if (dbg) setTimeout(() => toast(why.join(' '), false), 1800);
    draw();
  }));
  body.querySelector('[data-quit]')?.addEventListener('click', async () => {
    if (!confirm('Leave your job? You\'ll have to ask round again to get another.')) return;
    S.job = null;
    await save();
    draw();
  });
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
