// Trading cards trial: your collection. Shows every card in the set, the
// ones you own face up and the rest as gaps, and opens any card large so you
// can tilt it about. Super admins only while the cards are being tested.

import { sb, esc, toast, toUsername, showLoadError } from '../db.js';
import { loadCardImages } from '../card-images.js';
import { navHTML, wireNav, setNavTokens } from '../cards-nav.js';
import { KIND_LABEL, CHASE, loadStats, cardHTML, cardFace, prestigeName, setTilt, rarity, rarityBand, RARITY_BANDS, qsPrice } from '../cards.js';
import { noFilter, filterCards, filterBar, wireFilter, filtering, kindName } from '../card-filter.js';
import { loadOveralls, overallOf, byOverall } from '../card-overall.js';

const app = document.getElementById('app');
const ctx = { stats: {}, owner: '', ovr: {} };
// who: whose collection is showing (null is your own). all: show every card
// face, owned or not, and who owns each one. Both are for super admins.
// show: the cards you have ('mine'), the ones you don't ('missing') or both
// ('set'). f: the search, card type and season (card-filter.js).
const S = { cards: [], show: null, f: noFilter(), who: null, whoName: '', all: false, people: [], qs: {}, sort: 'rare', got: null };
// Rarest first, then the higher prestige, then by name.
const byRarity = (a, b) => rarity(a) - rarity(b) || (b.prestige || 0) - (a.prestige || 0) || a.name.localeCompare(b.name);
// Quick sell mode: tap stacks to pick them, then sell them all at once.
// picked: the card ids picked. keep: hold back one copy of each.
const Q = { on: false, picked: new Set(), keep: true, copies: new Map() };
let isSuper = false;
let myName = '';

async function loadInner() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/collection/'); return; }
  // Everything the page needs at once, rather than one request after another.
  const [{ data: role }, { data: me }, stats, , shop, col, ovr] = await Promise.all([
    sb.rpc('my_admin_role'), sb.rpc('my_account'), loadStats(), loadCardImages(), sb.rpc('card_shop'), sb.rpc('card_collection'), loadOveralls(),
  ]);
  ctx.ovr = ovr;
  isSuper = role === 'super';
  // The name on the card is the account's username, never an email address.
  ctx.owner = myName = String(me?.display_name || toUsername(session.user.email)).split('@')[0];
  S.qs = shop?.data?.quicksell || {};
  ctx.stats = stats;
  if (col.error) throw col.error;
  show(col.data);
  // Only super admins need the list of collectors, and it can arrive after.
  if (isSuper) sb.rpc('super_card_collectors').then(({ data }) => { S.people = data || []; if (!S.who) draw(); });
}

async function refresh() {
  // Copies change whenever the collection does (a sale, a prestige, a pack),
  // so quick sell mode looks them up again.
  Q.copies.clear();
  S.got = null;
  const { data, error } = S.who ? await sb.rpc('super_card_collection', { p_user: S.who }) : await sb.rpc('card_collection');
  if (error) throw error;
  if (S.sort === 'new') await loadGot();
  show(data);
}

// When each card was last got (pulled, traded for or bought), by card id.
// Only fetched once someone sorts by newest.
async function loadGot() {
  if (S.got) return;
  const { data, error } = await sb.rpc('card_got_dates', S.who ? { p_user: S.who } : {});
  if (error) toast(error.message); else S.got = data || {};
}

function show(data) {
  ctx.owner = S.who ? S.whoName : myName;
  S.cards = (data || []).sort(byRarity);
  draw();
}

const SORTS = { rare: 'Rarest first', overall: 'Best overall', new: 'Newest first', copies: 'Most copies', name: 'A to Z' };
// The best prestige level you have of a card, for its overall.
const topLevel = c => (c.levels ? [2, 1, 0].find(i => c.levels[i] > 0) ?? 0 : c.prestige || 0);
// "12/40": how many of some cards are in the collection.
const ratio = list => `${list.filter(c => c.copies > 0).length}/${list.length}`;

function draw() {
  const owned = S.cards.filter(c => c.copies > 0);
  const pulled = owned.reduce((t, c) => t + c.copies, 0);
  const pct = S.cards.length ? Math.round(100 * owned.length / S.cards.length) : 0;
  // Start on the cards you own, once you own any.
  if (S.show === null) S.show = owned.length ? 'mine' : 'set';

  app.innerHTML = `<div class="tc-page tc-scope">
    ${navHTML('collection', { isSuper })}
    <h1 class="cn-title">${S.who ? `${esc(S.whoName)}'s Collection` : 'My Collection'}</h1>
    <div class="tc-colstat"><span>${owned.length} of ${S.cards.length} cards (${pct}%) · ${pulled} in all</span>
      ${S.who ? '' : `<span class="tc-colbtns"><button class="tc-linkbtn" data-dupes>Quick sell duplicates</button><button class="tc-linkbtn" data-qsmode>${Q.on ? 'Leave quick sell mode' : 'Quick sell mode'}</button></span>`}</div>
    <div class="tc-progress" aria-hidden="true"><div style="width: ${pct}%"></div></div>
    ${isSuper ? `<details class="tc-supertools"${S.who || S.all ? ' open' : ''}><summary>Super admin</summary>
      <label>Collection of <select data-who>
        <option value="">Me</option>
        ${S.people.map(p => `<option value="${esc(p.user_id)}"${p.user_id === S.who ? ' selected' : ''}>${esc(p.display_name || 'Unnamed')} (${p.cards})</option>`).join('')}
      </select></label>
      <label class="tc-check"><input type="checkbox" data-all${S.all ? ' checked' : ''}> Preview every card</label></details>` : ''}
    <div class="tc-own tc-show" role="group" aria-label="Which cards to show">
      ${[['mine', S.who ? 'Theirs' : 'Mine', owned.length], ['missing', 'Missing', S.cards.length - owned.length], ['set', 'Whole set', S.cards.length]].map(([k, name, n]) => `<button class="tc-reset${S.show === k ? ' on' : ''}" data-show="${k}" aria-pressed="${S.show === k}">${name}<span>${n}</span></button>`).join('')}
    </div>
    ${filterBar(S.cards, S.f, { tally: ratio, extra: `<select data-sort aria-label="Sort">${Object.entries(SORTS).map(([k, name]) => `<option value="${k}"${S.sort === k ? ' selected' : ''}>${name}</option>`).join('')}</select>` })}
    <div data-results></div>
  </div>`;
  wireNav(app);

  wireFilter(app, S.f, { typed: results, picked: draw });
  app.querySelector('[data-sort]').addEventListener('change', async e => { S.sort = e.target.value; if (S.sort === 'new') await loadGot(); results(); });
  app.querySelectorAll('[data-show]').forEach(b => b.addEventListener('click', () => { S.show = b.dataset.show; draw(); }));
  app.querySelector('[data-qsmode]')?.addEventListener('click', () => { Q.on = !Q.on; Q.picked.clear(); Q.copies.clear(); if (Q.on) S.show = 'mine'; draw(); });
  app.querySelector('[data-who]')?.addEventListener('change', async e => {
    S.who = e.target.value || null;
    S.whoName = S.who ? (S.people.find(p => p.user_id === S.who)?.display_name || 'Unnamed') : '';
    await refresh();
  });
  app.querySelector('[data-all]')?.addEventListener('change', e => { S.all = e.target.checked; draw(); });
  app.querySelector('[data-dupes]')?.addEventListener('click', quicksellDupes);
  results();
}

// The cards themselves, under the bar. Drawn on its own so typing in the
// search doesn't redraw the box being typed in.
function results() {
  const box = app.querySelector('[data-results]');
  const found = filterCards(S.cards, S.f);
  const shown = found.filter(c => S.all || S.show === 'set' || (S.show === 'mine') === c.copies > 0);
  // Most copies first puts your duplicates at the top; ties keep the usual
  // rarest-first order.
  if (S.sort === 'copies') shown.sort((a, b) => b.copies - a.copies || byRarity(a, b));
  if (S.sort === 'overall') shown.sort((a, b) => byOverall(ctx.ovr, topLevel)(a, b) || byRarity(a, b));
  if (S.sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name) || byRarity(a, b));
  if (S.sort === 'new' && S.got) shown.sort((a, b) => (S.got[b.id] || 0) - (S.got[a.id] || 0) || byRarity(a, b));
  // Rarest first comes in bands (1 of 1s, Ultra rare and so on), each with a
  // heading and how many of it you have.
  const bands = S.sort === 'rare'
    ? RARITY_BANDS.map(([name]) => [name, shown.filter(c => rarityBand(c) === name), found.filter(c => rarityBand(c) === name)]).filter(([, list]) => list.length)
    : [[null, shown, []]];
  // Phones get three small cards a row; tap one to see it large.
  const phone = window.innerWidth < 640;
  const s = phone ? Math.min(0.36, (Math.min(window.innerWidth, 640) - 64) / 3 / 300) : 0.46;
  const they = S.who ? 'they have' : 'you have', some = filtering(S.f);
  const none = some ? (S.show === 'missing' && found.length ? `${S.who ? 'They have' : 'You have'} all of these.` : S.show === 'mine' && found.length ? `${S.who ? 'They don\'t' : 'You don\'t'} have any of these. There ${found.length === 1 ? 'is 1' : `are ${found.length}`} in the whole set.` : 'No cards match that.')
    : S.show === 'missing' ? 'Nothing missing. That\'s the whole set.' : S.show === 'mine' ? (S.who ? 'None of these yet.' : 'You have none of these yet. <a href="/cards/packs/">Open a pack</a>, or buy one on the <a href="/cards/market/">market</a>.') : 'No cards here yet.';
  box.innerHTML = `${some ? `<p class="tc-found"><span>${shown.length} card${shown.length === 1 ? '' : 's'}${found.length ? ` · ${they} ${ratio(found)}` : ''}</span><button class="tc-linkbtn" data-clear>Clear search</button></p>` : ''}
    ${shown.length ? bands.map(([name, list, all]) => `${name ? `<h2 class="tc-band">${esc(name)}<span>${ratio(all)}</span></h2>` : ''}<div class="tc-grid tc-still${phone ? ' compact' : ''}">${list.map(c => slot(c, s)).join('')}</div>`).join('') : `<p class="muted">${none}</p>`}
    ${Q.on ? `<div class="tc-qsbar" data-qsbar>
      <span data-qstotal>Tap the stacks to sell</span>
      <label class="tc-check"><input type="checkbox" data-qskeep${Q.keep ? ' checked' : ''}> Keep one of each</label>
      <span class="tc-qsbtns"><button class="tc-btn small" data-qsall>${shown.filter(canPick).every(c => Q.picked.has(c.id)) && shown.some(canPick) ? 'Clear' : 'Pick all shown'}</button>
      <button class="tc-btn gold small" data-qsgo disabled>Sell</button></span>
    </div>` : ''}`;
  box.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => view(S.cards.find(c => c.id === b.dataset.view))));
  box.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.pick;
    if (Q.picked.has(id)) Q.picked.delete(id); else Q.picked.add(id);
    results();
  }));
  box.querySelector('[data-qskeep]')?.addEventListener('change', e => { Q.keep = e.target.checked; tally(); });
  box.querySelector('[data-qsall]')?.addEventListener('click', () => {
    const can = shown.filter(canPick);
    if (can.every(c => Q.picked.has(c.id))) can.forEach(c => Q.picked.delete(c.id));
    else can.forEach(c => Q.picked.add(c.id));
    results();
  });
  box.querySelector('[data-qsgo]')?.addEventListener('click', sellPicked);
  if (Q.on) tally();
  box.querySelector('[data-clear]')?.addEventListener('click', () => { S.f = noFilter(); draw(); });
}

// Quick sell every spare normal Base, Foil and Holo card, keeping one of
// each. The server works out which; this asks first and says what it'll pay.
async function quicksellDupes(e) {
  const b = e.currentTarget;
  b.disabled = true;
  const { data: d, error } = await sb.rpc('card_quicksell_dupes', { p_go: false });
  if (error) { toast(error.message); b.disabled = false; return; }
  if (!d.count) { toast('No spare Base, Foil or Holo cards to sell', false); b.disabled = false; return; }
  const ok = confirm(`Quick sell ${d.count} spare card${d.count === 1 ? '' : 's'} (${d.cards} different Base, Foil and Holo card${d.cards === 1 ? '' : 's'}) for ${Number(d.tokens).toLocaleString('en-GB')} tokens?`
    + '\n\nYou keep one of each. Prestiged cards, free copies and cards on the market aren\'t touched. Sold cards are gone for good.');
  if (!ok) { b.disabled = false; return; }
  const { data: r, error: err } = await sb.rpc('card_quicksell_dupes', { p_go: true });
  if (err) { toast(err.message); b.disabled = false; return; }
  toast(`Sold ${r.sold} card${r.sold === 1 ? '' : 's'} for ${Number(r.tokens).toLocaleString('en-GB')} tokens`, false);
  setNavTokens(r.balance);
  await refresh();
}

// ----------------------------------------------------------- quick sell mode

// A stack can be picked if you own it and its kind can be quick sold.
const canPick = c => c.copies > 0 && qsValue(c, 0) > 0;

// Your copies of a card, fetched once each while picking (and again just
// before selling, and whenever the collection reloads).
function copiesOf(id) {
  if (!Q.copies.has(id)) Q.copies.set(id, sb.rpc('card_my_copies', { p_card: id }).then(({ data }) => data || []));
  return Q.copies.get(id);
}

// The copies of one stack that would be sold: normal copies you own outright
// and haven't listed. Prestiged copies are never sold in bulk. With "keep one"
// on, the lowest numbered copy stays, unless a free or prestiged copy is
// already keeping the card in your collection.
async function toSell(c) {
  const all = await copiesOf(c.id);
  const ok = all.filter(x => !x.gift && !x.listing && !x.prestige).sort((a, b) => (a.serial ?? 1e9) - (b.serial ?? 1e9) || a.id - b.id);
  const kept = all.filter(x => x.gift || x.prestige).length;
  return Q.keep && !kept ? ok.slice(1) : ok;
}

async function picked() {
  const cards = S.cards.filter(c => Q.picked.has(c.id));
  const lists = await Promise.all(cards.map(toSell));
  return cards.map((c, i) => ({ c, go: lists[i], each: qsValue(c, 0) }));
}

// Works out what the picked stacks would sell for and updates the bar.
let tallyRun = 0;
async function tally() {
  const run = ++tallyRun;
  const bar = app.querySelector('[data-qsbar]');
  if (!bar || !Q.picked.size) return;
  bar.querySelector('[data-qstotal]').textContent = 'Adding up…';
  const list = await picked();
  if (run !== tallyRun) return;
  const n = list.reduce((t, x) => t + x.go.length, 0);
  const tokens = list.reduce((t, x) => t + x.go.length * x.each, 0);
  bar.querySelector('[data-qstotal]').innerHTML = `<b>${Q.picked.size}</b> stack${Q.picked.size === 1 ? '' : 's'} · <b>${n}</b> card${n === 1 ? '' : 's'} · <b>${tokens.toLocaleString('en-GB')}</b> tokens`;
  bar.querySelector('[data-qsgo]').disabled = !n;
}

async function sellPicked(e) {
  const b = e.currentTarget;
  b.disabled = true;
  // Look the copies up fresh, so a card used up since it was picked (sold,
  // prestiged, traded) isn't sent and doesn't stop the whole sale.
  Q.copies.clear();
  const list = await picked();
  const go = list.flatMap(x => x.go);
  const tokens = list.reduce((t, x) => t + x.go.length * x.each, 0);
  if (!go.length) { b.disabled = false; return; }
  const stacks = list.filter(x => x.go.length).length;
  const ok = confirm(`Quick sell ${go.length} card${go.length === 1 ? '' : 's'} from ${stacks} stack${stacks === 1 ? '' : 's'} for ${tokens.toLocaleString('en-GB')} tokens?`
    + `\n\n${Q.keep ? 'One of each is kept. ' : ''}Prestiged cards, free copies and cards on the market aren't touched. Sold cards are gone for good.`);
  if (!ok) { b.disabled = false; return; }
  const { data: r, error } = await sb.rpc('card_quicksell', { p_pulls: go.map(x => x.id) });
  if (error) { toast(error.message); Q.copies.clear(); tally(); b.disabled = false; return; }
  toast(`Sold ${r.sold} card${r.sold === 1 ? '' : 's'} for ${Number(r.tokens).toLocaleString('en-GB')} tokens`, false);
  setNavTokens(r.balance);
  Q.picked.clear();
  Q.copies.clear();
  await refresh();
}

// Which one of a player's Stage Winner, Moments or Location cards this is.
const which = c => (c.kind === 'stage-winner' ? (c.info || {}).event : c.kind === 'moments' ? (c.info || {}).title : c.kind === 'location' ? (c.info || {}).town : '') || '';
const label = (c, lvl = c.prestige) => esc(kindName(c)) + (lvl ? ` · ${prestigeName(lvl)}` : '') + (which(c) ? ` · ${esc(which(c))}` : '');
// Kinds that can be prestiged (and the unnumbered Refractor).
const TIERED = ['base', 'xmas', 'foil', 'holo', 'legend', 'stage-winner', 'location', 'full-art'];

const numbers = c => (c.serials || []).map(n => `#${String(n).padStart(2, '0')}`).join(', ');

function slot(c, s) {
  const land = cardFace(c, ctx).land;
  const card = { ...c, serial: (c.serials || [])[0] || null };
  // Super admins can look at every card face, owned or not, with how many
  // have been pulled in all. Tap one to see who owns it.
  if (S.all && !c.copies) {
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset tc-unowned" data-view="${esc(c.id)}" aria-label="Look at ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">${cardHTML(card, ctx, s)}</button>
      <div class="tc-meta"><b>${esc(c.name)}</b><span>${label(c)} · ${c.pulled_total ? `${c.pulled_total} pulled` : 'none pulled'}</span></div>
    </div>`;
  }
  if (c.copies > 0 && Q.on) {
    const on = Q.picked.has(c.id), can = canPick(c);
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset tc-pick${on ? ' on' : ''}" data-pick="${esc(c.id)}" aria-pressed="${on}"${can ? '' : ' disabled'} aria-label="${on ? 'Unpick' : 'Pick'} ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">
        ${cardHTML(card, ctx, s)}${c.copies > 1 ? `<span class="tc-count">×${c.copies}</span>` : ''}
      </button>
      <div class="tc-meta"><b>${esc(c.name)}</b><span>${can ? `${label(c)} · ${qsValue(c, 0).toLocaleString('en-GB')} each` : 'Can\'t be quick sold'}</span></div>
    </div>`;
  }
  if (c.copies > 0) {
    return `<div class="tc-slot${land ? ' wide' : ''}">
      <button class="tc-reset" data-view="${esc(c.id)}" aria-label="Look at ${esc(c.name)}, ${esc(KIND_LABEL[c.kind])}">
        ${cardHTML(card, ctx, s)}${c.copies > 1 ? `<span class="tc-count">×${c.copies}</span>` : ''}
      </button>
      <div class="tc-meta"><b>${esc(c.name)}</b><span>${S.sort === 'overall' && overallOf(ctx.ovr, c, topLevel(c)) != null ? `<em class="tc-ovr">${overallOf(ctx.ovr, c, topLevel(c))}</em> · ` : ''}${label(c)}${c.print_run > 1 ? ` · ${numbers(c)} of ${c.print_run}` : ''}</span></div>
    </div>`;
  }
  const soldOut = c.print_run && c.pulled_total >= c.print_run;
  const w = (land ? 420 : 300) * s, h = (land ? 300 : 420) * s;
  return `<div class="tc-slot${land ? ' wide' : ''}">
    <div class="tc-missing" style="--s: ${s}; width: ${w}px; height: ${h}px"><strong>${esc(kindName(c))}</strong>${which(c) ? `<span>${esc(which(c))}</span>` : ''}${CHASE.includes(c.kind) && c.print_run ? `<span>${c.print_run === 1 ? 'Only one exists' : `${c.print_run} exist`}</span>` : ''}${soldOut ? '<span>All pulled</span>' : ''}</div>
    <div class="tc-meta"><b>${esc(c.name)}</b><span>Not collected</span></div>
  </div>`;
}

// ------------------------------------------------------------ one card, large

// idx: which of your numbered copies is showing, when you have more than one.
function view(c, lvl = c.prestige || 0, idx = 0) {
  if (!c) return;
  const serials = c.serials || [];
  idx = Math.max(0, Math.min(idx, serials.length - 1));
  const many = serials.length > 1;
  const tiered = TIERED.includes(c.kind) || (c.kind === 'refractor' && (c.info?.tier || 'refractor') === 'refractor');
  const levels = c.levels || [c.copies, 0, 0], spare = c.spare || [0, 0, 0];
  const land = cardFace(c, ctx).land;
  const w = land ? 420 : 300, h = land ? 300 : 420;
  // Leave room under the card for its details and the sell form.
  const s = Math.min(1.15, (window.innerWidth - 40) / w, (window.innerHeight - (tiered ? 450 : 360)) / h);
  const card = { ...c, serial: serials[idx] || null, prestige: lvl };
  const root = document.createElement('div');
  root.className = 'tc-viewer tc-scope';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', `${c.name}, ${KIND_LABEL[c.kind]}`);
  const first = c.first_pulled ? new Date(c.first_pulled).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  root.innerHTML = `<button class="tc-btn small tc-close" data-close>Close</button>
    <div class="tc-viewer-stage" data-stage>
      <div class="tc-viewer-card" data-card style="--s: ${s}; filter: drop-shadow(0 30px 30px rgba(0,0,0,0.7))">
        ${cardHTML(card, ctx, s)}<div class="tc-gloss" data-gloss style="background-position: 50% 0"></div>
      </div>
    </div>
    ${many ? `<div class="tc-numnav"><button class="tc-btn small" data-step="-1" aria-label="Previous number"${idx ? '' : ' disabled'}>‹</button>
      <span>#${String(serials[idx]).padStart(2, '0')} · ${idx + 1} of ${serials.length}</span>
      <button class="tc-btn small" data-step="1" aria-label="Next number"${idx < serials.length - 1 ? '' : ' disabled'}>›</button></div>` : ''}
    <div class="tc-viewer-info"><h2>${esc(c.name)}</h2>
      ${overallOf(ctx.ovr, c, lvl) != null ? `<p class="tc-ovrline">Squad Battles overall <b>${overallOf(ctx.ovr, c, lvl)}</b></p>` : ''}
      ${label(c, lvl)}${c.print_run > 1 && serials.length ? ` · numbered to ${c.print_run}<br>${S.who ? 'Their' : 'Your'} ${serials.length === 1 ? 'number' : 'numbers'}: ${numbers(c)}` : c.print_run > 1 ? ` · numbered to ${c.print_run}` : ''}
      <br>${S.who ? (tiered ? `They have ${levels[lvl]}` : `They have ${c.copies}`) : tiered ? (levels[lvl] ? `You have ${levels[lvl]}` : 'You don\'t have this one yet') : !c.copies ? 'You don\'t have this one' : c.copies === 1 ? 'You have 1' : `You have ${c.copies}`}${first && !tiered ? ` · first pulled ${esc(first)}` : ''}
      <br><span style="color: #8f8f8f; font-size: .85rem">Drag the card to tilt it${many ? ', or swipe for your other numbers' : ''}</span></div>
    ${tiered ? prestigeBox(levels, spare, lvl, !!S.who) : ''}
    ${isSuper && S.all ? '<div class="tc-owners" data-owners><p class="muted small">Loading who owns it…</p></div>' : ''}
    <div class="tc-sell" data-sell></div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';
  document.body.classList.add('tc-viewing');

  const stage = root.querySelector('[data-stage]');
  const el = root.querySelector('[data-card]');
  const gloss = root.querySelector('[data-gloss]');
  let start = null;
  const tilt = (rx, ry) => {
    el.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    // Foils that follow the tilt (the Vendor's security thread) read --tilt.
    el.style.setProperty('--tilt', rx + ry);
    // Refractors refract with the tilt itself.
    setTilt(el, rx, ry);
    gloss.style.backgroundPosition = `${50 + ry * 2.5}% 0`;
  };
  // Stop the browser picking up the card's photo and dragging it away
  // instead of tilting the card.
  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.addEventListener('pointerdown', e => {
    e.preventDefault();
    start = { x: e.clientX, y: e.clientY, t: Date.now() };
    el.classList.add('dragging');
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!start) return;
    const clamp = v => Math.max(-22, Math.min(22, v));
    tilt(clamp(-(e.clientY - start.y) / 6), clamp((e.clientX - start.x) / 6));
  });
  const end = () => { start = null; el.classList.remove('dragging'); tilt(0, 0); };
  // A quick sideways flick moves to your next or previous numbered copy;
  // anything slower is just a tilt.
  stage.addEventListener('pointerup', e => {
    const s0 = start;
    end();
    if (!many || !s0) return;
    const dx = e.clientX - s0.x, dy = e.clientY - s0.y;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50 && Date.now() - s0.t < 500) step(dx < 0 ? 1 : -1);
  });
  stage.addEventListener('pointercancel', end);

  const close = () => { root.remove(); document.body.style.overflow = ''; document.body.classList.remove('tc-viewing'); document.removeEventListener('keydown', onKey); };
  const step = d => { const j = idx + d; if (j < 0 || j >= serials.length) return; close(); view(c, lvl, j); };
  const onKey = e => {
    if (e.key === 'Escape') close();
    if (many && e.key === 'ArrowRight') step(1);
    if (many && e.key === 'ArrowLeft') step(-1);
  };
  root.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => step(Number(b.dataset.step))));
  document.addEventListener('keydown', onKey);
  root.querySelector('[data-close]').addEventListener('click', close);
  root.addEventListener('click', e => { if (e.target === root) close(); });
  root.querySelector('[data-close]').focus({ preventScroll: true });
  root.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => { close(); view(c, Number(b.dataset.level)); }));
  root.querySelector('[data-combine]')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!confirm(`Combine 3 ${lvl ? 'Prestige I' : 'normal'} ${KIND_LABEL[c.kind]} cards of ${c.name} into one ${prestigeName(lvl + 1)}? The three are used up.`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('card_combine', { p_card: c.id, p_level: lvl });
    if (error) { toast(error.message); b.disabled = false; return; }
    toast(`Made a ${prestigeName(lvl + 1)} ${c.name}`, false);
    close();
    await refresh();
    view(S.cards.find(x => x.id === c.id), lvl + 1);
  });
  // After a quick sale, show the card again if any copies are left.
  const sold = async () => {
    close();
    await refresh();
    const left = S.cards.find(x => x.id === c.id);
    if (left && left.copies) view(left, tiered && (left.levels || [])[lvl] ? lvl : left.prestige || 0, idx);
  };
  if (!S.who && c.copies) sellBox(c, root.querySelector('[data-sell]'), tiered ? lvl : null, sold, serials[idx] ?? null);
  if (isSuper && S.all) ownersBox(c, root.querySelector('[data-owners]'), tiered);
}

// Super admins: everyone who owns this card, how many, at which prestige
// levels and with which numbers.
async function ownersBox(c, box, tiered) {
  const { data, error } = await sb.rpc('super_card_owners', { p_card: c.id });
  if (error) { box.innerHTML = `<p class="muted small">${esc(error.message)}</p>`; return; }
  const list = data || [];
  const total = list.reduce((t, o) => t + o.copies, 0);
  if (!list.length) { box.innerHTML = '<p class="muted small">Nobody owns this card yet.</p>'; return; }
  const lv = o => tiered && (o.levels[1] || o.levels[2])
    ? ` (${[o.levels[0] && `${o.levels[0]} normal`, o.levels[1] && `${o.levels[1]} ${prestigeName(1)}`, o.levels[2] && `${o.levels[2]} ${prestigeName(2)}`].filter(Boolean).join(', ')})` : '';
  const nums = o => o.serials.length ? ` · ${o.serials.map(n => `#${String(n).padStart(2, '0')}`).join(', ')}` : '';
  box.innerHTML = `<p class="small"><b>${total} owned by ${list.length} ${list.length === 1 ? 'person' : 'people'}</b></p>
    <ul class="tc-owner-list">${list.map(o => `<li><span>${esc(o.name)}</span><span>×${o.copies}${lv(o)}${nums(o)}</span></li>`).join('')}</ul>`;
}

// Prestige: pick a level to look at, and combine three of a level into one
// of the next.
function prestigeBox(levels, spare, lvl, readOnly = false) {
  const names = ['Normal', prestigeName(1), prestigeName(2)];
  const tabs = names.map((n, i) => `<button class="tc-reset tc-plevel${i === lvl ? ' on' : ''}" data-level="${i}" aria-pressed="${i === lvl}">${n}<span>×${levels[i]}</span></button>`).join('');
  let action = '<p class="muted small">Top level. This is as far as it goes.</p>';
  if (readOnly) action = '';
  else if (lvl < 2) {
    const need = `${lvl ? 'Prestige I' : 'normal'} copies`;
    const held = levels[lvl] - spare[lvl];
    action = spare[lvl] >= 3
      ? `<button class="tc-btn gold small" data-combine>Combine 3 into ${prestigeName(lvl + 1)}</button>`
      : `<p class="muted small">${spare[lvl]} of 3 ${need} to make a ${prestigeName(lvl + 1)}${held > 0 ? ` (${held} free or on the market, which don't count)` : ''}.</p>`;
  }
  return `<div class="tc-prestige"><div class="tc-plevels" role="group" aria-label="Prestige level">${tabs}</div>${action}</div>`;
}

// What one copy sells straight back for (see qsPrice).
let sellMode = null;
const qsValue = (c, lvl) => qsPrice(S.qs, c, lvl);

// Selling: each copy you pulled (not the free ones) can go on the market
// with a starting bid and, if you like, a buy now price, or be quick sold
// straight back for a fixed number of tokens.
// serial: the numbered copy showing in the viewer, which is the one to sell.
async function sellBox(c, box, lvl = null, sold = () => {}, serial = null) {
  const { data: all, error } = await sb.rpc('card_my_copies', { p_card: c.id });
  if (error || !all) return;
  const data = lvl === null ? all : all.filter(x => (x.prestige || 0) === lvl);
  const copies = data.filter(x => !x.gift);
  if (!copies.length) { box.innerHTML = data.length ? '<p class="muted small">Your copy was free, so it can\'t be sold.</p>' : ''; return; }
  const shown = serial === null ? null : copies.find(x => x.serial === serial);
  const pick = shown ? (shown.listing ? null : shown) : copies.find(x => !x.listing);
  const free = copies.filter(x => !x.listing);
  const each = qsValue(c, lvl || 0);
  // Quick sell or put on the market, one at a time. Cheap cards open on
  // quick sell, the rest on the market, and the last one you used is kept.
  const mode = !each ? 'market' : sellMode || (['base', 'foil', 'holo'].includes(c.kind) ? 'qs' : 'market');
  const counts = { 1: 1, all: free.length };
  const fmt = n => n.toLocaleString('en-GB');
  // Stepping through numbered copies shows only the one on screen's listing.
  box.innerHTML = `${copies.filter(x => x.listing && (!shown || x === shown)).map(x => `<p class="small">${x.serial ? `#${x.serial} ` : ''}On the market${x.listing.bid ? `, top bid ${fmt(x.listing.bid)}` : ''}. <a href="/cards/market/">See it</a></p>`).join('')}
    ${pick ? `<div class="tc-sellbox">
      ${each ? `<div class="tc-own tc-selltabs" role="group" aria-label="How to sell">
        <button class="tc-reset${mode === 'qs' ? ' on' : ''}" data-mode="qs" aria-pressed="${mode === 'qs'}">Quick sell</button>
        <button class="tc-reset${mode === 'market' ? ' on' : ''}" data-mode="market" aria-pressed="${mode === 'market'}">Market</button>
      </div>
      <div class="tc-qs" data-pane="qs"${mode === 'qs' ? '' : ' hidden'}>
        ${free.length > 1 ? `<select data-qsn aria-label="How many to sell">
          <option value="1">${pick.serial ? `#${pick.serial} only` : '1 copy'}</option>
          <option value="all">All ${free.length}</option>
        </select>` : ''}
        <button class="tc-btn gold small" data-qs>Sell for ${fmt(each)} tokens</button>
      </div>` : ''}
      <form class="tc-sellform" data-sellform data-pane="market"${mode === 'market' ? '' : ' hidden'}>
        <label>Starting bid <input type="number" min="10" step="1" value="100" name="start" required></label>
        <label>Buy now <input type="number" min="11" step="1" placeholder="optional" name="buy"></label>
        <button class="tc-btn gold small" type="submit">List${copies.length > 1 && pick.serial ? ` #${pick.serial}` : ''}</button>
        <p class="muted small">Listed for 24 hours, or until someone pays the buy now price.</p>
      </form>
    </div>` : ''}`;
  box.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    sellMode = b.dataset.mode;
    box.querySelectorAll('[data-mode]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    box.querySelectorAll('[data-pane]').forEach(x => { x.hidden = x.dataset.pane !== sellMode; });
  }));
  const qsn = box.querySelector('[data-qsn]');
  qsn?.addEventListener('change', () => { box.querySelector('[data-qs]').textContent = `Sell for ${fmt(each * counts[qsn.value])} tokens`; });
  box.querySelector('[data-qs]')?.addEventListener('click', async () => {
    // One copy, or every copy that can be sold.
    const how = qsn ? qsn.value : '1';
    const go = how === 'all' ? free : [pick];
    const n = go.length;
    if (!confirm(`Sell ${n === 1 ? 'this card' : `${n} copies`} straight back for ${fmt(each * n)} tokens? ${n === 1 ? 'It\'s' : 'They\'re'} gone for good.`)) return;
    box.querySelectorAll('button').forEach(x => { x.disabled = true; });
    const { data: r, error: err } = await sb.rpc('card_quicksell', { p_pulls: go.map(x => x.id) });
    if (err) { toast(err.message); box.querySelectorAll('button').forEach(x => { x.disabled = false; }); return; }
    toast(`Sold for ${Number(r.tokens).toLocaleString('en-GB')} tokens`, false);
    setNavTokens(r.balance);
    sold();
  });
  const form = box.querySelector('[data-sellform]');
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const start = Number(form.start.value), buy = form.buy.value ? Number(form.buy.value) : null;
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    const { error: err } = await sb.rpc('card_list', { p_pull: pick.id, p_start: start, p_buy_now: buy });
    if (err) { toast(err.message); btn.disabled = false; return; }
    toast('On the market for 24 hours', false);
    sellBox(c, box, lvl, sold, serial);
  });
}

async function load() {
  try {
    await loadInner();
  } catch (e) {
    showLoadError(app, e);
  }
}

load();
