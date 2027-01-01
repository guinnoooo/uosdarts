// Squad Battles: set a team of six from your own cards, and a Location card to
// play at home. The database rates the cards and plays the battles
// (_squad_game). A card's rating is only sent for your own, to pick a team
// with; anyone else's team only comes with its team rating. So far this is the team page, with a test battle for super
// admins at the bottom.
//
// Only loaded on /cards/squad-battles/, with its own stylesheet.

import { sb, esc, toast } from '../db.js';
import { KINDS, KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, cardHTML, cardFace, prestigeName } from '../cards.js';
import { holdPage } from '../hold-page.js';

let S = null;       // the team, from squad_state
let ctx = null;
let panel = null;
let mine = null;    // the cards that can be picked, from squad_cards
let busy = false;
let T = { people: null, home: '', away: '', res: null, running: false };   // the test battle

const typeName = c => `${(c.kind === 'refractor' ? REFRACTOR_TIERS[(c.info || {}).tier]?.label
  : c.kind === 'gem' && GEM_TIERS[(c.info || {}).tier] ? `${GEM_TIERS[c.info.tier].label} Gem` : '') || KIND_LABEL[c.kind] || c.kind}${c.prestige ? ` · ${prestigeName(c.prestige)}` : ''}`;
const last = n => n.split(' ').slice(-1)[0];
const names = cs => (cs.length === 1 ? cs[0].name : `${cs.slice(0, -1).map(c => last(c.name)).join(', ')} & ${last(cs[cs.length - 1].name)}`);
// A card fitted to a width: Moments and Locations lie on their side.
const fit = (c, w) => cardHTML(c, ctx, cardFace(c, ctx).land ? w / 420 : w / 300);

export async function drawSquads(el, context) {
  panel = el;
  ctx = context;
  panel.innerHTML = '<p class="muted">Loading your team…</p>';
  const { data, error } = await sb.rpc('squad_state');
  if (error) { panel.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
  S = data;
  render();
  if (S.super) {
    const { data: people } = await sb.rpc('super_squad_people');
    T.people = people || [];
    render();
  }
}

function render() {
  const w = Math.min(132, Math.floor((panel.clientWidth - 40) / 3)), full = S.slots.every(Boolean);
  panel.innerHTML = `<div class="sq" style="--w: ${w}px">
    ${!S.live ? '<p class="tc-lab-note">Not open yet: only super admins can see this page.</p>' : ''}
    <div class="sq-head"><div><h2>Your team</h2><p class="muted small">${!full ? 'You need six different players to play.' : S.own ? 'Tap a card to change it.' : 'These are your best six, and change as you get better cards. Tap one to set your own team.'}</p></div>
      ${S.rating ? `<div class="sq-rating"><b>${S.rating}</b><span>Rating</span></div>` : ''}</div>
    <ol class="sq-six">${S.slots.map((c, i) => `<li><button class="tc-reset" data-slot="${i}" aria-label="${c ? `Change ${esc(c.name)}` : `Pick ${i ? `player ${i + 1}` : 'your captain'}`}">
      <span class="sq-card tc-still">${c ? fit(c, w) : '<span class="sq-blank">+</span>'}</span>
      ${c ? `<strong class="sq-ovr">${c.ovr}</strong>` : ''}<b>${c ? esc(c.name) : i ? `Player ${i + 1}` : 'Captain'}</b>
      <span class="sq-type">${c ? `${i ? '' : 'Captain · '}${esc(typeName(c))}${c.auto ? '<br><em>Filling in</em>' : ''}` : 'Empty'}</span></button></li>`).join('')}</ol>
    <h3 class="cn-sub">Home venue</h3>
    <button class="tc-reset sq-venue" data-venue>
      <span class="sq-card tc-still">${S.venue ? fit(S.venue, 150) : '<span class="sq-blank land">+</span>'}</span>
      <span>${S.venue ? `<b>${esc(S.venue.name)}${S.venue.prestige ? ` · ${prestigeName(S.venue.prestige)}` : ''}</b>${buff(S.venue)}` : '<b>No venue set</b><span class="sq-type">Pick one of your Location cards. Without one, your team gets no help at home.</span>'}</span>
    </button>
    <div class="sq-btns">${S.own ? '<button class="tc-btn" data-auto>Use my best six</button>' : ''}</div>
    ${S.slots.some(c => c?.auto) ? '<p class="muted small">You left a place empty or no longer have its card, so your best spare player is filling in.</p>' : ''}
    <h3 class="cn-sub">How it works</h3>
    <ul class="sq-rules">
      <li>A battle is two trebles, three doubles and six singles. First to six wins.</li>
      <li>Your order matters: 1, 2 and 3 play a treble, then 4, 5 and 6. Doubles are 1 and 2, 3 and 4, 5 and 6.</li>
      <li>Rarer cards play better, and so do prestiged ones.</li>
      <li>Your venue only helps at home. Prestige it to make it stronger.</li>
      <li>If you sell or trade a card in your team, your best spare player fills in.</li>
    </ul>
    ${S.super ? testView() : ''}
  </div>`;
  wire();
}

const buff = v => { const b = S.venues[v.id] || {}; return `<span class="sq-type"><em>${esc(b.title || '')}</em> ${esc(b.blurb || '')}</span>`; };

async function save(slots, venue) {
  if (busy) return;
  busy = true;
  const { data, error } = await sb.rpc('squad_save', { p_slots: slots, p_venue: venue });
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
  const held = holdPage();
  const close = () => { held(); near.disconnect(); box.remove(); panel.querySelector(venue ? '[data-venue]' : `[data-slot="${slot}"]`)?.focus({ preventScroll: true }); };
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
      || `<p class="muted">${venue ? 'You don\'t have any Location cards yet. They come in every pack.' : 'No cards like that.'}</p>`;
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
    if (b?.dataset.at != null) { const at = Number(b.dataset.at); [slots[slot], slots[at]] = [slots[at], slots[slot]]; } else slots[slot] = id;
    save(slots, S.venue?.pull ?? null);
  });
  box.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(box);
  box.querySelector('[data-close]').focus({ preventScroll: true });
}

// ------------------------------------------------------------ test battle

function testView() {
  const opts = on => (T.people || []).map(p => `<option value="${p.id}"${p.id === on ? ' selected' : ''}>${esc(p.name)} (${p.rating})${p.set ? '' : ' *'}</option>`).join('');
  return `<h3 class="cn-sub">Test battle</h3>
    <p class="muted small">Only super admins see this. Plays one battle and then 100 more to see how often the home team wins. * hasn't set their own team, so their best six play.</p>
    ${T.people ? `<div class="sq-test"><label>Home <select data-home>${opts(T.home)}</select></label><label>Away <select data-away>${opts(T.away)}</select></label>
      <button class="tc-btn gold" data-test${T.running ? ' disabled' : ''}>${T.running ? 'Playing…' : 'Play'}</button></div>` : '<p class="muted small">Working out everyone\'s team…</p>'}
    ${T.res ? sheet(T.res) : ''}`;
}

function sheet(r) {
  const g = r.game, h = r.home, a = r.away, who = id => T.people.find(p => p.id === id)?.name || '?';
  const side = (t, name) => `<div><b>${esc(name)}</b><span class="sq-type">Rated ${t.rating}</span></div>`;
  return `<section class="sq-sheet">
    <header>${side(h, who(r.ids[0]))}<strong>${g.for}–${g.against}</strong>${side(a, who(r.ids[1]))}</header>
    ${h.venue ? `<p class="sq-type">At ${esc(h.venue.name)}${h.venue.prestige ? ` (${prestigeName(h.venue.prestige)})` : ''}: ${buff(h.venue)}</p>` : '<p class="sq-type">No home venue</p>'}
    <ol>${g.matches.map((x, i) => `${x.kind !== g.matches[i - 1]?.kind ? `<li class="head">${x.kind}</li>` : ''}<li class="${x.for === 2 ? 'won' : 'lost'}">
      <span>${esc(names(h.cards.slice(x.from, x.to)))}<small>${x.avg[0]}</small></span><b>${x.for}–${x.against}</b><span>${esc(names(a.cards.slice(x.from, x.to)))}<small>${x.avg[1]}</small></span></li>`).join('')}</ol>
    <p class="sq-pct">The home team wins <b>${r.home_pct}%</b> of the time (${r.runs} battles).</p>
  </section>`;
}

// ------------------------------------------------------------ buttons

function wire() {
  const on = (sel, fn) => panel.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
  on('[data-slot]', b => pick(Number(b.dataset.slot)));
  on('[data-venue]', () => pick('venue'));
  on('[data-auto]', async () => {
    if (!confirm('Replace your team with your best six? It then changes by itself as you get better cards.')) return;
    const { data, error } = await sb.rpc('squad_auto');
    if (error) { toast(error.message); return; }
    S = data;
    render();
  });
  const home = panel.querySelector('[data-home]'), away = panel.querySelector('[data-away]');
  if (!home) return;
  if (!T.away && T.people[1]) { T.away = T.people[1].id; away.value = T.away; }
  T.home = home.value;
  T.away = away.value;
  home.addEventListener('change', () => { T.home = home.value; });
  away.addEventListener('change', () => { T.away = away.value; });
  on('[data-test]', async () => {
    if (T.home === T.away) { toast('Pick two different people'); return; }
    T.running = true;
    render();
    const ids = [T.home, T.away], { data, error } = await sb.rpc('super_squad_test', { p_home: ids[0], p_away: ids[1], p_runs: 100 });
    T.running = false;
    if (error) toast(error.message); else T.res = { ...data, ids };
    render();
  });
}
