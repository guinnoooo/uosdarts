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
//
// Whatever changes a number writes a note of how (note()), so super admins
// can see the workings while testing. The page collects them with
// takeNotes().

import { aimPoint, scoreAt, normal, target, makeBot, botLevel } from '../dartbot.js';
import { checkout } from '../darts.js';
import { TRAITS, COURSES, WEIGHTS, PEOPLE, PEOPLE_KEYS, NIGHTS, DARTSITY, ROLES, HOUSE } from './story.js?v=14';
import { pintFeel } from '../throwing.js?v=14';
// Your committee role's number for something.
const roleOf = (s, k, d = 1) => ROLES[s.role]?.[k] ?? d;

const gauss = () => normal(Math.random);
export const VERSION = 4;

let notes = [];
export const note = t => { notes.push(t); };
export const takeNotes = () => { const n = notes; notes = []; return n; };
const n1 = v => (Math.round(v * 10) / 10).toFixed(1);
const sign = v => `${v >= 0 ? '+' : '−'}${n1(Math.abs(v))}`;
const pc = v => `${Math.round(v * 100)}%`;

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
// The Franchise League plays everyone home and away: 22 Thursdays.
export const FRANNY_WEEKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 28];
export const frannyRound = w => FRANNY_WEEKS.indexOf(w);
export const PL_WEEKS = [16, 20];
export const CUP = { 7: 'Round 1', 10: 'Quarter-final', 19: 'Semi-final', 23: 'Final' };
// PCs: 32 players; best of 1 in the last 32 and last 16, best of 3 in the
// quarters and semis, best of 5 in the final. Legs are "first to".
export const PC_LEGS = { last_32: 1, last_16: 1, quarter: 2, semi: 2, final: 3 };
export const PC_POINTS = { last_16: 200, quarter: 300, semi: 400, final: 700, winner: 1000 };
export const MAJORS = {
  10: { key: 'ham', name: 'Ham Cup', legs: 3, size: 64, points: { last_32: 2000, last_16: 3000, quarter: 5000, semi: 10000, final: 20000, winner: 30000 } },
  18: { key: 'pairs', name: 'Pears Pairs', legs: 3, size: 64, pairs: true, points: {} },
  24: { key: 'easter', name: 'Easter Egg Cup', legs: 3, size: 64, points: { last_16: 2000, quarter: 4000, semi: 8000, final: 14000, winner: 20000 } },
  25: { key: 'plf', name: 'Premier League Finals Night', legs: 4, pl: true, points: {} },
  28: { key: 'pcf', name: 'Players Championship Finals', legs: 4, size: 16, finals: true, points: { quarter: 3000, semi: 6000, final: 10000, winner: 15000 } },
};
export const EXAM_WEEK = 29;
const UNIS = ['Leeds', 'Durham', 'Newcastle', 'Manchester', 'Nottingham', 'Leicester', 'Lancaster', 'York', 'Liverpool', 'Birmingham', 'Hallam', 'Bradford'];

// The uni teams and who runs them at the start of a career. Whoever takes
// over when a captain graduates is worked out at the end of each year.
export const UDUK_TEAMS = ['A', 'B', 'C'];
export const FRANNY_TEAMS = ["Accy D's", 'Understudies', 'Slingers'];
const CAPTAINS = {
  uduk: { A: ['ben-ocallaghan'], B: ['danny-hartland'], C: ['sam-oddy'] },
  franny: { "Accy D's": ['joe-hopkins'], Understudies: ['mikey-guinness'], Slingers: ['barney-chaudhry'] },
};
// Legends only come out for the Ham Cup (every one of them) and sometimes the
// Easter Egg Cup. Alumni who still come on a Monday: Mikey every week, the
// others now and then (the chance is each one's).
export const LEGENDS = ['conall-doughty', 'nathan-hennessy', 'adam-warner', 'tom-halliday', 'jack-lewis', 'jack-newton', 'liam-gray', 'james-beer', 'tom-graham', 'adam-butcher'];
export const MONDAY = { 'mikey-guinness': 1, 'matt-watts': 0.3, 'lewis-forrest': 0.3, 'luke-davies': 0.3, 'joe-hopkins': 0.3 };
// Ones not on record with enough darts for the pool.
const EXTRA = { 'matt-watts': { name: 'Matt Watts', avg: 58, dbl: 0.2 }, 'adam-warner': { name: 'Adam Warner', avg: 60, dbl: 0.2 } };
function markAlumni(s) {
  for (const [slug, x] of Object.entries(EXTRA)) if (!s.people.some(p => p.slug === slug)) s.people.push({ slug, name: x.name, avg: x.avg, dbl: x.dbl, years: 99, grow: 0 });
  for (const p of s.people) {
    if (LEGENDS.includes(p.slug)) { p.alum = 'legend'; p.years = 99; }
    else if (p.slug in MONDAY) { p.alum = 'mon'; p.years = 99; }
  }
}
// Whether someone comes to a night: students on how good they are, alumni
// and legends by the rules above.
function comes(p, kind, key) {
  if (p.alum === 'legend') return key === 'ham' ? 1 : key === 'easter' ? 0.5 : 0;
  if (p.alum === 'mon') return key === 'ham' ? 1 : MONDAY[p.slug];
  // Last year's best two leavers stay around for a year (and play Dartsity).
  if (p.alum === 'grad') return key === 'ham' ? 1 : 0.3;
  return key === 'ham' ? 0.95 : clamp(0.35 + (p.avg - 35) / 60, 0.25, 0.9);
}
const KNOWN = { 'joe-hopkins': 'Joe Hopkins', 'ben-ocallaghan': "Ben O'Callaghan", 'danny-hartland': 'Danny Hartland', 'sam-oddy': 'Sam Oddy', 'mikey-guinness': 'Mikey Guinness', 'barney-chaudhry': 'Barney Chaudhry' };
// The Sheffield Franchise League as it stands in 2026/27, best first. The
// uni teams are in with everyone else; the rest get made-up players around
// their level.
export const LEAGUE = {
  elite: { name: 'Elite Premier League', teams: ['Incredibles', 'Bulls', 'Lions', 'White Hawks', 'Understudies', 'Maltby Miners', "Accy D's", "26er's", 'Thorns', 'Boom', 'Vintage', 'Crusaders'], top: 57 },
  div2: { name: 'Division 2', teams: ["LN Fanny's", 'Tradesmen', 'The Flight Club', 'Wilton Wallop', 'Reapers', 'Killers', 'Sovereigns', 'Yorkshire Terriers', "C'Siders", 'Allied Arrows', 'Slingers', '19th Hole'], top: 52 },
};

// Venues in Sheffield that take on bar staff: the better the pay, the
// harder it is to get taken on.
export const JOBS = {
  uniarms: { name: 'Uni Arms', pay: 36, chance: 0.15 },
  beehive: { name: 'Beehive', pay: 33, chance: 0.25 },
  cosyjoes: { name: "Cosy Joe's", pay: 31, chance: 0.35 },
  springy: { name: 'Springy', pay: 29, chance: 0.45 },
  crookes: { name: 'Crookes Social Club', pay: 26, chance: 0.6 },
};
export const jobChance = (s, key) => Math.min(0.95, JOBS[key].chance + s.stats.social / 250);

// What you can choose not to play. Missing one costs you in its own way
// (skipFixture); the day is then yours to rest, practise or work.
export const SKIPPABLE = ['pc', 'major', 'uduk', 'cup', 'franny', 'qual'];
export function skipFixture(s, e) {
  const st = s.stats, capsU = s.uduk ? s.caps.uduk[s.uduk].filter(c => c !== 'you') : [], capsF = s.franny ? s.caps.franny[s.franny].filter(c => c !== 'you') : [];
  if (e.kind === 'pc') {
    // Missing a PC barely matters once people know you.
    const k = overall(s) >= 55 ? 0.3 : 1;
    st.social = clamp(st.social - 1 * k);
    note(`Missed the PC: social −${n1(k)}${k < 1 ? ' (you\'re established, so it barely matters)' : ''}`);
    return 'Gave the PC a miss';
  }
  if (e.kind === 'major' || e.kind === 'qual') { st.social = clamp(st.social - 1.5); note('Missed it: social −1.5'); return `Gave ${e.name} a miss`; }
  if (e.kind === 'uduk' || e.kind === 'cup') {
    const by = e.kind === 'cup' ? 8 : 6;
    capsU.forEach(c => nudge(s, c, -by, 'you missed UDUK'));
    addForm(s, -1.5, 'missed UDUK');
    s.missed = (s.missed || 0) + 2;
    note(`Missed UDUK: captain −${by}, form −1.5, and the captains rate you 3 lower (it wears off over a few weeks)`);
    return `Told the captain you can't make ${e.kind === 'cup' ? 'the cup' : 'UDUK'}`;
  }
  if (e.kind === 'franny') {
    capsF.forEach(c => nudge(s, c, -5, 'you missed Franny'));
    addForm(s, -1, 'missed Franny');
    s.missed = (s.missed || 0) + 1;
    note('Missed Franny: captain −5, form −1, and the captains rate you 1.5 lower for a few weeks');
    return `Couldn't make Franny for ${s.franny}`;
  }
  return 'Gave it a miss';
}

// What's on each day of a week: [{ day, i, on: [{ kind, name }], free }].
// Kinds: pc, pl, uduk, cup, social, franny, major, exam.
export function weekPlan(s) {
  const w = s.week, student = isStudent(s), out = [];
  DAYS.forEach((day, i) => {
    const on = [];
    if (i === 0 && PC_WEEKS(w)) on.push({ kind: 'pc', name: `PC ${pcNumber(w)}` });
    if (i === 1 && s.pl?.you && plRound(w) != null) on.push({ kind: 'pl', name: `Premier League, round ${plRound(w) + 1}` });
    if (i === 2 && student && w === DARTSITY.week) on.push({ kind: 'dartsity', name: `${DARTSITY.name}: Sheffield v ${DARTSITY.theirs}` });
    else if (i === 2 && student && s.uduk && UDUK_WEEKS(w)) {
      const cup = CUP[w] && s.uduk !== 'C';
      if (!cup) on.push({ kind: 'uduk', name: `UDUK: Sheffield ${s.uduk}'s ${s.udukAway ? 'away at' : 'v'} ${udukUni(s)}` });
      else if (s.cup[s.uduk] === 'in') on.push({ kind: 'cup', name: `UDUK Cup ${CUP[w]}: Sheffield ${s.uduk}'s` });
    }
    if (i === 2 && w === EXAM_WEEK && student) on.push({ kind: 'exam', name: 'Exams' });
    if (i === 2 && w === AGM_WEEK && student) on.push({ kind: 'agm', name: 'AGM' });
    if (i === 2 && !onBreak(w) && w < EXAM_WEEK) on.push({ kind: 'social', name: NIGHTS[w]?.day === 2 ? NIGHTS[w].name : 'Wednesday social', themed: NIGHTS[w]?.day === 2 });
    if (i === 3 && s.franny && frannyRound(w) >= 0) { const o = frannyOpponentName(s); if (o) on.push({ kind: 'franny', name: `Franny: ${s.franny} v ${o}` }); }
    if ((i === 4 || i === 5) && w === DARTSITY.qualWeek && student) on.push({ kind: 'qual', n: i - 3, name: `Dartsity Qualifier ${i - 3}` });
    if (i === 5 && w === WEEKS) on.push({ kind: 'awards', name: NIGHTS[w].name }, { kind: 'social', name: NIGHTS[w].name, sat: true, themed: true });
    if (i === 5 && MAJORS[w]) {
      const m = MAJORS[w];
      if (!(m.finals && finalsPlace(s) == null) && !(m.pl && !plQualified(s))) on.push({ kind: 'major', name: m.name });
      on.push({ kind: 'social', name: `${m.name} social`, sat: true });
    }
    if (s.skip?.[i]) for (const e of on) if (SKIPPABLE.includes(e.kind)) e.skipped = true;
    out.push({ day, i, on, free: !on.some(e => e.kind !== 'social' && !e.skipped) });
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
// Your personality's number for something (1, or `d`, if it doesn't change it).
export const trait = (s, k, d = 1) => TRAITS[s.me?.trait]?.[k] ?? d;
const course = s => COURSES[s.me?.course] || COURSES.history;
const weight = s => WEIGHTS[s.me?.weight] || WEIGHTS[22];
// Each player's personality: the same for them every career.
export function personalityOf(slug) {
  let h = 0;
  for (const c of String(slug)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PEOPLE_KEYS[h % PEOPLE_KEYS.length];
}

export const inRut = s => s.stats.mood < trait(s, 'rut', 25);
// Mood on the day, in average points: (mood − 50) ÷ 14, minus 4 more in a
// rut (mood under 25), plus 1 when you're flying (75 and up).
export function moodForm(s) {
  const m = s.stats.mood;
  const f = (m - 50) / 14 + (inRut(s) ? -4 : 0) + (m >= 75 ? 1 : 0);
  return f < 0 ? f * trait(s, 'moodForm') : f;
}

// Energy, 0 to 100. Everything you do costs some; a rest day and the week's
// sleep put it back. Under 35 you're tired: your average drops by up to 4
// (at 0) and practice and studying count less (down to 60% at 0).
export const ENERGY = { practise: 8, study: 6, work: 10, social: 6, match: 6, rest: 30, week: 35 };
export const TIRED = 35;
const energyOf = s => s.stats.energy ?? 80;
export const tired = s => energyOf(s) < TIRED;
const tiredAvg = s => (tired(s) ? -4 * (TIRED - energyOf(s)) / TIRED : 0);
const tiredGain = s => (tired(s) ? 0.6 + 0.4 * energyOf(s) / TIRED : 1);
export function spend(s, what, n = ENERGY[what]) {
  const before = energyOf(s);
  s.stats.energy = clamp(before - n);
  note(`Energy −${n} (${what}): ${Math.round(before)} → ${Math.round(s.stats.energy)}`);
}
function restore(s, what, n = ENERGY[what]) {
  const before = energyOf(s);
  s.stats.energy = clamp(before + n);
  note(`Energy +${n} (${what}): ${Math.round(before)} → ${Math.round(s.stats.energy)}`);
}
// What the pints do for one game. One to five steady the nerves: +1, +2,
// +2.8, +3.4, +3.8 average in all. Every pint after that still tightens you
// up (+0.6) but the hand sways more (−0.8), so each one past five is −0.2
// when your darts are simmed: no coin flips. When you throw, the same shows
// in the hand (pintFeel in throwing.js): the ring keeps getting tighter, and
// past five the sway grows, so it's yours to steady.
const PINTS = [0, 1, 2, 2.8, 3.4, 3.8];
export function pintsFor(beers, s = null) {
  const over = Math.max(0, Math.min(MAX_PINTS, beers) - 5);
  const avg = PINTS[Math.min(5, beers)] * (s ? trait(s, 'pints') : 1) - over * 0.2, p = pintFeel(beers);
  if (beers) note(`Pints: ${beers}, so ${sign(PINTS[Math.min(5, beers)])} avg for the first ${Math.min(5, beers)}${over ? `, then −0.2 for each of the ${over} after` : ''}. Total ${sign(avg)} avg when simmed. Throwing: ring ×${p.tight.toFixed(2)}, sway ×${p.sway.toFixed(2)}.`);
  return { avg, sway: p.sway, tight: p.tight, beers };
}
export const MAX_PINTS = 10;

// Kit on top of practice: darts for good, flights for a few weeks.
const DARTS_BONUS = [0, 2, 5];
// What you play at: an average and a checkout rate. `extra` is a night's
// pints (in average points).
// `big` is a big night (a major, cup tie, Dartsity or the Premier League),
// for a Big-game player. The week's buff comes from the inbox.
export function yourLevel(s, extra = 0, { big = false } = {}) {
  const f = moodForm(s) + tiredAvg(s) + extra + (s.buff || 0) + trait(s, 'avg', 0) + (big ? trait(s, 'big', 0) : 0), fl = s.kit.flights > 0, w = weight(s);
  return {
    avg: avgOf(s.stats.scoring + DARTS_BONUS[s.kit.darts] + (fl ? 1 : 0) + w.scoring) + f,
    dbl: Math.max(0.04, dblOf(s.stats.finishing + (fl ? 3 : 0) + w.finishing) + f / 250 + trait(s, 'dbl', 0)),
  };
}
// The working behind yourLevel, for the numbers view.
export function levelWorking(s) {
  const st = s.stats, fl = s.kit.flights > 0, m = moodForm(s);
  return [
    `Average = 30 + (scoring ${n1(st.scoring)} + darts ${DARTS_BONUS[s.kit.darts]} + flights ${fl ? 1 : 0} + weight ${weight(s).scoring}) × 0.5 = ${n1(avgOf(st.scoring + DARTS_BONUS[s.kit.darts] + (fl ? 1 : 0) + weight(s).scoring))}, then mood ${sign(m)}${tired(s) ? `, tired ${sign(tiredAvg(s))}` : ''}${trait(s, 'avg', 0) ? `, personality ${sign(trait(s, 'avg', 0))}` : ''}${s.buff ? `, this week ${sign(s.buff)}` : ''} = ${n1(yourLevel(s).avg)}`,
    `Mood form = (mood ${Math.round(st.mood)} − 50) ÷ 14 = ${sign((st.mood - 50) / 14)}${inRut(s) ? ', rut −4' : ''}${st.mood >= 75 ? ', flying +1' : ''}`,
    `Checkout rate = 6% + (finishing ${n1(st.finishing)} + flights ${fl ? 3 : 0}) × 0.32% = ${pc(dblOf(st.finishing + (fl ? 3 : 0)))}, then mood ${sign(m / 2.5)}% = ${pc(yourLevel(s).dbl)}`,
    `Bounce-outs: 1 in ${s.kit.points ? 900 : 250} darts${s.kit.points ? ' (new points)' : ''}`,
    `Darts ${weight(s).name}: scoring ${sign(weight(s).scoring)}, finishing ${sign(weight(s).finishing)}, on top of the stats`,
    s.me?.trait ? `${TRAITS[s.me.trait].name}: ${TRAITS[s.me.trait].text}` : 'No personality picked yet',
    s.buff ? `This week: ${sign(s.buff)} average from the inbox` : '',
    `Energy ${Math.round(energyOf(s))}: costs practice ${ENERGY.practise}, study ${ENERGY.study}, work ${ENERGY.work}, social ${ENERGY.social}, a match night ${ENERGY.match}; rest +${ENERGY.rest}, +${ENERGY.week} each week. Under ${TIRED}: average −4 × (${TIRED} − energy) ÷ ${TIRED}, practice and study × (0.6 + 0.4 × energy ÷ ${TIRED})`,
  ].filter(Boolean);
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
  both: { name: 'Both', text: 'Three finishes from 41 to 100, six darts at each.' },
};
export const PINT = 4;
export const SHOP = {
  darts: [
    { name: 'Club darts', cost: 30, text: 'A proper set of your own: scoring +2 for good (+1 average).' },
    { name: 'Pro darts', cost: 120, text: 'Tungsten, weighted how you like: scoring +5 for good (+2.5 average).' },
  ],
  flights: { name: 'Fresh flights', cost: 8, weeks: 4, text: 'For four weeks: finishing +3 (about +1% on the doubles) and scoring +1.' },
  points: { name: 'New points', cost: 15, text: 'For good: bounce-outs go from 1 in 250 darts to 1 in 900.' },
  // Energy for cash.
  energy: [
    { name: 'Energy drink', cost: 2, energy: 10, mood: -1, text: '+10 energy, −1 mood.' },
    { name: 'Meal deal', cost: 4, energy: 18, text: '+18 energy.' },
    { name: 'Takeaway and a night in', cost: 12, energy: 40, mood: 3, text: '+40 energy, +3 mood.' },
  ],
  // Your own board, for practice. Everyone starts on an old stapled one.
  boards: [
    { key: 'old', name: 'Old stapled board', cost: 0, worth: 0.9, text: 'Thick round wire and staples at every join. Practice counts 10% less.' },
    { key: 'std', name: 'Decent board', cost: 40, worth: 1, text: 'Staple-free with thin wires. Practice counts as normal.' },
    { key: 'pro', name: 'Pro board', cost: 90, worth: 1.1, text: 'Razor-thin wires and tight sisal. Practice counts 10% more.' },
  ],
};
const boardOf = s => SHOP.boards.find(b => b.key === (s.kit.board || 'old')) || SHOP.boards[0];

// ----------------------------------------------------------- a new career

const FIRST = ['Alfie', 'Archie', 'Ben', 'Callum', 'Charlie', 'Dan', 'Ed', 'Ellis', 'Finn', 'George', 'Harry', 'Isaac', 'Jack', 'Jake', 'James', 'Joe', 'Josh', 'Kieran', 'Leo', 'Liam', 'Louis', 'Matt', 'Max', 'Nathan', 'Noah', 'Ollie', 'Owen', 'Reece', 'Rory', 'Ryan', 'Sam', 'Seb', 'Theo', 'Tom', 'Will', 'Zach', 'Amy', 'Ella', 'Grace', 'Hannah', 'Holly', 'Lucy', 'Megan', 'Sophie'];
const LAST = ['Ashworth', 'Bell', 'Booth', 'Bradley', 'Briggs', 'Carter', 'Cooper', 'Dawson', 'Dixon', 'Fletcher', 'Gibson', 'Hall', 'Hargreaves', 'Holmes', 'Hughes', 'Kay', 'Lister', 'Marsh', 'Mellor', 'Moss', 'Naylor', 'Parkin', 'Priestley', 'Rhodes', 'Shaw', 'Stones', 'Sykes', 'Thorpe', 'Turner', 'Walsh', 'Wood', 'Wright'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const madeName = taken => { let n; for (let i = 0; i < 20 && (!n || taken(n)); i++) n = `${pick(FIRST)} ${pick(LAST)}`; return n; };
const dblFor = avg => round3(Math.max(0.06, (0.54 * avg - 10.7) / 100));
function fresher(s) {
  const name = madeName(n => s.people.some(p => p.name === n));
  s.made = (s.made || 0) + 1;
  const avg = round1(clamp(38 + gauss() * 7, 25, 62));
  return { slug: `new-${s.made}`, name, avg, dbl: dblFor(avg), years: Math.random() < 0.25 ? 4 : 3, grow: 2 + Math.random() * 3, made: true };
}
// How many more years a real player has at uni, from the start.
const yearsLeft = () => { const r = Math.random(); return r < 0.3 ? 1 : r < 0.6 ? 2 : r < 0.85 ? 3 : 4; };

// Bumped whenever players are added to the pool, so older careers add them.
export const POOL = 2;
export function joinFromPool(s, pool) {
  const have = new Set(s.people.map(p => p.slug)), added = [];
  for (const p of pool) {
    if (have.has(p.slug) || (s.gone || []).includes(p.slug)) continue;
    const lvl = botLevel(p.career, p.prov, p.dd);
    if (lvl.avg < 25) continue;
    s.people.push({ slug: p.slug, name: p.name, avg: round1(lvl.avg), dbl: round3(lvl.dbl), years: yearsLeft(), grow: 0.3 });
    added.push(p.name);
  }
  markAlumni(s);
  s.pool = POOL;
  if (added.length) note(`Joined the society: ${added.join(', ')}`);
  return added;
}

// pool: career_load's players.
export function newCareer(name, pool, me = null) {
  const people = pool.map(p => {
    const lvl = botLevel(p.career, p.prov, p.dd);
    return { slug: p.slug, name: p.name, avg: round1(lvl.avg), dbl: round3(lvl.dbl), years: yearsLeft(), grow: 0.3 };
  }).filter(p => p.avg >= 25);
  const s = {
    v: VERSION, name: String(name || 'You').slice(0, 24), started: new Date().toISOString(),
    year: 1, week: 1, course: 3, alumni: false, over: false,
    stats: { scoring: 16, finishing: 20, social: 40, academics: 55, mood: 60, money: 60, energy: 80 },
    kit: { darts: 0, flights: 0, points: false }, job: null, asked: null,
    rel: {}, caps: JSON.parse(JSON.stringify(CAPTAINS)), form: 0, capt: {},
    uduk: null, franny: null, frannyOffer: null, declined: [], fran: {},
    plan: {}, drill: {}, how: {}, practised: {}, social: true, satSocial: true, mate: '',
    modes: {}, oom: {}, cup: { A: 'in', B: 'in' }, pl: null, pcs: 0,
    season: fresh(), trophies: [], years: [], news: [], rosters: 1, me, caps2: 1, pool: POOL,
    feed: [], inbox: [], miles: {}, quests: [], h2h: {}, rival: null, bestie: null, flags: {},
    people,
  };
  // Captains who aren't on record with enough darts still need to be there.
  for (const slug of allCaptains(s)) {
    const p = people.find(x => x.slug === slug);
    if (!p) people.push({ slug, name: KNOWN[slug] || slug, avg: 46, dbl: 0.14, years: 2, grow: 0.3 });
    else p.years = Math.max(2, p.years);
  }
  markAlumni(s);
  franSquads(s);
  newLeague(s);
  return s;
}
const fresh = () => ({ played: 0, won: 0, legsFor: 0, legsAgainst: 0, points: 0, darts: 0, oneEighties: 0, best: 0, bounces: 0, udukG: 0, udukW: 0, franG: 0, franW: 0, socials: 0, socialsTotal: 0 });
const round1 = n => Math.round(n * 10) / 10;
const round3 = n => Math.round(n * 1000) / 1000;
export const isStudent = s => !s.alumni && s.year <= s.course;
export const yearName = s => (s.alumni ? 'Alumni year' : s.year === 4 ? 'Masters year' : ['First year', 'Second year', 'Third year'][s.year - 1]);
export const person = (s, slug) => (slug === 'you' ? { slug: 'you', name: s.name, ...yourLevel(s) } : s.people.find(p => p.slug === slug) || { slug, name: slug, avg: 40, dbl: 0.12 });
export const nameOf = (s, slug) => (slug === 'you' ? s.name : person(s, slug).name);

// ------------------------------------------------------------- captains

export const relOf = (s, slug) => s.rel[slug] ?? 40;
export function nudge(s, slug, by, why = '') {
  const was = relOf(s, slug);
  // Bonds grow faster with some people, and for a Social butterfly.
  if (by > 0 && slug !== 'you') by *= trait(s, 'bond') * (PEOPLE[personalityOf(slug)]?.bond ?? 1);
  if (by > 0 && s.role === 'president' && allCaptains(s).includes(slug)) by *= roleOf(s, 'capBond');
  s.rel[slug] = clamp(was + by);
  if (why) note(`${nameOf(s, slug)}: ${sign(by)} (${why}), now ${Math.round(s.rel[slug])}`);
}
export function allCaptains(s) {
  return [...new Set([...Object.values(s.caps.uduk), ...Object.values(s.caps.franny)].flat())].filter(c => c !== 'you');
}
const capRel = (s, slugs) => { const l = slugs.filter(c => c !== 'you'); return l.length ? l.reduce((t, c) => t + relOf(s, c), 0) / l.length : 60; };

// ------------------------------------------------------------- bonds

// Everyone has a bond with you, from 0 to 100 (40 to start). Captains use it
// when they pick teams, and it helps when you play together: a partner in a
// doubles, trebles or pairs adds (bond − 50) × 0.03 each to your side's
// average, and on a team night the squad's average bond adds (bond − 50) ×
// 0.02.
export function bondBuff(s, slugs, pair = true) {
  const l = slugs.filter(x => x && x !== 'you');
  if (!l.length) return 0;
  return pair ? l.reduce((t, x) => t + (relOf(s, x) - 50) * 0.03, 0) : (l.reduce((t, x) => t + relOf(s, x), 0) / l.length - 50) * 0.02;
}
// Asking someone to practise or study with you. Hanging out on a social
// always works; this doesn't: 10% + (bond − 20)%, between 5% and 90%.
//   Yes: bond +6 and the session counts 25% more.
//   No: bond −1 and mood −2.
// `kind` is practice or study: some people are keener on one than the
// other. Your best mate is 30% more likely to say yes.
export const inviteChance = (s, slug, kind = 'practice') => clamp(0.1 + (relOf(s, slug) - 20) / 100 + (PEOPLE[personalityOf(slug)]?.[kind] ?? 0) + (s.bestie === slug ? 0.3 : 0), 0.05, 0.95);
export const inviteWord = c => (c >= 0.6 ? 'likely to say yes' : c >= 0.35 ? 'might say yes' : 'unlikely to say yes');
export function invite(s, slug, what, kind = 'practice') {
  const c = inviteChance(s, slug, kind), roll = Math.random(), yes = roll < c, p = PEOPLE[personalityOf(slug)];
  note(`Invite: ${pc(c)} chance (10% + bond ${Math.round(relOf(s, slug))} − 20${p?.[kind] ? `, ${p.name} ${p[kind] > 0 ? '+' : '−'}${Math.round(Math.abs(p[kind]) * 100)}%` : ''}${s.bestie === slug ? ', best mate +30%' : ''}), rolled ${pc(roll)}`);
  if (yes) nudge(s, slug, 6, `${what} together`);
  else { nudge(s, slug, -1, 'said no'); s.stats.mood = clamp(s.stats.mood - 2); note('Mood −2 (they said no)'); }
  return yes;
}
// Everyone, closest first, for picking who to ask.
export const byBond = s => [...s.people].sort((a, b) => relOf(s, b.slug) - relOf(s, a.slug) || b.avg - a.avg);

// ----------------------------------------------------------- captaincy

// Applying to captain a team for next season, in the summer (weeks 28 to
// 30). The chance is 15% + half of (social − 50)% + half of (the captain's
// bond − 50)% +
// 4% for each point your average is above that team's last place (or less
// below it), +15% if you already play for it, between 3% and 90%. A Franny
// captaincy is for the team you play for, against its squad's average.
// A captain is locked to their team for the year and picks the squad.
export function capChance(s, kind, team) {
  const st = s.stats, me = yourLevel(s).avg;
  const base = kind === 'uduk'
    ? 0.15 + (st.social - 50) / 200 + (capRel(s, s.caps.uduk[team]) - 50) / 200 + (me - nth(s, UDUK_CUT[team])) * 0.04 + (s.uduk === team ? 0.15 : 0)
    : 0.15 + (st.social - 50) / 200 + (capRel(s, s.caps.franny[team]) - 50) / 200 + (me - teamLevel(s, team)) * 0.04 + 0.15;
  return clamp(base, 0.03, 0.9);
}
export function applyCaptain(s, kind, team) {
  s.capApplied = s.capApplied || {};
  if (s.capApplied[kind]) return { ok: false, text: 'You\'ve already applied this summer.' };
  if (kind === 'uduk' && !s.uduk) return { ok: false, text: 'You need to be in a UDUK team to apply.' };
  s.capApplied[kind] = team;
  return { ok: true, text: `Applied for ${kind === 'uduk' ? `Sheffield ${team}'s` : team}. It's decided at the AGM.` };
}
// Applications are open for two weeks, in weeks 26 and 27; the AGM on the
// Wednesday of week 28 decides them, with the committee.
export const AGM_WEEK = 28;
export const capsOpen = s => s.week >= AGM_WEEK - 2 && s.week < AGM_WEEK;
export function decideCaptaincy(s) {
  const out = [];
  for (const [kind, team] of Object.entries(s.capApplied || {})) {
    const c = capChance(s, kind, team), roll = Math.random(), name = kind === 'uduk' ? `Sheffield ${team}'s` : team;
    note(`Captaincy, ${name}: ${pc(c)} chance, rolled ${pc(roll)}`);
    if (roll < c) { s.capNext = { ...(s.capNext || {}), [kind]: team }; out.push({ good: true, text: `You'll captain ${name} next season.` }); }
    else out.push({ text: `${name} went with someone else for captain.` });
  }
  return out;
}

// How a captain rates you: your average, plus 0.18 for every point they
// like you above 50 (or minus below it), plus 0.6 for every point of form.
export const rating = (s, caps) => yourLevel(s).avg + (capRel(s, caps) - 50) * 0.18 + s.form * 0.6 - (s.missed || 0) * 1.5;
const ratingText = (s, caps) => `average ${n1(yourLevel(s).avg)} + captain ${sign((capRel(s, caps) - 50) * 0.18)} + form ${sign(s.form * 0.6)} = ${n1(rating(s, caps))}`;

// Form: how people have seen you play lately. UDUK games count ±2, Franny
// ±1, a PC quarter-final or better +1 to +3. It fades by a fifth a week.
export function addForm(s, by, why) {
  if (by > 0) by *= trait(s, 'formWin');
  s.form = clamp(s.form + by, -10, 10);
  note(`Form ${sign(by)} (${why}), now ${n1(s.form)}`);
}

// UDUK teams. The A team is six players; the B team an eight-man squad and
// the C team a ten-man squad, so the top 24 are in a team. You don't go
// straight in by average: a captain has to notice you. Each week, one step
// at a time:
//   not in a team → Sheffield C, once C's captain rates you within 1.5 of
//     the 24th best player in the society (the last place in the C squad);
//   C → B, once B's captain rates you a point above the 14th best (the last
//     B place) and your form is 2 or more; B → A the same against the 6th;
//   dropped a team (or out of C) when your captain rates you two points
//     below that team's last place and your form is −4 or worse.
// A captain is locked to their team for the year.
export const UDUK_SIZE = { A: 6, B: 8, C: 10 };
const UDUK_CUT = { A: 6, B: 14, C: 24 };
const UDUK_FROM = { A: 0, B: 6, C: 14 };
// Students: everyone in the society still at uni. Alumni and the legends
// below aren't in UDUK, Dartsity or anything else that's students only.
const alive = s => s.people.filter(p => !p.alum);
export const students = alive;
// The Monday regulars: students and the alumni who still come to PCs.
const regulars = s => s.people.filter(p => !p.alum || p.alum === 'mon');
const nth = (s, n) => [...alive(s)].map(p => p.avg).sort((a, b) => b - a)[n - 1] ?? 30;
export function udukWeek(s) {
  if (!isStudent(s)) { s.uduk = null; return null; }
  if (s.capt?.uduk) { s.uduk = s.capt.uduk; return null; }
  const bar = t => nth(s, UDUK_CUT[t]) - (t === 'C' ? 1.5 : 0);
  const cap = t => s.caps.uduk[t];
  const was = s.uduk;
  if (!s.uduk) {
    note(`UDUK C: ${capName(s, cap('C'))} rates you ${ratingText(s, cap('C'))}; needs ${n1(bar('C'))} (the 24th best player, less 1.5)`);
    if (rating(s, cap('C')) >= bar('C')) s.uduk = 'C';
  } else {
    const t = s.uduk, up = UDUK_TEAMS[UDUK_TEAMS.indexOf(t) - 1];
    // Moving up takes a while, but nothing is a hard wall. The captain's
    // rating (your average, how well they know you, your form) is weighed
    // against the player you'd replace, less a bit if you've only just got
    // into your team, if your average is well short of theirs, or if you're
    // a first year going for the A's. The closer you are (or the further
    // over), the likelier the call each week: 50% when level, 90% two clear,
    // 10% two short. So a really good player can go up on poor form, just
    // less often.
    s.udukWeeks = (s.udukWeeks || 0) + 1;
    if (up) {
      const avg = yourLevel(s).avg, floor = nth(s, UDUK_CUT[up]) - 2, weeks = up === 'A' ? 6 : 4;
      const need = bar(up) + 1, r = rating(s, cap(up));
      const early = Math.max(0, weeks - s.udukWeeks) * 0.5, short = Math.max(0, floor - avg) * 0.5, fresh = up === 'A' && s.year === 1 ? 2 : 0;
      const margin = r - need - early - short - fresh, chance = margin < -2.5 ? 0 : clamp(0.5 + margin * 0.2, 0, 0.9), roll = Math.random();
      note(`Sheffield ${up}'s: ${capName(s, cap(up))} rates you ${ratingText(s, cap(up))} against ${n1(need)} (${up === 'A' ? '6th' : '14th'} best + 1)${early ? `, −${n1(early)} for only ${s.udukWeeks} week${s.udukWeeks === 1 ? '' : 's'} in the ${t}'s` : ''}${short ? `, −${n1(short)} with your average ${n1(avg)} short of ${n1(floor)}` : ''}${fresh ? `, −${fresh} as a first year` : ''}: ${sign(margin)}, so a ${pc(chance)} chance this week, rolled ${pc(roll)}`);
      if (roll < chance) s.uduk = up;
    }
    if (s.uduk === t) {
      note(`Staying in ${t}: ${capName(s, cap(t))} rates you ${n1(rating(s, cap(t)))}; dropped below ${n1(bar(t) - 2)} with form −4 or worse`);
      if (rating(s, cap(t)) < bar(t) - 2 && s.form <= -4) s.uduk = UDUK_TEAMS[UDUK_TEAMS.indexOf(t) + 1] || null;
    }
  }
  if (s.uduk === was) return null;
  s.udukWeeks = 0;
  const up = !was || UDUK_TEAMS.indexOf(s.uduk) < UDUK_TEAMS.indexOf(was);
  if (!s.uduk) return `${capName(s, cap(was))} has left you out of Sheffield ${was}'s.`;
  return up ? `${capName(s, cap(s.uduk))} has called you up to Sheffield ${s.uduk}'s.` : `${capName(s, cap(s.uduk))} has dropped you down to Sheffield ${s.uduk}'s.`;
}
const capName = (s, caps) => caps.map(c => nameOf(s, c)).join(' and ');
// Who could play for a team when you pick it as captain: anyone not needed
// by the teams above.
export function udukPool(s, team) {
  return [...alive(s)].sort((a, b) => b.avg - a.avg).slice(UDUK_FROM[team]);
}
// A team's squad for the night, you aside: as picked if you're its captain,
// otherwise the best players for its places.
export function udukSquad(s, team) {
  if (s.capt?.uduk === team && s.udukPick?.length) return s.udukPick.map(x => person(s, x)).filter(p => s.people.includes(p) && !p.alum);
  const all = [...alive(s)].sort((a, b) => b.avg - a.avg).slice(UDUK_FROM[team], UDUK_FROM[team] + UDUK_SIZE[team]);
  return s.uduk === team ? all.slice(0, UDUK_SIZE[team] - 1) : all;
}

// A UDUK night: two trebles (701), three doubles and six singles (501), all
// best of three legs: eleven games, so six wins it. Each type of game uses
// six of the squad, picked by the captain, so in the A team everyone plays
// all three, and in a bigger squad you might play one or two. Cup ties are
// against better sides the further they go.
const GAMES = [['treble', 2, 3, 701], ['double', 3, 2, 501], ['single', 6, 1, 501]];
function pickWeighted(w) { let r = Math.random(); for (const [k, p] of Object.entries(w)) { if ((r -= p) <= 0) return k; } return Object.keys(w).at(-1); }
// A league day: one uni's C, B and A teams back to back. One fixture for
// energy and pints.
// Who UDUK are playing this week, and whether it's away (set each week).
export const udukUni = s => UNIS[(s.week * 7 + s.year * 3) % UNIS.length];
export function udukDay(s, team) {
  return ['C', 'B', 'A'].map(vs => udukNight(s, team, false, vs));
}
export function udukNight(s, team, cup = false, vs = null) {
  // The cup is A against A and B against B.
  const their = cup ? team : vs || team;
  const level = { A: 56, B: 49, C: 43 }[their] + (cup ? Object.keys(CUP).indexOf(String(s.week)) * 1.5 : 0) + (Math.random() - 0.5) * 8;
  const uni = udukUni(s);
  if (cup) return cupNight(s, team, uni, level);
  const them = Array.from({ length: 6 }, () => { const avg = round1(level + gauss() * 4); return { name: madeName(() => false), avg, dbl: dblFor(avg) }; });
  const mates = udukSquad(s, team);
  const squad = [...(s.uduk === team ? ['you'] : []), ...mates.map(p => p.slug)];
  const games = [];
  for (const [type, n, size, start] of GAMES) {
    // Six of the squad for this kind of game (everyone, in a squad of six).
    const six = shuffle(squad).slice(0, 6), theirs = shuffle(them);
    for (let g = 0; g < n; g++) games.push({ type, start, ours: six.slice(g * size, g * size + size), theirs: theirs.slice(g * size, g * size + size) });
  }
  const yours = games.filter(g => g.ours.includes('you'));
  note(`Sheffield ${team}'s: squad of ${squad.length} for 18 places (6 each in trebles, doubles and singles). You're in ${yours.length ? yours.map(g => g.type).join(', ') : 'none this week'}.`);
  return { kind: cup ? 'cup' : 'uduk', team, ours: `Sheffield ${team}'s`, theirs: `${uni} ${their}'s`, level, games, mates };
}
// A cup tie: nine singles (best of 5), four doubles (701, best of 3), then
// five more singles (best of 5). Level at 9 all, a nonuples leg settles it:
// all nine a side, taking turns. The squad is nine: the team and the best
// from the team below.
export function cupNight(s, team, uni, level) {
  const mates = udukSquad(s, team), you = s.uduk === team;
  const more = udukPool(s, team).filter(p => !mates.includes(p));
  const nine = [...(you ? ['you'] : []), ...[...mates, ...more].map(p => p.slug)].slice(0, 9);
  const them = Array.from({ length: 9 }, () => { const avg = round1(level + gauss() * 4); return { name: madeName(() => false), avg, dbl: dblFor(avg) }; });
  const avgOf = x => (x === 'you' ? yourLevel(s).avg : person(s, x).avg);
  const order = shuffle(nine), best5 = [...nine].sort((a, b) => avgOf(b) - avgOf(a)).slice(0, 5), th = shuffle(them), th5 = [...them].sort((a, b) => b.avg - a.avg).slice(0, 5);
  const games = [
    ...order.map((x, i) => ({ type: 'single', start: 501, legs: 3, ours: [x], theirs: [th[i]] })),
    ...[0, 2, 4, 6].map(i => ({ type: 'double', start: 701, legs: 2, ours: [order[i], order[i + 1]], theirs: [th[i], th[i + 1]] })),
    ...best5.map((x, i) => ({ type: 'single', start: 501, legs: 3, ours: [x], theirs: [th5[i]] })),
  ];
  note(`Cup tie: nine of ours (the team and the best below it), nine singles, four doubles, five more singles. You're in ${games.filter(g => g.ours.includes('you')).length} games.`);
  return { kind: 'cup', team, ours: `Sheffield ${team}'s`, theirs: `${uni} ${team}'s`, level, games, mates: nine.filter(x => x !== 'you').map(x => person(s, x)), nine, them };
}

// The games you're not in, and the night's result. `mine` maps each of your
// games (by index) to whether you won it.
export function udukResult(s, night, mine) {
  let won = 0;
  night.games.forEach((g, i) => {
    if (i in mine) { if (mine[i]) won++; return; }
    const us = g.ours.map(x => person(s, x)), avg = us.reduce((t, p) => t + p.avg, 0) / us.length;
    const th = g.theirs.reduce((t, p) => t + p.avg, 0) / g.theirs.length;
    const L = quickMatch(onTheNight({ avg }), onTheNight({ avg: th }), g.legs || 2);
    if (L[0] > L[1]) won++;
  });
  const lost = night.games.length - won;
  // Level in the cup: the nonuples leg.
  if (night.kind === 'cup' && won === lost) {
    const us = night.nine.reduce((t, x) => t + (x === 'you' ? yourLevel(s).avg : person(s, x).avg), 0) / night.nine.length;
    const th = night.them.reduce((t, p) => t + p.avg, 0) / night.them.length;
    const L = quickMatch(onTheNight({ avg: us }), onTheNight({ avg: th }), 1);
    note(`Nonuples leg at ${won} all: our nine average ${n1(us)}, theirs ${n1(th)}`);
    return { won, lost, result: L[0] > L[1] ? 'won' : 'lost', theirs: night.theirs, decider: L[0] > L[1] ? 'won' : 'lost' };
  }
  return { won, lost, result: won > lost ? 'won' : 'lost', theirs: night.theirs };
}
export function simCup(s, team) {
  const night = udukNight(s, team, true);
  takeNotes();
  return udukResult(s, night, {}).result;
}

// Franny squads: nine to a team from the best players, captains with their
// own team. Kept from year to year, with gaps filled.
// The Franny squads at the start of a career, as they are now.
const ROSTERS = {
  "Accy D's": ['joe-hopkins', 'luke-davies', 'ben-ocallaghan', 'lewis-forrest', 'adam-khalil', 'jack-lewis', 'james-henderson', 'dan-wells'],
  Understudies: ['danny-hartland', 'mikey-guinness', 'luke-egan', 'max-halder', 'dan-campbell', 'harvey-richards', 'mike-britland', 'will-brice'],
  Slingers: ['barney-chaudhry', 'cian-hughes', 'ruben-parker', 'sam-tookey', 'matt-hawkins', 'aidan-garratt', 'sam-wilkins'],
};
// Brings an older save up to date without starting again: careers begun
// before the real rosters went in get them now (you stay in your team).
export function upgrade(s) {
  if (!s.caps2) {
    const u = s.caps.franny.Understudies || [];
    if (u.includes('mikey-guinness') && u.includes('danny-hartland')) s.caps.franny.Understudies = ['mikey-guinness'];
    s.caps2 = 1;
  }
  for (const [k, v] of Object.entries({ feed: [], inbox: [], miles: {}, quests: [], h2h: {}, flags: {} })) if (s[k] == null) s[k] = v;
  if (s.stats.energy == null) s.stats.energy = 80;
  if (!s.kit.board) s.kit.board = 'old';
  // Marks the alumni and legends (again whenever the lists grow), and takes
  // anyone who's left uni off the committee.
  if (!s.alumni3) {
    markAlumni(s);
    s.alumni2 = s.alumni3 = 1;
    // Nobody who's left uni sits on the committee.
    const on = new Set(Object.values(s.committee || {}));
    for (const [r, x] of Object.entries(s.committee || {})) {
      if (!person(s, x).alum) continue;
      const next = alive(s).filter(p => !on.has(p.slug)).sort((a, b) => b.avg - a.avg).slice(0, 10).sort(() => Math.random() - 0.5)[0];
      if (next) { s.committee[r] = next.slug; on.add(next.slug); } else delete s.committee[r];
    }
  }
  if (!s.committee) {
    const by = s.people.filter(p => !LEGENDS.includes(p.slug) && !(p.slug in MONDAY)).sort((a, b) => b.avg - a.avg).slice(0, 12).sort(() => Math.random() - 0.5);
    s.committee = Object.fromEntries(Object.keys(ROLES).map((r, i) => [r, by[i]?.slug]).filter(([, x]) => x));
  }
  // Courses were renamed.
  const old = { arts: 'socsci', social: 'history', science: 'civil', engineering: 'maths' };
  if (s.me && old[s.me.course]) s.me.course = old[s.me.course];
  if (!s.rosters) {
    s.fran = Object.fromEntries(FRANNY_TEAMS.map(t => [t, ROSTERS[t].filter(x => s.people.some(p => p.slug === x))]));
    s.rosters = 1;
  }
  return s;
}
// Each team keeps its players from year to year. When graduations leave
// one short of eight, the best players not in a team fill the gaps.
function franSquads(s) {
  const taken = new Set(), squads = {};
  const start = !Object.keys(s.fran || {}).length;
  for (const t of FRANNY_TEAMS) {
    squads[t] = (start ? ROSTERS[t] : s.fran[t] || []).filter(slug => s.people.some(p => p.slug === slug));
    for (const c of s.caps.franny[t]) if (c !== 'you' && !squads[t].includes(c)) squads[t].push(c);
    squads[t].forEach(x => taken.add(x));
  }
  const free = alive(s).filter(p => !taken.has(p.slug)).sort((a, b) => b.avg - a.avg);
  for (let round = 0; round < 8; round++) {
    for (const t of shuffle(FRANNY_TEAMS)) if (squads[t].length < (start ? ROSTERS[t].length : 8) && free.length) squads[t].push(free.shift().slug);
  }
  s.fran = squads;
}

// Franny offers. Any week up to week 24 while you're not in a team, each uni
// team you haven't turned down this year looks at you: they ask if their
// captains rate you a point above their weakest player, or like you 65+.
// The keenest captain asks.
export function frannyOfferWeek(s) {
  if (s.franny || s.frannyOffer || s.week > 24) return null;
  const keen = FRANNY_TEAMS.filter(t => !s.declined.includes(t)).map(t => {
    const caps = s.caps.franny[t], worst = Math.min(...s.fran[t].map(x => person(s, x).avg));
    note(`${t}: captains rate you ${ratingText(s, caps)}; their weakest is ${n1(worst)}, so you'd need ${n1(worst + 1)}, or a captain liking you 65+ (${Math.round(capRel(s, caps))})`);
    return { t, rel: capRel(s, caps), ok: rating(s, caps) > worst + 1 || capRel(s, caps) >= 65 };
  }).filter(o => o.ok).sort((a, b) => b.rel - a.rel);
  s.frannyOffer = keen[0]?.t || null;
  return s.frannyOffer;
}
// Joining a team adds you to its squad; nobody has to make way.
export function joinFranny(s, team) {
  s.franny = team;
  s.frannyOffer = null;
}
// Whether the captains give you a singles game this week: you need to be
// rated among the top five in the squad. Otherwise it's a doubles.
function frannySingles(s) {
  if (s.capt?.franny === s.franny && s.franPick?.game) return s.franPick.game === 'singles';
  const caps = s.caps.franny[s.franny], you = rating(s, caps);
  const ahead = s.fran[s.franny].map(x => person(s, x).avg).filter(a => a > you).length;
  note(`Franny pick: captains rate you ${ratingText(s, caps)}; ${ahead} of the squad are rated higher, singles needs fewer than 5`);
  return ahead < 5;
}

// ------------------------------------------------------- the franchise league

// Each division plays home and away, 22 rounds. A night is 7 games (two
// doubles and five singles, each best of three legs). A win is 2 points, and
// losing 3–4 gets 1. Bottom two in the Elite swap with the top two in
// Division 2 each summer.
function roundRobin(teams) {
  const t = [...teams], rounds = [];
  for (let r = 0; r < t.length - 1; r++) {
    const pairs = [];
    for (let i = 0; i < t.length / 2; i++) pairs.push(r % 2 ? [t[t.length - 1 - i], t[i]] : [t[i], t[t.length - 1 - i]]);
    rounds.push(pairs);
    t.splice(1, 0, t.pop());
  }
  return [...rounds, ...rounds.map(r => r.map(([a, b]) => [b, a]))];
}
function newLeague(s) {
  if (!s.lg) {
    s.lg = { divs: {}, level: {}, roster: {}, table: {}, fixtures: {} };
    for (const [d, L] of Object.entries(LEAGUE)) {
      s.lg.divs[d] = [...L.teams];
      L.teams.forEach((t, i) => { if (!FRANNY_TEAMS.includes(t)) s.lg.level[t] = round1(L.top - i * 0.6); });
    }
  }
  for (const t of Object.keys(s.lg.level)) {
    s.lg.roster[t] = Array.from({ length: 9 }, () => { const avg = round1(s.lg.level[t] + gauss() * 4); return { name: madeName(n => false), avg, dbl: dblFor(avg) }; });
  }
  for (const d of Object.keys(s.lg.divs)) {
    s.lg.fixtures[d] = roundRobin(shuffle(s.lg.divs[d]));
    s.lg.divs[d].forEach(t => { s.lg.table[t] = { P: 0, W: 0, L: 0, F: 0, A: 0, Pts: 0 }; });
  }
}
export const divOf = (s, team) => Object.keys(s.lg.divs).find(d => s.lg.divs[d].includes(team));
// A team's players, best first: the uni squads, or the made-up ones.
export function rosterOf(s, team) {
  const r = FRANNY_TEAMS.includes(team) ? s.fran[team].map(x => person(s, x)) : s.lg.roster[team];
  return [...r].sort((a, b) => b.avg - a.avg);
}
const teamLevel = (s, team) => { const r = rosterOf(s, team).slice(0, 7); return r.reduce((t, p) => t + p.avg, 0) / Math.max(1, r.length); };
export function frannyOpponentName(s) {
  const r = frannyRound(s.week), d = divOf(s, s.franny);
  const m = r >= 0 && s.lg.fixtures[d][r].find(p => p.includes(s.franny));
  return m ? m.find(t => t !== s.franny) : null;
}
function leagueRecord(s, home, away, hw) {
  const a = s.lg.table[home], b = s.lg.table[away], aw = 7 - hw;
  a.P++; b.P++; a.F += hw; a.A += aw; b.F += aw; b.A += hw;
  if (hw > aw) { a.W++; b.L++; a.Pts += 2; if (aw === 3) b.Pts++; } else { b.W++; a.L++; b.Pts += 2; if (hw === 3) a.Pts++; }
}
// Seven games between two teams: how many the first wins.
function sevenGames(aSide, bSide) {
  let won = 0;
  for (let i = 0; i < 7; i++) {
    const us = aSide[i % aSide.length] || { avg: 45 }, them = bSide[i % bSide.length] || { avg: 45 };
    const L = quickMatch(onTheNight(us), onTheNight(them), 2);
    if (L[0] > L[1]) won++;
  }
  return won;
}
// Everything else on a Franny night. `mine` is your team's games won if
// you played.
export function frannyNight(s, mine = null) {
  const r = frannyRound(s.week);
  for (const d of Object.keys(s.lg.divs)) {
    for (const [h, a] of s.lg.fixtures[d][r]) {
      if (mine != null && (h === s.franny || a === s.franny)) { leagueRecord(s, h, a, h === s.franny ? mine : 7 - mine); continue; }
      leagueRecord(s, h, a, sevenGames(rosterOf(s, h).slice(0, 7), rosterOf(s, a).slice(0, 7)));
    }
  }
}
export function leagueTable(s, d) {
  const t = s.lg.table;
  return [...s.lg.divs[d]].sort((x, y) => t[y].Pts - t[x].Pts || (t[y].F - t[y].A) - (t[x].F - t[x].A) || t[y].F - t[x].F);
}
// Your game on a Franny night, and the rest of the team's.
export function frannyOpponent(s) {
  const them = frannyOpponentName(s);
  const squad = rosterOf(s, them).slice(0, 7);
  const singles = frannySingles(s);
  const rest = s.capt?.franny === s.franny ? s.franPick?.rest : null;
  const mates = rosterOf(s, s.franny).filter(p => p.slug !== rest);
  const chosen = s.capt?.franny === s.franny && s.franPick?.partner ? mates.find(p => p.slug === s.franPick.partner) : null;
  const opp = squad[Math.floor(Math.random() * squad.length)] || { name: them, avg: 45, dbl: 0.15 };
  const opp2 = singles ? null : squad.filter(p => p !== opp)[Math.floor(Math.random() * Math.max(1, squad.length - 1))] || opp;
  return { kind: 'franny', ours: s.franny, theirs: them, level: teamLevel(s, them), opp, opp2, games: 7, singles, mates, them: squad, partner: singles ? null : chosen || mates[Math.min(mates.length - 1, 5 + Math.floor(Math.random() * 3))] };
}
function endLeague(s) {
  const news = [];
  const elite = leagueTable(s, 'elite'), div2 = leagueTable(s, 'div2');
  for (const d of ['elite', 'div2']) {
    const top = leagueTable(s, d)[0];
    if (top === s.franny) s.trophies.push({ year: s.year, name: `${LEAGUE[d].name} with ${s.franny}` });
    news.push(`${top} won the Franny ${LEAGUE[d].name}.`);
  }
  const down = elite.slice(-2), up = div2.slice(0, 2);
  s.lg.divs.elite = [...elite.slice(0, -2), ...up];
  s.lg.divs.div2 = [...down, ...div2.slice(2)];
  news.push(`${up.join(' and ')} go up to the Elite Premier League; ${down.join(' and ')} go down.`);
  for (const t of Object.keys(s.lg.level)) s.lg.level[t] = round1(clamp(s.lg.level[t] + gauss() * 1.5, 40, 65));
  newLeague(s);
  return news;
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
export const FAV = 0.85;   // how much tighter you are throwing at your favourite double
export function visit(bot, rem, bounce = 0, fav = null) {
  const darts = [];
  let left = rem;
  for (let i = 0; i < 3; i++) {
    const t = target(left, 3 - i);
    const onDouble = (t[0] === 'D' || t === 'Bull') && checkout(left, 1)?.[0] === t;
    const sd = onDouble ? bot.sdDouble * (fav && t === fav ? FAV : 1) : bot.sdScore;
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
export function playOut(a, b, { legs = 3, total = 0, start = 501, bounce = [0, THEIR_BOUNCE], fav = null } = {}) {
  const sides = [[a].flat(), [b].flat()];
  const L = [0, 0], me = { points: 0, darts: 0, tons: 0, best: 0, bounces: 0 };
  let first = Math.random() < 0.5 ? 0 : 1;
  const done = () => (total ? L[0] + L[1] >= total : L[0] >= legs || L[1] >= legs);
  while (!done()) {
    const rem = [start, start], next = [0, 0];
    let who = first;
    for (let n = 0; n < 300; n++) {
      const k = next[who], bot = sides[who][k % sides[who].length], mine = who === 0 && k % sides[0].length === 0;
      next[who]++;
      const v = visit(bot, rem[who], mine ? bounce[0] : bounce[1], mine ? fav : null);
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
// First to how many legs in the round the knockout's at.
export const legsNow = ko => (typeof ko.legs === 'number' ? ko.legs : ko.legs[ROUND[ko.round]] ?? 3);

// Sets up a knockout. `field` is who's in, or it's whoever turns up that
// night. For pairs, everyone's put in twos and `sides` says who each pair
// is. Byes fill the draw up to a power of two. With `easy`, your first
// opponent is the weakest player there.
export function knockout(s, spec, field = null) {
  const ko = { kind: spec.kind, key: spec.key, name: spec.name, legs: spec.legs, points: spec.points || {}, out: {}, sides: null };
  if (!field) {
    // Not everyone comes every week; the better players come more often.
    const want = (spec.pairs ? 2 : 1) * (spec.size || 64) - 1;
    const there = s.people.filter(p => Math.random() < comes(p, spec.kind, spec.key));
    let come = there.map(p => p.slug);
    if (spec.exact && come.length < want) come = [...come, ...shuffle(alive(s).map(p => p.slug).filter(x => !come.includes(x)))];
    // The Ham Cup has all the talent: the best who turn up get in.
    if (spec.key === 'ham') come = there.sort((a, b) => b.avg - a.avg).map(p => p.slug);
    // Anyone who always comes (Mikey on a Monday) always gets a place.
    const always = x => comes(person(s, x), spec.kind, spec.key) >= 1;
    if (spec.key !== 'ham') { const mixed = shuffle(come); come = [...mixed.filter(always), ...mixed.filter(x => !always(x))]; }
    field = [...(spec.without ? [] : ['you']), ...come.filter(x => x !== 'you').slice(0, spec.without ? want + 1 : want)];
    const big = field.filter(x => person(s, x).alum);
    if (big.length) note(`There tonight: ${big.map(x => nameOf(s, x)).join(', ')}`);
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
  if (spec.easy) {
    const mine = ko.pairs.find(p => p.includes('you')), weakest = players.filter(x => x !== 'you').sort((a, b) => person(s, a).avg - person(s, b).avg)[0];
    const theirs = ko.pairs.find(p => p.includes(weakest));
    if (mine && theirs && mine !== theirs) {
      const oi = mine[0] === 'you' ? 1 : 0, wi = theirs.indexOf(weakest);
      [mine[oi], theirs[wi]] = [theirs[wi], mine[oi]];
      note(`First PC of your career: you've been drawn against the weakest player there, ${nameOf(s, weakest)} (${n1(person(s, weakest).avg)} avg)`);
    }
  }
  return ko;
}
// A knockout from pairs already drawn (finals night).
export function knockoutFrom(spec, pairs) {
  return { kind: spec.kind, key: spec.key, name: spec.name, legs: spec.legs, points: spec.points || {}, out: {}, sides: null, pairs, round: pairs.length * 2 };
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
    else if (a == null) w = b;
    else if (a === 'you' || b === 'you') w = mine.won ? 'you' : (a === 'you' ? b : a);
    else {
      const L = quickMatch(onTheNight(sideOf(s, ko, a)), onTheNight(sideOf(s, ko, b)), legsNow(ko));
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
// majors), form for a good run, and how far you got.
export function finishKnockout(s, ko) {
  for (const [slug, reached] of Object.entries(ko.out)) {
    const pts = ko.points[reached] || 0;
    if (!pts || ko.sides) continue;
    s.oom[slug] = s.oom[slug] || { pc: 0, all: 0 };
    s.oom[slug].all += pts;
    if (ko.kind === 'pc') s.oom[slug].pc += pts;
  }
  const r = ko.out.you || null, k = ko.kind === 'pc' ? 1 : 1.5;
  const by = { quarter: 1, semi: 1.5, final: 2, winner: 3 }[r];
  if (by) addForm(s, by * k, `${ROUND_NAME[r].toLowerCase()} in ${ko.name}`);
  return r;
}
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

// After Christmas, 48 players are drawn at random into eight groups of six,
// you in one of them. Everyone plays the rest of their group once over eight
// legs, so games can be drawn: two points a win, one a draw. The top two in
// each group go to finals night, and third plays fourth for the last place.
// On finals night the group winners get a bye through the first round.
export const PL_GROUPS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export function setupPL(s) {
  const players = ['you', ...shuffle(regulars(s).map(p => p.slug)).slice(0, 47)];
  const drawn = shuffle(players), groups = {};
  PL_GROUPS.forEach((g, i) => { groups[g] = drawn.slice(i * 6, i * 6 + 6); });
  const table = {};
  players.forEach(slug => { table[slug] = { P: 0, W: 0, D: 0, L: 0, LF: 0, LA: 0, Pts: 0 }; });
  s.pl = { groups: Object.fromEntries(Object.entries(groups).filter(([, v]) => v.length === 6)), table, you: true, played: 0, result: null };
  return true;
}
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
export const plQualified = s => !!s.pl?.you && s.pl.played >= 5 && plPlace(s) <= 4;
export function plOpponent(s, r) {
  for (const g of Object.keys(s.pl.groups)) for (const [a, b] of plGames(s.pl.groups[g], r)) { if (a === 'you') return b; if (b === 'you') return a; }
  return null;
}
// Finals night: the play-offs (third v fourth), then the first round for
// the seconds and play-off winners, then the last 16 with the group winners.
export const plPlayoffs = s => Object.keys(s.pl.groups).map(g => { const o = plSorted(s, g); return [o[2], o[3]]; });
export const plWinners = s => Object.keys(s.pl.groups).map(g => plSorted(s, g)[0]);
export const plSeconds = s => Object.keys(s.pl.groups).map(g => plSorted(s, g)[1]);
export const PL_FINALS = { kind: 'major', key: 'plf', name: 'Premier League Finals Night', legs: { last_16: 4, quarter: 4, semi: 4, final: 5 }, points: {} };
// A round of single matches, first to `legs`: the winners, with your result
// used for your match.
export function quickRound(s, pairs, legs, mine) {
  return pairs.map(([a, b]) => {
    if (a === 'you' || b === 'you') return mine?.won ? 'you' : (a === 'you' ? b : a);
    const L = quickMatch(onTheNight(person(s, a)), onTheNight(person(s, b)), legs);
    return L[0] > L[1] ? a : b;
  });
}
export const pairUp = list => { const l = shuffle(list), out = []; for (let i = 0; i < l.length; i += 2) out.push([l[i], l[i + 1]]); return out; };
// Finals night when you're not there.
export function plFinalsWithoutYou(s) {
  if (!s.pl) return null;
  const po = quickRound(s, plPlayoffs(s), 3), r1 = quickRound(s, pairUp([...plSeconds(s), ...po]), 3);
  const ko = knockoutFrom(PL_FINALS, plWinners(s).map((w, i) => [w, r1[i]]));
  while (ko.round > 1) playRound(s, ko, { won: false });
  return winnerOf(s, ko);
}

// ----------------------------------------------------------- team matches

// The rest of the night, with your game's result: { won, lost, result }.
export function teamMatch(s, side, mineWon) {
  const games = [mineWon];
  for (let i = 0; i < side.games - 1; i++) {
    const us = side.mates[i % Math.max(1, side.mates.length)] || { avg: side.level };
    const them = side.them?.[i % side.them.length] || { avg: side.level };
    const L = quickMatch(onTheNight(us), onTheNight(them), 2);
    games.push(L[0] > L[1]);
  }
  const won = games.filter(Boolean).length, lost = side.games - won;
  // A drawn cup tie goes to a sudden-death leg between the captains.
  let result = won > lost ? 'won' : won === lost ? 'drew' : 'lost';
  if (result === 'drew' && side.kind === 'cup') result = Math.random() < 0.5 ? 'won' : 'lost';
  return { won, lost, result, theirs: side.theirs };
}
// A Franny night: two doubles then five singles, all best of three legs.
// You always get a game. The captains put the squad in order (you by how
// they rate you, everyone else by average):
//   the top two play a singles and a doubles,
//   the next three a singles,
//   the next two a doubles, and anyone below sits out. If that's you, you
//   take the last doubles place instead.
// As captain you choose your own game (singles, doubles or both), your
// doubles partner and who sits out.
export function frannyNightPlan(s) {
  const them = frannyOpponentName(s), theirs = rosterOf(s, them).slice(0, 7);
  const capt = s.capt?.franny === s.franny, pick = capt ? s.franPick || {} : {};
  const caps = s.caps.franny[s.franny], you = rating(s, caps);
  const mates = rosterOf(s, s.franny).filter(p => p.slug !== pick.rest);
  const rank = mates.filter(p => p.avg > you).length;
  const role = capt && pick.game ? pick.game : rank < 2 ? 'both' : rank < 5 ? 'singles' : 'doubles';
  note(`Franny order: captains rate you ${ratingText(s, caps)}, ${ordinal(rank + 1)} in the squad, so ${role === 'both' ? 'a singles and a doubles' : `a ${role.replace(/s$/, '')}`}${capt ? ' (your pick as captain)' : ''}`);
  const o = mates.map(p => p.slug);
  const singles = role === 'doubles' ? o.slice(0, 5) : ['you', ...o.slice(0, 4)];
  let pairs;
  if (role === 'singles') pairs = [[o[0], o[4]], [o[1], o[5]]];
  else {
    const partner = pick.partner && o.includes(pick.partner) ? pick.partner : o[role === 'both' ? 4 : 5] || o.at(-1);
    const other = [o[6], o[5], o[1]].find(x => x && x !== partner && x !== o[0]);
    pairs = [['you', partner], [o[0] === partner ? o[1] : o[0], other]];
  }
  const games = [
    ...pairs.map((p, i) => ({ type: 'double', start: 501, ours: p.filter(Boolean), theirs: [theirs[i], theirs[i + 5] || theirs[i]].filter(Boolean) })),
    ...singles.map((x, i) => ({ type: 'single', start: 501, ours: [x], theirs: [theirs[i]].filter(Boolean) })),
  ];
  return { kind: 'franny', team: s.franny, ours: s.franny, theirs: them, games, mates };
}
// The Franny night's result, with your games.
export function frannyResult(s, night, mine) {
  const r = udukResult(s, night, mine);
  frannyNight(s, r.won);
  return r;
}
const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

// Your overall, on a card's scale: from your average, with your finishing
// counted in. A new fresher is about 40; the best in the society are in the
// high 80s.
export function overall(s) {
  const { avg, dbl } = yourLevel(s);
  const typical = Math.max(0.08, (0.54 * avg - 10.7) / 100);
  return Math.round(clamp(ovrFromAvg(avg) + (dbl - typical) * 100, 1, 99));
}
export const overallOf = p => Math.round(clamp(ovrFromAvg(p.avg) + (p.dbl - Math.max(0.08, (0.54 * p.avg - 10.7) / 100)) * 100, 1, 99));

// -------------------------------------------------------- the week itself

// How much one day's practice adds: 0.6 × how well it went × (1 − the
// stat ÷ 100)^1.6, halved in a rut. So it's quick early and slow near the top.
const PRACTICE = 0.6;
function gain(s, k, n) {
  n *= trait(s, 'practice');
  const st = s.stats, f = (1 - st[k] / 100) ** 1.6, rut = inRut(s) ? 0.5 : 1, t = tiredGain(s), g = n * f * rut * t;
  note(`${k[0].toUpperCase()}${k.slice(1)}: ${(n / PRACTICE).toFixed(2)}× session × 0.6 × (1 − ${n1(st[k])} ÷ 100)^1.6 = ${(n * f).toFixed(2)}${rut < 1 ? ', halved in a rut' : ''}${t < 1 ? `, tired ×${t.toFixed(2)}` : ''} → +${g.toFixed(2)}`);
  st[k] = clamp(st[k] + g);
  s.practised[k] = true;
  return g;
}
// A day's practice. `how` is how well it went: 0.8 to 1.2 when simmed, from
// the drill's score when you do it yourself.
export function doPractice(s, kind, how = 0.8 + Math.random() * 0.4) {
  const b = boardOf(s), n = PRACTICE * how * b.worth;
  if (b.worth !== 1) note(`Your board (${b.name}): practice ×${b.worth}`);
  let out;
  if (kind === 'doubles') out = `finishing +${gain(s, 'finishing', n).toFixed(1)}`;
  else if (kind === 'both') out = `scoring +${gain(s, 'scoring', n * 0.55).toFixed(1)}, finishing +${gain(s, 'finishing', n * 0.55).toFixed(1)}`;
  else out = `scoring +${gain(s, 'scoring', n).toFixed(1)}`;
  spend(s, 'practise', ENERGY.practise - (s.house?.length ? HOUSE.practiceEnergy : 0));
  return out;
}
// Drills you do yourself, set at your level so they're winnable, with
// bronze, silver and gold targets like a training game. Scoring and doubles
// targets are 0.6, 1 and 1.4 times what you'd expect at your level. The tier is from
// your overall: under 55 Starter, under 70 Club, then County.
//   Scoring: nine darts at the treble 20s, points scored. Targets from your
//     average (Starter ×0.85).
//   Doubles: twelve darts, each at a double picked for you. A double is 2
//     points; in Starter the single just inside it is 1 as well.
//   Both: three finishes, six darts at each: 2 to 40 in Starter, 21 to 70
//     in Club, 41 to 100 in County. Bronze is 1 finish, silver 2, gold 3.
// A session counts 0.8× with no medal, 1× bronze, 1.3× silver, 1.7× gold.
// Simmed, it's 0.8× to 1.2× at random, so doing it yourself pays.
export const drillTier = s => (overall(s) < 55 ? 'Starter' : overall(s) < 70 ? 'Club' : 'County');
export function drillSpec(s, kind) {
  const tier = drillTier(s), { avg, dbl } = yourLevel(s);
  let expect, text, range = null, near = false;
  if (kind === 'doubles') {
    near = tier === 'Starter';
    expect = 12 * 2 * dbl + (near ? 12 * 0.25 : 0);
    text = near ? 'Twelve darts at doubles picked for you. The double scores 2, the single just inside it 1.' : 'Twelve darts at doubles picked for you. Each double scores 2.';
  } else if (kind === 'both') {
    range = { Starter: [2, 40], Club: [21, 70], County: [41, 100] }[tier];
    const k = { Starter: 5, Club: 4, County: 3.5 }[tier];
    expect = Math.max(0.5, 3 * (1 - (1 - dbl) ** k));
    text = `Three finishes from ${range[0]} to ${range[1]}, six darts at each.`;
  } else {
    expect = 3 * avg * (tier === 'Starter' ? 0.85 : 1);
    text = 'Nine darts at the treble 20s.';
  }
  // Finishes are out of three, so those targets are always 1, 2 and 3; the
  // tier sets how hard the finishes are.
  const medals = kind === 'both' ? [1, 2, 3] : [0.6, 1, 1.4].map(m => Math.max(1, Math.ceil(expect * m)));
  if (medals[1] <= medals[0]) medals[1] = medals[0] + 1;
  if (medals[2] <= medals[1]) medals[2] = medals[1] + 1;
  return { tier, text, range, near, expect, medals };
}
export function drillWorth(s, kind, score) {
  const { medals, expect, tier } = drillSpec(s, kind);
  const medal = score >= medals[2] ? 'gold' : score >= medals[1] ? 'silver' : score >= medals[0] ? 'bronze' : null;
  const w = { gold: 1.7, silver: 1.3, bronze: 1 }[medal] ?? 0.8;
  note(`Drill (${tier}): scored ${score}; bronze ${medals[0]}, silver ${medals[1]}, gold ${medals[2]} (from ${n1(expect)} expected at your level), so ${medal || 'no medal'}: the session counts ${w}×`);
  return { worth: w, medal };
}

// Any other free day.
//   Work: + the venue's pay, mood −2.
//   Study: academics + 7 × (1 − academics ÷ 120), mood −1.
//   Rest: mood + 6 × (1 − mood ÷ 110), so about +3 at 60 and +1 at 90. It's
//     the only free-day choice that lifts mood, and mood sets your form on
//     the oche, how quickly you practise (in a rut) and drifts back if left.
export function doFree(s, focus, boost = 1) {
  const st = s.stats;
  if (focus === 'work' && s.job) { const pay = JOBS[s.job].pay; st.money += pay; st.mood = clamp(st.mood - 2); note(`Work: +£${pay} (${JOBS[s.job].name}), mood −2`); spend(s, 'work'); return `Worked a shift at ${JOBS[s.job].name} (+£${pay})`; }
  if (focus === 'study' && isStudent(s)) { boost *= course(s).study * trait(s, 'study') * tiredGain(s); spend(s, 'study'); const g = 7 * (1 - st.academics / 120) * boost; note(`Study: 7 × (1 − ${Math.round(st.academics)} ÷ 120)${boost !== 1 ? ` × ${boost}` : ''} = +${n1(g)} academics, mood −1`); st.academics = clamp(st.academics + g); st.mood = clamp(st.mood - 1); return `Studied (+${g.toFixed(0)} academics)`; }
  const g = 6 * (1 - st.mood / 110);
  note(`Rest: 6 × (1 − ${Math.round(st.mood)} ÷ 110) = +${n1(g)} mood`);
  st.mood = clamp(st.mood + g);
  restore(s, 'rest');
  return `Rested (+${Math.round(g)} mood, +${ENERGY.rest} energy)`;
}

// Asking one of the venues for bar work: once a week, and they might say no.
export function askForJob(s, key) {
  const stamp = `${s.year}-${s.week}`;
  if (s.asked === stamp) return { ok: false, text: 'You\'ve already asked round this week. Try again next week.' };
  s.asked = stamp;
  const c = jobChance(s, key), roll = Math.random();
  note(`Job: ${pc(JOBS[key].chance)} base + social ${Math.round(s.stats.social)} ÷ 250 = ${pc(c)} chance; rolled ${pc(roll)}`);
  if (roll < c) { s.job = key; return { ok: true, text: `${JOBS[key].name} have taken you on. You can work shifts on free days.` }; }
  return { ok: false, text: `${JOBS[key].name} don't need anyone right now. Try again next week.` };
}

// A social, or not. `mate` is anyone you spend the night with: they always
// come along.
//   Going: social + (3, or 4.5 after playing) × (1 − social ÷ 115),
//     mood + 4 × (1 − mood ÷ 110), academics −0.5, every captain +1 and
//     whoever you spend it with +4.
//   Skipping: social −2, every captain −0.5.
// A themed night (see NIGHTS) does 50% more, and every captain +2 more.
export function doSocial(s, going, mate, played, themed = false) {
  const st = s.stats, caps = allCaptains(s), known = mate && s.people.some(p => p.slug === mate);
  s.season.socialsTotal = (s.season.socialsTotal || 0) + 1;
  if (going) {
    const k = (themed ? 1.5 : 1) * roleOf(s, 'socialMult'), sg = (3 + (played ? 1.5 : 0)) * (1 - st.social / 115) * trait(s, 'social') * k, mg = 4 * (1 - st.mood / 110) * trait(s, 'socialMood') * k, acad = 0.5 - trait(s, 'socialAcad', 0);
    note(`Social${themed ? ' (themed, +50%)' : ''}${s.role === 'socsec' ? ' (Social Secretary, +25%)' : ''}: social +${n1(sg)}, mood +${n1(mg)}, academics −${n1(acad)}, all captains +${themed ? 3 : 1}${known ? `, ${nameOf(s, mate)} +4` : ''}`);
    st.social = clamp(st.social + sg);
    st.mood = clamp(st.mood + mg);
    if (isStudent(s)) st.academics = clamp(st.academics - acad);
    caps.forEach(c => nudge(s, c, themed ? 3 : 1));
    s.season.socials = (s.season.socials || 0) + 1;
    s.wentOut = true;
    s.skipped = 0;
    spend(s, 'social', ENERGY.social + roleOf(s, 'socialEnergy', 0));
    if (known) { nudge(s, mate, 4, 'a night out together'); return `Went to the social and spent most of it with ${nameOf(s, mate)}`; }
    return 'Went to the social';
  }
  s.skipped = (s.skipped || 0) + 1;
  note('Skipped the social: social −2, all captains −0.5');
  st.social = clamp(st.social - 2);
  caps.forEach(c => nudge(s, c, -0.5));
  return 'Skipped the social';
}

// After each match: mood +1.5 for a win, −2 for a defeat (half as much
// again at a major), and the season's numbers.
export function afterMatch(s, r, big = false) {
  const st = s.stats, se = s.season;
  se.played++; if (r.won) se.won++;
  se.legsFor += r.legs[0]; se.legsAgainst += r.legs[1];
  se.points += r.points?.[0] || 0; se.darts += r.darts?.[0] || 0;
  se.oneEighties += r.oneEighties || 0; se.best = Math.max(se.best, r.best || 0);
  se.bounces += r.bounces || 0;
  // What a match does to mood and form. Winning matters most; then the
  // margin (a 2-0 win beats a 2-1 one, a 0-2 defeat is worse than a 1-2)
  // and how well you threw against your usual average.
  const drew = r.legs[0] === r.legs[1], res = r.won ? 1 : drew ? 0 : -1;
  const margin = (r.legs[0] - r.legs[1]) / Math.max(1, r.legs[0] + r.legs[1]);
  const avg = r.darts?.[0] >= 9 ? r.points[0] / r.darts[0] * 3 : null;
  const played = avg != null && r.expect ? clamp((avg - r.expect) / 10, -1, 1) : 0;
  const k = big ? 1.5 : 1;
  let m = (res * 1.5 + margin * 0.75 + played * 0.75) * k;
  if (m < 0) m *= trait(s, 'lossMood');
  note(`Mood ${sign(m)}: ${r.won ? 'won' : drew ? 'drew' : 'lost'} (${sign(res * 1.5)}), ${r.legs[0]}–${r.legs[1]} (${sign(margin * 0.75)})${avg != null && r.expect ? `, ${n1(avg)} average against your usual ${n1(r.expect)} (${sign(played * 0.75)})` : ''}${big ? ', ×1.5 on a big night' : ''}${r.bounces ? `; ${r.bounces} bounce-out${r.bounces > 1 ? 's' : ''}` : ''}`);
  st.mood = clamp(st.mood + m);
  addForm(s, (res * 0.6 + margin * 0.3 + played * 0.3) * k, `${r.won ? 'won' : drew ? 'drew' : 'lost'} ${r.legs[0]}–${r.legs[1]}${avg != null ? `, ${n1(avg)} average` : ''}`);
}

// The end of the week: things drift back if left alone.
//   Scoring and finishing go rusty: nothing for the first week without
//   practising them, then −0.1 a week after that (not below 15).
//   Academics −2.2 in term, −1 in the holidays. Social −1.
//   Captains drift 3% of the way back to 40.
//   Mood moves a quarter of the way towards 50 + (social − 50) × 0.25 +
//   (academics − 50) × 0.2 (alumni +5 instead). Form shrinks by a fifth.
export function endWeek(s) {
  const st = s.stats, w = [];
  s.rust = s.rust || {};
  for (const k of ['scoring', 'finishing']) {
    s.rust[k] = s.practised[k] ? 0 : (s.rust[k] || 0) + 1;
    if (s.rust[k] >= 2 && st[k] > 15) { st[k] = Math.max(15, st[k] - 0.1); w.push(`${k} −0.1 (not practised for ${s.rust[k]} weeks)`); }
  }
  if (isStudent(s)) { const a = Math.max(0, (onBreak(s.week) ? 1 : course(s).decay) + trait(s, 'acadDecay', 0) + roleOf(s, 'acadDecay', 0)); st.academics = clamp(st.academics - a); w.push(`academics −${n1(a)} (${course(s).name})`); }
  st.social = clamp(st.social - 1);
  restore(s, 'week');
  for (const c of allCaptains(s)) s.rel[c] = relOf(s, c) + (40 - relOf(s, c)) * 0.03;
  const aim = 50 + (st.social - 50) * 0.25 + (isStudent(s) ? (st.academics - 50) * 0.2 : 5);
  const dm = (aim - st.mood) * 0.25;
  st.mood = clamp(st.mood + dm);
  s.form *= 0.8;
  w.push('social −1', `mood ${sign(dm)} (towards ${n1(aim)})`, `form ×0.8 = ${n1(s.form)}`, 'captains 3% back towards 40');
  note(`End of week: ${w.join(', ')}`);
  if (s.kit.flights > 0) s.kit.flights--;
  s.practised = {};
  // Last week, for the inbox: whether you went out, and whether you won something.
  s.wentLast = !!s.wentOut;
  s.wentOut = false;
  s.wonLast = !!s.wonThis;
  s.wonThis = false;
  s.buff = 0;
  s.skip = {};
  if (s.missed) s.missed = Math.round(s.missed * 0.7 * 10) / 10;
  s.week++;
}

// Exams, in week 29 of each year at uni. Below 40 is a fail: in the first or
// second year that's the end of the course, and you're alumni from then on.
// 70+ in the third year gets a masters year.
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
  const news = endLeague(s);
  if (place === 1 && (s.oom.you?.all || 0) > 0) s.trophies.push({ year: s.year, name: 'Order of Merit' });
  s.years.push({ year: s.year, name: yearName(s), overall: overall(s), place, oomWinner: table[0]?.name, season: s.season, uduk: s.uduk, franny: s.franny, pl: s.pl?.result || null });
  if (s.alumni) { s.over = true; return; }
  if (s.year >= s.course) s.alumni = true;
  // Captaincy: this year's ends, next year's (if you got one) starts.
  const next = s.capNext || {};
  for (const t of UDUK_TEAMS) if (s.caps.uduk[t].includes('you')) s.caps.uduk[t] = [];
  for (const t of FRANNY_TEAMS) if (s.caps.franny[t].includes('you')) s.caps.franny[t] = s.caps.franny[t].filter(c => c !== 'you');
  s.capt = {};
  if (next.uduk && !s.alumni) { s.caps.uduk[next.uduk] = ['you']; s.capt.uduk = next.uduk; s.uduk = next.uduk; news.push(`You're the Sheffield ${next.uduk}'s captain this season.`); }
  if (next.franny && s.franny === next.franny) { s.caps.franny[next.franny] = ['you']; s.capt.franny = next.franny; news.push(`You're the ${next.franny} captain this season.`); }
  s.capNext = null;
  s.capApplied = null;
  s.udukPick = null;
  s.franPick = null;
  s.year++;
  s.week = 1;
  s.oom = {};
  s.cup = { A: 'in', B: 'in' };
  s.pl = null;
  s.season = fresh();
  s.season.overallStart = overall(s);
  s.frannyOffer = null;
  s.declined = [];
  if (s.alumni) s.uduk = null;
  const leaving = s.people.filter(p => --p.years <= 0);
  // The two best students leaving stay on for a year as alumni: they come to
  // the odd PC and play Dartsity.
  for (const p of s.people.filter(x => x.alum === 'grad')) p.years = 0;
  const grads = leaving.filter(p => !p.alum).sort((a, b) => b.avg - a.avg).slice(0, 2);
  for (const p of grads) { p.years = 1; p.alum = 'grad'; }
  s.lastGrads = grads.map(p => p.slug);
  s.gone = [...new Set([...(s.gone || []), ...leaving.filter(p => p.years <= 0).map(p => p.slug)])];
  s.people = s.people.filter(p => p.years > 0);
  for (const p of s.people) {
    p.avg = round1(clamp(p.avg + gauss() * 1.5 + (p.grow || 0), 25, 80));
    p.dbl = round3(clamp(p.dbl + gauss() * 0.01 + (p.grow || 0) / 400, 0.05, 0.45));
    if (p.made) p.grow = Math.max(0.3, (p.grow || 0) * 0.6);
  }
  const arrivals = Math.max(4, Math.round(leaving.length * (0.8 + Math.random() * 0.4)));
  for (let i = 0; i < arrivals; i++) s.people.push(fresher(s));
  const gone = c => c !== 'you' && !s.people.some(p => p.slug === c);
  for (const t of UDUK_TEAMS) {
    if (s.caps.uduk[t].length && !s.caps.uduk[t].some(gone)) continue;
    const others = new Set(allCaptains(s));
    const next = udukSquad(s, t).find(p => !others.has(p.slug)) || udukSquad(s, t)[0];
    if (next) { s.caps.uduk[t] = [next.slug]; news.push(`${next.name} is the new Sheffield ${t}'s captain.`); }
  }
  s.fran = Object.fromEntries(Object.entries(s.fran).map(([t, l]) => [t, l.filter(x => !gone(x))]));
  for (const t of FRANNY_TEAMS) {
    const kept = s.caps.franny[t].filter(c => !gone(c));
    if (kept.length && kept.length === s.caps.franny[t].length) continue;
    const next = s.fran[t].map(x => person(s, x)).filter(p => !kept.includes(p.slug)).sort((a, b) => b.avg - a.avg)[0];
    s.caps.franny[t] = kept.length ? kept : next ? [next.slug] : kept;
    if (!kept.length && next) news.push(`${next.name} now captains ${t}.`);
  }
  franSquads(s);
  s.news = [`${leaving.length} players graduated and ${arrivals} freshers joined the society.`, ...news];
}

export function legacy(s) {
  const worth = n => (n === 'Order of Merit' ? 40 : /UDUK Cup|Elite|Division/.test(n) ? 15 : /Pairs/.test(n) ? 12 : /Cup|Finals|Premier/.test(n) ? 25 : n.startsWith('PC') ? 6 : 10);
  const t = s.trophies.reduce((n, x) => n + worth(x.name), 0);
  const best = Math.min(...s.years.map(y => y.place || 99), 99);
  return t + (best < 99 ? Math.max(0, 30 - best * 2) : 0) + Math.round(avgOf(s.stats.scoring));
}

export function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
