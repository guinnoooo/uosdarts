// Squad Battles setup, for super admins: what each venue does, the season and
// its tiers, filling the ranking with made-up battles to try it, and a test
// battle between any two people. Only loaded when its tab is opened.

import { sb, esc, toast } from '../db.js';
import { packName } from '../cards.js';
import { drawTests } from './cards-squads-test.js';

// What a buff can be: its name here, what its strength is measured in, and
// the line players see unless it's rewritten.
const BUFFS = {
  none: ['No buff', '', ''],
  understudies: ['Understudies play better', 'avg', 'Your Understudies play better'],
  academicals: ['Academicals play better', 'avg', 'Your Academicals play better'],
  slingers: ['Slingers play better', 'avg', 'Your Slingers play better'],
  alumni: ['Alumni play better (not Legends)', 'avg', 'Your alumni play better (not Legends)'],
  drinkers: ['Big Drinkers play better', 'avg', 'Your Big Drinkers play better'],
  legends: ['Legend cards play better', 'avg', 'Your Legend cards play better'],
  best: ['Best 1, 2 or 3 players, by level', 'avg', 'Your best players play better'],
  fed: ['Better in singles, visitors worse', 'avg', 'Your team is better in singles, the visitors worse'],
  kicked: ['Visitor might be kicked out', 'pct', 'One of the visitors might get kicked out'],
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
const UNIT = { avg: 'points on their average', pct: '% more (or fewer) doubles', who: 'which matches' };
const LEVELS = ['Normal', 'Prestige I', 'Prestige II'];
const PAYS = ['standard', 'premium', 'jumbo', 'mythical'];

let D = null, box = null, kit = null;
let edit = null;    // the venue being changed, as it stands in the form

export async function drawSetup(el, tools) {
  box = el;
  kit = tools;
  const { data, error } = await sb.rpc('super_squad_setup');
  if (!box.isConnected) return;
  if (error) { box.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  D = data;
  box.innerHTML = `<div class="sq-btns"><button class="tc-btn${D.live ? '' : ' gold'}" data-live>${D.live ? 'Close Squad Battles' : 'Open to everyone'}</button></div>
    <h3 class="cn-sub">Venues ${kit.helpBtn('venues')}</h3>
    <div class="sq-places" data-venues></div>
    <h3 class="cn-sub">Groups ${kit.helpBtn('groups')}</h3><div data-groups></div>
    <h3 class="cn-sub">Season ${kit.helpBtn('season')}</h3><div data-season></div>
    <h3 class="cn-sub">Finishing ${kit.helpBtn('form')}</h3><div data-form></div>
    <h3 class="cn-sub">Tokens per battle</h3><div data-pay></div>
    <h3 class="cn-sub">Tiers and rewards</h3><div data-tiers></div>
    <h3 class="cn-sub">Test battles ${kit.helpBtn('tests')}</h3><div data-battle></div>`;
  venues(); groups(); season(); tiers(); finishing(); pay();
  box.querySelector('[data-live]').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!confirm(D.live ? 'Close Squad Battles? Nobody will be able to play until you open it again.' : D.opened ? 'Open Squad Battles again?' : 'Open Squad Battles to everyone? This clears the test ranking and starts the season now.')) return;
    if (await run(b, 'super_squad_live', { p_live: !D.live }, D.live ? 'Squad Battles is closed' : 'Squad Battles is open')) { await kit.refresh(); kit.redraw(); }
  });
  drawTests(box.querySelector('[data-battle]'), kit, D.venues);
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
    out.textContent = 'Playing…';
    const r = await run(e.currentTarget, 'super_squad_buff_test', { p_buff: n.buff, p_amount: n.amount, p_who: Number(f.querySelector('[data-many]')?.value ?? 3) });
    if (out.isConnected) out.innerHTML = r ? `Home wins about ${r.map((x, i) => `<b>${x}%</b> (${LEVELS[i]})`).join(', ')}` : '';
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
    <div class="sq-btns"><button class="tc-btn" data-end${D.live ? '' : ' disabled'}>End the season</button></div>
    <p class="muted small">${D.ranked ? `${D.ranked} ${D.ranked === 1 ? 'person' : 'people'} in the ranking` : 'The ranking is empty'}</p>
    ${D.opened ? '' : `<div class="sq-btns"><button class="tc-btn" data-sim>Add 5 made-up battles each</button>${D.ranked ? '<button class="tc-btn" data-clear>Empty it</button>' : ''}</div>`}`;
  const f = at.querySelector('form');
  f.addEventListener('submit', e => { e.preventDefault(); run(f.querySelector('button'), 'super_squad_season', { p_name: f.name.value, p_ends: f.ends.value || null }, 'Season saved'); });
  const again = async () => { const { data } = await sb.rpc('super_squad_setup'); if (data && box.isConnected) { D.ranked = data.ranked; D.season = data.season; season(); } };
  at.querySelector('[data-sim]')?.addEventListener('click', async e => { if (await run(e.currentTarget, 'super_squad_sim', { p_rounds: 5 }, 'Added to the ranking')) again(); });
  at.querySelector('[data-clear]')?.addEventListener('click', async e => { const b = e.currentTarget; if (confirm('Empty the ranking?') && await run(b, 'super_squad_clear', {}, 'Ranking emptied')) again(); });
  at.querySelector('[data-end]').addEventListener('click', async e => {
    const b = e.currentTarget, next = prompt(`End ${s.name} now and pay everyone's reward? This can't be undone.\n\nName of the next season:`);
    if (!next) return;
    const r = await run(b, 'super_squad_season_end', { p_next: next });
    if (r) { toast(`Season over. ${r.paid} ${r.paid === 1 ? 'person was' : 'people were'} paid.`, false); again(); }
  });
}

// What each ranked battle pays.
function pay() {
  const at = box.querySelector('[data-pay]'), p = D.pay, row = (k, t) => `<label>${t} <input type="number" name="${k}" min="0" max="5000" step="1" required value="${p[k]}"></label>`;
  at.innerHTML = `<form class="sq-form sq-inline">${row('first', 'First of the day')}${row('win', 'Win')}${row('lose', 'Loss')}${row('most', 'Full pay battles a day')}<button class="tc-btn" type="submit">Save</button></form>`;
  const f = at.querySelector('form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const r = await run(f.querySelector('button'), 'super_squad_pay', { p_pay: Object.fromEntries(['first', 'win', 'lose', 'most'].map(k => [k, Number(f[k].value)])) }, 'Saved');
    if (r) D.pay = r;
  });
}

// How well people are finishing, the best for their cards first.
async function finishing() {
  const at = box.querySelector('[data-form]'), { data, error } = await sb.rpc('super_squad_form');
  if (!at.isConnected) return;
  at.innerHTML = error ? `<p class="muted small">${esc(error.message)}</p>` : data.length ? `<table class="sq-table"><thead><tr><th>Name</th><th class="n">Doubles hit</th><th class="n">Usual</th><th class="n">Darts</th></tr></thead>
    <tbody>${data.slice(0, 20).map(x => `<tr${x.odd ? ' class="odd"' : ''}><td>${esc(x.name)}</td><td class="n">${x.hit}%</td><td class="n">${x.exp}%</td><td class="n">${x.n}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted small">Nobody has thrown 20 darts at a double yet</p>';
}

function tiers() {
  const at = box.querySelector('[data-tiers]');
  at.innerHTML = `<form class="sq-form"><table class="sq-table sq-edit"><thead><tr><th>Tier</th><th>From</th><th>Tokens</th><th>Packs</th></tr></thead><tbody>
    ${[...D.tiers].reverse().map(t => `<tr data-pos="${t.pos}"><td>${kit.badge(t.tier, t.pos === 7)}</td><td>${t.pos === 7 ? '<span class="sq-type">Bonus for first</span><input type="hidden" name="from" value="">' : `<input type="number" aria-label="${esc(t.tier)} starts at" name="from" min="0" max="3000" required value="${t.from_rating}"${t.pos === 1 ? ' readonly' : ''}>`}</td>
      <td><input type="number" aria-label="${esc(t.tier)} tokens" name="tokens" min="0" max="20000" required value="${t.tokens}"></td>
      <td><input type="number" aria-label="${esc(t.tier)} packs" name="packs" min="0" max="25" required value="${t.packs}"><select aria-label="${esc(t.tier)} pack" name="pack">${PAYS.map(p => `<option value="${p}"${p === t.pack ? ' selected' : ''}>${esc(packName(p).replace(/ pack$/, ''))}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
    <div class="sq-btns"><button class="tc-btn" type="submit">Save tiers</button></div></form>`;
  const f = at.querySelector('form');
  f.addEventListener('submit', e => {
    e.preventDefault();
    const rows = [...f.querySelectorAll('[data-pos]')].map(r => { const v = n => r.querySelector(`[name=${n}]`).value, packs = Number(v('packs')); return { pos: Number(r.dataset.pos), from_rating: Number(v('from')), tokens: Number(v('tokens')), pack: packs ? v('pack') : null, packs }; });
    run(f.querySelector('[type=submit]'), 'super_squad_tiers', { p_tiers: rows }, 'Tiers saved');
  });
}
