// Squad Battles setup, for super admins: what each venue does, the season and
// its tiers, filling the ranking with made-up battles to try it, and a test
// battle between any two people. Only loaded when its tab is opened.

import { sb, esc, toast } from '../db.js';
import { packName, prestigeName } from '../cards.js';
import { matchRows } from './cards-squads-battle.js';

// What a buff can be: its name here, what its strength is measured in, and
// the line players see unless it's rewritten.
const BUFFS = {
  none: ['No buff', '', ''],
  understudies: ['Understudies play better', 'avg', 'Your Understudies play better'],
  academicals: ['Academicals play better', 'avg', 'Your Academicals play better'],
  slingers: ['Slingers play better', 'avg', 'Your Slingers play better'],
  alumni: ['Alumni play better (not Legend cards)', 'avg', 'Your alumni play better, but not on Legend cards'],
  drinkers: ['Anyone with a Big Drinker card plays better', 'avg', 'Anyone with a Big Drinker card plays better, whichever card of theirs you use'],
  legends: ['Legend cards play better', 'avg', 'Your Legend cards play better'],
  best: ['Best player plays better (two at Prestige I, three at II)', 'avg', 'Your best player plays better. Your best two at Prestige I and your best three at Prestige II'],
  fed: ['Better in singles, visitors worse', 'avg', 'Your team plays better in singles and the visitors play worse'],
  kicked: ['Chance a visitor is kicked out', 'pct', 'One of the visitors might get kicked out before their single, and you win it'],
  all: ['Whole team plays better', 'avg', 'Your team plays better'],
  hostile: ['Visitors play worse', 'avg', 'The visitors play worse'],
  singles: ['Better in singles', 'avg', 'Your team plays better in singles'],
  doubles: ['Better in doubles', 'avg', 'Your team plays better in doubles'],
  trebles: ['Better in trebles', 'avg', 'Your team plays better in trebles'],
  decider: ['Better in deciding legs', 'avg', 'Your team plays better in deciding legs'],
  captain: ['Captain plays better', 'avg', 'Your captain plays much better'],
  underdogs: ['Two lowest rated play better', 'avg', 'Your two lowest-rated players play better'],
  finish: ['Team hits more doubles', 'pct', 'Your team hits more doubles'],
  visitors: ['Visitors miss more doubles', 'pct', 'The visitors miss more doubles'],
  first: ['Team throws first', 'who', 'Your team throws first'],
};
// Buffs that only help some of a team, so trying one needs to know how many.
const SOME = ['understudies', 'academicals', 'slingers', 'alumni', 'drinkers', 'legends'];
const GROUPS = { understudies: 'The Understudies', academicals: 'The Academicals', slingers: 'The Slingers', alumni: 'Alumni' };
const START = { avg: ['2', '3', '4'], pct: ['0.02', '0.03', '0.04'], who: ['s', 'sd', 'sdt'], '': ['0', '0', '0'] };
const FIRST = { s: 'In singles', d: 'In doubles', t: 'In trebles', sd: 'Singles, doubles', sdt: 'In everything' };
const unit = k => (k === 'kicked' ? '% chance it happens' : UNIT[BUFFS[k][1]]);
const UNIT = { avg: 'points added to (or taken off) a three-dart average', pct: 'extra % of darts at a double', who: 'which matches' };
const LEVELS = ['Normal', 'Prestige I', 'Prestige II'];
const PAYS = ['standard', 'premium', 'jumbo', 'mythical'];

const T = { people: null, home: '', away: '', res: null };   // the test battle
let D = null, box = null, kit = null;
let edit = null;    // the venue being changed, as it stands in the form

export async function drawSetup(el, tools) {
  box = el;
  kit = tools;
  const { data, error } = await sb.rpc('super_squad_setup');
  if (!box.isConnected) return;
  if (error) { box.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  D = data;
  box.innerHTML = `<h3 class="cn-sub">Venues</h3>
    <p class="muted small">Tap a venue to change what it does. It only helps the team at home.</p>
    <div class="sq-places" data-venues></div>
    <h3 class="cn-sub">Who's in each group</h3><div data-groups></div>
    <h3 class="cn-sub">Season</h3><div data-season></div>
    <h3 class="cn-sub">Tiers and rewards</h3><div data-tiers></div>
    <h3 class="cn-sub">Test battle</h3><div data-battle></div>`;
  venues(); groups(); season(); tiers(); battle();
  if (!T.people) {
    const { data: people } = await sb.rpc('super_squad_people');
    T.people = people || [];
    if (box.isConnected) battle();
  }
}

// Runs one call with its button off, and says so if it fails.
async function run(b, fn, args, done) {
  b.disabled = true;
  const { data, error } = await sb.rpc(fn, args);
  if (b.isConnected) b.disabled = false;
  if (error) { toast(error.message); return false; }
  if (done) toast(done, false);
  return data ?? true;
}

// ---------------------------------------------------------------- venues

const strength = (v, i) => { const u = BUFFS[v.buff][1], x = v.amount?.[i]; return u === 'who' ? FIRST[x] || x : u === 'pct' ? `${+(x * 100).toFixed(1)}%` : u === 'avg' ? `${v.buff === 'hostile' ? '−' : '+'}${Number(x)}` : ''; };

function venues() {
  const at = box.querySelector('[data-venues]');
  at.innerHTML = D.venues.map(v => `<div class="sq-place${edit?.id === v.id ? ' open' : ''}">
    <button class="tc-reset" data-open="${esc(v.id)}" aria-expanded="${edit?.id === v.id}">
      <span class="sq-card tc-still">${kit.fit(v, 104)}</span>
      <span><b>${esc(v.name)}</b><span class="sq-type">${esc((v.info || {}).town || '')} · owned by ${v.owners}</span>
      <span class="sq-type">${v.buff === 'none' ? 'No buff' : `<em>${esc(v.title)}</em>: ${esc(v.blurb)}`}</span>
      ${v.buff === 'none' ? '' : `<span class="sq-type">${LEVELS.map((_, i) => strength(v, i)).join(' / ')}</span>`}</span></button>
    ${edit?.id === v.id ? form(edit) : ''}</div>`).join('');
  at.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { edit = edit?.id === b.dataset.open ? null : { ...D.venues.find(v => v.id === b.dataset.open) }; venues(); }));
  const f = at.querySelector('form'), v = edit;
  if (!f) return;
  const kind = f.querySelector('[data-buff]');
  const read = () => ({ buff: kind.value, title: f.title.value, blurb: f.blurb.value,
    amount: [0, 1, 2].map(i => { const u = BUFFS[kind.value][1], x = f.querySelector(`[data-level="${i}"]`)?.value; return !u ? '0' : u === 'pct' ? String(+(x / 100).toFixed(4)) : String(x); }) });
  kind.addEventListener('change', () => {
    // A line that hasn't been rewritten follows the buff; a new kind of
    // strength starts from usual numbers.
    const now = read(), from = BUFFS[v.buff], to = BUFFS[now.buff];
    edit = { ...v, buff: now.buff, title: now.title, blurb: !now.blurb || now.blurb === from[2] ? to[2] : now.blurb,
      amount: from[1] === to[1] ? [0, 1, 2].map(i => f.querySelector(`[data-level="${i}"]`)?.value ?? '0').map(x => (from[1] === 'pct' ? String(x / 100) : x)) : START[to[1]] };
    venues();
    box.querySelector('[data-buff]').focus({ preventScroll: true });
  });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const n = read();
    if (!await run(f.querySelector('[type=submit]'), 'super_squad_venue', { p_card: v.id, p_buff: n.buff, p_title: n.title, p_blurb: n.blurb, p_amount: n.amount }, `${v.name} saved`)) return;
    Object.assign(D.venues.find(x => x.id === v.id), n);
    edit = null;
    venues();
    kit.refresh();
  });
  f.querySelector('[data-try]').addEventListener('click', async e => {
    const n = read(), out = f.querySelector('[data-out]');
    out.textContent = 'Playing 900 battles…';
    const r = await run(e.currentTarget, 'super_squad_buff_test', { p_buff: n.buff, p_amount: n.amount, p_who: Number(f.querySelector('[data-many]')?.value ?? 3) });
    if (out.isConnected) out.innerHTML = r ? `With two equal teams, the home side wins about ${r.map((x, i) => `<b>${x}%</b> (${LEVELS[i]})`).join(', ')}. It can be 3% out either way.` : '';
  });
}

function form(v) {
  const u = BUFFS[v.buff][1];
  return `<form class="sq-form">
    <label>Buff <select data-buff>${Object.entries(BUFFS).map(([k, [name]]) => `<option value="${k}"${k === v.buff ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
    ${u ? `<label>Name <input name="title" maxlength="40" required value="${esc(v.title || '')}"></label>
    <label>What players see <input name="blurb" maxlength="120" required value="${esc(v.blurb || '')}"></label>
    <fieldset><legend>Strength: ${unit(v.buff)}</legend>${LEVELS.map((l, i) => `<label>${l} ${u === 'who' ? `<select data-level="${i}">${Object.entries(FIRST).map(([k, t]) => `<option value="${k}"${k === v.amount[i] ? ' selected' : ''}>${t}</option>`).join('')}</select>`
      : `<input type="number" inputmode="decimal" required min="0" max="${v.buff === 'kicked' ? 100 : 20}" step="0.1" data-level="${i}" value="${u === 'pct' ? +(v.amount[i] * 100).toFixed(1) : Number(v.amount[i])}">`}</label>`).join('')}</fieldset>` : '<input type="hidden" name="title"><input type="hidden" name="blurb">'}
    <div class="sq-btns"><button class="tc-btn gold" type="submit">Save</button><button class="tc-btn" type="button" data-try>Try it</button>${SOME.includes(v.buff) ? `<label class="sq-many">with <select data-many>${[1, 2, 3, 4, 5, 6].map(n => `<option${n === 3 ? ' selected' : ''}>${n}</option>`).join('')}</select> of them in the team</label>` : ''}</div>
    <p class="muted small" data-out aria-live="polite"></p></form>`;
}

// ---------------------------------------------------------------- groups

// Who the franny team and alumni buffs are for.
async function groups() {
  const at = box.querySelector('[data-groups]'), { data: G, error } = await sb.rpc('super_squad_groups');
  if (!at.isConnected) return;
  if (error) { at.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  const name = new Map(G.people.map(p => [p.slug, p.name]));
  const draw = opened => {
    at.innerHTML = Object.entries(GROUPS).map(([k, title]) => { const on = G.groups[k] || []; return `<details class="sq-names" data-grp="${k}"${opened === k ? ' open' : ''}><summary>${title} <span>${on.length}</span></summary>
      <div>${on.map(x => `<button class="tc-btn small" data-out="${esc(x)}" aria-label="Take out ${esc(name.get(x) || x)}">${esc(name.get(x) || x)} ×</button>`).sort().join('')}</div>
      <select data-in aria-label="Add someone to ${title}"><option value="">Add someone…</option>${G.people.filter(p => !on.includes(p.slug)).map(p => `<option value="${esc(p.slug)}">${esc(p.name)}</option>`).join('')}</select></details>`; }).join('');
    at.querySelectorAll('[data-grp]').forEach(d => {
      const k = d.dataset.grp, change = async (slug, on) => {
        const { error: e } = await sb.rpc('super_squad_group', { p_grp: k, p_slug: slug, p_in: on });
        if (e) { toast(e.message); return; }
        G.groups[k] = on ? [...(G.groups[k] || []), slug] : G.groups[k].filter(x => x !== slug);
        draw(k);
        kit.refresh();
      };
      d.querySelectorAll('[data-out]').forEach(b => b.addEventListener('click', () => change(b.dataset.out, false)));
      d.querySelector('[data-in]').addEventListener('change', e => { if (e.target.value) change(e.target.value, true); });
    });
  };
  draw();
}

// ------------------------------------------------------- season and tiers

function season() {
  const at = box.querySelector('[data-season]'), s = D.season;
  at.innerHTML = `<form class="sq-form sq-inline"><label>Name <input name="name" maxlength="40" required value="${esc(s.name)}"></label><label>Ends on <input type="date" name="ends" value="${esc(s.ends_on || '')}"></label>
      <button class="tc-btn" type="submit">Save</button></form>
    <p class="muted small">The date is only what people are told. Nothing happens until you end the season, which pays everyone's reward and starts the next one. That only works once Squad Battles is open.</p>
    <div class="sq-btns"><button class="tc-btn" data-end>End the season</button></div>
    <p class="muted small">To see how the tiers come out, you can fill the ranking with made-up battles between everyone's real teams. ${D.ranked ? `${D.ranked} people are in it now.` : 'It\'s empty now.'}</p>
    <div class="sq-btns"><button class="tc-btn" data-sim>Everyone plays 5</button>${D.ranked ? '<button class="tc-btn" data-clear>Empty the ranking</button>' : ''}</div>`;
  const f = at.querySelector('form');
  f.addEventListener('submit', e => { e.preventDefault(); run(f.querySelector('button'), 'super_squad_season', { p_name: f.name.value, p_ends: f.ends.value || null }, 'Season saved'); });
  const again = async () => { const { data } = await sb.rpc('super_squad_setup'); if (data && box.isConnected) { D.ranked = data.ranked; D.season = data.season; season(); } };
  at.querySelector('[data-sim]').addEventListener('click', async e => { if (await run(e.currentTarget, 'super_squad_sim', { p_rounds: 5 }, 'Played. Have a look at the Ranking tab.')) again(); });
  at.querySelector('[data-clear]')?.addEventListener('click', async e => { const b = e.currentTarget; if (confirm('Empty the ranking?') && await run(b, 'super_squad_clear', {}, 'Ranking emptied')) again(); });
  at.querySelector('[data-end]').addEventListener('click', async e => {
    const b = e.currentTarget, next = prompt(`End ${s.name} now and pay everyone's reward? This can't be undone.\n\nName of the next season:`);
    if (!next) return;
    const r = await run(b, 'super_squad_season_end', { p_next: next });
    if (r) { toast(`Season over. ${r.paid} ${r.paid === 1 ? 'person was' : 'people were'} paid.`, false); again(); }
  });
}

function tiers() {
  const at = box.querySelector('[data-tiers]');
  at.innerHTML = `<form class="sq-form"><table class="sq-table sq-edit"><thead><tr><th>Tier</th><th>From</th><th>Tokens</th><th>Packs</th></tr></thead><tbody>
    ${[...D.tiers].reverse().map(t => `<tr data-pos="${t.pos}"><td>${kit.badge(t.tier)}</td><td><input type="number" aria-label="${esc(t.tier)} starts at" name="from" min="0" max="3000" required value="${t.from_rating}"${t.pos === 1 ? ' readonly' : ''}></td>
      <td><input type="number" aria-label="${esc(t.tier)} tokens" name="tokens" min="0" max="5000" required value="${t.tokens}"></td>
      <td><input type="number" aria-label="${esc(t.tier)} packs" name="packs" min="0" max="10" required value="${t.packs}"><select aria-label="${esc(t.tier)} pack" name="pack">${PAYS.map(p => `<option value="${p}"${p === t.pack ? ' selected' : ''}>${esc(packName(p).replace(/ pack$/, ''))}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
    <div class="sq-btns"><button class="tc-btn" type="submit">Save tiers</button></div></form>`;
  const f = at.querySelector('form');
  f.addEventListener('submit', e => {
    e.preventDefault();
    const rows = [...f.querySelectorAll('[data-pos]')].map(r => { const v = n => r.querySelector(`[name=${n}]`).value, packs = Number(v('packs')); return { pos: Number(r.dataset.pos), from_rating: Number(v('from')), tokens: Number(v('tokens')), pack: packs ? v('pack') : null, packs }; });
    run(f.querySelector('[type=submit]'), 'super_squad_tiers', { p_tiers: rows }, 'Tiers saved');
  });
}

// ----------------------------------------------------------- test battle

function battle() {
  const at = box.querySelector('[data-battle]');
  if (T.people?.length > 1) { T.home ||= T.people[0].id; T.away ||= T.people[1].id; }
  const opts = on => (T.people || []).map(p => `<option value="${p.id}"${p.id === on ? ' selected' : ''}>${esc(p.name)} (${p.rating})${p.set ? '' : ' *'}</option>`).join('');
  at.innerHTML = `<p class="muted small">Plays one battle and then 100 more to see how often the home team wins. * hasn't set their own team, so their best six play. It doesn't count for anything.</p>
    ${T.people ? `<div class="sq-test"><label>Home <select data-home>${opts(T.home)}</select></label><label>Away <select data-away>${opts(T.away)}</select></label>
      <button class="tc-btn gold" data-test>Play</button></div>` : '<p class="muted small">Working out everyone\'s team…</p>'}
    ${T.res ? sheet(T.res) : ''}`;
  at.querySelector('[data-home]')?.addEventListener('change', e => { T.home = e.target.value; });
  at.querySelector('[data-away]')?.addEventListener('change', e => { T.away = e.target.value; });
  at.querySelector('[data-test]')?.addEventListener('click', async e => {
    const ids = [T.home, T.away];
    if (ids[0] === ids[1]) { toast('Pick two different people'); return; }
    const r = await run(e.currentTarget, 'super_squad_test', { p_home: ids[0], p_away: ids[1], p_runs: 100 });
    if (r) { T.res = { ...r, ids }; if (box.isConnected) battle(); }
  });
}

function sheet(r) {
  const g = r.game, h = r.home, a = r.away, who = id => T.people.find(p => p.id === id)?.name || '?';
  const side = (t, name) => `<div><b>${esc(name)}</b><span class="sq-type">Rated ${t.rating}</span></div>`;
  return `<section class="sq-sheet">
    <header>${side(h, who(r.ids[0]))}<strong>${g.for}–${g.against}</strong>${side(a, who(r.ids[1]))}</header>
    ${h.venue ? `<p class="sq-type">At ${esc(h.venue.name)}${h.venue.prestige ? ` (${prestigeName(h.venue.prestige)})` : ''}: ${kit.buff(h.venue)}</p>` : '<p class="sq-type">No home venue</p>'}
    ${matchRows(g.matches, h.cards, a.cards)}
    <p class="sq-pct">The home team wins <b>${r.home_pct}%</b> of the time (${r.runs} battles).</p>
  </section>`;
}
