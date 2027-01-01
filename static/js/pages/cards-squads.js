// Squad Battles: set a team of six from your own cards, and a Location card to
// play at home, and choose who plays where. The database rates the cards and
// plays the battles (_squad_game). A card's rating is only sent for your own,
// to pick a team with; anyone else's team only comes with its team rating.
// The tabs are playing (cards-squads-battle.js), the team, the ranking, and
// for super admins a setup page (cards-squads-setup.js).
//
// Only loaded on /cards/squad-battles/, with its own stylesheet.

import { sb, esc, toast } from '../db.js';
import { KINDS, KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, packName, prestigeName } from '../cards.js';
import { holdPage } from '../hold-page.js';
import { tierBadge } from '../squad-badges.js';
import { helpBtn, wireHelp } from '../help.js';
import { openTour, seenTour } from './cards-squads-tour.js';

let S = null;       // the team, from squad_state
let ctx = null;
let panel = null;
let mine = null;    // the cards that can be picked, from squad_cards
let busy = false;
let tab = 'battle';
let left = null;    // stops a battle playing out when its tab is left
let held = null;    // the place tapped in the lineup, waiting for who to swap with: { k, at }

// The matches, in the order they're played: which players of each group.
const GROUPS = [['t', 'Treble', 3], ['d', 'Double', 2], ['s', 'Single', 1]];

const typeName = c => `${(c.kind === 'refractor' ? REFRACTOR_TIERS[(c.info || {}).tier]?.label
  : c.kind === 'gem' && GEM_TIERS[(c.info || {}).tier] ? `${GEM_TIERS[c.info.tier].label} Gem` : '') || KIND_LABEL[c.kind] || c.kind}${c.prestige ? ` · ${prestigeName(c.prestige)}` : ''}`;
// A card fitted to a width: Moments and Locations lie on their side.
const fit = (c, w) => cardHTML(c, ctx, cardFace(c, ctx).land ? w / 420 : w / 300);

const fmt = n => Number(n).toLocaleString('en-GB');
// What ranked battles pay, as set in Setup.
const payLine = () => { const p = S?.pay; return p?.most ? [`Ranked battles pay ${fmt(p.win)} tokens for a win and ${fmt(p.lose)} for a loss, plus ${fmt(p.first)} for your first each day. Half after your first ${p.most} each day.`] : []; };
const HELP = {
  get battle() { return ['Battles', ['You throw your side\'s finishes. The rest is played for you.', 'First to six matches, each the best of three legs.', 'The numbers are the points you\'d win or lose. Beating a better team pays more.', 'You can play each person once a day. Friendlies are unlimited.', 'You have a day to finish a battle.', ...payLine()], { label: 'Watch the tutorial', go: () => openTour({ slots: S.slots, fit, feel: S.feel }) }]; },
  team: ['Your team', ['Rarer and prestiged cards play better.', 'Until you change it, your best six play.', 'If you sell a card, your best spare steps in.']],
  lineup: ['Who plays where', ['Everyone plays one treble, one double and one single.', 'People can\'t see this before they play you.']],
  venue: ['Home venue', ['It helps when someone plays you, not when you play them.', 'Prestige it for a bigger boost.', '▲ marks the players it helps.']],
  rank: ['Ranking', ['Everyone starts on 1,000.', 'Your first ten battles count double.', 'It also moves when someone plays you, by half as much.', 'You can play anyone within 350 points.', 'Next season starts halfway back to 1,000.']],
  season: ['Seasons', ['The end date is only for show. The season ends when you press the button.', 'That pays everyone and starts the next one.', 'Opening it for the first time clears the test ranking. Closing and opening again doesn\'t.', 'Made-up battles use everyone\'s real teams, to see how the tiers come out.']],
  tests: ['Test battles', ['Nothing here counts.', 'Cards play in order: 1 to 3 and 4 to 6 in trebles, then in pairs.', 'If you play it yourself, you\'re the away team.']],
  form: ['Finishing', ['How often each person hits a double, and how often someone decent would with their cards.', 'Red means it looks too good to be true. Check before you end the season.']],
  groups: ['Groups', ['Who the franny team and alumni venues help.']],
  venues: ['Venues', ['Tap one to change it. They only help the home team.', 'Try it plays 600 battles between equal teams.']],
};

export async function drawSquads(el, context) {
  panel = el;
  ctx = context;
  panel.innerHTML = '<p class="muted">Loading your team…</p>';
  const { data, error } = await sb.rpc('squad_state');
  if (error) { panel.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  S = data;
  wireHelp(panel, HELP);
  show();
  if (!seenTour()) openTour({ slots: S.slots, fit, feel: S.feel });
}

// The tabs, and whichever of them is open.
function show() {
  left?.();
  left = null;
  const tabs = [['battle', 'Battle'], ['team', 'Team'], ['rank', 'Ranking'], ...(S.super ? [['setup', 'Setup']] : [])];
  panel.innerHTML = `<div class="sq">
    ${!S.live ? '<p class="tc-lab-note">Super admins only</p>' : ''}
    <div class="tc-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" data-tab="${k}" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>
    <div data-body></div></div>`;
  panel.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { if (tab !== b.dataset.tab) { tab = b.dataset.tab; show(); } }));
  const body = panel.querySelector('[data-body]');
  if (tab === 'battle') battle(body);
  else if (tab === 'rank') ranking(body);
  else if (tab === 'setup') setup(body);
  else render();
}

function render() {
  const body = panel.querySelector('[data-body]');
  if (!body || tab !== 'team') return;
  const w = Math.min(132, Math.floor((panel.clientWidth - 40) / 3)), full = S.slots.every(Boolean);
  held = null;
  body.style.setProperty('--w', `${w}px`);
  body.innerHTML = `
    <div class="sq-head"><div><h2>Your team ${helpBtn('team')}</h2><p class="muted small">${full ? 'Tap a card to change it' : 'Pick six different players'}</p></div>
      ${S.rating ? `<div class="sq-rating"><b>${S.rating}</b><span>Rating</span></div>` : ''}</div>
    <ol class="sq-six">${S.slots.map((c, i) => `<li><button class="tc-reset" data-slot="${i}" aria-label="${c ? `Change ${esc(c.name)}` : `Pick ${i ? `player ${i + 1}` : 'your captain'}`}">
      <span class="sq-card tc-still">${c ? fit(c, w) : '<span class="sq-blank">+</span>'}</span>
      ${c ? `<strong class="sq-ovr">${c.ovr}${S.helped?.includes(i + 1) ? '<i>▲</i>' : ''}</strong>` : ''}<b>${c ? esc(c.name) : i ? `Player ${i + 1}` : 'Captain'}</b>
      <span class="sq-type">${c ? `${i ? '' : 'Captain · '}${esc(typeName(c))}${c.auto ? '<br><em>Filling in</em>' : ''}` : 'Empty'}</span></button></li>`).join('')}</ol>
    ${full ? `<h3 class="cn-sub">Who plays where ${helpBtn('lineup')}</h3><div data-lineup></div>` : ''}
    <h3 class="cn-sub">Home venue ${helpBtn('venue')}</h3>
    <button class="tc-reset sq-venue" data-venue>
      <span class="sq-card tc-still">${S.venue ? fit(S.venue, 150) : '<span class="sq-blank land">+</span>'}</span>
      <span>${S.venue ? `<b>${esc(S.venue.name)}${S.venue.prestige ? ` · ${prestigeName(S.venue.prestige)}` : ''}</b>${buff(S.venue)}` : '<b>No venue set</b><span class="sq-type">Pick a Location card</span>'}</span>
    </button>
    ${S.helped ? `<p class="muted small">${S.helped.length ? `▲ Helps ${S.helped.length} of your players` : 'Helps nobody in your team'}</p>` : ''}
    <div class="sq-btns">${S.own ? '<button class="tc-btn" data-auto>Use my best six</button>' : ''}</div>
`;
  if (full) lineup();
  const on = (sel, fn) => body.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
  on('[data-slot]', b => pick(Number(b.dataset.slot)));
  on('[data-venue]', () => pick('venue'));
  on('[data-auto]', async () => {
    if (busy || !confirm('Replace your team with your best six?')) return;
    const { data, error } = await sb.rpc('squad_auto');
    if (error) { toast(error.message); return; }
    S = data;
    render();
  });
}

// ------------------------------------------------------- who plays where

// Everyone is in each group once, so the only move is two people in the same
// group swapping: tap one, then the other.
function lineup() {
  const box = panel.querySelector('[data-lineup]');
  if (!box) return;
  const inOrder = GROUPS.every(([k]) => S.lineup[k].every((n, i) => n === i + 1));
  box.innerHTML = `<p class="muted small" aria-live="polite">${held ? `Swap ${esc(S.slots[S.lineup[held.k][held.at] - 1].name)} with…` : 'Tap two to swap'}</p>
    ${GROUPS.map(([k, name, n]) => `<div class="sq-group"><h4>${name}s</h4><div class="sq-matches ${k}">${Array.from({ length: 6 / n }, (_, m) => `<div class="sq-match"><span class="sq-type">${name} ${m + 1}</span>
      ${S.lineup[k].slice(m * n, m * n + n).map((who, i) => { const at = m * n + i, c = S.slots[who - 1], on = held?.k === k && held.at === at;
        return `<button class="tc-reset sq-seat${on ? ' on' : ''}" data-seat="${k}|${at}" aria-pressed="${on}"${held && held.k !== k ? ' disabled' : ''}><b>${esc(c.name)}</b><strong>${c.ovr}</strong></button>`; }).join('')}</div>`).join('')}</div></div>`).join('')}
    ${inOrder ? '' : '<button class="tc-linkbtn" data-order>Reset order</button>'}`;
  box.querySelectorAll('[data-seat]').forEach(b => b.addEventListener('click', () => {
    const [k, i] = b.dataset.seat.split('|'), at = Number(i);
    if (!held) held = { k, at };
    else {
      const row = [...S.lineup[k]], from = held.at;
      held = null;
      if (from !== at) { [row[from], row[at]] = [row[at], row[from]]; arrange({ ...S.lineup, [k]: row }); return; }
    }
    lineup();
    box.querySelector(`[data-seat="${k}|${at}"]`).focus({ preventScroll: true });
  }));
  box.querySelector('[data-order]')?.addEventListener('click', () => arrange(Object.fromEntries(GROUPS.map(([k]) => [k, [1, 2, 3, 4, 5, 6]]))));
}

// Shows the change straight away and puts it back if it doesn't save.
async function arrange(next) {
  if (busy) { lineup(); return; }
  const was = S.lineup, own = S.own;
  S.lineup = next;
  lineup();
  busy = true;
  const { data, error } = await sb.rpc('squad_save', { p_slots: pulls(), p_venue: S.venue?.pull ?? null, p_lineup: next });
  busy = false;
  if (error) { S.lineup = was; toast(error.message); lineup(); return; }
  S = data;
  // Setting the lineup of the default team makes it their own.
  if (own) lineup(); else render();
}

// --------------------------------------------------------------- ranking

const num = n => Number(n).toLocaleString('en-GB');
const reward = t => [t.tokens ? `${num(t.tokens)} tokens` : '', t.pack ? `${t.packs > 1 ? t.packs : 'a'} ${packName(t.pack)}${t.packs > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ') || 'Nothing';
const badge = (t, first) => `<span class="sq-tier">${tierBadge(first ? 'top' : t, 34)}${first ? 'Rank 1' : esc(t)}</span>`;

async function ranking(body) {
  body.innerHTML = '<p class="muted">Loading the ranking…</p>';
  const { data: d, error } = await sb.rpc('squad_ranking');
  if (!body.isConnected) return;
  if (error) { body.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  const me = d.me, left = d.placing - (me?.played || 0), up = me?.tier && d.tiers.filter(t => t.from != null)[d.tiers.filter(t => t.from != null).findIndex(t => t.tier === me.tier) - 1];
  body.innerHTML = `
    <div class="sq-head"><div><h2>${esc(d.name)} ${helpBtn('rank')}</h2>${d.ends_on ? `<p class="muted small">Ends ${new Date(`${d.ends_on}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</p>` : ''}</div>
      ${me ? `<div class="sq-rating"><b>${num(me.rating)}</b><span>Rating</span></div>` : ''}</div>
    <p class="sq-me">${tierBadge(me?.place === 1 ? 'top' : me?.tier, 104)}${me?.tier ? `<span><b>${me.place === 1 ? 'Rank 1' : esc(me.tier)}</b><br>${ordinal(me.place)} of ${d.table.length} · won ${me.won} of ${me.played}${up ? ` · ${num(up.from - me.rating)} to ${esc(up.tier)}` : ''}</span>`
      : `<span><b>${left}</b> ${me?.played ? 'more ' : ''}battle${left === 1 ? '' : 's'} to get a tier</span>`}</p>
    ${d.last ? `<p class="muted small">${esc(d.last.name)}: ${ordinal(d.last.place)}, ${esc(d.last.tier)}. You won ${esc([d.last.reward, d.last.reward.top].filter(Boolean).map(reward).join(', plus '))}.</p>` : ''}
    <h3 class="cn-sub">Tiers</h3>
    <table class="sq-table"><thead><tr><th>Tier</th><th>Rating</th><th>Reward</th><th class="n">People</th></tr></thead>
      <tbody>${d.tiers.map(t => `<tr${t.tier === me?.tier || (t.from == null && me?.place === 1) ? ' class="me"' : ''}><td>${badge(t.tier, t.from == null)}</td><td>${t.from ? `${num(t.from)}+` : t.from === 0 ? 'Below' : '1st'}</td><td>${t.from == null ? 'Extra: ' : ''}${esc(reward(t))}</td><td class="n">${t.people}</td></tr>`).join('')}</tbody></table>
    <h3 class="cn-sub">Ranking</h3>
    ${d.table.length ? `<table class="sq-table"><thead><tr><th class="n">#</th><th>Name</th><th>Tier</th><th class="n">Won</th><th class="n">Rating</th></tr></thead>
      <tbody>${d.table.map(x => `<tr${x.me ? ' class="me"' : ''}><td class="n">${x.place}</td><td>${esc(x.name)}</td><td>${badge(x.tier, x.place === 1)}</td><td class="n">${x.won}/${x.played}</td><td class="n">${num(x.rating)}</td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">Nobody ranked yet</p>`}
    ${d.placing_now?.length ? `<h3 class="cn-sub">Still placing</h3>
    <table class="sq-table"><thead><tr><th>Name</th><th class="n">Played</th><th class="n">Won</th><th class="n">Rating</th></tr></thead>
      <tbody>${d.placing_now.map(x => `<tr${x.me ? ' class="me"' : ''}><td>${esc(x.name)}</td><td class="n">${x.played}/${d.placing}</td><td class="n">${x.won}</td><td class="n">${num(x.rating)}</td></tr>`).join('')}</tbody></table>` : ''}
`;
}
const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;

async function battle(body) {
  body.innerHTML = '<p class="muted">Loading…</p>';
  const { drawBattle, leave } = await import('./cards-squads-battle.js');
  if (!body.isConnected || tab !== 'battle') return;
  left = leave;
  drawBattle(body, { fit, buff, tierBadge, helpBtn });
}

// Only super admins load this.
async function setup(body) {
  body.innerHTML = '<p class="muted">Loading…</p>';
  const { drawSetup } = await import('./cards-squads-setup.js');
  if (body.isConnected) drawSetup(body, { fit, badge, buff, helpBtn, play: () => { tab = 'battle'; show(); }, redraw: show, refresh: async () => { const { data } = await sb.rpc('squad_state'); if (data) S = data; } });
}

const buff = v => { const b = S.venues[v.id] || {}; return `<span class="sq-type">${b.title ? `<em>${esc(b.title)}</em> ${esc(b.blurb)}` : 'No buff'}</span>`; };

async function save(slots, venue, order = S.lineup) {
  if (busy) return;
  busy = true;
  const { data, error } = await sb.rpc('squad_save', { p_slots: slots, p_venue: venue, p_lineup: order });
  busy = false;
  if (error) { toast(error.message); return; }
  S = data;
  render();
}
// What's set in each place. Someone filling in isn't set, so they can change.
const pulls = () => S.slots.map(c => (c && !c.auto ? c.pull : null));

// ------------------------------------------------------------ picking a card

// slot is a place in the team, or 'venue'.
async function pick(slot) {
  if (!mine) {
    const { data, error } = await sb.rpc('squad_cards');
    if (error) { toast(error.message); return; }
    mine = data;   // best first
  }
  const venue = slot === 'venue', now = venue ? S.venue : S.slots[slot];
  const box = document.createElement('div');
  box.className = 'tt-modal tc-scope sq-modal';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', venue ? 'Pick a venue' : 'Pick a player');
  box.innerHTML = `<div class="sq-pick"><div class="sq-pickbar"><b>${venue ? 'Home venue' : slot ? `Player ${slot + 1}` : 'Captain'}</b>
      ${now && !now.auto ? '<button class="tc-btn small" data-out>Take out</button>' : ''}<button class="tc-btn small" data-close>Close</button></div>
    ${venue ? '' : `<div class="sq-filter"><input type="search" placeholder="Search for a player" aria-label="Search for a player" data-find>
      <select data-kind aria-label="Card type"><option value="">All cards</option>${KINDS.filter(k => mine.cards.some(c => c.kind === k)).map(k => `<option value="${k}">${esc(KIND_LABEL[k] || k)}</option>`).join('')}</select></div>`}
    <div class="sq-list${venue ? ' land' : ''}" data-list></div></div>`;
  const letGo = holdPage();
  const close = () => { letGo(); near.disconnect(); box.remove(); panel.querySelector(venue ? '[data-venue]' : `[data-slot="${slot}"]`)?.focus({ preventScroll: true }); };
  const list = box.querySelector('[data-list]');
  // Only the cards on or near the screen are drawn. A whole collection of
  // them, each with its photo and foil, is more than a phone has memory for.
  const near = new IntersectionObserver(seen => seen.forEach(e => {
    const c = e.isIntersecting && (venue ? mine.venues : mine.cards).find(x => x.pull === Number(e.target.parentElement.dataset.pull));
    e.target.innerHTML = c ? fit(c, venue ? 132 : 92) : '';
  }), { root: list, rootMargin: '250px 0px' });
  let most = 48;
  const fill = () => {
    const find = (box.querySelector('[data-find]')?.value || '').trim().toLowerCase(), kind = box.querySelector('[data-kind]')?.value;
    const all = venue ? mine.venues : mine.cards.filter(c => (!find || c.name.toLowerCase().includes(find)) && (!kind || c.kind === kind));
    list.innerHTML = all.slice(0, most).map(c => {
      // A player who's already in the team can only be picked as another card
      // of theirs for the same place; picking the card itself swaps the two.
      const at = venue ? -1 : S.slots.findIndex(x => x && !x.auto && x.player_slug === c.player_slug);
      const same = at >= 0 && S.slots[at].id === c.id && S.slots[at].prestige === c.prestige, off = at >= 0 && at !== slot && !same;
      return `<button class="tc-reset" data-pull="${c.pull}"${same ? ` data-at="${at}"` : ''}${off || (same && at === slot) || (venue && S.venue?.pull === c.pull) ? ' disabled' : ''}>
        <span class="sq-card tc-still" data-draw></span>${venue ? '' : `<strong class="sq-ovr">${c.ovr}</strong>`}<b>${esc(c.name)}</b>
        ${venue ? buff(c) : `<span class="sq-type">${esc(typeName(c))}${at >= 0 ? `<br>${at === slot && same ? 'Here now' : same ? `Swap with place ${at + 1}` : at === slot ? '' : 'Already in your team'}` : ''}</span>`}</button>`;
    }).join('') + (all.length > most ? `<button class="tc-btn small sq-more" data-more>Show more (${all.length - most} left)</button>` : '')
      || `<p class="muted">${venue ? 'No Location cards yet' : 'No cards like that.'}</p>`;
    near.disconnect();
    list.querySelectorAll('[data-draw]').forEach(x => near.observe(x));
  };
  fill();
  box.querySelector('[data-find]')?.addEventListener('input', () => { most = 48; fill(); });
  box.querySelector('[data-kind]')?.addEventListener('change', () => { most = 48; fill(); });
  box.addEventListener('click', e => {
    if (e.target === box || e.target.closest('[data-close]')) { close(); return; }
    if (e.target.closest('[data-more]')) { most += 48; fill(); return; }
    const out = e.target.closest('[data-out]'), b = e.target.closest('[data-pull]');
    if (!out && !b) return;
    const slots = pulls(), id = b ? Number(b.dataset.pull) : null;
    close();
    if (venue) { save(slots, id); return; }
    let order = S.lineup;
    if (b?.dataset.at != null) {
      // The two change places here but keep the matches they're down for.
      const at = Number(b.dataset.at), swap = { [slot + 1]: at + 1, [at + 1]: slot + 1 };
      [slots[slot], slots[at]] = [slots[at], slots[slot]];
      order = Object.fromEntries(GROUPS.map(([k]) => [k, order[k].map(n => swap[n] || n)]));
    } else slots[slot] = id;
    save(slots, S.venue?.pull ?? null, order);
  });
  box.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(box);
  box.querySelector('[data-close]').focus({ preventScroll: true });
}
