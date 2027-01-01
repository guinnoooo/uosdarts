// Finding cards: a search box, a card type and a season. Used by the
// collection page and when building a trade, so both work the same way.

import { esc } from './db.js';
import { KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS, rarity } from './cards.js';

// What a filter starts as.
export const noFilter = () => ({ find: '', type: '', season: '' });

// The type a card is listed under. Refractors and gems go by tier, as they
// look and are worth very different things.
export function typeOf(c) {
  const tier = (c.info || {}).tier;
  if (c.kind === 'refractor') {
    if (!tier || tier === 'refractor') return ['refractor', 'Refractor'];
    return tier === 'super' ? ['superfractor', 'Superfractor'] : ['refractor-colour', 'Coloured Refractor'];
  }
  if (c.kind === 'gem') return [`gem-${tier || 'ruby'}`, `${GEM_TIERS[tier]?.label || 'Ruby'} Gem`];
  return [c.kind, KIND_LABEL[c.kind] || c.kind];
}

// What a card is called on the site: "Superfractor", "Red Refractor",
// "Diamond Gem", or just its type.
export const kindName = c => (c.kind === 'refractor' && REFRACTOR_TIERS[(c.info || {}).tier]?.label) || typeOf(c)[1];

// The season a card came out in. Christmas cards are their own set.
export const seasonOf = c => ((c.info || {}).series === 'christmas' ? 'xmas' : String((c.info || {}).season || 1));
const SEASON = s => (s === 'xmas' ? 'Christmas' : `Season ${s}`);

const plain = t => String(t).normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase();

// Everything about a card that someone might type to find it.
function words(c) {
  const i = c.info || {}, s = seasonOf(c), one = c.print_run === 1;
  const lvl = Math.max(c.prestige || 0, c.levels?.[2] ? 2 : c.levels?.[1] ? 1 : 0), has = n => (c.levels ? c.levels[n] > 0 : lvl === n);
  return plain([c.name, i.a?.name, i.b?.name, i.nickname, i.title, i.event, i.opponent, i.town, i.year, i.role,
    KIND_LABEL[c.kind], typeOf(c)[1], kindName(c), c.kind === 'gem' && 'gems pmg',
    SEASON(s), s === 'xmas' ? 'xmas' : `s${s}`, one && '1/1 1of1 one of one', c.kind === 'totw' && 'totw',
    has(1) && 'prestige 1 i p1', has(2) && 'prestige 2 ii p2'].filter(Boolean).join(' '));
}

// The cards a filter leaves. Every word typed has to match the start of one of
// the card's, in any order, so "luke holo" finds his Holo. "Gems" finds a Gem.
export function filterCards(cards, f) {
  const want = plain(f.find).split(/\s+/).filter(Boolean);
  return cards.filter(c => {
    if (f.type && typeOf(c)[0] !== f.type) return false;
    if (f.season && seasonOf(c) !== f.season) return false;
    if (!want.length) return true;
    const has = ` ${words(c)}`;
    return want.every(w => has.includes(` ${w}`) || (w.length > 3 && w.endsWith('s') && has.includes(` ${w.slice(0, -1)}`)));
  });
}

// The bar itself. tally says what to put after each choice: it's given the
// cards that choice would show. extra goes at the end, for a sort menu.
export function filterBar(cards, f, { tally = list => list.length, extra = '' } = {}) {
  const only = key => filterCards(cards, { ...f, find: '', [key]: '' });
  const types = new Map();
  for (const c of only('type')) { const [k, name] = typeOf(c); if (!types.has(k)) types.set(k, { name, list: [], rare: rarity(c) }); types.get(k).list.push(c); }
  const seasons = new Map();
  for (const c of only('season')) { const s = seasonOf(c); if (!seasons.has(s)) seasons.set(s, []); seasons.get(s).push(c); }
  // A choice that has nothing in it any more stays listed while it's picked.
  if (f.type && !types.has(f.type)) types.set(f.type, { name: typeOf(cards.find(c => typeOf(c)[0] === f.type) || { kind: f.type })[1], list: [], rare: 99 });
  if (f.season && !seasons.has(f.season)) seasons.set(f.season, []);
  const option = (v, on, name, list) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(name)}${list ? ` (${tally(list)})` : ''}</option>`;
  return `<div class="tc-find" role="search">
    <input type="search" data-ffind value="${esc(f.find)}" placeholder="Search players or card types" aria-label="Search players or card types" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
    <select data-fseason aria-label="Season">${option('', f.season, 'All seasons')}${[...seasons].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([s, list]) => option(s, f.season, SEASON(s), list)).join('')}</select>
    <select data-ftype aria-label="Card type">${option('', f.type, 'All types')}${[...types].sort((a, b) => a[1].rare - b[1].rare || a[1].name.localeCompare(b[1].name)).map(([k, t]) => option(k, f.type, t.name, t.list)).join('')}</select>
    ${extra}</div>`;
}

// typed runs as they type (the bar has to stay put, or they'd lose their
// place); picked runs when a menu changes.
export function wireFilter(root, f, { typed, picked }) {
  const find = root.querySelector('[data-ffind]');
  let wait = 0;
  find.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { f.find = find.value; typed(); }, 140); });
  find.addEventListener('keydown', e => { if (e.key === 'Enter') find.blur(); });
  root.querySelector('[data-ftype]').addEventListener('change', e => { f.find = find.value; f.type = e.target.value; picked(); });
  root.querySelector('[data-fseason]').addEventListener('change', e => { f.find = find.value; f.season = e.target.value; picked(); });
}
export const filtering = f => !!(f.find.trim() || f.type || f.season);
