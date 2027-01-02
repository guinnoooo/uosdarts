// Career mode's rules: the calendar, the stats, what each day does, and
// playing out the matches that aren't thrown by hand. Nothing here draws
// anything; the page (pages/cards-career.js) shows it, the match screen
// (career/match.js) throws the darts and the practice drills are in
// career/drills.js.
//
// A career is one save: a plain object kept in career_saves. It starts with
// the real players to play against, each at their own average and checkout
// rate, as DartBot plays them. Each summer some of them graduate and new
// freshers, made up here, take their place.

import { aimPoint, scoreAt, normal, target, makeBot, botLevel } from '../dartbot.js';
import { checkout } from '../darts.js';

const gauss = () => normal(Math.random);
export const VERSION = 2;

// -------------------------------------------------------------- the calendar

// A uni year is 30 weeks, from freshers' week in late September to the
// summer. Weeks 12 to 14 are the Christmas break and 26 to 27 Easter.
export const WEEKS = 30;
const within = (w, [a, b]) => w >= a && w <= b;
export const onBreak = w => within(w, [12, 14]) || within(w, [26, 27]);
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
export const monthOf = w => MONTHS[Math.min(9, Math.floor((w + 2) / 4.1))];

// Players Championships on Monday nights in term, the Premier League on
// Tuesdays early in the second semester, UDUK and the social on Wednesdays,
// Franny on Thursdays and the majors on Saturdays, with a social after each.
const PC_WEEKS = w => within(w, [2, 11]) || within(w, [16, 25]);
const UDUK_WEEKS = w => within(w, [3, 11]) || within(w, [16, 24]);
const FRANNY_WEEKS = w => within(w, [5, 11]) || within(w, [17, 24]);
export const PL_WEEKS = [16, 20];
export const CUP = { 7: 'Round 1', 10: 'Quarter-final', 19: 'Semi-final', 23: 'Final' };
export const MAJORS = {
  10: { key: 'ham', name: 'Ham Cup', legs: 3, size: 128, points: { last_32: 2000, last_16: 3000, quarter: 5000, semi: 10000, final: 20000, winner: 30000 } },
  18: { key: 'pairs', name: 'Pears Pairs', legs: 3, size: 64, pairs: true, points: {} },
  24: { key: 'easter', name: 'Easter Egg Cup', legs: 3, size: 64, points: { last_16: 2000, quarter: 4000, semi: 8000, final: 14000, winner: 20000 } },
  25: { key: 'plf', name: 'Premier League Finals Night', legs: 4, pl: true, points: {} },
  28: { key: 'pcf', name: 'Players Championship Finals', legs: 4, size: 16, finals: true, points: { quarter: 3000, semi: 6000, final: 10000, winner: 15000 } },
};
export const PC_POINTS = { last_16: 200, quarter: 300, semi: 400, final: 700, winner: 1000 };
export const EXAM_WEEK = 29;
const UNIS = ['Leeds', 'Durham', 'Newcastle', 'Manchester', 'Nottingham', 'Leicester', 'Lancaster', 'York', 'Liverpool', 'Birmingham', 'Hallam', 'Bradford'];

// The teams and who runs them at the start of a career. Whoever takes over
// when a captain graduates is worked out at the end of each year.
export const UDUK_TEAMS = ['A', 'B', 'C'];
export const FRANNY_TEAMS = ["Accy D's", 'Understudies', 'Slingers'];
const CAPTAINS = {
  uduk: { A: ['ben-ocallaghan'], B: ['danny-hartland'], C: ['sam-oddy'] },
  franny: { "Accy D's": ['joe-hopkins'], Understudies: ['mikey-guinness', 'danny-hartland'], Slingers: ['barney-chaudhry'] },
};
const KNOWN = { 'joe-hopkins': 'Joe Hopkins', 'ben-ocallaghan': "Ben O'Callaghan", 'danny-hartland': 'Danny Hartland', 'sam-oddy': 'Sam Oddy', 'mikey-guinness': 'Mikey Guinness', 'barney-chaudhry': 'Barney Chaudhry' };
// Franny fixtures go round the three pairings; the third team has a bye.
const FRANNY_ROUND = [[0, 1], [0, 2], [1, 2]];
export const frannyFixture = w => FRANNY_ROUND[w % 3].map(i => FRANNY_TEAMS[i]);

// Venues in Sheffield that take on bar staff.
export const JOBS = {
  beehive: { name: 'The Beehive', pay: 32 },
  crookes: { name: 'Crookes Social Club', pay: 30 },
  cube: { name: 'Cube and Triangle', pay: 30 },
  springvale: { name: 'Springvale Tavern', pay: 31 },
  uniarms: { name: 'University Arms', pay: 34 },
};

// What's on each day of a week: [{ day, i, on: [{ kind, name }], free }].
// Kinds: pc, pl, uduk, cup, social, franny, major, exam.
export function weekPlan(s) {
  const w = s.week, student = isStudent(s), out = [];
  DAYS.forEach((day, i) => {
    const on = [];
    if (i === 0 && PC_WEEKS(w)) on.push({ kind: 'pc', name: `PC ${pcNumber(w)}` });
    if (i === 1 && s.pl?.you && plRound(w) != null) on.push({ kind: 'pl', name: `Premier League, round ${plRound(w) + 1}` });
    if (i === 2 && student && s.uduk && UDUK_WEEKS(w)) {
      const cup = CUP[w] && s.uduk !== 'C';
      if (!cup) on.push({ kind: 'uduk', name: `UDUK: Sheffield ${s.uduk}` });
      else if (s.cup[s.uduk] === 'in') on.push({ kind: 'cup', name: `UDUK Cup ${CUP[w]}: Sheffield ${s.uduk}` });
    }
    if (i === 2 && w === EXAM_WEEK && student) on.push({ kind: 'exam', name: 'Exams' });
    if (i === 2 && !onBreak(w) && w < EXAM_WEEK) on.push({ kind: 'social', name: 'Wednesday social' });
    if (i === 3 && s.franny && FRANNY_WEEKS(w) && frannyFixture(w).includes(s.franny)) on.push({ kind: 'franny', name: `Franny: ${s.franny}` });
    if (i === 5 && MAJORS[w]) {
      const m = MAJORS[w];
      if (!(m.finals && finalsPlace(s) == null) && !(m.pl && !plQualified(s))) on.push({ kind: 'major', name: m.name });
      on.push({ kind: 'social', name: `${m.name} social`, sat: true });
    }
    out.push({ day, i, on, free: !on.some(e => e.kind !== 'social') });
  });
  return out;
}
const pcNumber = w => (w <= 11 ? w - 1 : w - 5);
export const plRound = w => (w >= PL_WEEKS[0] && w <= PL_WEEKS[1] ? w - PL_WEEKS[0] : null);

// ----------------------------------------------------------------- the stats

// Scoring and finishing are 0 to 100: scoring sets the average, finishing the
// checkout rate. A new fresher averages about 38; the best ever would be near
// 80. Social standing, academics and mood are 0 to 100, and money is pounds.
export const avgOf = scoring => 30 + scoring * 0.5;
export const dblOf = finishing => 0.06 + finishing * 0.0032;
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));

export const inRut = s => s.stats.mood < 25;
function moodForm(s) {
  const m = s.stats.mood;
  return (m - 50) / 14 + (inRut(s) ? -4 : 0) + (m >= 75 ? 1 : 0);
}
// What the pints do for one game. Up to five steady the nerves. Past that
// each one is a gamble, game by game: a bit more help, or a shakier hand.
const PINTS = [0, 1, 2, 2.8, 3.4, 3.8];
export function pintsFor(beers) {
  let avg = PINTS[Math.min(5, beers)], sway = 1;
  for (let i = 5; i < beers; i++) {
    if (Math.random() < 0.5) avg += 0.6;
    else { avg -= 2.2; sway += 0.3; }
  }
  return { avg, sway };
}
export const MAX_PINTS = 10;

// Kit on top of practice: darts for good, flights for a few weeks.
const DARTS_BONUS = [0, 2, 5];
// What you play at: an average and a checkout rate. `extra` is a night's
// pints (in average points).
export function yourLevel(s, extra = 0) {
  const f = moodForm(s) + extra, fl = s.kit.flights > 0;
  return {
    avg: avgOf(s.stats.scoring + DARTS_BONUS[s.kit.darts] + (fl ? 1 : 0)) + f,
    dbl: Math.max(0.04, dblOf(s.stats.finishing + (fl ? 3 : 0)) + f / 250),
  };
}
// How often a dart bounces out. Rare, and rarer with decent points.
export const bounceOf = s => (s.kit.points ? 1 / 900 : 1 / 250);
export const THEIR_BOUNCE = 1 / 500;

// The card rating that makes the throwing game feel like a level: the
// average for scoring darts, the checkout rate at a double (`odds` is
// oddsOf(feel)).
export const ovrFromAvg = a => 50 + ((a * 1.1 - 70) / 0.6 + 37) * 50 / 59;
export function ovrFromDbl(d, odds) {
  const i = odds.d.findIndex(p => p >= d);
  return i < 0 ? 100 : 50 + i;
}

// What a free day can be spent on, and the kinds of practice.
export const FOCUS = { practise: 'Practise', work: 'Work a shift', study: 'Study', rest: 'Rest' };
export const DRILLS = {
  scoring: { name: 'Scoring', text: 'Nine darts at the treble 20s.' },
  doubles: { name: 'Doubles', text: 'Twelve darts, each at a double picked for you.' },
  checkouts: { name: 'Checkouts', text: 'Three finishes, six darts at each.' },
};
export const PINT = 4;
export const SHOP = {
  darts: [
    { name: 'Club darts', cost: 30, text: 'A proper set of your own. A little better for good.' },
    { name: 'Pro darts', cost: 120, text: 'Tungsten, weighted how you like. Better again, for good.' },
  ],
  flights: { name: 'Fresh flights', cost: 8, weeks: 4, text: 'Steadier, mostly on the doubles. Last four weeks.' },
  points: { name: 'New points', cost: 15, text: 'Grippier points. Far fewer bounce-outs, for good.' },
};

// ----------------------------------------------------------- a new career

const FIRST = ['Alfie', 'Archie', 'Ben', 'Callum', 'Charlie', 'Dan', 'Ed', 'Ellis', 'Finn', 'George', 'Harry', 'Isaac', 'Jack', 'Jake', 'James', 'Joe', 'Josh', 'Kieran', 'Leo', 'Liam', 'Louis', 'Matt', 'Max', 'Nathan', 'Noah', 'Ollie', 'Owen', 'Reece', 'Rory', 'Ryan', 'Sam', 'Seb', 'Theo', 'Tom', 'Will', 'Zach', 'Amy', 'Ella', 'Grace', 'Hannah', 'Holly', 'Lucy', 'Megan', 'Sophie'];
const LAST = ['Ashworth', 'Bell', 'Booth', 'Bradley', 'Briggs', 'Carter', 'Cooper', 'Dawson', 'Dixon', 'Fletcher', 'Gibson', 'Hall', 'Hargreaves', 'Holmes', 'Hughes', 'Kay', 'Lister', 'Marsh', 'Mellor', 'Moss', 'Naylor', 'Parkin', 'Priestley', 'Rhodes', 'Shaw', 'Stones', 'Sykes', 'Thorpe', 'Turner', 'Walsh', 'Wood', 'Wright'];
const pick = a => a[Math.floor(Math.random() * a.length)];
function fresher(s) {
  let name;
  for (let i = 0; i < 20 && (!name || s.people.some(p => p.name === name)); i++) name = `${pick(FIRST)} ${pick(LAST)}`;
  s.made = (s.made || 0) + 1;
  const avg = round1(clamp(38 + gauss() * 7, 25, 62));
  return { slug: `new-${s.made}`, name, avg, dbl: round3(Math.max(0.06, (0.54 * avg - 10.7) / 100)), years: Math.random() < 0.25 ? 4 : 3, grow: 2 + Math.random() * 3, made: true };
}
// How many more years a real player has at uni, from the start.
const yearsLeft = () => { const r = Math.random(); return r < 0.3 ? 1 : r < 0.6 ? 2 : r < 0.85 ? 3 : 4; };

// pool: career_load's players.
export function newCareer(name, pool) {
  const people = pool.map(p => {
    const lvl = botLevel(p.career, p.prov, p.dd);
    return { slug: p.slug, name: p.name, avg: round1(lvl.avg), dbl: round3(lvl.dbl), years: yearsLeft(), grow: 0.3 };
  }).filter(p => p.avg >= 25);
  const s = {
    v: VERSION, name: String(name || 'You').slice(0, 24), started: new Date().toISOString(),
    year: 1, week: 1, course: 3, alumni: false, over: false,
    stats: { scoring: 16, finishing: 20, social: 40, academics: 55, mood: 60, money: 60 },
    kit: { darts: 0, flights: 0, points: false }, job: null, asked: null,
    rel: {}, caps: JSON.parse(JSON.stringify(CAPTAINS)),
    uduk: null, franny: null, frannyOffer: null, fran: {},
    plan: {}, drill: {}, how: {}, practised: {}, social: true, satSocial: true, mate: '',
    modes: {}, oom: {}, franTable: {}, cup: { A: 'in', B: 'in' }, pl: null,
    season: fresh(), trophies: [], years: [], news: [],
    people,
  };
  // Captains who aren't on record with enough darts still need to be there.
  for (const slug of allCaptains(s)) {
    const p = people.find(x => x.slug === slug);
    if (!p) people.push({ slug, name: KNOWN[slug] || slug, avg: 46, dbl: 0.14, years: 2, grow: 0.3 });
    else p.years = Math.max(2, p.years);
  }
  franSquads(s);
  pickUduk(s);
  return s;
}
const fresh = () => ({ played: 0, won: 0, legsFor: 0, legsAgainst: 0, points: 0, darts: 0, oneEighties: 0, best: 0, bounces: 0 });
const round1 = n => Math.round(n * 10) / 10;
const round3 = n => Math.round(n * 1000) / 1000;
export const isStudent = s => !s.alumni && s.year <= s.course;
export const yearName = s => (s.alumni ? 'Alumni year' : s.year === 4 ? 'Masters year' : ['First year', 'Second year', 'Third year'][s.year - 1]);
export const person = (s, slug) => (slug === 'you' ? { slug: 'you', name: s.name, ...yourLevel(s) } : s.people.find(p => p.slug === slug) || { slug, name: slug, avg: 40, dbl: 0.12 });
export const nameOf = (s, slug) => (slug === 'you' ? s.name : person(s, slug).name);

// ------------------------------------------------------------- captains

export const relOf = (s, slug) => s.rel[slug] ?? 40;
export function nudge(s, slug, by) { s.rel[slug] = clamp(relOf(s, slug) + by); }
export function allCaptains(s) {
  return [...new Set([...Object.values(s.caps.uduk), ...Object.values(s.caps.franny)].flat())];
}
const capRel = (s, slugs) => slugs.reduce((t, c) => t + relOf(s, c), 0) / slugs.length;

// The UDUK teams are picked each week: six to a team, best first, but each
// captain rates you partly on how well you get on with them.
const alive = s => s.people;
export function pickUduk(s) {
  if (!isStudent(s)) { s.uduk = null; return null; }
  const before = s.uduk, avg = yourLevel(s).avg, rivals = alive(s).map(p => p.avg);
  s.uduk = null;
  for (const [i, t] of UDUK_TEAMS.entries()) {
    const you = avg + (capRel(s, s.caps.uduk[t]) - 50) * 0.18;
    if (rivals.filter(a => a > you).length < 6 * (i + 1)) { s.uduk = t; break; }
  }
  return s.uduk !== before ? s.uduk : undefined;
}
// Who plays for each UDUK team, you aside: the best six, then the next six.
function udukSquad(s, team) {
  const i = UDUK_TEAMS.indexOf(team);
  return [...alive(s)].sort((a, b) => b.avg - a.avg).slice(i * 6, i * 6 + 6);
}

// Franny squads: nine to a team from the best players, captains with their
// own team. Kept from year to year, with gaps filled.
function franSquads(s) {
  const taken = new Set(), squads = {};
  for (const t of FRANNY_TEAMS) {
    squads[t] = (s.fran[t] || []).filter(slug => s.people.some(p => p.slug === slug));
    for (const c of s.caps.franny[t]) if (!squads[t].includes(c)) squads[t].push(c);
    squads[t].forEach(x => taken.add(x));
  }
  const free = alive(s).filter(p => !taken.has(p.slug)).sort((a, b) => b.avg - a.avg);
  for (let round = 0; round < 9; round++) {
    for (const t of shuffle(FRANNY_TEAMS)) if (squads[t].length < 9 && free.length) squads[t].push(free.shift().slug);
  }
  s.fran = squads;
}

// A Franny team asks you once you'd get in their side, or their captain
// likes you enough.
export function frannyOffer(s) {
  const avg = yourLevel(s).avg;
  const keen = FRANNY_TEAMS.map(t => ({ t, rel: capRel(s, s.caps.franny[t]), worst: Math.min(...s.fran[t].map(x => person(s, x).avg)) }))
    .filter(o => avg + (o.rel - 50) * 0.18 > o.worst || o.rel >= 65)
    .sort((a, b) => b.rel - a.rel);
  return keen[0]?.t || null;
}
// Whether the captain gives you a singles game this week, rather than a doubles.
function frannySingles(s) {
  const you = yourLevel(s).avg + (capRel(s, s.caps.franny[s.franny]) - 50) * 0.18;
  return s.fran[s.franny].map(x => person(s, x).avg).filter(a => a > you).length < 5;
}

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
// label, dbl, bounce}], scored, bust, out }. `bounce` is the chance a dart
// bounces out and scores nothing.
export function visit(bot, rem, bounce = 0) {
  const darts = [];
  let left = rem;
  for (let i = 0; i < 3; i++) {
    const t = target(left, 3 - i);
    const onDouble = (t[0] === 'D' || t === 'Bull') && checkout(left, 1)?.[0] === t;
    const sd = onDouble ? bot.sdDouble : bot.sdScore;
    const [ax, ay] = aimPoint(t);
    const x = ax + gauss() * sd, y = ay + gauss() * sd;
    if (Math.random() < bounce) { darts.push({ x, y, v: 0, label: 'Bounce out', dbl: false, bounce: true }); continue; }
    const hit = { ...scoreAt(x, y), x, y };
    darts.push(hit);
    const after = left - hit.v;
    if (after === 0 && hit.dbl) return { darts, scored: rem, bust: false, out: true };
    if (after < 2) return { darts, scored: 0, bust: true, out: false };
    left = after;
  }
  return { darts, scored: rem - left, bust: false, out: false };
}

// A whole match thrown dart by dart. a and b are each one bot, or two for
// pairs (who take turns on their side). First to `legs`, or exactly `total`
// legs when set (so it can be drawn). a[0] is you: your darts and points are
// counted, for averages.
export function playOut(a, b, { legs = 3, total = 0, start = 501, bounce = [0, THEIR_BOUNCE] } = {}) {
  const sides = [[a].flat(), [b].flat()];
  const L = [0, 0], me = { points: 0, darts: 0, tons: 0, best: 0, bounces: 0 };
  let first = 0;
  const done = () => (total ? L[0] + L[1] >= total : L[0] >= legs || L[1] >= legs);
  while (!done()) {
    const rem = [start, start], next = [0, 0];
    let who = first;
    for (let n = 0; n < 300; n++) {
      const k = next[who], bot = sides[who][k % sides[who].length], mine = who === 0 && k % sides[0].length === 0;
      next[who]++;
      const v = visit(bot, rem[who], mine ? bounce[0] : bounce[1]);
      if (mine) {
        me.darts += v.darts.length;
        me.bounces += v.darts.filter(d => d.bounce).length;
        if (!v.bust) me.points += v.scored;
        if (v.scored === 180) me.tons++;
        if (v.out) me.best = Math.max(me.best, v.scored);
      }
      if (!v.bust) rem[who] -= v.scored;
      if (rem[who] === 0) break;
      who = 1 - who;
    }
    L[rem[0] === 0 ? 0 : 1]++;
    first = 1 - first;
  }
  return { legs: L, darts: [me.darts, 0], points: [me.points, 0], oneEighties: me.tons, best: me.best, bounces: me.bounces };
}

// Matches you're not in, quickly: each leg from the gap in the averages.
const legChance = (a, b) => 1 / (1 + Math.exp(-(a - b) / 6.5));
function quickMatch(a, b, legs, total = 0) {
  const p = legChance(a.avg, b.avg), L = [0, 0];
  while (total ? L[0] + L[1] < total : L[0] < legs && L[1] < legs) L[Math.random() < p ? 0 : 1]++;
  return L;
}
// A player's level on the night: everyone has good and bad days.
const onTheNight = p => ({ ...p, avg: p.avg + gauss() * 3 });

// ------------------------------------------------------------ knockouts

const ROUND = { 2: 'final', 4: 'semi', 8: 'quarter', 16: 'last_16', 32: 'last_32', 64: 'last_64', 128: 'last_128' };
export const roundOf = ko => ROUND[ko.round];
export const ROUND_NAME = { final: 'Final', semi: 'Semi-final', quarter: 'Quarter-final', last_16: 'Last 16', last_32: 'Last 32', last_64: 'Last 64', last_128: 'Last 128', winner: 'Winner' };

// Sets up a knockout. `field` is who's in, or it's whoever turns up that
// night. For pairs, everyone's put in twos and `sides` says who each pair
// is. Byes fill the draw up to a power of two.
export function knockout(s, spec, field = null) {
  const ko = { kind: spec.kind, key: spec.key, name: spec.name, legs: spec.legs, points: spec.points || {}, out: {}, sides: null };
  if (!field) {
    // Not everyone comes every week; the better players come more often.
    const come = alive(s).filter(p => Math.random() < clamp(0.35 + (p.avg - 35) / 60, 0.25, 0.9)).map(p => p.slug);
    field = ['you', ...shuffle(come).slice(0, (spec.pairs ? 2 : 1) * (spec.size || 64) - 1)];
  }
  if (spec.pairs) {
    const rest = shuffle(field.filter(x => x !== 'you'));
    ko.partner = rest.shift();
    ko.sides = { you: { name: `${s.name} & ${nameOf(s, ko.partner)}`, members: ['you', ko.partner] } };
    const ids = ['you'];
    for (let i = 0; i + 1 < rest.length; i += 2) {
      const id = `pair-${i / 2}`;
      ko.sides[id] = { name: `${nameOf(s, rest[i])} & ${nameOf(s, rest[i + 1])}`, members: [rest[i], rest[i + 1]] };
      ids.push(id);
    }
    field = ids;
  }
  let n = 2;
  while (n < field.length) n *= 2;
  const players = shuffle(field), byes = n - players.length, pairs = [];
  for (let i = 0; i < byes; i++) pairs.push([players[i], null]);
  for (let j = byes; j < players.length; j += 2) pairs.push([players[j], players[j + 1]]);
  ko.pairs = shuffle(pairs);
  ko.round = n;
  return ko;
}
// How good a side in a knockout is: a player, or a pair's average.
export function sideOf(s, ko, id) {
  const side = ko.sides?.[id];
  if (!side) return person(s, id);
  const m = side.members.map(x => person(s, x));
  return { name: side.name, avg: (m[0].avg + m[1].avg) / 2, dbl: (m[0].dbl + m[1].dbl) / 2, members: side.members };
}
export const yourMatch = ko => ko.pairs.find(p => p.includes('you')) || null;

// Plays every match in the round but yours (`mine.won`) and moves the draw
// on. Each side's furthest round is kept in ko.out.
export function playRound(s, ko, mine) {
  const next = [];
  for (const [a, b] of ko.pairs) {
    let w;
    if (b == null) w = a;
    else if (a === 'you' || b === 'you') w = mine.won ? 'you' : (a === 'you' ? b : a);
    else {
      const L = quickMatch(onTheNight(sideOf(s, ko, a)), onTheNight(sideOf(s, ko, b)), ko.legs);
      w = L[0] > L[1] ? a : b;
    }
    const l = w === a ? b : a;
    if (l != null) ko.out[l] = ROUND[ko.round];
    next.push(w);
  }
  if (next.length === 1) { ko.out[next[0]] = 'winner'; ko.pairs = []; ko.round = 1; return ko; }
  ko.pairs = [];
  for (let i = 0; i < next.length; i += 2) ko.pairs.push([next[i], next[i + 1]]);
  ko.round /= 2;
  return ko;
}
// When the knockout's over: Order of Merit points (PCs and the singles
// majors), and how far you got.
export function finishKnockout(s, ko) {
  for (const [slug, reached] of Object.entries(ko.out)) {
    const pts = ko.points[reached] || 0;
    if (!pts || ko.sides) continue;
    s.oom[slug] = s.oom[slug] || { pc: 0, all: 0 };
    s.oom[slug].all += pts;
    if (ko.kind === 'pc') s.oom[slug].pc += pts;
  }
  return ko.out.you || null;
}
// Who won it, by name.
export function winnerOf(s, ko) {
  const w = Object.entries(ko.out).find(([, r]) => r === 'winner')?.[0];
  return w ? sideOf(s, ko, w).name : null;
}

export function oomTable(s, pcOnly = false) {
  const rows = Object.entries(s.oom).map(([slug, o]) => ({ slug, name: nameOf(s, slug), points: pcOnly ? o.pc : o.all }));
  if (!s.oom.you) rows.push({ slug: 'you', name: s.name, points: 0 });
  return rows.filter(r => r.points > 0 || r.slug === 'you').sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}
export function finalsPlace(s) {
  const i = oomTable(s, true).findIndex(r => r.slug === 'you');
  return i >= 0 && i < 16 && (s.oom.you?.pc || 0) > 0 ? i + 1 : null;
}

// --------------------------------------------------------- premier league

// After Christmas the top 24 on the Order of Merit (topped up by average if
// there aren't 24 with points) go in four groups of six. Everyone plays the
// rest of their group once over eight legs, so games can be drawn: two
// points a win, one a draw. The top three in each group go to finals night,
// with the fourth and fifth placed playing off for the last places.
export function setupPL(s) {
  const seeds = oomTable(s).filter(r => r.points > 0).map(r => r.slug).slice(0, 24);
  for (const p of [...alive(s)].sort((a, b) => b.avg - a.avg)) { if (seeds.length >= 24) break; if (!seeds.includes(p.slug)) seeds.push(p.slug); }
  const groups = { A: [], B: [], C: [], D: [] }, keys = Object.keys(groups);
  seeds.forEach((slug, i) => { const r = Math.floor(i / 4); groups[keys[r % 2 ? 3 - (i % 4) : i % 4]].push(slug); });
  const table = {};
  seeds.forEach(slug => { table[slug] = { P: 0, W: 0, D: 0, L: 0, LF: 0, LA: 0, Pts: 0 }; });
  s.pl = { groups, table, you: seeds.includes('you'), played: 0, result: null };
  return s.pl.you;
}
// Round r's games in a group of six (the circle method).
export function plGames(group, r) {
  const rot = [group[0], ...group.slice(1).map((_, i) => group[1 + ((i + r) % 5)])];
  return [0, 1, 2].map(i => [rot[i], rot[5 - i]]);
}
export function plSorted(s, g) {
  const t = s.pl.table;
  return [...s.pl.groups[g]].sort((x, y) => t[y].Pts - t[x].Pts || (t[y].LF - t[y].LA) - (t[x].LF - t[x].LA) || t[y].LF - t[x].LF);
}
function plRecord(s, a, b, L) {
  const t = s.pl.table, ta = t[a], tb = t[b];
  ta.P++; tb.P++; ta.LF += L[0]; ta.LA += L[1]; tb.LF += L[1]; tb.LA += L[0];
  if (L[0] > L[1]) { ta.W++; tb.L++; ta.Pts += 2; } else if (L[1] > L[0]) { tb.W++; ta.L++; tb.Pts += 2; } else { ta.D++; tb.D++; ta.Pts++; tb.Pts++; }
}
// Plays a round of the league, with your game's legs given if you had one.
export function plPlayRound(s, r, mine) {
  for (const g of Object.keys(s.pl.groups)) {
    for (const [a, b] of plGames(s.pl.groups[g], r)) {
      if (a === 'you') plRecord(s, a, b, mine);
      else if (b === 'you') plRecord(s, a, b, [mine[1], mine[0]]);
      else plRecord(s, a, b, quickMatch(onTheNight(person(s, a)), onTheNight(person(s, b)), 0, 8));
    }
  }
  s.pl.played = r + 1;
}
export const plPlace = s => { for (const g of Object.keys(s.pl?.groups || {})) { const i = plSorted(s, g).indexOf('you'); if (i >= 0) return i + 1; } return null; };
export const plQualified = s => !!s.pl?.you && s.pl.played >= 5 && plPlace(s) <= 5;
export function plOpponent(s, r) {
  for (const g of Object.keys(s.pl.groups)) for (const [a, b] of plGames(s.pl.groups[g], r)) { if (a === 'you') return b; if (b === 'you') return a; }
  return null;
}
// Finals night's play-offs: each group's fourth against its fifth.
export const plPlayoffs = s => Object.keys(s.pl.groups).map(g => { const o = plSorted(s, g); return [o[3], o[4]]; });
export const plTopThree = s => Object.keys(s.pl.groups).flatMap(g => plSorted(s, g).slice(0, 3));
export function plPlayoffWinners(s, mine) {
  return plPlayoffs(s).map(([a, b]) => {
    if (a === 'you' || b === 'you') return mine.won ? 'you' : (a === 'you' ? b : a);
    const L = quickMatch(onTheNight(person(s, a)), onTheNight(person(s, b)), 3);
    return L[0] > L[1] ? a : b;
  });
}
// Finals night when you're not there.
export function plFinalsWithoutYou(s) {
  if (!s.pl) return null;
  const ko = knockout(s, { kind: 'major', key: 'plf', name: 'Premier League Finals Night', legs: 4 }, [...plTopThree(s), ...plPlayoffWinners(s, { won: false })]);
  while (ko.round > 1) playRound(s, ko, { won: false });
  return winnerOf(s, ko);
}

// ----------------------------------------------------------- team matches

// A UDUK night: six singles, best of three legs, against a side about as
// good as the team. You play one; the rest are played out here. Cup ties are
// against better sides the further they go.
export function udukOpponent(s, team, cup = false) {
  const level = { A: 56, B: 49, C: 43 }[team] + (cup ? Object.keys(CUP).indexOf(String(s.week)) * 1.5 : 0) + (Math.random() - 0.5) * 8;
  return { kind: cup ? 'cup' : 'uduk', ours: `Sheffield ${team}`, theirs: `${UNIS[(s.week * 7 + s.year * 3) % UNIS.length]} ${team}`, level, oppAvg: level + gauss() * 4, games: 6, mates: udukSquad(s, team) };
}
export function frannyOpponent(s) {
  const them = frannyFixture(s.week).find(t => t !== s.franny);
  const squad = s.fran[them].map(x => person(s, x)).sort((a, b) => b.avg - a.avg);
  const top = squad.slice(0, 7), level = top.reduce((t, p) => t + p.avg, 0) / Math.max(1, top.length);
  const singles = frannySingles(s);
  const mates = s.fran[s.franny].map(x => person(s, x)).sort((a, b) => b.avg - a.avg);
  const opp = top[Math.floor(Math.random() * top.length)] || { name: them, avg: level, dbl: 0.15 };
  const opp2 = singles ? null : top.filter(p => p !== opp)[Math.floor(Math.random() * Math.max(1, top.length - 1))] || opp;
  return { kind: 'franny', ours: s.franny, theirs: them, level, opp, opp2, games: 7, singles, mates, partner: singles ? null : mates[Math.min(mates.length - 1, 5 + Math.floor(Math.random() * 3))] };
}
// The rest of the night, with your game's result: { won, lost, result }.
export function teamMatch(s, side, mineWon) {
  const games = [mineWon];
  for (let i = 0; i < side.games - 1; i++) {
    const us = side.mates[i % Math.max(1, side.mates.length)] || { avg: side.level };
    const L = quickMatch(onTheNight(us), onTheNight({ avg: side.level }), 2);
    games.push(L[0] > L[1]);
  }
  const won = games.filter(Boolean).length, lost = side.games - won;
  // A drawn cup tie goes to a sudden-death leg between the captains.
  let result = won > lost ? 'won' : won === lost ? 'drew' : 'lost';
  if (result === 'drew' && side.kind === 'cup') result = Math.random() < 0.5 ? 'won' : 'lost';
  return { won, lost, result, theirs: side.theirs };
}
// A team's cup tie when you're not playing in it.
export function simCup(s, team) {
  const side = udukOpponent(s, team, true);
  return teamMatch(s, side, Math.random() < legChance(side.mates[0]?.avg ?? side.level, side.level)).result;
}
export function frannyTable(s, a, b, r) {
  for (const t of [a, b]) s.franTable[t] = s.franTable[t] || { P: 0, W: 0, D: 0, L: 0, Pts: 0 };
  const ta = s.franTable[a], tb = s.franTable[b];
  ta.P++; tb.P++;
  if (r === 'won') { ta.W++; tb.L++; ta.Pts += 2; } else if (r === 'lost') { tb.W++; ta.L++; tb.Pts += 2; } else { ta.D++; tb.D++; ta.Pts++; tb.Pts++; }
}
// A Franny night you're not in: the two teams playing are played out.
export function frannyElsewhere(s) {
  const [a, b] = frannyFixture(s.week);
  const lvl = t => { const l = s.fran[t].map(x => person(s, x).avg).sort((x, y) => y - x).slice(0, 7); return l.reduce((n, v) => n + v, 0) / Math.max(1, l.length); };
  const side = { kind: 'franny', games: 7, level: lvl(b), mates: s.fran[a].map(x => person(s, x)).sort((x, y) => y.avg - x.avg) };
  frannyTable(s, a, b, teamMatch(s, side, Math.random() < legChance(lvl(a), lvl(b))).result);
}
export const frannyWeek = w => FRANNY_WEEKS(w);
export const frannyStandings = s => FRANNY_TEAMS.map(t => ({ t, ...(s.franTable[t] || { P: 0, W: 0, D: 0, L: 0, Pts: 0 }) })).sort((a, b) => b.Pts - a.Pts || b.W - a.W);

// -------------------------------------------------------- the week itself

// How much one day's practice adds, before it gets harder the better you are.
const PRACTICE = 0.6;
function gain(s, k, n) {
  const st = s.stats, g = n * (1 - st[k] / 100) ** 1.6 * (inRut(s) ? 0.5 : 1);
  st[k] = clamp(st[k] + g);
  s.practised[k] = true;
  return g;
}
// A day's practice. `how` is how well it went: about 1 for an ordinary
// session, from the drill's score when you did it yourself.
export function doPractice(s, kind, how = 0.8 + Math.random() * 0.4) {
  const n = PRACTICE * how;
  if (kind === 'doubles') return `finishing +${gain(s, 'finishing', n).toFixed(1)}`;
  if (kind === 'checkouts') return `scoring +${gain(s, 'scoring', n * 0.5).toFixed(1)}, finishing +${gain(s, 'finishing', n * 0.6).toFixed(1)}`;
  return `scoring +${gain(s, 'scoring', n).toFixed(1)}`;
}
// What you'd expect to score in a drill at your level, and what a score is
// worth as a multiple of an ordinary session (0.4 to 1.8).
export function drillExpect(s, kind) {
  const { avg, dbl } = yourLevel(s);
  if (kind === 'doubles') return 12 * dbl;
  if (kind === 'checkouts') return Math.max(0.4, 3 * (1 - (1 - dbl) ** 3.5));
  return 3 * avg;
}
export const drillWorth = (s, kind, score) => clamp(0.4 + 0.8 * score / drillExpect(s, kind), 0.4, 1.8);

// Any other free day.
export function doFree(s, focus) {
  const st = s.stats;
  if (focus === 'work' && s.job) { const pay = JOBS[s.job].pay; st.money += pay; st.mood = clamp(st.mood - 2); return `Worked a shift at ${JOBS[s.job].name} (+£${pay})`; }
  if (focus === 'study' && isStudent(s)) { const g = 7 * (1 - st.academics / 120); st.academics = clamp(st.academics + g); st.mood = clamp(st.mood - 1); return `Studied (+${g.toFixed(0)} academics)`; }
  const g = 6 * (1 - st.mood / 110);
  st.mood = clamp(st.mood + g);
  return `Rested (+${Math.round(g)} mood)`;
}

// Asking one of the venues for bar work: once a week, and they might say no.
export function askForJob(s, key) {
  const stamp = `${s.year}-${s.week}`;
  if (s.asked === stamp) return { ok: false, text: 'You\'ve already asked round this week. Try again next week.' };
  s.asked = stamp;
  if (Math.random() < 0.35 + s.stats.social / 250) { s.job = key; return { ok: true, text: `${JOBS[key].name} have taken you on. You can work shifts on free days.` }; }
  return { ok: false, text: `${JOBS[key].name} don't need anyone right now. Try again next week.` };
}

// A social, or not. `mate` is a captain you spend the night with.
export function doSocial(s, going, mate, played) {
  const st = s.stats, caps = allCaptains(s);
  if (going) {
    st.social = clamp(st.social + (3 + (played ? 1.5 : 0)) * (1 - st.social / 115));
    st.mood = clamp(st.mood + 4 * (1 - st.mood / 110));
    if (isStudent(s)) st.academics = clamp(st.academics - 0.5);
    caps.forEach(c => nudge(s, c, 1));
    if (mate && caps.includes(mate)) { nudge(s, mate, 4); return `Went to the social and spent most of it with ${nameOf(s, mate)}`; }
    return 'Went to the social';
  }
  st.social = clamp(st.social - 2);
  caps.forEach(c => nudge(s, c, -0.5));
  return 'Skipped the social';
}

// After each match: how it went moves your mood and the season's numbers.
export function afterMatch(s, r, big = false) {
  const st = s.stats, se = s.season;
  se.played++; if (r.won) se.won++;
  se.legsFor += r.legs[0]; se.legsAgainst += r.legs[1];
  se.points += r.points?.[0] || 0; se.darts += r.darts?.[0] || 0;
  se.oneEighties += r.oneEighties || 0; se.best = Math.max(se.best, r.best || 0);
  se.bounces += r.bounces || 0;
  st.mood = clamp(st.mood + (r.won ? 1.5 : r.legs[0] === r.legs[1] ? 0 : -2) * (big ? 1.5 : 1));
}

// The end of the week: things drift back if left alone.
export function endWeek(s) {
  const st = s.stats;
  if (!s.practised.scoring && st.scoring > 15) st.scoring -= 0.15;
  if (!s.practised.finishing && st.finishing > 15) st.finishing -= 0.15;
  if (isStudent(s)) st.academics = clamp(st.academics - (onBreak(s.week) ? 1 : 2.2));
  st.social = clamp(st.social - 1);
  // How well you get on with the captains fades a little without effort.
  for (const c of allCaptains(s)) s.rel[c] = relOf(s, c) + (40 - relOf(s, c)) * 0.03;
  const aim = 50 + (st.social - 50) * 0.25 + (isStudent(s) ? (st.academics - 50) * 0.2 : 5);
  st.mood = clamp(st.mood + (aim - st.mood) * 0.25);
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
  else if (!pass) text = `Scraped through your final year (${Math.round(a)}).`;
  else if (s.year === 3 && a >= 70) { s.course = 4; text = `Passed with ${Math.round(a)}. You've been offered a masters, so there's a fourth year at uni.`; s.stats.mood = clamp(s.stats.mood + 10); }
  else { text = `Passed your exams (${Math.round(a)}).`; s.stats.mood = clamp(s.stats.mood + 5); }
  return { pass, text };
}

// The end of a year: the season's record is kept, the Order of Merit starts
// again, some players graduate and freshers arrive. After the last year at
// uni comes one alumni year, and then the career's over.
export function endYear(s) {
  const table = oomTable(s), place = table.findIndex(r => r.slug === 'you') + 1;
  const fran = frannyStandings(s);
  if (s.franny && fran[0].t === s.franny && fran[0].P) s.trophies.push({ year: s.year, name: `Franny league with ${s.franny}` });
  if (place === 1 && (s.oom.you?.all || 0) > 0) s.trophies.push({ year: s.year, name: 'Order of Merit' });
  s.years.push({ year: s.year, name: yearName(s), place, oomWinner: table[0]?.name, season: s.season, uduk: s.uduk, franny: s.franny, pl: s.pl?.result || null });
  if (s.alumni) { s.over = true; return; }
  if (s.year >= s.course) s.alumni = true;
  s.year++;
  s.week = 1;
  s.oom = {};
  s.franTable = {};
  s.cup = { A: 'in', B: 'in' };
  s.pl = null;
  s.season = fresh();
  s.frannyOffer = null;
  if (s.alumni) s.uduk = null;
  // Graduations, then everyone moves on a little, freshers most of all.
  const leaving = s.people.filter(p => --p.years <= 0);
  s.people = s.people.filter(p => p.years > 0);
  for (const p of s.people) {
    p.avg = round1(clamp(p.avg + gauss() * 1.5 + (p.grow || 0), 25, 80));
    p.dbl = round3(clamp(p.dbl + gauss() * 0.01 + (p.grow || 0) / 400, 0.05, 0.45));
    if (p.made) p.grow = Math.max(0.3, (p.grow || 0) * 0.6);
  }
  const arrivals = Math.max(4, Math.round(leaving.length * (0.8 + Math.random() * 0.4)));
  for (let i = 0; i < arrivals; i++) s.people.push(fresher(s));
  // New captains for any who've gone: the best of that team takes over.
  const news = [];
  const gone = c => !s.people.some(p => p.slug === c);
  for (const t of UDUK_TEAMS) {
    if (!s.caps.uduk[t].some(gone)) continue;
    const others = new Set(allCaptains(s));
    const next = udukSquad(s, t).find(p => !others.has(p.slug)) || udukSquad(s, t)[0];
    if (next) { s.caps.uduk[t] = [next.slug]; news.push(`${next.name} is the new Sheffield ${t} captain.`); }
  }
  s.fran = Object.fromEntries(Object.entries(s.fran).map(([t, l]) => [t, l.filter(x => !gone(x))]));
  for (const t of FRANNY_TEAMS) {
    const kept = s.caps.franny[t].filter(c => !gone(c));
    if (kept.length === s.caps.franny[t].length) continue;
    const next = s.fran[t].map(x => person(s, x)).filter(p => !kept.includes(p.slug)).sort((a, b) => b.avg - a.avg)[0];
    s.caps.franny[t] = kept.length ? kept : next ? [next.slug] : kept;
    if (!kept.length && next) news.push(`${next.name} now captains ${t}.`);
  }
  franSquads(s);
  s.news = [`${leaving.length} players graduated and ${arrivals} freshers joined the society.`, ...news];
}

// How good a career was, for comparing with others later.
export function legacy(s) {
  const worth = n => (n === 'Order of Merit' ? 40 : /UDUK Cup|Franny/.test(n) ? 15 : /Pairs/.test(n) ? 12 : /Cup|Finals|Premier/.test(n) ? 25 : n.startsWith('PC') ? 6 : 10);
  const t = s.trophies.reduce((n, x) => n + worth(x.name), 0);
  const best = Math.min(...s.years.map(y => y.place || 99), 99);
  return t + (best < 99 ? Math.max(0, 30 - best * 2) : 0) + Math.round(avgOf(s.stats.scoring));
}

export function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
