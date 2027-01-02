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
import * as E from '../career/engine.js?v=15';
import { playMatch } from '../career/match.js?v=15';
import { runDrill } from '../career/drills.js?v=15';
import * as L from '../career/life.js?v=15';
import { LOOKS, drawDartPreview } from '../throwing.js?v=15';
import { TRAITS, COURSES, WEIGHTS, BRANDS, MILESTONES, DARTSITY, ROLES, HOUSE } from '../career/story.js?v=15';

let S = null;        // the save
let feel = null;     // how the throwing game feels (card_settings 'throwing')
let panel = null;
let tab = 'week';
let running = false; // a week being played
let board = null;    // the match or drill on screen, to stop if the page changes
let dbg = false;     // super admins see the numbers behind everything

// ------------------------------------------------------------ no rerolls
// Leaving the page part way through a day can't give you another go at it.
// When a day starts, the save keeps a copy of itself from that moment, a
// seed for that day's luck, and then everything you do that day as you do
// it (S.memo). Come back part way through and the day is played again from
// that copy with the same luck, with what you'd already done put back in
// order, so the same draw, the same opponents and the same results. Matches
// and drills you play by hand use ordinary luck, so they don't move the
// day's luck on. A match you leave part way through carries on from the
// legs you'd played, and the leg you were in goes to them.
const native = Math.random;
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let dayLuck = native, steps = 0;
const stampOf = () => `${S.year}-${S.week}-${S.day}`;
// Puts the save back to how it was when this day started.
function rewind() {
  const m = S.memo;
  S = structuredClone(m.start);
  E.upgrade(S);
  S.memo = m;
}
// The day's copy is taken as it starts. Played again after coming back, the
// copy is taken again then, so anything done in between (the shop) stays.
function startDay() {
  const { memo, ...rest } = S;
  if (memo?.day === stampOf()) memo.start = structuredClone(rest);
  else S.memo = { day: stampOf(), seed: Math.floor(native() * 4294967296), start: structuredClone(rest), r: [], live: null };
  steps = 0;
  dayLuck = seeded(S.memo.seed);
  Math.random = dayLuck;
}
function endLuck() { Math.random = native; dayLuck = native; }
// Something you chose or played by hand: done once, then kept. If the day
// somehow goes differently the second time, what's kept from there on is
// dropped and you carry on.
async function step(t, fn) {
  const m = S.memo, i = steps++;
  if (!m || m.day !== stampOf()) return fn(null);
  if (i < m.r.length && m.r[i].t === t) return m.r[i].v;
  m.r.length = Math.min(m.r.length, i);
  if (m.live && m.live.i >= i && m.r.length === i && m.live.t !== t) m.live = null;
  const v = await fn(i);
  m.r.push({ t, v });
  m.live = null;
  await save();
  return v;
}
// Playing by hand, with ordinary luck.
async function byHand(fn) {
  Math.random = native;
  try { return await fn(); } finally { Math.random = dayLuck; }
}

const money = n => `£${Math.round(n).toLocaleString('en-GB')}`;
const num = n => Number(n).toLocaleString('en-GB');
const HELP = {
  week: ['Your week', ['Pick what each free day is for, then play the week.', 'Practice makes you better. Do it yourself for a bigger gain if it goes well, or let it play out.', 'Work needs a job at one of the venues: ask in the Shop.', 'Skills slip a little in weeks you don\'t practise them.']],
  form: ['Mood and form from a match', ['Winning matters most: a win is +1.5 mood and +0.6 form, a defeat −1.5 mood and −0.6 form.', 'How it went counts too. The margin: a 2–0 win is better than 2–1, and a 0–2 defeat worse than 1–2 (up to ±0.75 mood and ±0.3 form). And your average against what you usually throw: 10 over is +0.75 mood and +0.3 form, 10 under the same the other way.', 'So a close defeat where you played well barely hurts, and a thrashing where you played badly hurts a lot. Majors, cup ties and Dartsity count half as much again. Form eases back 20% a week.']],
  stats: ['Your stats', ['Scoring sets your average and finishing your checkout rate.', 'Social standing lifts your mood.', 'Academics below 40 at the summer exams fails the year.', 'Low mood puts you off your game. Below 25 you\'re in a rut.', 'Energy goes down with everything you do: practice, study, work, socials and match nights. Rest days and the week\'s sleep bring it back. Under 35 you\'re tired, so you play worse and practice and study count for less.']],
  captains: ['Captains', ['Captains pick the UDUK teams, make Franny offers and choose who gets a Franny singles game. They go on your average, how well they know you and your recent form.', 'Socials help with all of them. Spend the night with one to get on with them faster.', 'Winning for their team helps too.']],
  skip: ['Missing a fixture', ['Untick Play to miss something and use the day for rest, practice or work instead.', 'Missing a PC barely matters once you\'re established. Missing UDUK costs you with the captain and with your form, and the captains rate you lower for a few weeks, so you\'re more likely to be dropped. Franny is the same but less.']],
  uduk: ['UDUK teams', ['A league day is three fixtures back to back against one uni: their C team, their B team and their A team. It counts as one night for energy and pints.', 'The cup is A against A and B against B: nine singles (best of 5), four doubles (701, best of 3), then five more singles (best of 5). Level at 9 all, a nonuples leg with all nine a side settles it.', 'The A team is six players, the B team a squad of eight and the C team a squad of ten.', 'A night is two trebles, three doubles and six singles. Six of the squad play each kind, so in a bigger squad you might only play one or two games.', 'Nobody walks into a team. Play well and Sheffield C\'s will call you up, then keep winning to move up to the B\'s and then the A\'s. It takes a while: the A\'s are the six best students, and the captains want to see you play a few weeks in a team before they move you up. Lose a run of games and you can be dropped.', 'In the summer you can apply to captain a team for the next season. Captains pick their own squad.']],
  oom: ['Order of Merit', ['Points from every PC and the singles majors this season.', 'The top 16 on PC points play the Players Championship Finals.', 'The top 24 after Christmas play the Premier League.']],
  match: ['Playing a match', ['Every dart: you throw the whole match.', 'Finishes only: the scoring is played out, and you throw when you\'re on a finish.', 'Sim: the whole match is played out for you.', 'Up to five pints help. After that each one might help more, or might leave you shaky.']],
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
  if (S) E.upgrade(S);
  if (!S) { intro(data.name, old); return; }
  // Left part way through a day: back to how it was when the day started.
  if (S.memo?.day === stampOf()) rewind();
  // Players added to the society since this career started join it now.
  if ((S.pool || 0) < E.POOL) {
    const { data: more } = await sb.rpc('career_load', { p_pool: true });
    if (more?.pool) { E.joinFromPool(S, more.pool); await save(); }
  }
  draw();
}

// ----------------------------------------------------------------- starting

// Who you are. Used for a new career, and for an older career that started
// before there was anything to fill in.
function profileForm(me = {}, name = '') {
  const opt = (obj, v, label = x => x.name) => Object.entries(obj).map(([k, x]) => `<option value="${esc(k)}"${String(v) === k ? ' selected' : ''}>${esc(label(x))}</option>`).join('');
  return `<div class="cr-profile-form">
    ${name !== null ? `<label class="cr-field">Your name <input data-p="name" maxlength="24" value="${esc(name || '')}" autocomplete="off"></label>` : ''}
    <label class="cr-field">Nickname <input data-p="nick" maxlength="24" value="${esc(me.nick || '')}" placeholder="The Rocket" autocomplete="off"></label>
    <label class="cr-field">Home town <input data-p="home" maxlength="30" value="${esc(me.home || '')}" placeholder="Sheffield" autocomplete="off"></label>
    <label class="cr-field">Course <select data-p="course">${opt(COURSES, me.course || 'history', c => `${c.name} (academics −${c.decay} a week)`)}</select></label>
    <label class="cr-field">Darts <select data-p="weight">${opt(WEIGHTS, me.weight || 22, w => `${w.name}${w.scoring ? ` (scoring ${w.scoring > 0 ? '+' : ''}${w.scoring}, finishing ${w.finishing > 0 ? '+' : ''}${w.finishing})` : ''}`)}</select></label>
    <label class="cr-field">Brand <select data-p="brand">${BRANDS.map(b => `<option${me.brand === b ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
    <label class="cr-field">Walk-on song <input data-p="walkon" maxlength="50" value="${esc(me.walkon || '')}" placeholder="Song and artist" autocomplete="off"></label>
    <fieldset class="cr-traits"><legend>Personality</legend>
      ${Object.entries(TRAITS).map(([k, t]) => `<label class="cr-trait"><input type="radio" name="trait" value="${k}"${(me.trait || 'grinder') === k ? ' checked' : ''}><span><b>${esc(t.name)}</b><em>${esc(t.text)}</em></span></label>`).join('')}
    </fieldset>
  </div>`;
}
function readProfile(root) {
  const v = k => root.querySelector(`[data-p="${k}"]`)?.value.trim() || '';
  return { nick: v('nick'), home: v('home'), course: v('course') || 'history', weight: Number(v('weight')) || 22, brand: v('brand'), walkon: v('walkon'), trait: root.querySelector('[name="trait"]:checked')?.value || 'grinder' };
}

function intro(name, old) {
  panel.innerHTML = `<div class="cr-intro">
    <h2>Your UoS darts career</h2>
    ${old ? '<p class="cr-note">Career mode has changed a lot since your last career, so it\'s starting again.</p>' : ''}
    <p>You're a fresher. Play Monday nights, get picked for UDUK, earn a Franny team and go after the majors, all while keeping up your degree, your money and your mood.</p>
    ${profileForm({}, name)}
    <button class="tc-btn gold" data-start>Start your career</button>
  </div>`;
  panel.querySelector('[data-start]').addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = 'Getting the society together…';
    const { data, error } = await sb.rpc('career_load', { p_pool: true });
    if (error) { toast(error.message); b.disabled = false; return; }
    const me = readProfile(panel);
    S = E.newCareer(panel.querySelector('[data-p="name"]').value.trim() || name, data.pool || [], me);
    E.upgrade(S);
    S.season.overallStart = E.overall(S);
    L.newWeek(S);
    E.takeNotes();
    await save();
    draw();
  });
}

// --------------------------------------------------------------- the hub

function draw() {
  board?.leave();
  board = null;
  if (S.over) { finished(); return; }
  const tabs = [['week', 'Week'], ['calendar', 'Calendar'], ['teams', 'Teams'], ['society', 'Society'], ['oom', 'Order of Merit'], ['career', 'You'], ['shop', 'Shop']];
  panel.innerHTML = `<div class="cr">
    <div class="cr-top">
      <div><b>${esc(S.name)}${S.me?.nick ? ` <i class="cr-nick">"${esc(S.me.nick)}"</i>` : ''}</b><span class="muted small">${E.yearName(S)} · Week ${S.week} · ${E.monthOf(S.week)}</span></div>
      <span class="cr-right"><span class="cr-ovr" title="Overall"><b>${E.overall(S)}</b><i>OVR</i></span><span class="cr-money">${money(S.stats.money)}</span></span>
    </div>
    <nav class="cr-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}" data-tab="${k}">${t}</button>`).join('')}</nav>
    <div data-body></div>
  </div>`;
  panel.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { if (running) return; tab = b.dataset.tab; draw(); }));
  ({ week, teams, calendar, society, oom, career, shop })[tab](panel.querySelector('[data-body]'));
}

function bar(label, v, note = '') {
  const cls = v < 25 ? 'low' : v >= 70 ? 'high' : '';
  return `<div class="cr-stat ${cls}"><span>${label}</span><i><b style="width:${Math.max(2, Math.round(v))}%"></b></i><em>${note || Math.round(v)}</em></div>`;
}
function statsBox() {
  const lv = E.yourLevel(S), st = S.stats;
  return `<div class="cr-stats">
    <h3 class="cn-sub">Stats ${helpBtn('stats')} ${helpBtn('form')}</h3>
    ${bar('Scoring', st.scoring, `${lv.avg.toFixed(1)} avg`)}
    ${bar('Finishing', st.finishing, `${Math.round(lv.dbl * 100)}%`)}
    ${bar('Social', st.social)}
    ${E.isStudent(S) ? bar('Academics', st.academics) : ''}
    ${bar('Mood', st.mood)}
    ${bar('Energy', st.energy ?? 80)}
    ${dbg ? `<div class="cr-dbg"><p>Overall ${E.overall(S)}: the card rating that plays at your average (${E.yourLevel(S).avg.toFixed(1)}), plus a point for each 1% your checkout rate is above a typical player's at that average</p>${E.levelWorking(S).map(l => `<p>${esc(l)}</p>`).join('')}<p>Form ${S.form.toFixed(1)} (each match: ±0.6 for the result, up to ±0.3 for the margin and ±0.3 for your average against your usual; +1 to +3 for a PC quarter-final or better; ×0.8 a week)</p></div>` : ''}
    ${E.tired(S) ? '<p class="cr-note bad">You\'re shattered. It\'s costing you on the oche and in practice, so take a rest day.</p>' : ''}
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
    E.isStudent(S) ? (S.uduk ? `UDUK: Sheffield ${S.uduk}'s` : 'UDUK: not picked') : null,
    S.franny ? `Franny: ${esc(S.franny)}` : null,
    S.job ? `Job: ${esc(E.JOBS[S.job].name)}` : null,
  ].filter(Boolean);
  const socials = days.some(d => d.on.some(e => e.kind === 'social'));
  if (!S.me) {
    body.innerHTML = `<div class="cr-offer"><h3 class="cn-sub">Set up your player</h3><p class="muted small">Your career carries on as it is; this just adds who you are.</p>${profileForm({}, null)}<button class="tc-btn gold" data-me>Save</button></div>`;
    body.querySelector('[data-me]').addEventListener('click', async () => { S.me = readProfile(body); if (!S.inbox?.length) L.newWeek(S); E.takeNotes(); await save(); draw(); });
    return;
  }
  const open = L.inboxOpen(S);
  body.innerHTML = `${inboxHTML()}${targetsHTML()}${S.news?.length || S.newsWhy?.length ? `<div class="cr-news">${(S.news || []).map(n => `<p>${esc(n)}</p>`).join('')}${dbg ? (S.newsWhy || []).map(n => `<p class="cr-dbgline">${esc(n)}</p>`).join('') : ''}</div>` : ''}
    ${statsBox()}
    ${teams.length ? `<p class="cr-teams">${teams.join(' · ')}</p>` : ''}
    ${S.frannyOffer ? `<div class="cr-offer"><p><b>${esc(S.frannyOffer)}</b> want you in their Franny team. Matches are on Thursdays.</p>
      <button class="tc-btn gold small" data-offer="yes">Join them</button><button class="tc-btn small" data-offer="no">Not this year</button></div>` : ''}
    <h3 class="cn-sub">This week ${helpBtn('week')} ${helpBtn('skip')}</h3>
    <ol class="cr-days">${days.map(d => {
      const f = d.free && S.plan[d.i] && (S.plan[d.i] !== 'work' || S.job) ? S.plan[d.i] : 'rest';
      const social = d.on.find(e => e.kind === 'social');
      return `<li>
        <b>${d.day}</b>
        <div>${d.on.filter(e => e.kind !== 'social').map(e => `<span class="cr-fix ${e.kind}${e.skipped ? ' skipped' : ''}">${esc(e.name)}</span>${E.SKIPPABLE.includes(e.kind) ? `<label class="cr-check cr-skip"><input type="checkbox" data-skip="${d.i}"${e.skipped ? '' : ' checked'}> Play</label>` : ''}`).join('')}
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
    <button class="tc-btn gold cr-go" data-go${open ? ' disabled' : ''}>${open ? 'Answer your messages first' : 'Play the week'}</button>`;
  wireInbox(body);
  body.querySelectorAll('[data-skip]').forEach(c => c.addEventListener('change', () => { S.skip = S.skip || {}; if (c.checked) delete S.skip[c.dataset.skip]; else S.skip[c.dataset.skip] = true; draw(); }));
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

// Messages at the top of the week. Each one needs an answer before the week
// can be played; super admins see exactly what each answer changed.
function inboxHTML() {
  const box = S.inbox || [];
  if (!box.length) return '';
  return `<div class="cr-inbox"><h3 class="cn-sub">Messages</h3>${box.map((m, i) => `<div class="cr-msg${m.done ? ' done' : ''}">
    <p>${m.from && m.id !== 'text' && !m.text.includes(E.nameOf(S, m.from)) ? `<b>${esc(E.nameOf(S, m.from))}:</b> ` : ''}${esc(m.text)}</p>
    ${m.house && m.done ? `<ul class="cr-said">${(m.said || []).map(x => `<li class="${x.yes ? 'good' : 'bad'}">${esc(x.name)}: "${esc(x.line)}"</li>`).join('')}</ul><p class="muted small">${esc(m.choices[0] || '')}</p>`
      : m.house ? `<p class="muted small">Pick up to ${HOUSE.size}. Only people you get on with who are still here next year are listed.</p><div class="cr-houselist">${m.options.map(x => `<label class="cr-housepick"><input type="checkbox" value="${esc(x)}"><span>${esc(E.nameOf(S, x))}${dbg ? ` <i class="cr-dbgline">${Math.round(L.houseChance(S, x) * 100)}%</i>` : ` <i class="muted small">${L.houseChance(S, x) >= 0.6 ? 'likely' : L.houseChance(S, x) >= 0.35 ? 'maybe' : 'unlikely'}</i>`}</span></label>`).join('')}</div><div class="cr-choices"><button class="tc-btn small" data-house="${i}">Ask them</button><button class="tc-btn small" data-house="${i}" data-none>Live with non-darts mates</button></div>`
      : m.done ? `<p class="muted small">You: ${esc(m.choices[m.picked] || '')}${dbg && m.fx ? ` <span class="cr-dbgline">${esc(m.fx)}</span>` : ''}</p>`
      : `<div class="cr-choices">${m.choices.map((c, j) => `<button class="tc-btn small" data-answer="${i}:${j}">${esc(c)}</button>`).join('')}</div>`}
  </div>`).join('')}</div>`;
}
function wireInbox(body) {
  body.querySelectorAll('.cr-houselist').forEach(list => list.addEventListener('change', () => {
    const on = list.querySelectorAll('input:checked');
    list.querySelectorAll('input').forEach(x => { x.disabled = !x.checked && on.length >= HOUSE.size; });
  }));
  body.querySelectorAll('[data-house]').forEach(b => b.addEventListener('click', async () => {
    const i = Number(b.dataset.house), picked = 'none' in b.dataset ? [] : [...b.closest('.cr-msg').querySelectorAll('input:checked')].map(x => x.value);
    if (!('none' in b.dataset) && !picked.length) { toast('Pick at least one person, or live with non-darts mates.'); return; }
    L.askHouse(S, i, picked);
    E.takeNotes();
    await save();
    draw();
  }));
  body.querySelectorAll('[data-answer]').forEach(b => b.addEventListener('click', async () => {
    const [i, j] = b.dataset.answer.split(':').map(Number);
    const r = L.answer(S, i, j);
    E.takeNotes();
    if (r) S.inbox[i].fx = r.fx;
    await save();
    draw();
  }));
}
// Targets in progress, with weeks left.
function targetsHTML() {
  const q = (S.quests || []).filter(x => !x.done && !x.failed);
  if (!q.length) return '';
  const gain = x => Object.entries(x.reward || {}).map(([k, v]) => k === 'bond' ? (x.from ? `${E.nameOf(S, x.from)} +${v}` : '') : `${k} +${v}`).filter(Boolean).join(', ');
  return `<div class="cr-targets"><h3 class="cn-sub">Targets</h3><ul>${q.map(x => `<li><span>${esc(x.text)}${x.from ? ` <i class="muted">(${esc(E.nameOf(S, x.from))})</i>` : ''}<em class="muted small cr-stake">Do it: ${esc(gain(x))} · Miss it: ${x.from ? `${esc(E.nameOf(S, x.from))} −3` : 'mood −2'}</em></span><b>${x.got}/${x.n}</b><span class="muted small">${Math.max(0, x.ends - S.week + 1)} wk${x.ends - S.week ? 's' : ''} left</span></li>`).join('')}</ul></div>`;
}

// Plays the week a day at a time, saving after each one.
async function runWeek(box) {
  if (running) return;
  running = true;
  const days = E.weekPlan(S);
  const log = () => { box.innerHTML = `<div class="cr-log">${(S.weekLog || []).map(l => `<p class="${l.cls || ''}">${l.cls === 'dbg' ? '' : `<b>${l.day}</b> `}${esc(l.text)}</p>`).join('')}</div><div data-now></div>`; return box.querySelector('[data-now]'); };
  try {
    while (S.day < 7) {
      startDay();
      await save();
      const d = days[S.day], now = log();
      const add = (text, cls) => { S.weekLog.push({ day: d.day, text, cls }); workings(d.day); };
      const workings = day => { const n = E.takeNotes(); if (dbg) n.forEach(t => S.weekLog.push({ day, text: t, cls: 'dbg' })); };
      let played = false;
      for (const e of d.on) {
        if (e.skipped) {
          add(E.skipFixture(S, e), 'bad');
          const m = E.MAJORS[S.week];
          if (e.kind === 'pc' || e.kind === 'qual' || (e.kind === 'major' && !m?.pairs && !m?.pl)) await knockoutDay(now, d, e, add);
          continue;
        }
        if (e.kind === 'pc' || e.kind === 'major') { await knockoutDay(now, d, e, add); played = true; }
        else if (e.kind === 'qual') { if (await knockoutDay(now, d, e, add)) played = true; }
        else if (e.kind === 'pl') { await plDay(now, d, add); played = true; }
        else if (e.kind === 'uduk' || e.kind === 'cup' || e.kind === 'franny') { await teamDay(now, d, e, add); played = true; if (e.kind === 'franny') d.franny = true; }
        else if (e.kind === 'exam') { const x = E.sitExams(S); add(x.text, x.pass ? 'good' : 'bad'); }
        else if (e.kind === 'dartsity') { await teamDay(now, d, e, add); played = true; }
        else if (e.kind === 'agm') [...L.agm(S), ...E.decideCaptaincy(S)].forEach(x => add(x.text, x.good ? 'good' : ''));
        else if (e.kind === 'awards') { const a = L.awardsNight(S); add(`Awards night: ${a.map(x => `${x.award}, ${x.who}`).join('; ')}`, a.some(x => x.you) ? 'good' : ''); a.filter(x => x.you).forEach(x => add(`You won ${x.award}!`, 'good')); if (a.some(x => x.you)) { const m = L.milestone(S, 'award'); if (m) add(`Milestone: ${m}`, 'good'); } }
      }
      elsewhere(d, add);
      if (d.free) await freeDay(now, d, add);
      for (const e of d.on.filter(x => x.kind === 'social')) {
        const going = e.sat ? S.satSocial : S.social;
        add(E.doSocial(S, going, S.mate, played, !!e.themed));
        if (going) { L.track(S, 'social').forEach(t => add(t, 'good')); if (S.mate) L.track(S, 'socialWith', 1, S.mate).forEach(t => add(t, 'good')); L.chat(S, e.themed ? 'themed' : 'social'); }
      }
      if (played) { E.spend(S, 'match'); }
      workings(d.day);
      endLuck();
      S.memo = null;
      S.day++;
      const cash = panel.querySelector('.cr-money');
      if (cash) cash.textContent = money(S.stats.money);
      await save();
    }
    endOfWeek(log());
  } finally {
    endLuck();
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
      const rd = E.CUP[w].startsWith('Round') ? E.CUP[w].toLowerCase() : `the ${E.CUP[w].toLowerCase()}`;
      add(`Sheffield ${t}'s ${r === 'won' ? (w === 23 ? 'won the UDUK Cup' : `are through ${rd} of the cup`) : `went out of the cup in ${rd}`}`);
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
  if (f === 'study' && !E.isStudent(S)) { add(E.doFree(S, 'rest')); return; }
  let boost = 1;
  if (who && S.people.some(p => p.slug === who)) {
    const name = E.nameOf(S, who), yes = E.invite(S, who, f === 'study' ? 'studying' : 'practice', f === 'study' ? 'study' : 'practice');
    add(`${name}: "${L.line(who, yes ? 'yes' : 'no')}"${yes ? '' : ' (mood −2)'}`, yes ? 'good' : 'bad');
    if (yes) boost = 1.25;
  }
  if (f === 'study') L.track(S, 'study').forEach(t => add(t, 'good'));
  if (f === 'rest' || f === 'work') L.track(S, f).forEach(t => add(t, 'good'));
  if (f !== 'practise') { add(E.doFree(S, f, boost)); return; }
  L.track(S, 'practice').forEach(t => add(t, 'good'));
  const kind = S.drill[d.i] || 'scoring';
  if (S.how[d.i] !== 'me') { add(`Practised ${E.DRILLS[kind].name.toLowerCase()} (${E.doPractice(S, kind, (0.8 + Math.random() * 0.4) * boost)})`); return; }
  const score = await step('drill', () => byHand(() => new Promise(done => { board = runDrill(now, { s: S, kind, feel, onDone: done }); })));
  board = null;
  const { worth, medal } = E.drillWorth(S, kind, score);
  if (medal === 'gold') { L.track(S, 'gold').forEach(t => add(t, 'good')); const m = L.milestone(S, 'gold'); if (m) add(`Milestone: ${m}`, 'good'); }
  if (medal) L.highlight(S, `${medal[0].toUpperCase()}${medal.slice(1)} medal in practice`, medal === 'gold' ? 2 : 1);
  const what = kind === 'scoring' ? `${score} in nine darts` : kind === 'doubles' ? `${score} points` : `${score} of 3 finishes`;
  add(`${medal ? `${medal[0].toUpperCase()}${medal.slice(1)} medal` : 'No medal'} on ${E.DRILLS[kind].name.toLowerCase()} practice, ${what} (${E.doPractice(S, kind, worth * boost)})`, medal === 'gold' || medal === 'silver' ? 'good' : medal ? '' : 'bad');
}

function endOfWeek(now) {
  const from = S.weekFrom || S.stats, st = S.stats;
  const fine = k => k === 'scoring' || k === 'finishing';
  const change = k => { const d = st[k] - (from[k] ?? st[k]); return (fine(k) ? Math.abs(d) < 0.05 : Math.round(d) === 0) ? '' : `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${k === 'money' ? money(d).replace('£-', '-£') : fine(k) ? d.toFixed(1) : Math.round(d)}</span>`; };
  const headline = L.takeHeadline(S);
  now.innerHTML = `<div class="cr-summary">${headline ? `<p class="cr-headline">${esc(headline)}</p>` : ''}<h3 class="cn-sub">Week ${S.week} done</h3>
    <p class="cr-changes">${[['scoring', 'Scoring'], ['finishing', 'Finishing'], ['social', 'Social'], ['academics', 'Academics'], ['mood', 'Mood'], ['energy', 'Energy'], ['money', 'Money']].map(([k, n]) => (change(k) ? `${n} ${change(k)}` : '')).filter(Boolean).join(' · ') || 'Nothing much changed.'}</p>
    <button class="tc-btn gold" data-next>Next week</button></div>`;
  now.querySelector('[data-next]').addEventListener('click', async () => {
    const news = [...L.questWeek(S)];
    const leader = E.oomTable(S)[0]?.slug;
    L.roleWeek(S);
    L.houseWeek(S);
    E.takeNotes();
    E.endWeek(S);
    if (leader && leader !== S.oomLeader) { if (S.oomLeader) L.feed(S, `${E.nameOf(S, leader)} goes top of the Order of Merit.`); S.oomLeader = leader; }
    if (S.week > E.WEEKS) {
      E.endYear(S);
      L.newCommittee(S);
      L.moveIn(S);
      if (S.role) S.news.push(`You're the society's ${ROLES[S.role].name} this year.`);
      if (S.house?.length) S.news.push(`You've moved in with ${S.house.map(x => E.nameOf(S, x)).join(', ')}.`);
      news.push(...(S.news || []));
      news.unshift(S.over ? 'Your career is over.' : `On to your ${E.yearName(S).toLowerCase()}.`);
    }
    if (!S.over) {
      const moved = E.udukWeek(S);
      if (moved) news.push(moved);
      if (E.frannyOfferWeek(S)) news.push(`${S.frannyOffer} have asked you to join them.`);
      if (S.week === E.PL_WEEKS[0] && !S.pl) { E.setupPL(S); news.push('The Premier League draw is out. Group games are on Tuesdays for the next five weeks.'); }
      const b = L.checkBestie(S);
      if (b) news.push(`You and ${b} are best mates now.`);
      L.weekMilestones(S).forEach(m => news.push(`Milestone: ${m}`));
      const q = L.maybeQuest(S);
      if (q) news.push(`New target${q.from ? ` from ${E.nameOf(S, q.from)}` : ''}: ${q.text}.`);
      L.newWeek(S);
      L.takeHeadline(S);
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
// Before each of your matches: how to play it, and more pints if you want
// them. `have` is how many you've had tonight already (they're bought, so
// you can only add). `fixture` offers to sim the rest of a team fixture.
async function choose(now, opts) {
  const c = await step('choose', () => pick(now, opts)), had = opts.have || 0;
  if (!c.all) S.modes[opts.kind] = c.mode;
  if (c.beers > had) S.stats.money -= (c.beers - had) * E.PINT;
  return c;
}
function pick(now, { head, kind, opp, partner, have = 0, fixture = null }) {
  return new Promise(done => {
    const had = have || 0;
    let beers = had;
    const mode = (S.modes[kind] === 'key' ? 'fin' : S.modes[kind]) || 'sim';
    now.innerHTML = `<div class="cr-choose">
      <p class="cr-head">${head} ${helpBtn('match')}</p>
      <p class="cr-vs">${partner ? `With <b>${esc(partner.name)}</b>, v` : 'v'} <b>${esc(opp.name)}</b> <span class="muted">${opp.avg.toFixed(1)} avg. You're on ${E.yourLevel(S).avg.toFixed(1)}.</span></p>
      ${dbg ? `<p class="cr-dbgline">Pints: 1 to 5 give +1, +2, +2.8, +3.4, +3.8 average when simmed; each after that −0.2. Throwing: every pint tightens the ring 3%; from the sixth the hand sways 12% more for each.</p>` : ''}
      <div class="cr-pints">Pints tonight (${money(E.PINT)} each) <button class="tc-btn small" data-p="-1" aria-label="One fewer">−</button><b data-pn>${beers}</b><button class="tc-btn small" data-p="1" aria-label="One more">+</button>${had ? `<span class="muted small">${had} already</span>` : ''}</div>
      <div class="cr-modes">${[['all', 'Every dart'], ['fin', 'Finishes only'], ['sim', 'Sim it']].map(([k, t]) => `<button class="tc-btn${k === mode ? ' gold' : ''}" data-mode="${k}">${t}</button>`).join('')}</div>
      ${fixture ? `<p class="cr-simall"><button class="tc-linkbtn" data-all>Sim the rest of ${esc(fixture)}</button></p>` : ''}
    </div>`;
    now.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => {
      beers = Math.max(had, Math.min(E.MAX_PINTS, beers + Number(b.dataset.p)));
      if ((beers - had) * E.PINT > S.stats.money) beers = had + Math.floor(S.stats.money / E.PINT);
      now.querySelector('[data-pn]').textContent = beers;
    }));
    const go = (m, all = false) => done({ mode: m, beers, all });
    now.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => go(b.dataset.mode)));
    now.querySelector('[data-all]')?.addEventListener('click', () => go('sim', true));
  });
}

// One match, played the way chosen. The pints are rolled for each game.
// One match, played the way chosen. The pints are rolled for each game, and
// partners you get on with help: see E.bondBuff.
function match(now, { opp, opp2, partner, partners, opps, legs = 3, total = 0, start = 501, mode, beers = 0, title, team = [], big = false }) {
  partners = partners || (partner ? [partner] : []);
  opps = opps || [opp, ...(opp2 ? [opp2] : [])];
  const bond = E.bondBuff(S, partners.map(p => p.slug)) + E.bondBuff(S, team, false);
  if (bond) E.note(`Bonds: ${bond >= 0 ? '+' : ''}${bond.toFixed(1)} average (partners ${partners.map(p => `${p.name} ${Math.round(E.relOf(S, p.slug))}`).join(', ') || 'none'}${team.length ? `, team average bond ${Math.round(team.reduce((t, x) => t + E.relOf(S, x), 0) / team.length)}` : ''})`);
  const p = E.pintsFor(beers, S), level = E.yourLevel(S, p.avg + bond, { big });
  if (mode !== 'sim') return step('match', i => byHand(() => new Promise(done => {
    // Left part way through: carry on from the legs played, and the leg that
    // was going on goes to them.
    const live = i != null && S.memo.live?.i === i ? S.memo.live.legs : null;
    const from = live ? [live[0], live[1] + 1] : [0, 0];
    const kept = legs => { if (i == null) return; S.memo.live = { i, t: 'match', legs }; save(); };
    kept(from);
    board = playMatch(now, { s: S, partners, opps, legs, total, start, mode, level, sway: p.sway, beers, feel, title, from, onLeg: kept, onDone: r => { board = null; done(r); } });
  }))).then(r => after({ ...r, expect: level.avg }, opps, partners));
  {
    const them = x => x && E.botFor({ ...x, avg: x.avg + (Math.random() - 0.5) * 6 });
    const r = E.playOut([E.botFor(level), ...partners.map(E.botFor)], opps.map(them), { legs, total, start, bounce: [E.bounceOf(S), E.THEIR_BOUNCE], fav: S.me?.fav || null });
    return Promise.resolve(after({ ...r, won: r.legs[0] > r.legs[1], expect: level.avg }, opps, partners));
  }
}
// After any match of yours: firsts, what your opponent (or partner) says,
// and your record against them.
function after(r, opps, partners) {
  r.says = [];
  r.miles = L.matchMilestones(S, r);
  if (!partners.length && opps.length === 1 && opps[0].slug) { const t = L.afterOpponent(S, opps[0].slug, r.won); if (t) r.says.push(t); if (r.won && E.LEGENDS.includes(opps[0].slug)) { const m = L.milestone(S, 'beat_legend'); if (m) r.miles.push(m); } }
  if (partners.length === 1 && partners[0].slug) r.says.push(`${partners[0].name}: "${L.line(partners[0].slug, r.won ? 'win' : 'loss')}"`);
  return r;
}
// The lines that go in the log after a match.
const sayings = (r, add) => { (r.says || []).forEach(t => add(t)); (r.miles || []).forEach(m => add(`Milestone: ${m}`, 'good')); (r.targets || []).forEach(t => add(t, 'good')); };
const avgText = r => (r.darts?.[0] ? ` (${(r.points[0] / r.darts[0] * 3).toFixed(1)} avg)` : '');
const score = r => `${r.legs[0]}–${r.legs[1]}`;

// A PC or a major: a knockout, played round by round while you're in it.
// Premier League finals night starts with the play-offs and a first round.
async function knockoutDay(now, d, e, add) {
  const qual = e.kind === 'qual', kind = e.kind === 'pc' ? 'pc' : 'major', stamp = `${S.year}-${S.week}-${d.i}`;
  const spec = e.kind === 'pc' ? { kind: 'pc', key: 'pc', name: e.name, legs: E.PC_LEGS, size: 32, exact: true, points: E.PC_POINTS, easy: S.year === 1 && !S.pcs }
    : qual ? { kind: 'qual', key: 'dq', name: e.name, legs: 3, points: {} } : { kind: 'major', ...E.MAJORS[S.week] };
  // Already through from the first day: the second is played without you.
  const sitOut = e.skipped || (qual && L.qualified(S));
  if (!S.ko || S.ko.day !== stamp) {
    let ko;
    if (spec.pl) { ko = await finalsNight(now, d, e, add); if (!ko) return; }
    else ko = E.knockout(S, { ...spec, without: e.skipped }, spec.finals ? E.oomTable(S, true).slice(0, 16).map(r => r.slug).filter(x => !e.skipped || x !== 'you') : qual ? L.qualField(S).filter(x => !e.skipped || x !== 'you') : null);
    S.ko = ko;
    S.ko.day = stamp;
    S.ko.beers = S.nightBeers ?? null;
    if (spec.pairs) add(`You've been drawn with ${E.nameOf(S, S.ko.partner)} for ${e.name}`);
    if (kind === 'pc' && !e.skipped) S.pcs = (S.pcs || 0) + 1;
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
        const c = await choose(now, { head: `${d.day} · ${esc(e.name)} · ${round} · first to ${legs}`, kind, opp: them.members ? them : opp, partner, have: ko.beers || 0 });
        ko.beers = c.beers;
        res = await match(now, { opp, opp2, partner, legs, mode: c.mode, beers: ko.beers, title: `${e.name} · ${round}`, big: kind === 'major' || qual });
        E.afterMatch(S, res, kind === 'major');
        add(`${e.name} ${round}: ${res.won ? 'beat' : 'lost to'} ${them.name} ${score(res)}${avgText(res)}`, res.won ? 'good' : 'bad');
        sayings(res, add);
      }
    }
    E.playRound(S, ko, res);
    await save();
  }
  if (qual) {
    const w = Object.entries(ko.out).find(([, r]) => r === 'winner')?.[0], r = ko.out.you;
    const name = L.qualWon(S, w, e.n);
    L.chat(S, 'qual', { who: w });
    if (w === 'you') { S.wonThis = true; S.stats.mood = Math.min(100, S.stats.mood + 6); E.note('Qualifying: mood +6'); add(`Won ${e.name}! You're going to ${DARTSITY.name}.`, 'good'); L.track(S, 'qualWin').forEach(t => add(t, 'good')); const m = L.milestone(S, 'qualified'); if (m) add(`Milestone: ${m}`, 'good'); }
    else if (r) add(`${e.name}: out in the ${E.ROUND_NAME[r].toLowerCase()}. ${name} won it and goes to ${DARTSITY.name}.`);
    else add(`${e.name}: ${name} won it and goes to ${DARTSITY.name}.`);
    workings(d.day);
    S.ko = null;
    S.nightBeers = null;
    return !sitOut;
  }
  if (kind === 'pc' && S.role === 'compsec') {
    const r = ROLES.compsec;
    E.spend(S, 'running the PC', r.pcEnergy);
    [...S.people].sort(() => Math.random() - 0.5).slice(0, 3).forEach(p => E.nudge(S, p.slug, r.pcBond, 'you ran the PC'));
  }
  const reached = E.finishKnockout(S, ko), pts = spec.points[reached] || 0;
  if (spec.pl) S.pl.result = reached;
  // Firsts, targets, and the society's news.
  const gone = ['quarter', 'semi', 'final', 'winner'].includes(reached);
  if (kind === 'major' && gone) { L.track(S, 'majorQF').forEach(t => add(t, 'good')); if (spec.key === 'ham') { const m = L.milestone(S, 'ham_qf'); if (m) add(`Milestone: ${m}`, 'good'); } }
  if (kind === 'pc' && gone) { L.track(S, 'pcQuarter').forEach(t => add(t, 'good')); const m = L.milestone(S, 'pc_qf'); if (m) add(`Milestone: ${m}`, 'good'); }
  if (kind === 'pc' && (reached === 'final' || reached === 'winner')) { const m = L.milestone(S, 'pc_final'); if (m) add(`Milestone: ${m}`, 'good'); }
  const champ = E.winnerOf(S, ko);
  if (champ && reached !== 'winner') { L.feed(S, `${champ} won ${e.name}.`); if (!ko.sides) L.chat(S, 'wonPC', { who: Object.entries(ko.out).find(([, r]) => r === 'winner')[0] }); }
  if (reached === 'final') L.highlight(S, `Runner-up in ${e.name}`, kind === 'pc' ? 5 : 7);
  else if (reached === 'semi') L.highlight(S, `Semi-final in ${e.name}`, kind === 'pc' ? 3 : 5);
  if (reached === 'winner') {
    S.wonThis = true;
    if (kind === 'pc') { L.chat(S, 'youWonPC'); L.track(S, 'pcWin').forEach(t => add(t, 'good')); }
    L.feed(S, `${S.name} won ${e.name}!`, 'win');
    L.highlight(S, `${S.name} wins ${e.name}!`, kind === 'pc' ? 8 : 10);
    if (kind === 'pc') { S.pcWins = (S.pcWins || 0) + 1; for (const [id, n] of [['pc_win', 1], ['pc_win10', 10]]) { if (S.pcWins >= n) { const m = L.milestone(S, id); if (m) add(`Milestone: ${m}`, 'good'); } } }
    else { const m = L.milestone(S, 'major'); if (m) add(`Milestone: ${m}`, 'good'); }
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
    const c = await choose(now, { head: `${d.day} · ${esc(e.name)} · ${round} · first to ${legs}`, kind: 'major', opp, have: S.nightBeers || 0 });
    S.nightBeers = c.beers;
    const res = await match(now, { opp, legs, mode: c.mode, beers: S.nightBeers, title: `${e.name} · ${round}`, big: true });
    E.afterMatch(S, res, true);
    sayings(res, add);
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
    const c = await choose(now, { head: `${d.day} · Premier League · Round ${r + 1}`, kind: 'pl', opp });
    const res = await match(now, { opp, total: 8, mode: c.mode, beers: c.beers, title: `Premier League · Round ${r + 1}` });
    E.afterMatch(S, res);
    legs = res.legs;
    add(`Premier League: ${res.legs[0] === res.legs[1] ? 'drew with' : res.won ? 'beat' : 'lost to'} ${opp.name} ${score(res)}${avgText(res)}`, res.won ? 'good' : res.legs[0] < res.legs[1] ? 'bad' : '');
    sayings(res, add);
  }
  E.plPlayRound(S, r, legs);
  if (r === 4) add(E.plQualified(S) ? `You finished ${ordinal(E.plPlace(S))} in your group and you're off to finals night` : `You finished ${ordinal(E.plPlace(S))} in your group. That's your Premier League done.`);
  if (r === 4 && !E.plQualified(S)) S.pl.result = 'group';
}
const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

// A UDUK night: you play the games the captain puts you in (trebles,
// doubles and singles, all first to two), and the rest are played out.
async function teamDay(now, d, e, add) {
  const fr = e.kind === 'franny', cup = e.kind === 'cup', dart = e.kind === 'dartsity', league = e.kind === 'uduk';
  // A UDUK league day is three fixtures back to back, against one uni's C,
  // B and A teams. Pints and energy count it as one.
  const nights = dart ? [L.dartsityNight(S)] : fr ? [E.frannyNightPlan(S)] : league ? E.udukDay(S, S.uduk) : [E.udukNight(S, S.uduk, true)];
  if (dart && !nights[0].selected) { const t = E.udukResult(S, nights[0], {}); L.chat(S, t.result === 'won' ? 'dartsityWon' : 'dartsityLost'); add(`Sheffield ${t.result} ${t.won}–${t.lost} at ${e.name}. You weren't picked for the team this time.`, t.result === 'won' ? 'good' : 'bad'); L.feed(S, `Sheffield ${t.result} ${e.name} ${t.won}–${t.lost}.`); return; }
  const after = [], team = [...new Set(nights.flatMap(n => n.mates.map(p => p.slug)).filter(Boolean))];
  const us = dart ? 'Sheffield' : fr ? S.franny : `Sheffield ${S.uduk}'s`;
  let beers = null, played = 0, wins = 0, dayWins = 0;
  for (const [n, night] of nights.entries()) {
    const mine = {}, lines = [];
    let simRest = false;
    for (const [i, g] of night.games.entries()) {
      if (!g.ours.includes('you')) continue;
      if (simRest) {
        const partners = g.ours.filter(x => x !== 'you').map(x => E.person(S, x)), opps = g.theirs;
        const kind = g.type === 'single' ? 'singles' : g.type === 'double' ? 'doubles' : 'trebles';
        const res = await match(now, { partners, opps, legs: g.legs || 2, start: g.start, mode: 'sim', beers: beers || 0, title: `${e.name} · ${kind}`, team, big: cup || dart });
        E.afterMatch(S, res, cup || dart);
        mine[i] = res.won; played++; if (res.won) wins++;
        lines.push(`${kind} ${res.won ? 'won' : 'lost'} ${score(res)}${avgText(res)}`);
        const sc = S.season;
        if (fr) { sc.franG = (sc.franG || 0) + 1; if (res.won) { sc.franW = (sc.franW || 0) + 1; L.track(S, 'frannyWin').forEach(t => after.push(t)); } }
        else if (!dart) { sc.udukG = (sc.udukG || 0) + 1; if (res.won) { sc.udukW = (sc.udukW || 0) + 1; L.track(S, 'udukWin').forEach(t => after.push(t)); } }
        after.push(...(res.says || []), ...(res.miles || []).map(m => `Milestone: ${m}`), ...(res.targets || []));
        continue;
      }
      const partners = g.ours.filter(x => x !== 'you').map(x => E.person(S, x)), opps = g.theirs;
      const kind = g.type === 'single' ? 'singles' : g.type === 'double' ? 'doubles' : 'trebles';
      const c = await choose(now, { head: `${d.day} · ${esc(e.name)}${fr ? '' : ` v ${esc(night.theirs)}`} · ${kind}${g.start === 701 ? ' (701)' : ''}${g.legs === 3 ? ' · best of 5' : ''}`, kind: fr ? 'franny' : cup ? 'cup' : 'uduk', opp: { name: opps.map(p => p.name).join(' & '), avg: opps.reduce((t, p) => t + p.avg, 0) / opps.length }, partner: partners.length ? { name: partners.map(p => p.name).join(' & ') } : null, have: beers || 0, fixture: fr || dart ? null : `the ${night.theirs} fixture` });
      beers = c.beers;
      if (c.all) simRest = true;
      const res = await match(now, { partners, opps, legs: g.legs || 2, start: g.start, mode: c.mode, beers, title: `${e.name} · ${kind}`, team, big: cup || dart });
      E.afterMatch(S, res, cup || dart);
      mine[i] = res.won;
      played++; if (res.won) wins++;
      lines.push(`${kind} ${res.won ? 'won' : 'lost'} ${score(res)}${avgText(res)}`);
      const sc = S.season;
      if (fr) { sc.franG = (sc.franG || 0) + 1; if (res.won) { sc.franW = (sc.franW || 0) + 1; L.track(S, 'frannyWin').forEach(t => after.push(t)); } }
      else if (!dart) { sc.udukG = (sc.udukG || 0) + 1; if (res.won) { sc.udukW = (sc.udukW || 0) + 1; L.track(S, 'udukWin').forEach(t => after.push(t)); } }
      after.push(...(res.says || []), ...(res.miles || []).map(m => `Milestone: ${m}`), ...(res.targets || []));
    }
    const t = fr ? E.frannyResult(S, night, mine) : E.udukResult(S, night, mine);
    if (t.result === 'won') dayWins++;
    if (dart) { t.result = t.won >= DARTSITY.winBy ? 'won' : 'lost'; L.chat(S, t.result === 'won' ? 'dartsityWon' : 'dartsityLost'); if (t.result === 'won') { S.trophies.push({ year: S.year, name: 'Dartsity' }); S.wonThis = true; const m = L.milestone(S, 'dartsity'); if (m) add(`Milestone: ${m}`, 'good'); } L.feed(S, `Sheffield ${t.result} ${e.name} ${t.won}–${t.lost}.`); L.highlight(S, `Sheffield ${t.result} ${e.name} ${t.won}–${t.lost}`, t.result === 'won' ? 9 : 4); }
    if (cup) {
      const last = S.week === 23;
      S.cup[S.uduk] = t.result === 'won' ? (last ? 'won' : 'in') : 'out';
      if (t.result === 'won' && last) S.trophies.push({ year: S.year, name: `UDUK Cup with Sheffield ${S.uduk}'s` });
    }
    add(`${us} ${t.result} ${t.won}–${t.lost}${t.decider ? ` (${t.decider} the nonuples leg)` : ''} v ${t.theirs}. ${lines.length ? `You: ${lines.join(', ')}` : nights.length > 1 ? 'You sat this one out' : 'You weren\'t picked for any games this week'}`, t.result === 'won' ? 'good' : 'bad');
    if (!dart && !cup) L.highlight(S, `${us} ${t.result} ${t.won}–${t.lost} v ${t.theirs}`, t.result === 'won' ? 2 : 1);
  }
  if (!dart && !fr) L.chat(S, dayWins * 2 >= nights.length ? 'udukWon' : 'udukLost', { team: S.uduk });
  const caps = dart ? [] : fr ? S.caps.franny[S.franny] : S.caps.uduk[S.uduk];
  if (played) {
    caps.filter(c => c !== 'you').forEach(cp => E.nudge(S, cp, wins * 2 >= played ? 2 : -1, wins * 2 >= played ? 'you played well for their team' : 'a poor night for their team'));
  }
  // Playing together brings a squad closer.
  team.forEach(x => E.nudge(S, x, 0.5));
  after.forEach(x => add(x, x.startsWith('Milestone') || x.startsWith('Target') ? 'good' : ''));
  if (dayWins * 2 > nights.length) S.stats.mood = Math.min(100, S.stats.mood + (cup ? 4 : 2));
  if (cup && S.cup[S.uduk] === 'won') { const m = L.milestone(S, 'cup'); if (m) add(`Milestone: ${m}`, 'good'); add(`Sheffield ${S.uduk}'s won the UDUK Cup!`, 'good'); L.feed(S, `Sheffield ${S.uduk}'s won the UDUK Cup!`, 'win'); L.highlight(S, `Sheffield ${S.uduk}'s win the UDUK Cup!`, 9); S.wonThis = true; }
  else if (cup) L.highlight(S, `${us} ${S.cup[S.uduk] === 'out' ? 'out of' : 'through in'} the UDUK Cup`, 3);
}

// As a captain, you pick the team. UDUK: the squad for the week, from anyone
// the teams above don't need. Franny: who sits out, and your own game.
function captainPicks() {
  const out = [];
  const t = S.capt?.uduk;
  if (t && E.isStudent(S) && E.weekPlan(S).some(d => d.on.some(e => e.kind === 'uduk' || e.kind === 'cup'))) {
    const need = E.UDUK_SIZE[t] - 1, pool = E.udukPool(S, t).slice(0, 24);
    if (!S.udukPick?.length) S.udukPick = pool.slice(0, need).map(p => p.slug);
    out.push(`<div class="cr-picks" data-upick><h3 class="cn-sub">Pick Sheffield ${t}'s</h3><p class="muted small">You and ${need} more. <b data-ucount>${S.udukPick.length}</b> picked.</p>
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
    if (on.length > need) { c.checked = false; toast(`Sheffield ${S.capt.uduk}'s is you and ${need} more`); return; }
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
  if (next.uduk) rows.push(`<p>You'll captain <b>Sheffield ${next.uduk}'s</b> next season.</p>`);
  else if (student && !asked.uduk) rows.push(...E.UDUK_TEAMS.map(t => line('uduk', t, `Sheffield ${t}'s`)));
  else if (asked.uduk) rows.push(`<p class="muted small">You applied for Sheffield ${asked.uduk}'s. It's decided at the AGM.</p>`);
  if (next.franny) rows.push(`<p>You'll captain <b>${esc(next.franny)}</b> next season.</p>`);
  else if (S.franny && !asked.franny) rows.push(line('franny', S.franny, S.franny));
  else if (asked.franny) rows.push(`<p class="muted small">You applied for ${esc(asked.franny)}. It's decided at the AGM.</p>`);
  if (!rows.length) return '';
  return `<div class="cr-offer"><h3 class="cn-sub">Captains for next season</h3><p class="muted small">Open for two weeks, then the AGM decides. One application each for UDUK and Franny. A captain stays with their team all season and picks the squad.${dbg ? ' Chance = 15% + half of (social − 50)% + half of (their captain\'s bond − 50)% + 4% a point of average against the team + 15% if you play for it.' : ''}</p><div class="cr-jobs">${rows.join('')}</div></div>`;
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
    ${E.UDUK_TEAMS.map(t => relRow(S.caps.uduk[t][0], `Sheffield ${t}'s`)).join('')}
    ${E.FRANNY_TEAMS.flatMap(t => S.caps.franny[t].map(c => relRow(c, t))).join('')}
    ${dbg ? '<p class="cr-dbgline">Captains start at 40. A social is +1 each (+4 more for the one you spend it with), skipping one −0.5, a win for their team +2, a defeat −1. They drift 3% back towards 40 each week. Each point over 50 adds 0.18 to how they rate you.</p>' : ''}
    <h3 class="cn-sub">Closest to you</h3>
    ${E.byBond(S).slice(0, 8).map(p => relRow(p.slug, `${p.avg.toFixed(1)} avg`)).join('')}
    <p class="cr-tip">Partners and teammates you get on with play better alongside you.${dbg ? ' Each partner adds (bond − 50) × 0.03 average; a team night adds (the squad\'s average bond − 50) × 0.02.' : ''}</p>
    <h3 class="cn-sub">UDUK ${helpBtn('uduk')}</h3>
    <p>${E.isStudent(S) ? (S.uduk ? `You play for <b>Sheffield ${S.uduk}'s</b>.` : 'You\'re not in a team yet.') : 'Alumni can\'t play UDUK.'} UDUK Cup: Sheffield A's ${cupWord('A')}, Sheffield B's ${cupWord('B')}.</p>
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

// The society's news: results, winners, targets done and gossip.
function society(body) {
  const f = S.feed || [], c = S.chat || [], com = S.committee || {};
  const who = x => (x === 'you' ? S.name : E.nameOf(S, x));
  body.innerHTML = `<h3 class="cn-sub">Committee</h3>
    <dl class="cr-profile">${Object.entries(ROLES).filter(([k]) => com[k]).map(([k, r]) => `<dt>${esc(r.name)}</dt><dd>${esc(who(com[k]))}</dd>`).join('')}</dl>
    <h3 class="cn-sub">Group chat</h3>
    ${c.length ? `<ul class="cr-chat">${c.slice(0, 25).map(m => `<li><b>${esc(m.from)}</b> ${esc(m.text)}<span class="muted small">W${m.w}</span></li>`).join('')}</ul>` : '<p class="muted">Quiet so far.</p>'}
    <h3 class="cn-sub">Society news</h3>
    ${f.length ? `<ul class="cr-feed">${f.map(n => `<li class="${esc(n.kind || '')}"><span class="muted small">${esc(`Y${n.y} W${n.w}`)}</span> ${esc(n.text)}</li>`).join('')}</ul>` : '<p class="muted">Nothing yet. Play a week and the society will get talking.</p>'}`;
}

// Who you are, what you've done and what you're after.
function profileHTML() {
  const me = S.me || {}, t = TRAITS[me.trait], c = COURSES[me.course];
  const miles = MILESTONES.filter(m => S.miles?.[m.id]);
  const h2h = slug => { const r = S.h2h?.[slug]; return r ? `${r.w}–${r.l}` : '0–0'; };
  return `<h3 class="cn-sub">Player</h3>
    <dl class="cr-profile">
      ${me.nick ? `<dt>Nickname</dt><dd>"${esc(me.nick)}"</dd>` : ''}
      ${me.home ? `<dt>From</dt><dd>${esc(me.home)}</dd>` : ''}
      ${c ? `<dt>Course</dt><dd>${esc(c.name)}</dd>` : ''}
      ${me.weight ? `<dt>Darts</dt><dd>${esc([me.brand, `${me.weight}g`].filter(Boolean).join(' '))}</dd>` : ''}
      ${me.walkon ? `<dt>Walk-on</dt><dd>${esc(me.walkon)}</dd>` : ''}
      ${t ? `<dt>Personality</dt><dd><b>${esc(t.name)}</b> <span class="muted small">${esc(t.text)}</span></dd>` : ''}
      ${S.rival ? `<dt>Rival</dt><dd>${esc(E.nameOf(S, S.rival))} <span class="muted small">(${h2h(S.rival)})</span></dd>` : ''}
      ${S.bestie ? `<dt>Best mate</dt><dd>${esc(E.nameOf(S, S.bestie))}</dd>` : ''}
      ${S.role ? `<dt>Committee</dt><dd><b>${esc(ROLES[S.role].name)}</b> <span class="muted small">${esc(ROLES[S.role].text)}</span></dd>` : ''}
      ${S.stand ? `<dt>Standing for</dt><dd>${esc(ROLES[S.stand].name)} <span class="muted small">(${Math.round(L.agmChance(S, S.stand) * 100)}% chance)</span></dd>` : ''}
      ${S.house?.length ? `<dt>Housemates</dt><dd>${esc(S.house.map(x => E.nameOf(S, x)).join(', '))} <span class="muted small">(board in the house: practice costs ${HOUSE.practiceEnergy} less energy)</span></dd>` : ''}
      ${S.houseNext?.length ? `<dt>Next year</dt><dd>Living with ${esc(S.houseNext.map(x => E.nameOf(S, x)).join(', '))}</dd>` : ''}
    </dl>
    ${S.me ? '<p><button class="tc-linkbtn" data-edit>Edit nickname, home town or walk-on</button></p><div data-editbox></div>' : ''}
    ${S.me ? dartsHTML() : ''}
    <h3 class="cn-sub">Milestones <span class="muted small">${miles.length} of ${MILESTONES.length}</span></h3>
    <ul class="cr-miles">${MILESTONES.map(m => `<li class="${S.miles?.[m.id] ? 'got' : ''}">${esc(m.text)}${S.miles?.[m.id] ? ` <span class="muted small">Y${S.miles[m.id].y} W${S.miles[m.id].w}</span>` : ''}</li>`).join('')}</ul>`;
}

// How your darts look. Only how they're drawn; none of it changes how you play.
const LOOK_NAMES = {
  barrel: ['Barrel', { silver: 'Silver tungsten', black: 'Black', gold: 'Gold', blue: 'Blue titanium', rose: 'Rose gold', copper: 'Copper', green: 'Green', purple: 'Purple' }],
  grip: ['Grip', { rings: 'Ring grip', smooth: 'Smooth', shark: 'Shark fin' }],
  point: ['Point', { silver: 'Silver', black: 'Black', gold: 'Gold' }],
  stem: ['Stems', { black: 'Black', white: 'White', gold: 'Gold', blue: 'Blue', green: 'Green', purple: 'Purple', clear: 'Clear' }],
  flight: ['Flights', { black: 'Black and gold', white: 'White', blue: 'Blue', green: 'Green', yellow: 'Yellow', purple: 'Purple', pink: 'Pink', orange: 'Orange', teal: 'Teal', lime: 'Lime', navy: 'Navy and gold' }],
  shape: ['Flight shape', { standard: 'Standard', slim: 'Slim', pear: 'Pear', kite: 'Kite', vortex: 'Vortex', fantail: 'Fantail' }],
  pattern: ['Flight print', { stripes: 'Stripes', plain: 'Plain', dots: 'Dots', chevron: 'Chevrons', half: 'Two-tone' }],
};
function dartsHTML() {
  const look = S.me.look || {};
  return `<h3 class="cn-sub">Your darts</h3><p class="muted small">How they look on the board. It doesn't change how you play.</p>
    <canvas class="cr-dartpreview" data-preview aria-label="Your darts" role="img"></canvas>
    <label class="cr-field">Favourite double <select data-fav><option value="">None</option>${[...Array.from({ length: 20 }, (_, i) => `D${20 - i}`), 'Bull'].map(x => `<option${look && S.me.fav === x ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
    <p class="muted small">You're ${Math.round((1 - E.FAV) * 100)}% tighter throwing at it, in your matches and when your games are simmed.</p>
    <div class="cr-profile-form cr-look">${Object.entries(LOOK_NAMES).map(([k, [label, opts]]) => `<label class="cr-field">${label} <select data-look="${k}">${Object.keys(LOOKS[k]).map(v => `<option value="${v}"${(look[k] || Object.keys(LOOKS[k])[0]) === v ? ' selected' : ''}>${esc(opts[v] || v)}</option>`).join('')}</select></label>`).join('')}</div>`;
}

function career(body) {
  body.innerHTML = `${profileHTML()}<h3 class="cn-sub">Trophies</h3>
    ${S.trophies.length ? `<ul class="cr-trophies">${S.trophies.map(t => `<li><b>${esc(t.name)}</b><span class="muted">Year ${t.year}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
    <h3 class="cn-sub">Past seasons</h3>
    ${S.years.length ? `<table class="cr-table"><thead><tr><th>Year</th><th class="n">OOM</th><th class="n">OVR</th><th class="n">Avg</th><th>Teams</th></tr></thead><tbody>${S.years.map(y => `<tr><td>${esc(y.name)}</td><td class="n">${y.place || '–'}</td><td class="n">${y.overall ?? '–'}</td><td class="n">${y.season.darts ? (y.season.points / y.season.darts * 3).toFixed(1) : '–'}</td><td>${[y.uduk && `Sheffield ${y.uduk}'s`, y.franny].filter(Boolean).map(esc).join(', ') || '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Your first season is under way.</p>'}
    <p class="cr-restart"><button class="tc-linkbtn" data-restart>Start a new career</button></p>`;
  body.querySelector('[data-restart]').addEventListener('click', restart);
  body.querySelector('[data-fav]')?.addEventListener('change', async e => { S.me.fav = e.target.value || null; await save(); toast(S.me.fav ? `Favourite double: ${S.me.fav}` : 'No favourite double', false); });
  const preview = body.querySelector('[data-preview]');
  if (preview) drawDartPreview(preview, S.me.look || {});
  body.querySelectorAll('[data-look]').forEach(x => x.addEventListener('change', async () => {
    S.me.look = { ...(S.me.look || {}), [x.dataset.look]: x.value };
    if (preview) drawDartPreview(preview, S.me.look);
    await save();
    toast('Darts updated', false);
  }));
  body.querySelector('[data-edit]')?.addEventListener('click', () => {
    const box = body.querySelector('[data-editbox]'), me = S.me;
    box.innerHTML = `<div class="cr-profile-form">
      <label class="cr-field">Nickname <input data-p="nick" maxlength="24" value="${esc(me.nick || '')}"></label>
      <label class="cr-field">Home town <input data-p="home" maxlength="30" value="${esc(me.home || '')}"></label>
      <label class="cr-field">Walk-on song <input data-p="walkon" maxlength="50" value="${esc(me.walkon || '')}"></label>
      <button class="tc-btn gold small" data-savep>Save</button></div>`;
    box.querySelector('[data-savep]').addEventListener('click', async () => {
      for (const k of ['nick', 'home', 'walkon']) me[k] = box.querySelector(`[data-p="${k}"]`).value.trim();
      await save();
      draw();
    });
  });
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
    <h3 class="cn-sub">Energy ${S.stats.energy != null ? `<span class="muted small">${Math.round(S.stats.energy)} of 100</span>` : ''}</h3>
    <div class="cr-shop">${E.SHOP.energy.map((x, i) => `<div><b>${esc(x.name)}</b><p class="muted small">${esc(x.text)}</p><button class="tc-btn small" data-energy="${i}"${S.stats.money < x.cost || (S.stats.energy ?? 80) >= 100 ? ' disabled' : ''}>Buy for ${money(x.cost)}</button></div>`).join('')}</div>
    <h3 class="cn-sub">Your board</h3>
    <div class="cr-shop">${E.SHOP.boards.map((b, i) => { const have = E.SHOP.boards.findIndex(x => x.key === (S.kit.board || 'old')); return `<div><b>${esc(b.name)}</b><p class="muted small">${esc(b.text)}</p>${i === have ? '<p class="small good">Yours</p>' : i > have ? `<button class="tc-btn small" data-board="${b.key}"${S.stats.money < b.cost ? ' disabled' : ''}>Buy for ${money(b.cost)}</button>` : ''}</div>`; }).join('')}</div>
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
  body.querySelectorAll('[data-energy]').forEach(b => b.addEventListener('click', async () => {
    const x = E.SHOP.energy[b.dataset.energy];
    if (!x || S.stats.money < x.cost) return;
    S.stats.money -= x.cost;
    S.stats.energy = Math.min(100, (S.stats.energy ?? 80) + x.energy);
    if (x.mood) S.stats.mood = Math.max(0, Math.min(100, S.stats.mood + x.mood));
    await save();
    toast(`${x.name}: energy +${x.energy}`, false);
    draw();
  }));
  body.querySelectorAll('[data-board]').forEach(b => b.addEventListener('click', async () => {
    const x = E.SHOP.boards.find(y => y.key === b.dataset.board);
    if (!x || S.stats.money < x.cost) return;
    S.stats.money -= x.cost;
    S.kit.board = x.key;
    await save();
    toast(`${x.name} up on the wall`, false);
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
