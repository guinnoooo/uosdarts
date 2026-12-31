// Give (super admins only): put things right for a player, or treat them.
// Four kinds of gift: a custom pack they open in the shop, particular cards
// straight into their collection, free shop packs, or tokens (give or take
// back). Every gift is logged, and the log is at the bottom.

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
const G = { who: '', what: 'pack', slots: [], cards: [] };

export async function drawGive(panel) {
  const { data, error } = await sb.rpc('super_gift_info');
  if (error) { showLoadError(panel, error); return; }
  const byLabel = new Map(data.cards.map(c => [cardLabel(c), c]));
  const byId = new Map(data.cards.map(c => [c.id, c]));
  const pools = [...POOL_FIRST.filter(p => data.pools.includes(p)), ...data.pools.filter(p => !POOL_FIRST.includes(p))];
  const person = id => data.people.find(p => p.user_id === id);
  const draw = () => {
    const p = person(G.who);
    const count = G.slots.reduce((t, s) => t + s.n, 0);
    const tabs = [['pack', 'Custom pack'], ['cards', 'Cards'], ['packs', 'Free shop packs'], ['tokens', 'Tokens']];
    panel.innerHTML = `<p class="tc-lab-note">Only super admins can see this page. Gifts happen straight away and can't be undone here.</p>
      <datalist id="give-cards">${data.cards.map(c => `<option value="${esc(cardLabel(c))}"></option>`).join('')}</datalist>
      <div class="tc-give">
        <label class="tc-give-row">Give to <select data-who>
          <option value="">Choose someone</option>
          ${data.people.map(x => `<option value="${esc(x.user_id)}"${x.user_id === G.who ? ' selected' : ''}>${esc(x.name)} (${fmt(x.tokens)} tokens)</option>`).join('')}
        </select></label>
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
            <p class="small"><b>${count}</b> card${count === 1 ? '' : 's'}${count > MOST ? ` (${MOST} at most)` : ''}</p>` : '<p class="muted small">Nothing in the pack yet.</p>'}`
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
        : `
          <p class="muted small">A positive number gives tokens, a negative one takes them back (never below zero).</p>
          <div class="tc-give-add"><input type="number" data-tokens min="-100000" max="100000" step="1" placeholder="e.g. 500"></div>`}
        <label class="tc-give-row">Note <input data-note maxlength="140" placeholder="Optional: they see it with a custom pack" value="${esc(G.note || '')}"></label>
        <button class="tc-btn gold" data-give${G.who ? '' : ' disabled'}>Give${p ? ` to ${esc(p.name)}` : ''}</button>
      </div>
      <h2 class="cn-sub">Given lately</h2>
      ${data.log.length ? `<ul class="tc-give-log">${data.log.map(g => `<li><span>${esc(when(g.given_at))}</span><b>${esc(g.who)}</b><span>${esc(logText(g, byId))}${g.note ? ` · “${esc(g.note)}”` : ''}</span></li>`).join('')}</ul>` : '<p class="muted small">Nothing given yet.</p>'}`;

    const $ = s => panel.querySelector(s);
    $('[data-who]').addEventListener('change', e => { G.who = e.target.value; draw(); });
    panel.querySelectorAll('[data-what]').forEach(b => b.addEventListener('click', () => { G.what = b.dataset.what; draw(); }));
    $('[data-name]')?.addEventListener('input', e => { G.name = e.target.value; });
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
      const who = person(G.who);
      if (!who) return;
      const note = (G.note || '').trim() || null;
      let ask, call;
      if (G.what === 'pack') {
        if (!count) { toast('Add something to the pack first'); return; }
        if (count > MOST) { toast(`A pack can hold ${MOST} cards at most`); return; }
        ask = `Give ${who.name} a ${count}-card pack called "${(G.name ?? 'Special Delivery').trim() || 'Special Delivery'}"?`;
        call = () => sb.rpc('super_give_pack', { p_user: who.user_id, p_name: G.name ?? 'Special Delivery', p_slots: G.slots, p_note: note });
      } else if (G.what === 'cards') {
        if (!G.cards.length) { toast('Pick some cards first'); return; }
        const ids = G.cards.flatMap(s => Array(s.n).fill(s.card));
        ask = `Put ${ids.length} card${ids.length === 1 ? '' : 's'} straight into ${who.name}'s collection?`;
        call = () => sb.rpc('super_give_cards', { p_user: who.user_id, p_cards: ids, p_note: note });
      } else if (G.what === 'packs') {
        const pack = $('[data-pack]').value, qty = n('[data-n]', 50);
        ask = `Give ${who.name} ${qty} free ${packName(pack)}${qty === 1 ? '' : 's'}?`;
        call = () => sb.rpc('super_give_packs', { p_user: who.user_id, p_pack: pack, p_qty: qty, p_note: note });
      } else {
        const t = Math.trunc(Number($('[data-tokens]').value));
        if (!t) { toast('Enter how many tokens'); return; }
        ask = t > 0 ? `Give ${who.name} ${fmt(t)} tokens?` : `Take ${fmt(-t)} tokens back from ${who.name}?`;
        call = () => sb.rpc('super_give_tokens', { p_user: who.user_id, p_tokens: t, p_note: note });
      }
      if (!confirm(ask)) return;
      e.currentTarget.disabled = true;
      const { error: err } = await call();
      if (err) { toast(err.message); e.currentTarget.disabled = false; return; }
      toast(`Given to ${who.name}`, false);
      G.slots = []; G.cards = []; G.note = '';
      drawGive(panel);
    });
  };
  draw();
}

// One line of the log.
function logText(g, byId) {
  if (g.what === 'pack') {
    const n = (g.slots || []).length;
    return `${g.name}, ${n}-card pack${g.opened_at ? `, opened ${when(g.opened_at)}` : ', not opened yet'}`;
  }
  if (g.what === 'cards') {
    const list = (g.cards || []).map(c => `${c.name} ${typeName(byId.get(c.id) || c)}${c.serial ? ` #${c.serial}` : ''}`);
    return `${list.length} card${list.length === 1 ? '' : 's'}: ${list.slice(0, 4).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}`;
  }
  if (g.what === 'packs') return `${g.detail.qty} free ${packName(g.detail.pack)}${g.detail.qty === 1 ? '' : 's'}`;
  const t = Number(g.detail.tokens);
  return t > 0 ? `${fmt(t)} tokens` : `${fmt(-t)} tokens taken back`;
}
