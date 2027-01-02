// Career mode's life outside the numbers: the inbox, people's personalities,
// rivals and best mates, quests, milestones, the society's news, Dartsity
// and the awards. The content is in career/story.js; the numbers it moves
// go through career/engine.js.

import * as E from './engine.js?v=8';
import { EVENTS, QUESTS, MILESTONES, PEOPLE, AWARDS, RUMOURS, DARTSITY, TRAITS } from './story.js?v=8';

const pick = a => a[Math.floor(Math.random() * a.length)];
const stamp = s => ({ y: s.year, w: s.week });

// ------------------------------------------------------------ voices

// What someone says, in their own voice: yes, no, beat, lost, win, loss, text.
export function line(slug, when) {
  const p = PEOPLE[E.personalityOf(slug)];
  return p?.[when] ? pick(p[when]) : '';
}
export const personality = slug => PEOPLE[E.personalityOf(slug)]?.name || '';

// ------------------------------------------------------------ the news

export function feed(s, text, kind = 'news') {
  s.feed = [{ ...stamp(s), text, kind }, ...(s.feed || [])].slice(0, 80);
}
// A rumour about someone now and then (40% of weeks).
export function rumour(s) {
  if (Math.random() > 0.4 || s.people.length < 2) return;
  const r = pick(RUMOURS), text = r.text || r;
  const ranked = [...s.people].sort((x, y) => y.avg - x.avg);
  const band = { high: ranked.slice(0, 6), mid: ranked.slice(6, 14), low: ranked.slice(14) }[r.who] || ranked;
  const a = pick(band), b = pick(s.people.filter(p => p !== a));
  if (!a || !b) return;
  feed(s, text.replace('{name}', a.name).replace('{name2}', b.name), 'rumour');
}

// ------------------------------------------------------------ milestones

// Marks a first (once a career). Returns its text if it's new.
export function milestone(s, id) {
  s.miles = s.miles || {};
  if (s.miles[id]) return null;
  const m = MILESTONES.find(x => x.id === id);
  if (!m) return null;
  s.miles[id] = stamp(s);
  if (id !== 'rival' && id !== 'bestie') feed(s, `Milestone for ${s.name}: ${m.text}`, 'milestone');
  highlight(s, `Milestone: ${m.text}`, 6);
  return m.text;
}
// After a match of yours: firsts from how it went.
export function matchMilestones(s, r) {
  const out = [];
  const avg = r.darts?.[0] ? r.points[0] / r.darts[0] * 3 : 0;
  if (r.won) out.push(milestone(s, 'first_win'));
  if (r.oneEighties) out.push(milestone(s, 'ton80'));
  if (r.best >= 100) out.push(milestone(s, 'ton_finish'));
  if (r.darts?.[0] >= 9) { if (avg >= 50) out.push(milestone(s, 'avg50')); if (avg >= 60) out.push(milestone(s, 'avg60')); if (avg >= 70) out.push(milestone(s, 'avg70')); }
  if (r.darts?.[0] >= 9) track(s, 'avgMatch', 1, avg);
  return out.filter(Boolean);
}
// Each week: overall marks, and anything else that's true now.
export function weekMilestones(s) {
  const o = E.overall(s), out = [];
  for (const n of [50, 60, 70, 80]) if (o >= n) out.push(milestone(s, `ovr${n}`));
  if (s.uduk) out.push(milestone(s, `uduk_${s.uduk}`));
  if (s.franny) out.push(milestone(s, 'franny'));
  if (s.capt?.uduk || s.capt?.franny) out.push(milestone(s, 'captain'));
  if (s.bestie) out.push(milestone(s, 'bestie'));
  if (s.rival) out.push(milestone(s, 'rival'));
  return out.filter(Boolean);
}

// ------------------------------------------------------------ the week's headline

// The biggest thing that happened this week leads the week's summary.
export function highlight(s, text, weight) {
  if (!s.top || weight > s.top.weight) s.top = { text, weight };
}
export function takeHeadline(s) { const t = s.top?.text || null; s.top = null; return t; }

// ------------------------------------------------------------ rivals and best mates

// After a singles game against someone. A rival is someone you've played
// at least three times with nothing between you (wins within one), or a
// Competitive player you've played twice. Beating a rival: mood +3 and
// form +1 more; losing to one: mood −2 more.
export function afterOpponent(s, slug, won) {
  if (!slug || slug === 'you' || !s.people.some(p => p.slug === slug)) return null;
  const h = s.h2h[slug] = s.h2h[slug] || { w: 0, l: 0 };
  h[won ? 'w' : 'l']++;
  const name = E.nameOf(s, slug), played = h.w + h.l;
  let said = line(slug, won ? 'beat' : 'lost');
  const record = played >= 3 ? ` You're ${h.w}–${h.l} against them.` : '';
  if (s.rival === slug) {
    s.stats.mood = Math.max(0, Math.min(100, s.stats.mood + (won ? 3 : -2)));
    if (won) { E.addForm(s, 1, `beat your rival ${name}`); track(s, 'beatRival', 1); }
    E.note(`Rival: mood ${won ? '+3' : '−2'} more`);
  } else if (!s.rival && ((played >= 3 && Math.abs(h.w - h.l) <= 1) || (PEOPLE[E.personalityOf(slug)]?.rival && played >= 2))) {
    s.rival = slug;
    feed(s, `${s.name} and ${name} have a rivalry going.`, 'rival');
    highlight(s, `${name} is your rival now`, 5);
  }
  return `${name}: "${said}"${record}`;
}
// Whoever you first get to 80 bond with is your best mate: 30% more likely
// to say yes to anything.
export function checkBestie(s) {
  if (s.bestie && s.people.some(p => p.slug === s.bestie)) return null;
  if (s.bestie) { feed(s, `${E.nameOf(s, s.bestie)} has graduated.`); s.bestie = null; }
  const b = E.byBond(s)[0];
  if (b && E.relOf(s, b.slug) >= 80) { s.bestie = b.slug; feed(s, `${s.name} and ${b.name} are best mates.`, 'bestie'); highlight(s, `${b.name} is your best mate`, 4); return b.name; }
  return null;
}

// ------------------------------------------------------------ the inbox

// Who an event is about.
function personFor(s, who) {
  const caps = E.allCaptains(s);
  const mates = [...(s.uduk ? E.udukSquad(s, s.uduk).map(p => p.slug) : []), ...(s.franny ? s.fran[s.franny] || [] : [])];
  const friends = E.byBond(s).slice(0, 12).map(p => p.slug);
  const list = { captain: caps, teammate: mates, friend: friends, anyone: s.people.map(p => p.slug), rival: s.rival ? [s.rival] : [], bestie: s.bestie ? [s.bestie] : [], fresher: s.people.filter(p => p.made && p.years >= 3).map(p => p.slug) }[who];
  return list ? (list.length ? pick(list) : undefined) : null;
}
function fill(s, text, slug) {
  return text.replace('{name}', slug ? E.nameOf(s, slug) : '').replace('{job}', s.job ? E.JOBS[s.job].name : 'Work').replace('{uni}', pick(['Leeds', 'Durham', 'Newcastle', 'Manchester', 'Nottingham', 'York']))
    .replace('{team}', s.uduk || 'C').replace('{franny}', s.franny || '').replace('{rival}', s.rival ? E.nameOf(s, s.rival) : '');
}
// The start of a week: up to two events (80% chance of one, then 35% of a
// second), never the same one twice in a year, and maybe a text from a mate.
export function newWeek(s) {
  s.inbox = [];
  const seen = new Set((s.seen || []).filter(x => x.y === s.year).map(x => x.id));
  const ctx = { ...s, student: E.isStudent(s), wentOut: s.wentLast, wonLast: s.wonLast };
  const ok = EVENTS.filter(e => !seen.has(e.id) && safe(() => e.when(ctx)));
  // Events that always come when they can (Chopmaster at Christmas) go first.
  const must = ok.filter(e => e.always);
  for (const chance of [0.8, 0.35]) {
    if (!ok.length || (!must.length && Math.random() > chance)) break;
    const e = must.length ? ok.splice(ok.indexOf(must.shift()), 1)[0] : ok.splice(Math.floor(Math.random() * ok.length), 1)[0];
    const slug = personFor(s, e.who);
    if (slug === undefined) continue;
    s.inbox.push({ id: e.id, from: slug, text: fill(s, e.text, slug), choices: e.choices.map(c => c.label) });
    s.seen = [...(s.seen || []).filter(x => x.y === s.year), { id: e.id, y: s.year }];
  }
  rumour(s);
}
const safe = f => { try { return !!f(); } catch { return false; } };
// Answers an inbox item. Returns what happened, as a line for the log.
export function answer(s, i, c) {
  const item = s.inbox[i];
  if (!item || item.done) return null;
  item.done = true;
  item.picked = c;
  if (item.id === 'text') { if (item.from) E.nudge(s, item.from, 1, 'you replied'); return null; }
  const e = EVENTS.find(x => x.id === item.id), choice = e?.choices[c];
  if (!choice) return null;
  const fx = choice.fx, st = s.stats, bits = [];
  const add = (k, v, label = k) => { if (!v) return; st[k] = Math.max(0, Math.min(k === 'money' ? 1e6 : 100, st[k] + v)); bits.push(`${label} ${v > 0 ? '+' : '−'}${k === 'money' ? `£${Math.abs(v)}` : Math.abs(v)}`); };
  add('mood', fx.mood); add('social', fx.social); add('academics', fx.academics); add('energy', fx.energy);
  add('money', fx.money === 'pay' ? (s.job ? E.JOBS[s.job].pay : 0) : fx.money);
  add('scoring', fx.scoring); add('finishing', fx.finishing);
  if (fx.form) E.addForm(s, fx.form, 'inbox');
  if (fx.bond && item.from) { E.nudge(s, item.from, fx.bond); bits.push(`${E.nameOf(s, item.from)} ${fx.bond > 0 ? '+' : '−'}${Math.abs(fx.bond)}`); }
  if (fx.caps) E.allCaptains(s).forEach(x => E.nudge(s, x, fx.caps));
  if (fx.team && s.uduk) E.udukSquad(s, s.uduk).forEach(p => E.nudge(s, p.slug, fx.team));
  if (fx.buff) { s.buff = (s.buff || 0) + fx.buff; bits.push(`${fx.buff > 0 ? '+' : '−'}${Math.abs(fx.buff)} average this week`); }
  if (fx.skip === 'social') { s.social = false; bits.push('no social this Wednesday'); }
  if (fx.flag) s.flags[fx.flag] = true;
  if (fx.form) bits.push(`form ${fx.form > 0 ? '+' : '−'}${Math.abs(fx.form)}`);
  E.note(`Inbox "${e.choices[c].label}": ${bits.join(', ') || 'nothing changes'}`);
  return { text: `${choice.label}`, fx: bits.join(', ') };
}
export const inboxOpen = s => (s.inbox || []).some(x => !x.done);

// ------------------------------------------------------------ quests

// A new target now and then: 50% a week while you have fewer than three.
export function maybeQuest(s) {
  s.quests = (s.quests || []).filter(q => !q.done && !q.failed);
  if (s.quests.length >= 3 || Math.random() > 0.5) return null;
  const ctx = { ...s, student: E.isStudent(s), pcLeft: pcLeft(s.week) };
  const have = new Set(s.quests.map(q => q.id));
  const ok = QUESTS.filter(q => !have.has(q.id) && safe(() => q.when(ctx)));
  if (!ok.length) return null;
  const q = pick(ok);
  const from = q.from === 'uduk' ? s.caps.uduk[s.uduk]?.[0] : q.from === 'franny' ? s.caps.franny[s.franny]?.[0] : q.from === 'captain' ? pick(E.allCaptains(s)) : null;
  const avg = Math.round(E.yourLevel(s).avg + 5);
  const text = q.text.replace('{team}', s.uduk || '').replace('{franny}', s.franny || '').replace('{rival}', s.rival ? E.nameOf(s, s.rival) : '').replace('{avg}', avg);
  const quest = { id: q.id, count: q.count, n: q.n, got: 0, avg, from: from && from !== 'you' ? from : null, text, ends: s.week + q.weeks, year: s.year, reward: q.reward };
  s.quests.push(quest);
  return quest;
}
const pcLeft = w => [...Array(30)].map((_, i) => i + 1).filter(x => x > w && ((x >= 2 && x <= 11) || (x >= 16 && x <= 25))).length;
// Counts towards quests. For avgMatch, `value` is the match average.
export function track(s, count, n = 1, value = 0) {
  const done = [];
  for (const q of s.quests || []) {
    if (q.done || q.failed || q.count !== count) continue;
    if (count === 'avgMatch' && value < q.avg) continue;
    q.got += n;
    if (q.got >= q.n) { q.done = true; done.push(reward(s, q)); }
  }
  return done;
}
function reward(s, q) {
  const r = q.reward, bits = [];
  for (const k of ['mood', 'social', 'academics', 'scoring', 'finishing']) if (r[k]) { s.stats[k] = Math.min(100, s.stats[k] + r[k]); bits.push(`${k} +${r[k]}`); }
  if (r.form) { E.addForm(s, r.form, 'quest'); bits.push(`form +${r.form}`); }
  if (r.bond && q.from) { E.nudge(s, q.from, r.bond); bits.push(`${E.nameOf(s, q.from)} +${r.bond}`); }
  highlight(s, `Target done: ${q.text}`, 3);
  feed(s, `${s.name} hit a target: ${q.text}`, 'quest');
  return `Target done: ${q.text} (${bits.join(', ')})`;
}
// The end of a week: anything out of time fails (−3 bond with whoever set
// it), and the Order of Merit target is checked.
export function questWeek(s) {
  const out = [];
  const i = E.oomTable(s).findIndex(r => r.slug === 'you');
  if (i >= 0 && i < 10 && (s.oom.you?.all || 0) > 0) out.push(...track(s, 'oomTop10', 1));
  for (const q of s.quests || []) {
    if (q.done || q.failed || q.ends >= s.week) continue;
    q.failed = true;
    if (q.from) E.nudge(s, q.from, -3, 'target missed');
    out.push(`Target missed: ${q.text}`);
  }
  return out;
}

// ------------------------------------------------------------ Dartsity

// Who goes: the A captain, the two qualifier winners and four picks. Picks
// go on the captain's view: a player's average, or your rating with them.
const dq = s => (s.dq?.year === s.year ? s.dq : (s.dq = { year: s.year, won: [] }));
export const qualified = s => dq(s).won.includes('you');
// Everyone still to qualify plays each day.
export function qualField(s) {
  const won = dq(s).won;
  return ['you', ...s.people.map(p => p.slug)].filter(x => !won.includes(x) && (x !== 'you' || E.isStudent(s)));
}
export function qualWon(s, slug, n) {
  dq(s).won.push(slug);
  const name = slug === 'you' ? s.name : E.nameOf(s, slug);
  feed(s, `${name} won Dartsity Qualifier ${n} and is going to Dartsity.`, slug === 'you' ? 'win' : '');
  highlight(s, `${name} wins Dartsity Qualifier ${n}`, slug === 'you' ? 8 : 2);
  return name;
}
export function dartsityTeam(s) {
  const cap = s.caps.uduk.A?.[0], won = [...dq(s).won];
  // An older save that missed the qualifiers: the two best go instead.
  const best = [...s.people].sort((a, b) => b.avg - a.avg).map(p => p.slug);
  while (won.length < 2) won.push(best.find(x => !won.includes(x) && x !== cap));
  const team = [cap, ...won].filter(Boolean);
  const view = x => (x === 'you' ? E.rating(s, s.caps.uduk.A) : E.person(s, x).avg);
  const pool = ['you', ...s.people.map(p => p.slug)].filter(x => !team.includes(x) && (x !== 'you' || E.isStudent(s))).sort((a, b) => view(b) - view(a));
  const picks = pool.slice(0, DARTSITY.size - team.length);
  if (!team.includes('you') && E.isStudent(s)) {
    const at = pool.indexOf('you');
    E.note(`Dartsity picks: the A captain rates you ${view('you').toFixed(1)}, ${at + 1}${['st', 'nd', 'rd'][at] || 'th'} of the rest, and ${picks.length} get picked`);
  }
  return { team: [...team, ...picks], why: x => (x === cap ? 'captain' : won.includes(x) ? 'qualifier' : 'pick') };
}
export function dartsitySelected(s) {
  return E.isStudent(s) && dartsityTeam(s).team.includes('you');
}
export function dartsityNight(s) {
  const { team: ours } = dartsityTeam(s), you = ours.includes('you');
  const them = Array.from({ length: DARTSITY.size }, () => { const avg = Math.round((DARTSITY.level + (Math.random() - 0.5) * 10) * 10) / 10; return { name: `Hallam's ${['Smith', 'Jones', 'Taylor', 'Brown', 'Walker', 'Wood', 'Hall', 'Green'][Math.floor(Math.random() * 8)]}`, avg, dbl: Math.max(0.06, (0.54 * avg - 10.7) / 100) }; });
  const games = [
    ...ours.map((x, i) => ({ type: 'single', start: 501, ours: [x], theirs: [them[i]] })),
    ...[[0, 1], [2, 3], [4, 5], [6, 0]].map(([a, b]) => ({ type: 'double', start: 501, ours: [ours[a], ours[b]], theirs: [them[a], them[b]] })),
  ];
  return { kind: 'dartsity', ours: 'Sheffield', theirs: DARTSITY.theirs, games, mates: ours.filter(x => x !== 'you').map(x => E.person(s, x)), selected: you };
}

// ------------------------------------------------------------ awards night

// The end-of-season awards. Returns the winners; yours become trophies.
export function awardsNight(s) {
  const se = s.season, out = [];
  const oom = E.oomTable(s);
  const give = (a, slug) => { if (!slug) return; out.push({ award: a.name, who: slug === 'you' ? s.name : E.nameOf(s, slug), you: slug === 'you' }); if (slug === 'you') s.trophies.push({ year: s.year, name: a.name }); };
  const A = id => AWARDS.find(a => a.id === id);
  give(A('poty'), oom.find(r => r.points > 0)?.slug);
  const freshers = new Set(s.people.filter(p => p.made && p.years >= 3).map(p => p.slug));
  if (s.year === 1) freshers.add('you');
  give(A('fresher'), oom.find(r => freshers.has(r.slug) && r.points > 0)?.slug || [...freshers].find(x => x !== 'you'));
  const grew = E.overall(s) - (se.overallStart ?? E.overall(s));
  give(A('improved'), grew >= 12 ? 'you' : (pick(s.people.filter(p => p.made)) || pick(s.people))?.slug);
  const uw = (se.udukG || 0) >= 10 && se.udukW / se.udukG >= 0.65;
  give(A('uduk'), uw ? 'you' : E.udukSquad(s, 'A')[0]?.slug);
  const fw = (se.franG || 0) >= 8 && se.franW / se.franG >= 0.65;
  give(A('franny'), fw ? 'you' : E.rosterOf(s, pick(['Accy D\'s', 'Understudies', 'Slingers']))[0]?.slug);
  const sw = (se.socialsTotal || 0) > 0 && (se.socials || 0) / se.socialsTotal >= 0.95;
  give(A('social'), sw ? 'you' : pick(E.byBond(s).slice(0, 10))?.slug);
  E.note(`Awards: overall +${grew} this season, UDUK ${se.udukW || 0}/${se.udukG || 0}, Franny ${se.franW || 0}/${se.franG || 0}, socials ${se.socials || 0}/${se.socialsTotal || 0}`);
  for (const a of out) feed(s, `${a.award}: ${a.who}`, 'award');
  if (out.some(a => a.you)) highlight(s, `Awards night: ${out.filter(a => a.you).map(a => a.award).join(', ')}`, 9);
  return out;
}

export { TRAITS };
