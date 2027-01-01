// Give (super admins only): put things right for a player, or treat them.
// Five kinds of gift: a custom pack they open in the shop (which can come with
// tokens and free drafts), particular cards straight into their collection,
// free shop packs, free drafts, or tokens (give or take back). Every gift is logged, and the log is at the bottom.

import { sb, esc, toast, showLoadError } from '../db.js';
import { KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, packName } from '../cards.js';

// What to call a pool a custom pack can draw from.
const POOL_NAME = {
  'any-special': 'Any special card', gem: 'Any Gem', 'gem-ruby': 'Ruby Gem', 'gem-sapphire': 'Sapphire Gem', 'gem-emerald': 'Emerald Gem', 'gem-diamond': 'Diamond Gem',
  refractor: 'Any Refractor', 'refractor-colour': 'Red, Blue or Green Refractor', superfractor: 'Superfractor', 'one-of-one': 'Any 1 of 1',
};
const poolName = p => POOL_NAME[p] || KIND_LABEL[p] || p;
// The pools listed first: the ones most likely to be wanted.
const POOL_FIRST = ['any-special', 'gem', 'refractor-colour', 'refractor', 'gem-ruby', 'gem-sapphire', 'gem-emerald', 'drinker', 'holo', 'foil', 'base'];
const GIVE_PACKS = ['standard', 'premium', 'mythical', 'jumbo', 'christmas', 'xmasday', 'xmasjumbo'];

const typeName = c => (c.kind === 'refractor' ? REFRACTOR_TIERS[(c.info || {}).tier]?.label
  : c.kind === 'gem' && GEM_TIERS[(c.info || {}).tier] ? `${GEM_TIERS[c.info.tier].label} Gem` : '') || KIND_LABEL[c.kind] || c.kind;
const cardLabel = c => `${c.name} · ${typeName(c)}${c.left != null ? ` · ${c.left} of ${c.print_run} left` : ''}`;
const fmt = n => Number(n).toLocaleString('en-GB');
const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });

// The most cards one gift can hold.
const MOST = 100;

// Who's getting it, what kind of gift, and what's in it so far.
const G = { who: new Set(), find: '', what: 'pack', slots: [], cards: [], tokens: 0, drafts: 0 };
const drafts = n => `${n} free draft${n === 1 ? '' : 's'}`;
// What comes with a pack besides its cards.
const extras = x => [Number(x?.tokens) > 0 && `${fmt(x.tokens)} tokens`, Number(x?.drafts) > 0 && drafts(Number(x.drafts))].filter(Boolean);

export async function drawGive(panel) {
  const { data, error } = await sb.rpc('super_gift_info');
  if (error) { showLoadError(panel, error); return; }
  const byLabel = new Map(data.cards.map(c => [cardLabel(c), c]));
  const byId = new Map(data.cards.map(c => [c.id, c]));
  const pools = [...POOL_FIRST.filter(p => data.pools.includes(p)), ...data.pools.filter(p => !POOL_FIRST.includes(p))];
  const person = id => data.people.find(p => p.user_id === id);
  const draw = () => {
    const count = G.slots.reduce((t, s) => t + s.n, 0);
    const tabs = [['pack', 'Custom pack'], ['cards', 'Cards'], ['packs', 'Free shop packs'], ['drafts', 'Free drafts'], ['tokens', 'Tokens']];
    panel.innerHTML = `<p class="tc-lab-note">Only super admins can see this page. Gifts happen straight away and can't be undone here.</p>
      <datalist id="give-cards">${data.cards.map(c => `<option value="${esc(cardLabel(c))}"></option>`).join('')}</datalist>
      <div class="tc-give">
        <div class="tc-give-who">
          <div class="tc-give-add">
            <input type="search" data-find placeholder="Give to (search for a name)" aria-label="Search for someone" value="${esc(G.find)}">
            <button class="tc-btn small" data-everyone>Everyone</button>
            <button class="tc-btn small" data-nobody>Clear</button>
          </div>
          <div class="tc-give-people" role="group" aria-label="Who to give it to">
            ${data.people.map(x => `<label data-person="${esc(x.name.toLowerCase())}"><input type="checkbox" value="${esc(x.user_id)}"${G.who.has(x.user_id) ? ' checked' : ''}><span>${esc(x.name)}</span><i>${fmt(x.tokens)} tokens</i></label>`).join('')}
          </div>
          <p class="small" data-chosen></p>
        </div>
        <div class="tc-own" role="group" aria-label="What to give">${tabs.map(([k, n]) => `<button class="tc-reset${G.what === k ? ' on' : ''}" data-what="${k}" aria-pressed="${G.what === k}">${n}</button>`).join('')}</div>
        ${G.what === 'pack' ? `
          <p class="muted small">A pack they open in the shop, like any other. Each slot is a particular card, or a random card from a pool drawn when they open it, with the usual drop weights.</p>
          <label class="tc-give-row">Pack name <input data-name maxlength="40" value="${esc(G.name ?? 'Special Delivery')}"></label>
          <div class="tc-give-add">
            <input list="give-cards" data-card placeholder="A particular card (start typing a name)">
            <input type="number" data-cn min="1" max="${MOST}" value="1" aria-label="How many of that card">
            <button class="tc-btn small" data-addcard>Add card</button>
          </div>
          <div class="tc-give-add">
            <select data-pool>${pools.map(x => `<option value="${esc(x)}">${esc(poolName(x))}</option>`).join('')}</select>
            <input type="number" data-n min="1" max="${MOST}" value="1" aria-label="How many">
            <button class="tc-btn small" data-addpool>Add random</button>
          </div>
          ${G.slots.length ? `<ul class="tc-give-list">${G.slots.map((s, i) => `<li><span>${s.n > 1 ? `${s.n} × ` : ''}${s.card ? esc(cardLabel(byId.get(s.card))) : `Random ${esc(poolName(s.pool))}`}</span><button class="tc-linkbtn" data-drop="${i}">Remove</button></li>`).join('')}</ul>
            <p class="small"><b>${count}</b> card${count === 1 ? '' : 's'}${count > MOST ? ` (${MOST} at most)` : ''}</p>` : '<p class="muted small">No cards in the pack yet.</p>'}
          <div class="tc-give-add tc-give-extra">
            <label>Tokens <input type="number" data-xtokens min="0" max="100000" step="1" placeholder="0" value="${G.tokens || ''}"></label>
            <label>Free drafts <input type="number" data-xdrafts min="0" max="50" step="1" placeholder="0" value="${G.drafts || ''}"></label>
          </div>`
        : G.what === 'cards' ? `
          <p class="muted small">Straight into their collection, numbered from the print run like a pulled card.</p>
          <div class="tc-give-add">
            <input list="give-cards" data-card placeholder="Start typing a name">
            <input type="number" data-cn min="1" max="${MOST}" value="1" aria-label="How many">
            <button class="tc-btn small" data-addcard>Add</button>
          </div>
          ${G.cards.length ? `<ul class="tc-give-list">${G.cards.map((s, i) => `<li><span>${s.n > 1 ? `${s.n} × ` : ''}${esc(cardLabel(byId.get(s.card)))}</span><button class="tc-linkbtn" data-drop="${i}">Remove</button></li>`).join('')}</ul>` : '<p class="muted small">No cards picked yet.</p>'}`
        : G.what === 'packs' ? `
          <p class="muted small">Free packs they open from the shop, like the daily wheel's.</p>
          <div class="tc-give-add"><select data-pack>${GIVE_PACKS.map(k => `<option value="${k}">${esc(packName(k))}</option>`).join('')}</select>
            <input type="number" data-n min="1" max="50" value="1" aria-label="How many"></div>`
        : G.what === 'drafts' ? `
          <p class="muted small">Used the next time they start a draft.</p>
          <div class="tc-give-add"><input type="number" data-n min="1" max="50" value="1" aria-label="How many"></div>`
        : `
          <p class="muted small">A positive number gives tokens, a negative one takes them back (never below zero).</p>
          <div class="tc-give-add"><input type="number" data-tokens min="-100000" max="100000" step="1" placeholder="e.g. 500"></div>`}
        <label class="tc-give-row">Note <input data-note maxlength="140" placeholder="Optional: they see it with a custom pack" value="${esc(G.note || '')}"></label>
        <button class="tc-btn gold" data-give>Give</button>
      </div>
      <h2 class="cn-sub">Given lately</h2>
      ${data.log.length ? `<ul class="tc-give-log">${logGroups(data.log).map(g => `<li><span>${esc(when(g.given_at))}</span><b>${esc(names(g.whos, 3))}</b><span>${esc(logText(g, byId))}${g.note ? ` · “${esc(g.note)}”` : ''}</span></li>`).join('')}</ul>` : '<p class="muted small">Nothing given yet.</p>'}`;

    const $ = s => panel.querySelector(s);
    // Ticking people only changes the line under the list and the button, so
    // the list keeps its place.
    const chosen = () => {
      const list = [...G.who].map(id => person(id).name);
      $('[data-chosen]').innerHTML = list.length ? `<b>${list.length === data.people.length ? 'Everyone' : `${list.length} ${list.length === 1 ? 'person' : 'people'}`}</b>${list.length === data.people.length ? ` (${list.length})` : `: ${esc(names(list, 12))}`}` : '<span class="muted">Nobody chosen yet.</span>';
      $('[data-give]').disabled = !list.length;
      $('[data-give]').textContent = list.length ? `Give to ${toWhom()}` : 'Give';
    };
    const toWhom = () => (G.who.size === 1 ? person([...G.who][0]).name : G.who.size === data.people.length ? 'everyone' : `${G.who.size} people`);
    const find = () => panel.querySelectorAll('[data-person]').forEach(l => { l.hidden = !l.dataset.person.includes(G.find.trim().toLowerCase()); });
    $('[data-find]').addEventListener('input', e => { G.find = e.target.value; find(); });
    panel.querySelectorAll('[data-person] input').forEach(b => b.addEventListener('change', () => { if (b.checked) G.who.add(b.value); else G.who.delete(b.value); chosen(); }));
    const all = on => { G.who = new Set(on ? data.people.map(x => x.user_id) : []); panel.querySelectorAll('[data-person] input').forEach(b => { b.checked = on; }); chosen(); };
    $('[data-everyone]').addEventListener('click', () => all(true));
    $('[data-nobody]').addEventListener('click', () => all(false));
    find();
    chosen();
    panel.querySelectorAll('[data-what]').forEach(b => b.addEventListener('click', () => { G.what = b.dataset.what; draw(); }));
    $('[data-name]')?.addEventListener('input', e => { G.name = e.target.value; });
    // Both are kept as they're typed, so adding a card doesn't lose them.
    const extra = (key, most) => $(`[data-x${key}]`)?.addEventListener('input', e => { G[key] = Math.max(0, Math.min(most, Math.floor(Number(e.target.value)) || 0)); });
    extra('tokens', 100000);
    extra('drafts', 50);
    $('[data-note]').addEventListener('input', e => { G.note = e.target.value; });
    const n = (box = '[data-n]', most = MOST) => Math.max(1, Math.min(most, Math.floor(Number($(box)?.value)) || 1));
    $('[data-addcard]')?.addEventListener('click', () => {
      const c = byLabel.get($('[data-card]').value.trim()) || byId.get($('[data-card]').value.trim());
      if (!c) { toast('Pick a card from the list'); return; }
      // Adding the same card again adds to the line it already has.
      const list = G.what === 'pack' ? G.slots : G.cards, had = list.find(s => s.card === c.id), total = (had?.n || 0) + n('[data-cn]');
      if (c.left != null && total > c.left) { toast(c.left > 0 ? `Only ${c.left} of that card left` : 'There are none of that card left'); return; }
      if (had) had.n = total; else list.push({ card: c.id, n: total });
      draw();
    });
    $('[data-addpool]')?.addEventListener('click', () => { G.slots.push({ pool: $('[data-pool]').value, n: n() }); draw(); });
    panel.querySelectorAll('[data-drop]').forEach(b => b.addEventListener('click', () => { (G.what === 'pack' ? G.slots : G.cards).splice(Number(b.dataset.drop), 1); draw(); }));
    $('[data-give]').addEventListener('click', async e => {
      const btn = e.currentTarget, many = G.who.size;
      if (!many) return;
      const who = toWhom(), each = many > 1 ? ' each' : '';
      const note = (G.note || '').trim() || null;
      let ask, args;
      if (G.what === 'pack') {
        if (!count) { toast('Add a card to the pack first'); return; }
        if (count > MOST) { toast(`A pack can hold ${MOST} cards at most`); return; }
        ask = `Give ${who} a ${count}-card pack called "${(G.name ?? 'Special Delivery').trim() || 'Special Delivery'}"${extras(G).length ? ` with ${extras(G).join(' and ')}` : ''}${each}?`;
        args = { name: G.name ?? 'Special Delivery', slots: G.slots, tokens: G.tokens, drafts: G.drafts };
      } else if (G.what === 'cards') {
        if (!G.cards.length) { toast('Pick some cards first'); return; }
        const ids = G.cards.flatMap(s => Array(s.n).fill(s.card));
        ask = `Put ${ids.length} card${ids.length === 1 ? '' : 's'} straight into ${many === 1 ? `${who}'s collection` : `the collections of ${who}`}${each}?`;
        args = { cards: ids };
      } else if (G.what === 'packs') {
        const pack = $('[data-pack]').value, qty = n('[data-n]', 50);
        ask = `Give ${who} ${qty} free ${packName(pack)}${qty === 1 ? '' : 's'}${each}?`;
        args = { pack, qty };
      } else if (G.what === 'drafts') {
        const qty = n('[data-n]', 50);
        ask = `Give ${who} ${drafts(qty)}${each}?`;
        args = { pack: 'draft', qty };
      } else {
        const t = Math.trunc(Number($('[data-tokens]').value));
        if (!t) { toast('Enter how many tokens'); return; }
        ask = t > 0 ? `Give ${who} ${fmt(t)} tokens${each}?` : `Take ${fmt(-t)} tokens${each} back from ${who}?`;
        args = { tokens: t };
      }
      if (!confirm(many > 1 && many < data.people.length ? `${ask}\n\n${names([...G.who].map(id => person(id).name), 30)}` : ask)) return;
      btn.disabled = true;
      const { error: err } = await sb.rpc('super_give_many', { p_users: [...G.who], p_what: G.what === 'drafts' ? 'packs' : G.what, p_args: args, p_note: note });
      if (err) { toast(err.message); btn.disabled = false; return; }
      toast(`Given to ${who}`, false);
      // A group is cleared, so the next gift doesn't go to them all by mistake.
      if (many > 1) G.who.clear();
      G.find = '';
      G.slots = []; G.cards = []; G.note = ''; G.tokens = 0; G.drafts = 0;
      drawGive(panel);
    });
  };
  draw();
}

// "Mikey, Ruben and 3 others".
const names = (list, most) => (list.length > most + 1 ? `${list.slice(0, most).join(', ')} and ${list.length - most} others` : list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '');

// Gifts given together (the same moment, the same thing) are one line.
function logGroups(log) {
  const by = new Map();
  for (const g of log) {
    const k = [g.given_at, g.what, g.name, g.note, (g.slots || []).length, JSON.stringify(g.detail)].join('|');
    if (by.has(k)) { const x = by.get(k); x.whos.push(g.who); x.opened += g.opened_at ? 1 : 0; } else by.set(k, { ...g, whos: [g.who], opened: g.opened_at ? 1 : 0 });
  }
  return [...by.values()];
}

// One line of the log.
function logText(g, byId) {
  if (g.what === 'pack') {
    const n = (g.slots || []).length;
    return `${g.name}, ${n}-card pack${extras(g.detail).length ? ` with ${extras(g.detail).join(' and ')}` : ''}${g.whos.length > 1 ? `, ${g.opened} of ${g.whos.length} opened` : g.opened_at ? `, opened ${when(g.opened_at)}` : ', not opened yet'}`;
  }
  if (g.what === 'cards') {
    const list = (g.cards || []).map(c => `${c.name} ${typeName(byId.get(c.id) || c)}${c.serial ? ` #${c.serial}` : ''}`);
    return `${list.length} card${list.length === 1 ? '' : 's'}: ${list.slice(0, 4).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}`;
  }
  if (g.what === 'packs' && g.detail.pack === 'draft') return drafts(Number(g.detail.qty));
  if (g.what === 'packs') return `${g.detail.qty} free ${packName(g.detail.pack)}${g.detail.qty === 1 ? '' : 's'}`;
  const t = Number(g.detail.tokens);
  return t > 0 ? `${fmt(t)} tokens` : `${fmt(-t)} tokens taken back`;
}
