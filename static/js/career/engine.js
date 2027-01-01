// Career mode's rules: the calendar, the stats, what each day does, and
// playing out the matches that aren't thrown by hand. Nothing here draws
// anything; the page (pages/cards-career.js) shows it and the match screen
// (career/match.js) throws the darts.
//
// A career is one save: a plain object kept in career_saves. It starts with
// the real players to play against, each at their own average and checkout
// rate, as DartBot plays them.

import { aimPoint, scoreAt, normal, target, makeBot, botLevel } from '../dartbot.js';
import { checkout } from '../darts.js';

const gauss = () => normal(Math.random);

export const VERSION = 1;

// -------------------------------------------------------------- the calendar

// A uni year is 30 weeks, from freshers' week in late September to the
// summer. Weeks 12 to 14 are the Christmas break and 26 to 27 Easter.
export const WEEKS = 30;
const AUTUMN = [1, 11], WINTER = [12, 14], SPRING = [15, 25], EASTER = [26, 27], SUMMER = [28, 30];
const within = (w, [a, b]) => w >= a && w <= b;
export const onBreak = w => within(w, WINTER) || within(w, EASTER);
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
// Roughly which month a week falls in.
export const monthOf = w => MONTHS[Math.min(9, Math.floor((w + 2) / 4.1))];

// Players Championships are on Monday nights, in term. UDUK and the Wednesday
// social are on Wednesdays, Franny on Thursdays, and the majors on Saturdays.
const PC_WEEKS = w => (w >= 2 && w <= 11) || (w >= 16 && w <= 25);
const UDUK_WEEKS = w => (w >= 3 && w <= 11) || (w >= 16 && w <= 24);
const FRANNY_WEEKS = w => (w >= 5 && w <= 11) || (w >= 17 && w <= 24);
const SOCIAL_WEEKS = w => !onBreak(w);
export const MAJORS = {
  10: { key: 'ham', name: 'Ham Cup', legs: 3, size: 128, points: { last_32: 2000, last_16: 3000, quarter: 5000, semi: 10000, final: 20000, winner: 30000 } },
  24: { key: 'easter', name: 'Easter Egg Cup', legs: 3, size: 64, points: { last_16: 2000, quarter: 4000, semi: 8000, final: 14000, winner: 20000 } },
  28: { key: 'pcf', name: 'Players Championship Finals', legs: 4, size: 16, finals: true, points: { quarter: 3000, semi: 6000, final: 10000, winner: 15000 } },
};
const PC_POINTS = { last_16: 200, quarter: 300, semi: 400, final: 700, winner: 1000 };
export const EXAM_WEEK = 29;
export const FRANNY_TEAMS = ["Accy D's", 'Boobs', 'Slingers'];
const UNIS = ['Leeds', 'Durham', 'Newcastle', 'Manchester', 'Nottingham', 'Leicester', 'Lancaster', 'York', 'Liverpool', 'Birmingham'];

// What's on each day of a week: [{ day, kind, ... }]. Kinds: pc, uduk,
// social, franny, major, exam, free.
export function weekPlan(s) {
  const w = s.week, out = [];
  const student = isStudent(s);
  DAYS.forEach((day, i) => {
    const on = [];
    if (i === 0 && PC_WEEKS(w)) on.push({ kind: 'pc', name: `PC ${pcNumber(w)}` });
    if (i === 2 && UDUK_WEEKS(w) && student && s.uduk) on.push({ kind: 'uduk', name: `UDUK: Sheffield ${s.uduk}` });
    if (i === 2 && SOCIAL_WEEKS(w)) on.push({ kind: 'social', name: 'Wednesday social' });
    if (i === 3 && FRANNY_WEEKS(w) && s.franny) on.push({ kind: 'franny', name: `Franny: ${s.franny}` });
    if (i === 5 && MAJORS[w] && (!MAJORS[w].finals || finalsPlace(s) != null)) on.push({ kind: 'major', name: MAJORS[w].name });
    if (i === 2 && w === EXAM_WEEK && student) on.push({ kind: 'exam', name: 'Exams' });
    // A day with nothing on it, or only the social in the evening, is free.
    const busy = on.some(e => e.kind !== 'social');
    out.push({ day, i, on, free: !busy });
  });
  return out;
}
const pcNumber = w => (w <= 11 ? w - 1 : w - 5);

// ----------------------------------------------------------------- the stats

// Scoring and finishing are 0 to 100: scoring sets the average, finishing the
// checkout rate. A new fresher averages about 38; the best ever would be near
// 80. Social standing, academics and mood are 0 to 100, and money is pounds.
export const avgOf = scoring => 30 + scoring * 0.5;
export const dblOf = finishing => 0.06 + finishing * 0.0032;

// Mood and a few pints change how well you throw on the day, in average
// points. Below 25 you're in a rut.
export const inRut = s => s.stats.mood < 25;
function dayForm(s, beers = 0) {
  const m = s.stats.mood;
  const mood = (m - 50) / 14 + (inRut(s) ? -4 : 0) + (m >= 75 ? 1 : 0);
  const pints = [0, 1.5, 2.5, 1.5, -1][Math.min(4, beers)];
  return mood + pints;
}
// What you play at today: an average and a checkout rate.
export function yourLevel(s, beers = 0) {
  const f = dayForm(s, beers);
  const flights = s.kit.flights > 0 ? 2 : 0;
  return { avg: avgOf(s.stats.scoring + s.kit.darts * 2) + f, dbl: Math.max(0.04, dblOf(s.stats.finishing + flights) + f / 250) };
}

const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));

// What each free day can be spent on.
export const FOCUS = {
  scoring: { name: 'Practise scoring', short: 'Scoring' },
  finishing: { name: 'Practise finishing', short: 'Finishing' },
  both: { name: 'Practise both', short: 'Both' },
  work: { name: 'Work a shift', short: 'Work' },
  study: { name: 'Study', short: 'Study' },
  rest: { name: 'Rest', short: 'Rest' },
};
export const PAY = 32, SOCIAL_COST = 12, PINT = 4, LIVING = 15;
export const SHOP = {
  darts: { name: 'New darts', cost: [120, 220, 350], text: 'A better set. Adds a little to your scoring for good.' },
  flights: { name: 'Fresh flights', cost: [20], text: 'Help your finishing for the next six weeks.' },
};

// ----------------------------------------------------------- a new career

// pool: career_load's players. Each is kept at their own average and
// checkout rate (botLevel), drifting a little year to year.
export function newCareer(name, pool) {
  const people = pool.map(p => {
    const lvl = botLevel(p.career, p.prov, p.dd);
    return { slug: p.slug, name: p.name, avg: round1(lvl.avg), dbl: Math.round(lvl.dbl * 1000) / 1000 };
  }).filter(p => p.avg >= 25);
  return {
    v: VERSION, name: String(name || 'You').slice(0, 24), started: new Date().toISOString(),
    year: 1, week: 1, course: 3, alumni: false, over: false,
    stats: { scoring: 16, finishing: 20, social: 40, academics: 55, mood: 60, money: 60 },
    kit: { darts: 0, flights: 0 },
    uduk: null, franny: null, frannyOffer: null,
    plan: {}, practised: {}, social: true, modes: { pc: 'sim', uduk: 'fin', franny: 'fin', major: 'fin' },
    oom: {}, franTable: {}, season: fresh(), trophies: [], log: [], years: [],
    people,
  };
}
const fresh = () => ({ played: 0, won: 0, legsFor: 0, legsAgainst: 0, points: 0, darts: 0, oneEighties: 0, best: 0, pcs: 0, pcWins: 0 });
const round1 = n => Math.round(n * 10) / 10;
export const isStudent = s => !s.alumni && s.year <= s.course;
export const yearName = s => (s.alumni ? 'Alumni year' : s.year === 4 ? 'Masters year' : ['First year', 'Second year', 'Third year'][s.year - 1]);

// ------------------------------------------------------- playing out darts

// Bots for the players and for you when a match is played out. Building one
// takes a moment, so they're kept, and levels are rounded so few are needed.
const bots = new Map();
export function botFor({ avg, dbl }) {
  const a = Math.round(clamp(avg, 20, 95)), d = Math.round(clamp(dbl, 0.03, 0.5) * 100) / 100;
  const k = `${a}:${d}`;
  if (!bots.has(k)) bots.set(k, makeBot({ avg: a, dbl: d }));
  return bots.get(k);
}

// One visit from `rem`, with where each dart landed: { darts: [{x, y, v,
// label, dbl}], scored, bust, out }. As DartBot throws, but keeping the spots
// so the match screen can show them.
export function visit(bot, rem) {
  const darts = [];
  let left = rem;
  for (let i = 0; i < 3; i++) {
    const t = target(left, 3 - i);
    const onDouble = (t[0] === 'D' || t === 'Bull') && checkout(left, 1)?.[0] === t;
    const sd = onDouble ? bot.sdDouble : bot.sdScore;
    const [ax, ay] = aimPoint(t);
    const x = ax + gauss() * sd, y = ay + gauss() * sd;
    const hit = { ...scoreAt(x, y), x, y };
    darts.push(hit);
    const after = left - hit.v;
    if (after === 0 && hit.dbl) return { darts, scored: rem, bust: false, out: true };
    if (after < 2) return { darts, scored: 0, bust: true, out: false };
    left = after;
  }
  return { darts, scored: rem - left, bust: false, out: false };
}

// A whole match thrown dart by dart by two bots, first to `legs` legs. a
// throws first in the first leg. Returns legs and each side's darts and
// points, for averages.
export function playOut(a, b, legs, start = 501) {
  const L = [0, 0], pts = [0, 0], darts = [0, 0];
  let first = 0, tons = 0, best = 0;
  while (L[0] < legs && L[1] < legs) {
    const rem = [start, start];
    let who = first;
    for (let n = 0; n < 200; n++) {
      const v = visit(who ? b : a, rem[who]);
      darts[who] += v.darts.length;
      if (!v.bust) { pts[who] += v.scored; rem[who] -= v.scored; }
      if (who === 0 && v.scored === 180) tons++;
      if (who === 0 && v.out) best = Math.max(best, v.scored);
      if (rem[who] === 0) break;
      who = 1 - who;
    }
    L[rem[0] === 0 ? 0 : 1]++;
    first = 1 - first;
  }
  return { legs: L, darts, points: pts, oneEighties: tons, best };
}

// Who wins a match between two players, quickly, for the ones you're not in:
// each leg from the gap in their averages.
function quickMatch(a, b, legs) {
  const p = 1 / (1 + Math.exp(-(a.avg - b.avg) / 6.5));
  const L = [0, 0];
  while (L[0] < legs && L[1] < legs) L[Math.random() < p ? 0 : 1]++;
  return L;
}
// A player's level on the night: everyone has good and bad days.
const onTheNight = p => ({ ...p, avg: p.avg + gauss() * 3 });

// ------------------------------------------------------------ knockouts

const ROUND = { 2: 'final', 4: 'semi', 8: 'quarter', 16: 'last_16', 32: 'last_32', 64: 'last_64', 128: 'last_128' };
export const ROUND_NAME = { final: 'Final', semi: 'Semi-final', quarter: 'Quarter-final', last_16: 'Last 16', last_32: 'Last 32', last_64: 'Last 64', last_128: 'Last 128', winner: 'Winner' };

// Sets up a knockout: who's in and the draw. You're always in it. Byes fill
// the draw up to a power of two.
export function knockout(s, { name, legs, size, points, finals, kind }) {
  let field;
  if (finals) {
    // The top of the Order of Merit on PC points.
    field = oomTable(s, true).slice(0, size).map(r => r.slug);
  } else {
    // Not everyone comes every week; the better players come more often.
    const come = s.people.filter(p => Math.random() < clamp(0.35 + (p.avg - 35) / 60, 0.25, 0.9)).map(p => p.slug);
    field = ['you', ...shuffle(come).slice(0, size - 1)];
  }
  let n = 2;
  while (n < field.length) n *= 2;
  // A bye never meets a bye, so each goes with a player.
  const pairs = [];
  const players = shuffle(field), byes = n - players.length;
  for (let i = 0; i < n / 2; i++) pairs.push(i < byes ? [players[i], null] : []);
  const rest = players.slice(byes);
  for (let i = byes, j = 0; i < n / 2; i++, j += 2) pairs[i] = [rest[j], rest[j + 1]];
  return { kind, name, legs, points, round: n, pairs: shuffle(pairs), out: {}, you: field.includes('you') ? 'in' : 'out' };
}

// The match in this round with you in it, if you're still in.
export function yourMatch(ko) {
  return ko.pairs.find(p => p.includes('you')) || null;
}

// Plays every match in the round but yours (given as `mine`: true if you won,
// with the legs) and moves the draw on. Points go to players as they go out.
export function playRound(s, ko, mine) {
  const next = [];
  for (const [a, b] of ko.pairs) {
    let w;
    if (b == null) w = a;
    else if (a == null) w = b;
    else if (a === 'you' || b === 'you') w = mine.won ? 'you' : (a === 'you' ? b : a);
    else {
      const L = quickMatch(onTheNight(person(s, a)), onTheNight(person(s, b)), ko.legs);
      w = L[0] > L[1] ? a : b;
    }
    const l = w === a ? b : a;
    if (l != null) ko.out[l] = ROUND[ko.round];
    next.push(w);
  }
  if (next.length === 1) { ko.out[next[0]] = 'winner'; ko.pairs = []; ko.round = 1; }
  else {
    ko.pairs = [];
    for (let i = 0; i < next.length; i += 2) ko.pairs.push([next[i], next[i + 1]]);
    ko.round /= 2;
  }
  return ko;
}

// When the knockout's over: Order of Merit points, and what you did.
export function finishKnockout(s, ko) {
  for (const [slug, reached] of Object.entries(ko.out)) {
    const pts = ko.points[reached] || 0;
    if (!pts) continue;
    s.oom[slug] = s.oom[slug] || { pc: 0, all: 0 };
    s.oom[slug].all += pts;
    if (ko.kind === 'pc') s.oom[slug].pc += pts;
  }
  return ko.out.you || null;
}

export const person = (s, slug) => (slug === 'you' ? { slug: 'you', name: s.name, ...yourLevel(s) } : s.people.find(p => p.slug === slug) || { slug, name: slug, avg: 40, dbl: 0.12 });

// The Order of Merit: everyone's points this season, best first.
export function oomTable(s, pcOnly = false) {
  const rows = Object.entries(s.oom).map(([slug, o]) => ({ slug, name: slug === 'you' ? s.name : person(s, slug).name, points: pcOnly ? o.pc : o.all }));
  if (!s.oom.you) rows.push({ slug: 'you', name: s.name, points: 0 });
  return rows.filter(r => r.points > 0 || r.slug === 'you').sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}
export function finalsPlace(s) {
  const i = oomTable(s, true).findIndex(r => r.slug === 'you');
  return i >= 0 && i < 16 && (s.oom.you?.pc || 0) > 0 ? i + 1 : null;
}

// ----------------------------------------------------------- team matches

// The UDUK teams are picked each week from everyone by how well they play,
// with social standing counting for you: captains pick who they like.
export function pickUduk(s) {
  if (!isStudent(s)) { s.uduk = null; return null; }
  const you = yourLevel(s).avg + (s.stats.social - 50) * 0.12;
  const rank = s.people.filter(p => !p.gone).map(p => p.avg).filter(a => a > you).length;
  const before = s.uduk;
  s.uduk = rank < 6 ? 'A' : rank < 12 ? 'B' : rank < 18 ? 'C' : null;
  return s.uduk !== before ? s.uduk : undefined;
}

// A team match: six singles, the best of three legs, against a side about as
// good as yours. You play one of them; the rest are played out here. `mine`
// is your game's result.
export function teamMatch(s, { ours, theirs, level }, mine) {
  const games = [mine.won];
  const mates = s.people.filter(p => !p.gone).sort((a, b) => b.avg - a.avg);
  const from = { A: 0, B: 6, C: 12 }[ours] ?? Math.floor(mates.length / 3);
  for (let i = 0; i < 5; i++) {
    const us = mates[Math.min(mates.length - 1, from + i)] || { avg: level };
    const them = { avg: level + gauss() * 4 };
    const L = quickMatch(onTheNight(us), onTheNight(them), 2);
    games.push(L[0] > L[1]);
  }
  const won = games.filter(Boolean).length;
  return { won, lost: 6 - won, result: won > 3 ? 'won' : won === 3 ? 'drew' : 'lost', theirs };
}
export function udukOpponent(s) {
  const level = { A: 58, B: 50, C: 44 }[s.uduk] + (Math.random() - 0.5) * 8;
  return { ours: s.uduk, theirs: `${UNIS[(s.week * 7 + s.year) % UNIS.length]} ${s.uduk}`, level, oppAvg: level + gauss() * 4 };
}
export function frannyOpponent(s) {
  const others = FRANNY_TEAMS.filter(t => t !== s.franny);
  return { ours: null, theirs: others[s.week % 2], level: 47 + gauss() * 3, oppAvg: 47 + gauss() * 6 };
}

// -------------------------------------------------------- the week itself

// Free days, as planned. Days not picked are rest.
export function freeDays(s) { return weekPlan(s).filter(d => d.free); }

// How much one day's practice adds, before it gets harder the better you are.
const PRACTICE = 0.6;

// What a free day does. Practice gains shrink the better you get, and half in
// a rut. Returns a line for the week's log.
export function doFree(s, focus) {
  const st = s.stats, rut = inRut(s) ? 0.5 : 1;
  const gain = (k, n) => { const g = n * (1 - st[k] / 100) ** 1.6 * rut; st[k] = clamp(st[k] + g); s.practised[k] = true; return g.toFixed(1); };
  if (focus === 'scoring') return `Practised scoring (+${gain('scoring', PRACTICE)})`;
  if (focus === 'finishing') return `Practised finishing (+${gain('finishing', PRACTICE)})`;
  if (focus === 'both') return `Practised scoring (+${gain('scoring', PRACTICE * 0.55)}) and finishing (+${gain('finishing', PRACTICE * 0.55)})`;
  if (focus === 'work') { st.money += PAY; st.mood = clamp(st.mood - 2); return `Worked a shift (+£${PAY})`; }
  if (focus === 'study') { const g = 7 * (1 - st.academics / 120); st.academics = clamp(st.academics + g); st.mood = clamp(st.mood - 1); return `Studied (+${g.toFixed(0)} academics)`; }
  const g = 6 * (1 - st.mood / 110); st.mood = clamp(st.mood + g); return `Rested (+${Math.round(g)} mood)`;
}

// The Wednesday social, or not.
export function doSocial(s, going, played) {
  const st = s.stats;
  if (going && st.money >= SOCIAL_COST) {
    st.money -= SOCIAL_COST;
    st.social = clamp(st.social + (3 + (played ? 1.5 : 0)) * (1 - st.social / 115));
    st.mood = clamp(st.mood + 4);
    st.academics = clamp(st.academics - 1);
    return `Went to the social (-£${SOCIAL_COST})`;
  }
  st.social = clamp(st.social - 2);
  return going ? 'Too skint for the social' : 'Skipped the social';
}

// After each match: how it went moves your mood and the season's numbers.
export function afterMatch(s, r, big = false) {
  const st = s.stats, se = s.season;
  se.played++; if (r.won) se.won++;
  se.legsFor += r.legs[0]; se.legsAgainst += r.legs[1];
  se.points += r.points?.[0] || 0; se.darts += r.darts?.[0] || 0;
  se.oneEighties += r.oneEighties || 0; se.best = Math.max(se.best, r.best || 0);
  st.mood = clamp(st.mood + (r.won ? 1.5 : -2) * (big ? 1.5 : 1));
}

// The end of the week: things drift back if left alone.
export function endWeek(s) {
  const st = s.stats;
  if (!s.practised.scoring && st.scoring > 15) st.scoring -= 0.15;
  if (!s.practised.finishing && st.finishing > 15) st.finishing -= 0.15;
  if (isStudent(s)) st.academics = clamp(st.academics - (onBreak(s.week) ? 1 : 2.2));
  st.social = clamp(st.social - 1);
  // Mood drifts towards how life's going.
  const aim = 50 + (st.social - 50) * 0.25 + (isStudent(s) ? (st.academics - 50) * 0.2 : 5) + (st.money < 10 ? -8 : 0);
  st.mood = clamp(st.mood + (aim - st.mood) * 0.25);
  st.money -= LIVING;
  if (s.kit.flights > 0) s.kit.flights--;
  s.practised = {};
  s.week++;
}

// Exams, in week 29 of each year at uni. Below 40 is a fail: in the first or
// second year that's the end of the course, and you're alumni from then on.
// A good third year can go on to a masters.
export function sitExams(s) {
  const a = s.stats.academics, pass = a >= 40;
  let text;
  if (!pass && s.year < s.course) { s.course = s.year; text = `Failed your exams (${Math.round(a)}). That's the end of your course.`; s.stats.mood = clamp(s.stats.mood - 25); }
  else if (!pass) { text = `Scraped through your final year (${Math.round(a)}).`; }
  else if (s.year === 3 && a >= 70) { s.course = 4; text = `Passed with ${Math.round(a)}. You've been offered a masters, so there's a fourth year at uni.`; s.stats.mood = clamp(s.stats.mood + 10); }
  else { text = `Passed your exams (${Math.round(a)}).`; s.stats.mood = clamp(s.stats.mood + 5); }
  return { pass, text };
}

// The end of a year: the season's record is kept, the Order of Merit starts
// again, and the players move on a little. After the last year at uni comes
// one alumni year, and then the career's over.
export function endYear(s) {
  const top = oomTable(s)[0];
  const place = oomTable(s).findIndex(r => r.slug === 'you') + 1;
  s.years.push({ year: s.year, name: yearName(s), place, oomWinner: top?.name, season: s.season, uduk: s.uduk, franny: s.franny });
  if (place === 1 && (s.oom.you?.all || 0) > 0) s.trophies.push({ year: s.year, name: 'Order of Merit' });
  if (s.alumni) { s.over = true; return; }
  if (s.year >= s.course) s.alumni = true;
  s.year++;
  s.week = 1;
  s.oom = {};
  s.franTable = {};
  s.season = fresh();
  s.frannyOffer = null;
  if (s.alumni) s.uduk = null;
  // The society changes: players get a bit better or worse.
  for (const p of s.people) p.avg = round1(clamp(p.avg + gauss() * 1.5, 25, 80));
}

// How good a career was, for comparing with others later: trophies count
// most, then the best Order of Merit finish and your best average.
export function legacy(s) {
  const t = s.trophies.reduce((n, x) => n + (x.name === 'Order of Merit' ? 40 : /Cup|Finals/.test(x.name) ? 25 : x.name.startsWith('PC') ? 6 : 10), 0);
  const best = Math.min(...s.years.map(y => y.place || 99), 99);
  return t + (best < 99 ? Math.max(0, 30 - best * 2) : 0) + Math.round(avgOf(s.stats.scoring));
}

export function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
