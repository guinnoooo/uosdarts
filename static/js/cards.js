// Trading cards: drawing the card faces, the card back and the packs.
// Every card is drawn at 300 x 420 (Moments lies on its side at 420 x 300)
// and scaled with --s, so the pack opening and the collection share one
// set of designs. Styles are in css/cards.css.

import { sb, esc } from './db.js';
import { cardImage } from './card-images.js';
import './card-live.js';

export const LOGO = '/images/trading-cards/logo.png';
const PACK_PHOTO = '/images/players/oli-graham.jpg';

// Order for sorting and for revealing a pack, commonest first.
export const KINDS = ['base', 'xmas', 'foil', 'holo', 'refractor', 'bauble', 'snowglobe', 'drinker', 'location', 'stage-winner', 'alt-art', 'gem', 'full-art', 'totw', 'committee', 'moments', 'rivalry', 'captain', 'legend', 'pro', 'signature', 'star', 'one-of-one', 'tribute', 'special'];
// Kinds whose card isn't a full rectangle: nothing is drawn around them.
export const SHAPED = ['bauble', 'drinker'];
export const KIND_LABEL = {
  base: 'Base', foil: 'Foil', holo: 'Holo', legend: 'Legend', moments: 'Moments',
  'stage-winner': 'Stage Winner', signature: 'Signature', 'one-of-one': '1 of 1', tribute: 'Tribute', special: 'Special 1 of 1', location: 'Location',
  rivalry: 'Rivalry', committee: 'Committee', captain: 'A Team Captain', 'full-art': 'Full Art', 'alt-art': 'Alternate Art', totw: 'Team of the Week',
  xmas: 'Christmas Series', snowglobe: 'Snow Globe', bauble: 'Bauble', star: 'Christmas Star',
  refractor: 'Refractor', gem: 'Precious Metal Gems', drinker: 'Big Drinker', pro: 'Pro',
};
export const CHASE = ['legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'special', 'location', 'rivalry', 'committee', 'captain', 'full-art', 'alt-art', 'totw'];
export const rank = kind => KINDS.indexOf(kind);

// How rare a card really is, rarest first. Cards are ranked by how likely
// each one is to come out of a pack (from the special card weights and how
// many cards share them), so a Superfractor or a Diamond sits with the other
// 1 of 1s rather than with its own type. Refractors and Gems are split by
// tier the same way the packs split them. If the weights change a lot, this
// order wants looking at again.
export const RARITY_BANDS = [
  ['1 of 1s', ['one-of-one']],
  ['Ultra rare', ['pro', 'gem-emerald', 'refractor-colour', 'signature', 'legend']],
  ['Very rare', ['committee', 'moments', 'gem-sapphire', 'stage-winner', 'location', 'gem-ruby']],
  ['Rare', ['alt-art', 'captain', 'full-art', 'refractor', 'drinker', 'rivalry', 'totw']],
  ['Christmas', ['star', 'snowglobe', 'bauble', 'xmas']],
  ['Base, Foil and Holo', ['holo', 'foil', 'base']],
];
const RARITY_ORDER = RARITY_BANDS.flatMap(([, g]) => g);
// The group a card is drawn in, as the packs see it (see _card_chase_grp).
export function rarityGroup(c) {
  if (c.print_run === 1 || ['one-of-one', 'tribute', 'special'].includes(c.kind)) return 'one-of-one';
  const tier = (c.info || {}).tier;
  if (c.kind === 'refractor') return tier === 'refractor' || !tier ? 'refractor' : 'refractor-colour';
  if (c.kind === 'gem') return `gem-${tier || 'ruby'}`;
  return c.kind;
}
// 0 is the rarest. Anything not listed goes just above Base, Foil and Holo.
export function rarity(c) {
  const i = RARITY_ORDER.indexOf(rarityGroup(c));
  return i < 0 ? RARITY_ORDER.indexOf('holo') - 0.5 : i;
}
export function rarityBand(c) {
  const g = rarityGroup(c);
  return (RARITY_BANDS.find(([, gs]) => gs.includes(g)) || ['Rare'])[0];
}

// A card's quick sell price from the shop's price list. Refractors and Gems
// are priced by tier (the rarer, the more); everything else by type.
// Prestige I pays 3 times and Prestige II 9 times. Matches _card_qs_value.
export function qsKey(c) {
  const tier = (c.info || {}).tier;
  if (c.kind === 'refractor') return !tier || tier === 'refractor' ? 'refractor' : tier === 'super' ? 'superfractor' : 'refractor-colour';
  if (c.kind === 'gem') return `gem-${tier || 'ruby'}`;
  return c.kind;
}
export const qsPrice = (prices, c, lvl = 0) => Number((prices || {})[qsKey(c)] ?? (prices || {})[c.kind] ?? 0) * [1, 3, 9][lvl || 0];

// ------------------------------------------------------------ stats

// Career averages for the Base, Foil and Holo cards, by player slug.
// Player averages take a moment to work out, so each browser keeps them for
// ten minutes rather than asking on every page.
const STATS_KEY = 'uosdarts:card-stats';
export async function loadStats() {
  try {
    const hit = JSON.parse(sessionStorage.getItem(STATS_KEY) || 'null');
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.stats;
  } catch { /* private mode */ }
  const stats = await fetchStats();
  if (Object.keys(stats).length) try { sessionStorage.setItem(STATS_KEY, JSON.stringify({ at: Date.now(), stats })); } catch { /* private mode */ }
  return stats;
}

async function fetchStats() {
  const { data, error } = await sb.rpc('player_averages');
  if (error) return {};
  const one = v => (v == null || v === '' || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(1));
  return Object.fromEntries((data || []).map(r => [r.player_slug, {
    avg: one(r.avg), f9: one(r.first9), co: r.dbl_pct || '–',
  }]));
}

// ------------------------------------------------------------ pieces

export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  return ((w[0][0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}

const INITIALS_BG = {
  location: 'linear-gradient(160deg, #1c4a3d, #0b1e18)',
  base: 'linear-gradient(160deg, #3a414d, #1b1f26)',
  foil: 'linear-gradient(160deg, #6b4220, #2a1a0e)',
  holo: 'linear-gradient(160deg, #4b3d78, #1d2a44)',
  signature: 'linear-gradient(160deg, #3d4048, #16171a)',
  'one-of-one': 'linear-gradient(160deg, #4a3a14, #0c0a07)',
  legend: 'linear-gradient(160deg, #f2efe8, #d9d4c8)',
  moments: 'linear-gradient(160deg, #26344a, #0b0f16)',
  'stage-winner': 'linear-gradient(160deg, #3a2a63, #0c0814)',
  tribute: 'linear-gradient(180deg, #34373e, #1f2126)',
  rivalry: 'linear-gradient(160deg, #3a414d, #1b1f26)',
  captain: 'linear-gradient(160deg, #3a414d, #1b1f26)',
  committee: 'linear-gradient(160deg, #3a414d, #1b1f26)',
  'full-art': 'linear-gradient(160deg, #3a414d, #1b1f26)',
  'alt-art': 'linear-gradient(160deg, #3a414d, #1b1f26)',
};

// The card's picture, or the player's initials when there isn't one.
function photo(c, type, { style = '', size = 96, key = '', initials: place = '', bg = '', ink = '' } = {}) {
  const url = cardImage(c.player_slug, type, key);
  if (url) return `<img class="tc-photo" src="${esc(url)}" alt="${esc(c.name)}" loading="lazy" decoding="async" style="${style}">`;
  const tint = ink || (type === 'legend' ? 'color: #8a8478; text-shadow: none;' : '');
  return `<div class="tc-initials" aria-label="${esc(c.name)}" style="font-size: ${size}px; background: ${bg || INITIALS_BG[type] || INITIALS_BG.base}; ${tint} ${place}">${esc(initials(c.name))}</div>`;
}

// Base, Foil and Holo cards belong to no season. Every other card is from a
// season, Season 1 unless its info says otherwise.
const seasonText = c => `SEASON ${(c.info || {}).season || 1}`;

// Numbered cards with no limit (Full Art, Alternate Art) show their number alone.
const serialText = c => (c.serial && c.print_run ? `${String(c.serial).padStart(2, '0')} / ${c.print_run}` : c.print_run ? `/ ${c.print_run}` : c.serial ? `No. ${String(c.serial).padStart(2, '0')}` : '');

function stats(st, { bg, label, value = '', border = '' }) {
  const chip = (k, v) => `<div class="tc-chip" style="background: ${bg}; ${border}"><i style="color: ${label}">${k}</i><b style="${value}">${esc(v)}</b></div>`;
  return `<div class="tc-stats" style="position: relative">${chip('AVG', st.avg)}${chip('F9', st.f9)}${chip('CHECKOUT', st.co)}</div>`;
}

// ------------------------------------------------------------ faces

// Base, Foil and Holo come in three prestige levels: 0 from packs, 1 made
// from three of the same card, 2 from three Prestige I. Each level keeps the
// same layout and changes the finish, with chevrons by the name.
const PRESTIGE_NAME = ['', 'Prestige I', 'Prestige II'];
export const prestigeName = n => PRESTIGE_NAME[n] || '';

function chevrons(n, col) {
  if (!n) return '';
  const lines = Array.from({ length: n }, (_, i) => `<polyline points="3,${4 + i * 7} 11,${10 + i * 7} 19,${4 + i * 7}" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></polyline>`).join('');
  return `<svg class="tc-chev" width="22" height="${8 + n * 7}" viewBox="0 0 22 ${8 + n * 7}" role="img" aria-label="${PRESTIGE_NAME[n]}">${lines}</svg>`;
}

const glint = (col, w = 70, delay = 0) => `<div class="tc-glint" aria-hidden="true" style="position: absolute; top: -40%; left: 0; width: ${w}px; height: 180%; background: linear-gradient(90deg, rgba(255,255,255,0), ${col}, rgba(255,255,255,0)); pointer-events: none${delay ? `; animation-delay: ${delay}s` : ''}"></div>`;
const layer = bg => `<div aria-hidden="true" style="position: absolute; inset: 0; background: ${bg}; pointer-events: none"></div>`;
// A holo sheen that drifts across. The gradient sits on a strip four cards
// wide that slides sideways, which a phone can move without repainting it
// (animating background-position repaints the whole sheen every frame).
const moving = (bg, extra = '') => `<div aria-hidden="true" style="position: absolute; inset: 0; overflow: hidden; pointer-events: none; ${extra}"><div class="tc-holo-slide" style="position: absolute; top: 0; bottom: 0; left: 0; width: 400%; background: ${bg}; background-size: 50% 100%"></div></div>`;
const hatch = col => layer(`repeating-linear-gradient(45deg, ${col} 0px, ${col} 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 10px), repeating-linear-gradient(-45deg, ${col} 0px, ${col} 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 10px)`);
const kitStripes = a => layer(`repeating-linear-gradient(-28deg, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 34px, rgba(245,196,0,${a}) 34px, rgba(245,196,0,${a}) 46px, rgba(0,0,0,0) 46px, rgba(0,0,0,0) 58px, rgba(245,196,0,${a}) 58px, rgba(245,196,0,${a}) 62px)`);
const carbon = layer('repeating-linear-gradient(45deg, rgba(255,255,255,0.035) 0px, rgba(255,255,255,0.035) 2px, rgba(0,0,0,0) 2px, rgba(0,0,0,0) 4px), repeating-linear-gradient(-45deg, rgba(0,0,0,0.35) 0px, rgba(0,0,0,0.35) 2px, rgba(0,0,0,0) 2px, rgba(0,0,0,0) 4px)');
const crest = '<svg aria-hidden="true" width="240" height="240" viewBox="0 0 100 100" style="position: absolute; right: -60px; bottom: -40px; opacity: 0.07; pointer-events: none"><circle cx="50" cy="50" r="46" fill="none" stroke="#f5c400" stroke-width="4"></circle><circle cx="50" cy="50" r="30" fill="none" stroke="#f5c400" stroke-width="4"></circle><circle cx="50" cy="50" r="12" fill="#f5c400"></circle></svg>';
const STARS = [[12, 18, 1.5], [78, 9, 1], [88, 64, 1.5], [6, 72, 1], [52, 95, 1.5], [30, 6, 1], [95, 30, 1], [64, 40, 1], [20, 48, 1], [44, 22, 1.5], [72, 84, 1], [8, 90, 1.5]];
const stars = n => layer(STARS.slice(0, n).map(([x, y, z]) => `radial-gradient(${z}px ${z}px at ${x}% ${y}%, #ffffff, rgba(255,255,255,0))`).join(', ')).replace('<div ', '<div class="tc-stars" ');
const nebula = a => moving(`linear-gradient(115deg, rgba(255,111,216,${a}), rgba(122,252,255,${(a * 0.8).toFixed(2)}), rgba(181,140,255,${(a * 1.1).toFixed(2)}), rgba(255,111,216,${a}))`, 'mix-blend-mode: screen');
// --p is where the spark sits across the card, -1 (left) to 1 (right), so a
// tilt lights the sparks up one side to the other.
const spark = (x, y, z, d) => `<svg class="tc-twinkle" aria-hidden="true" width="${z}" height="${z}" viewBox="0 0 20 20" style="position: absolute; left: ${x}px; top: ${y}px; --p: ${(x / 150 - 1).toFixed(2)}; animation-delay: ${d}s; pointer-events: none"><path d="M10 0 L12 8 L20 10 L12 12 L10 20 L8 12 L0 10 L8 8 Z" fill="#ffffff"></path></svg>`;
const HOLO_FRAME = 'linear-gradient(115deg, #ff6fd8, #7afcff, #fff57a, #8affa2, #b58cff, #ff6fd8)';
const holoPhoto = o => moving('linear-gradient(115deg, rgba(255,111,216,0.55), rgba(122,252,255,0.5), rgba(255,245,122,0.5), rgba(138,255,162,0.5), rgba(181,140,255,0.55), rgba(255,111,216,0.55))', `mix-blend-mode: color-dodge; opacity: ${o}`);
// Prestige on the special cards keeps each card's layout and changes its
// finish, as on Base, Foil and Holo: Prestige I raises the card's own look,
// Prestige II trims it in gold. ring() lays a metal edge over the card.
const GOLD_RING = 'linear-gradient(100deg, #6b4a06, #ffe27a, #c08a10, #fff6cf, #b07c08, #ffd75a, #6b4a06)';
const ring = (g, w, r = 16, at = 0) => `<div class="tc-foil-move" aria-hidden="true" style="position: absolute; inset: ${at}px; border-radius: ${r}px; padding: ${w}px; background: ${g}; background-size: 300% 100%; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); pointer-events: none; box-shadow: inset 0 1px 0 rgba(255,255,255,0.5)"></div>`;
const lvlOf = c => Math.max(0, Math.min(2, Number(c.prestige) || 0));
const prestigeTag = lvl => (lvl ? ` · ${PRESTIGE_NAME[lvl].toUpperCase()}` : '');
const chevInline = (lvl, col) => (lvl ? `<span style="display: inline-flex; vertical-align: middle; margin-left: 6px">${chevrons(lvl, col)}</span>` : '');
const metalFrame = (g, glow = '') => `padding: 5px; background: ${g}; box-shadow: ${glow}inset 0 1px 0 rgba(255,255,255,0.6), inset 0 -2px 0 rgba(0,0,0,0.5)`;
const metalInner = g => `border-radius: 12px; background: ${g}; padding: 8px; box-shadow: inset 0 3px 8px rgba(0,0,0,0.7)`;

// One look per card type and level. outer: the card's edge; inner: the
// panel inside it; then the name, photo, stats and footer inks.
const TIERS = {
  base: [
    { outer: 'border: 2px solid #d4a63a; background: linear-gradient(165deg, #1d222b 0%, #14171d 60%, #101217 100%)', inner: 'padding: 8px', initialsBg: 'linear-gradient(160deg, #3a414d, #1b1f26)', initialsInk: '',
      name: 'class="tc-emboss"', pic: 'background: #22262e', chips: { bg: '#20252e', label: '#a7a39a' }, foot: '#a7a39a', tag: '#d4a63a' },
    { outer: 'border: 3px solid #f5c400; background: linear-gradient(165deg, #17181b 0%, #0f1012 100%)', inner: 'padding: 7px', bg: kitStripes(0.16), initialsBg: 'repeating-linear-gradient(-28deg, #1a1a1c 0px, #1a1a1c 30px, #3a3110 30px, #3a3110 40px)', initialsInk: 'color: #f5c400;',
      name: 'style="color: #ffffff"', pic: 'border: 2px solid #f5c400; background: #22262e',
      chips: { bg: '#1b1c20', border: 'border-bottom: 2px solid #f5c400;', label: '#c9c19a', value: 'color: #ffffff' }, foot: '#c9c19a', tag: '#f5c400', chev: '#f5c400' },
    { outer: 'padding: 6px; background: repeating-linear-gradient(-45deg, #f5c400 0px, #f5c400 9px, #dcae00 9px, #dcae00 18px); box-shadow: inset 0 1px 0 rgba(255,255,255,0.55), inset 0 -2px 0 rgba(0,0,0,0.35), inset 0 0 0 1px rgba(0,0,0,0.25)',
      inner: 'border-radius: 11px; background: linear-gradient(165deg, #141518 0%, #060607 100%); padding: 7px; box-shadow: inset 0 0 0 1px rgba(245,196,0,0.55), inset 0 3px 10px rgba(0,0,0,0.8)',
      initialsBg: 'linear-gradient(160deg, #1d1d20, #050506)', initialsInk: 'color: #f5c400;',
      bg: carbon + crest, glints: glint('rgba(255,255,255,0.12)', 50),
      name: 'style="color: #ffffff; border-bottom: 3px solid #f5c400; padding-bottom: 1px"', pic: 'border: 1px solid #3a3a40; box-shadow: 0 0 0 3px #050506, 0 0 0 4px rgba(245,196,0,0.6); background: #22262e', img: 'filter: contrast(1.12) saturate(0.9)',
      chips: { bg: '#0c0c0e', border: 'border: 1px solid #2e2e33; border-top: 2px solid #f5c400; padding: 5px 0;', label: '#a9a59a', value: 'color: #f5c400' }, foot: '#8f8b80', tag: '#f5c400', chev: '#f5c400' },
  ],
  foil: [
    { outer: metalFrame('linear-gradient(135deg, #5a3417 0%, #d99a62 22%, #8f5a2c 42%, #f2c49a 58%, #7a4a22 78%, #c98a52 100%)'),
      inner: metalInner('linear-gradient(160deg, #24170d 0%, #150e08 55%, #2a1a0e 100%)'),
      initialsBg: 'linear-gradient(160deg, #6b4220, #2a1a0e)', initialsInk: 'color: #f6d2ae;', glints: glint('rgba(246,210,174,0.35)'),
      name: 'style="font-weight: 800; color: #e8b07c; text-shadow: 0 1px 0 #f6d2ae, 0 -1px 0 #2e1a0a, 0 2px 5px rgba(0,0,0,0.6)"', pic: 'border: 1px solid #b97b45; background: #22262e', img: 'filter: sepia(0.25) saturate(1.1) contrast(1.05)',
      chips: { bg: 'linear-gradient(180deg, #3a2414, #26170c)', border: 'border: 1px solid #6e4524; padding: 5px 0;', label: '#d6a77c', value: 'color: #f6d2ae' }, foot: '#d6a77c', tag: '#e8b07c' },
    { outer: metalFrame('linear-gradient(135deg, #5f6670 0%, #e9edf2 22%, #9aa2ad 42%, #ffffff 58%, #7d8590 78%, #d6dbe2 100%)'),
      inner: metalInner('linear-gradient(160deg, #161a20 0%, #0d1014 55%, #1a1f26 100%)'),
      initialsBg: 'linear-gradient(160deg, #6f7782, #1a1f26)', initialsInk: 'color: #ffffff;', bg: hatch('rgba(220,228,240,0.05)'), glints: glint('rgba(255,255,255,0.4)'),
      name: 'style="font-weight: 800; color: #eef1f5; text-shadow: 0 1px 0 #ffffff, 0 -1px 0 #1c2028, 0 2px 5px rgba(0,0,0,0.6)"', pic: 'border: 1px solid #b8c0ca; background: #22262e', img: 'filter: saturate(0.85) contrast(1.06)',
      chips: { bg: 'linear-gradient(180deg, #262c35, #171b21)', border: 'border: 1px solid #5b636e; padding: 5px 0;', label: '#b9c1cc', value: 'color: #ffffff' }, foot: '#b9c1cc', tag: '#eef1f5', chev: '#eef1f5' },
    { outer: metalFrame('linear-gradient(135deg, #6b4a06 0%, #ffe27a 18%, #c08a10 36%, #fff6cf 52%, #b07c08 70%, #ffd75a 86%, #8a6206 100%)'),
      inner: metalInner('radial-gradient(ellipse at 50% 30%, #2e2206 0%, #140f04 60%, #0b0802 100%)'),
      initialsBg: 'linear-gradient(160deg, #a07a12, #2e2206)', initialsInk: 'color: #fff6cf;', bg: hatch('rgba(255,214,90,0.07)'),
      glints: glint('rgba(255,246,207,0.45)') + glint('rgba(255,246,207,0.25)', 40, 0.45),
      name: 'style="font-weight: 800; color: #ffe27a; text-shadow: 0 1px 0 #fff6cf, 0 -1px 0 #3a2a04, 0 0 10px rgba(255,214,90,0.45)"', pic: 'border: 1px solid #e0b23a; background: #22262e', img: 'filter: sepia(0.15) saturate(1.15) contrast(1.06)',
      chips: { bg: 'linear-gradient(180deg, #3a2c08, #1d1604)', border: 'border: 1px solid #a07a1a; padding: 5px 0;', label: '#e8cf86', value: 'color: #fff6cf' }, foot: '#e8cf86', tag: '#ffe27a', chev: '#ffe27a' },
  ],
  holo: [
    { outer: `padding: 3px; background: ${HOLO_FRAME}; background-size: 200% 100%`, outerClass: ' tc-holo-move', inner: 'border-radius: 13px; background: #14161d; padding: 8px',
      initialsBg: 'linear-gradient(160deg, #4b3d78, #1d2a44)', initialsInk: '',
      name: 'class="tc-emboss"', pic: '', photo: holoPhoto(0.55), chips: { bg: '#1f242c', label: '#b4b0c8' }, foot: '#b4b0c8', tag: '#c9c4ff' },
    { outer: `padding: 5px; background: ${HOLO_FRAME}; background-size: 200% 100%`, outerClass: ' tc-holo-move',
      inner: 'border-radius: 12px; background: radial-gradient(ellipse at 30% 20%, #2a2050 0%, #15122a 55%, #0d0c16 100%); padding: 7px; box-shadow: inset 0 2px 6px rgba(0,0,0,0.6)',
      initialsBg: 'radial-gradient(ellipse at 30% 25%, #3a2c70, #0d0c16)', initialsInk: 'color: #e8fbff;',
      bg: nebula(0.12) + stars(6), name: 'style="color: #ffffff; text-shadow: 0 0 8px rgba(165,253,255,0.6), 0 0 14px rgba(255,155,227,0.35)"',
      pic: 'border: 1px solid rgba(201,196,255,0.75)', img: 'filter: saturate(1.1)', photo: holoPhoto(0.62),
      chips: { bg: 'rgba(24,20,48,0.92)', border: 'border: 1px solid rgba(181,140,255,0.5); padding: 5px 0;', label: '#cfc6ff', value: 'color: #ffffff' }, foot: '#c9c4ff', tag: '#d8d2ff', chev: '#a5fdff' },
    { outer: `padding: 7px; background: ${HOLO_FRAME}; background-size: 200% 100%`, outerClass: ' tc-holo-move',
      inner: 'border-radius: 10px; border: 1px solid #ffd75a; background: radial-gradient(ellipse at 30% 18%, #4a2290 0%, #1d0f45 40%, #0a0618 75%, #040309 100%); padding: 6px; box-shadow: inset 0 2px 10px rgba(0,0,0,0.75), inset 0 0 30px rgba(122,252,255,0.12)',
      initialsBg: 'radial-gradient(ellipse at 30% 25%, #5a2aa8, #0a0618)', initialsInk: 'color: #ffd75a;',
      bg: nebula(0.26) + stars(12) + spark(18, 52, 12, 0) + spark(250, 300, 14, 0.9) + spark(232, 40, 9, 1.6) + spark(14, 330, 10, 2.2),
      glints: glint('rgba(255,255,255,0.32)') + glint('rgba(165,253,255,0.22)', 40, 0.45),
      name: 'style="background: linear-gradient(90deg, #ff9be3, #a5fdff, #fff8a5, #b0ffc0, #cdb2ff); -webkit-background-clip: text; background-clip: text; color: transparent"',
      pic: 'border: 2px solid rgba(255,215,90,0.85); box-shadow: 0 0 14px rgba(181,140,255,0.6)', img: 'filter: saturate(1.2) contrast(1.06)', photo: holoPhoto(0.8),
      chips: { bg: 'rgba(18,10,44,0.9)', border: 'border: 1px solid rgba(255,215,90,0.55); padding: 5px 0;', label: '#e2d9ff', value: 'color: #ffffff' }, foot: '#d4c9ff', tag: '#ffd75a', chev: '#ffd75a' },
  ],
};

function tierFace(c, st, kind) {
  const lvl = Math.max(0, Math.min(2, Number(c.prestige) || 0));
  const t = TIERS[kind][lvl];
  const label = kind.toUpperCase() + (lvl ? ` · ${PRESTIGE_NAME[lvl].toUpperCase()}` : '');
  return `<div class="tc-face${t.outerClass || ''}" style="${t.outer}">
    <div class="tc-tier" style="${t.inner}">
      ${t.bg || ''}${t.glints || ''}
      <div class="tc-namerow"><div class="tc-name" ${t.name}>${esc(c.name)}</div>${chevrons(lvl, t.chev)}</div>
      <div class="tc-pic" style="${t.pic}">${photo(c, kind, { style: t.img || '', bg: t.initialsBg, ink: t.initialsInk })}${t.photo || ''}<div class="tc-recess" aria-hidden="true"></div></div>
      ${stats(st, t.chips)}
      <div class="tc-foot" style="position: relative; color: ${t.foot}"><span>UoS Darts</span><span style="color: ${t.tag}; font-weight: 600; letter-spacing: 0.3px">${label}</span></div>
    </div>
  </div>`;
}

// Each Signature card can have its own autograph text (info.sig, otherwise
// the player's name) and its own hand (info.font, otherwise one picked from
// the player's slug). size is the font size that fits about 10 letters.
const SIG_FONTS = {
  herr: { family: "'Herr Von Muellerhoff'", size: 62 },
  delafield: { family: "'Mrs Saint Delafield'", size: 60 },
  doulaise: { family: "'Monsieur La Doulaise'", size: 50 },
  dafoe: { family: "'Mr Dafoe'", size: 52 },
  kristi: { family: "'Kristi'", size: 64 },
  aurore: { family: "'La Belle Aurore'", size: 42 },
  dawning: { family: "'Dawning of a New Day'", size: 46 },
  apple: { family: "'Homemade Apple'", size: 32 },
  yellowtail: { family: "'Yellowtail'", size: 44 },
};
function sigFont(c) {
  const keys = Object.keys(SIG_FONTS);
  const pick = (c.info || {}).font;
  if (SIG_FONTS[pick]) return SIG_FONTS[pick];
  let h = 0;
  for (const ch of String(c.player_slug)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SIG_FONTS[keys[h % keys.length]];
}

function signatureFace(c) {
  const text = (c.info || {}).sig || c.name;
  const f = sigFont(c);
  // Longer autographs get smaller so they stay on the card.
  const size = Math.round(f.size * Math.min(1, 10 / Math.max(10, String(text).length)) ** 0.8);
  return `<div class="tc-face tc-foil-move" style="padding: 4px; background: linear-gradient(100deg, #5d626b, #e9ecf1, #8e939c, #ffffff, #5d626b, #cfd3da, #5d626b); background-size: 300% 100%; box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), inset 0 -2px 0 rgba(0,0,0,0.5)">
    <div style="position: relative; width: 100%; height: 100%; border-radius: 12px; overflow: hidden; background: linear-gradient(160deg, #1d2025 0%, #111215 55%, #1b1e23 100%); padding: 16px 18px 14px; display: flex; flex-direction: column; box-shadow: inset 0 3px 10px rgba(0,0,0,0.8)">
      <div aria-hidden="true" style="position: absolute; inset: 0; background: repeating-linear-gradient(90deg, rgba(255,255,255,0.022) 0 1px, rgba(255,255,255,0) 1px 3px)"></div>
      <div class="tc-glint" aria-hidden="true" style="position: absolute; top: -40%; left: 0; width: 60px; height: 180%; background: linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.12), rgba(255,255,255,0)); pointer-events: none"></div>
      <div aria-hidden="true" style="position: absolute; inset: 7px; border-radius: 8px; box-shadow: inset 0 0 0 1px rgba(200,205,214,0.35)"></div>
      <div style="position: relative; height: 196px; flex: none">
        <div style="position: absolute; inset: 0; border-radius: 4px; overflow: hidden; box-shadow: 0 0 0 1px rgba(233,236,241,0.65), 0 0 0 4px #111215, 0 0 0 5px rgba(233,236,241,0.22), 0 8px 18px rgba(0,0,0,0.6)">
          ${photo(c, 'signature')}
          <div aria-hidden="true" style="position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 40%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.45) 100%)"></div>
        </div>
        <span class="tc-cond" style="position: absolute; left: 8px; top: 8px; padding: 2px 7px; border-radius: 2px; font-weight: 800; font-size: 11px; letter-spacing: 3px; color: #16181c; background: linear-gradient(100deg, #9aa0aa, #f4f6f9 40%, #b7bcc5 60%, #ffffff); box-shadow: 0 1px 3px rgba(0,0,0,0.6)">AUTO</span>
        <span class="tc-cond" style="position: absolute; right: 8px; top: 9px; font-weight: 700; font-size: 10px; letter-spacing: 2px; color: #e6e9ee; text-shadow: 0 1px 2px rgba(0,0,0,0.9)">${seasonText(c)}</span>
        <div class="tc-seal-spin" aria-hidden="true" style="position: absolute; right: -6px; bottom: -10px; width: 30px; height: 30px; border-radius: 50%; background: conic-gradient(#ff8ad8, #8afcff, #fff38a, #9dffb0, #b99bff, #ff8ad8); box-shadow: 0 0 0 2px #111215, 0 0 0 3px rgba(233,236,241,0.7), 0 3px 6px rgba(0,0,0,0.7)">
          <div style="position: absolute; inset: 7px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, rgba(255,255,255,0.9), rgba(255,255,255,0.15) 60%); mix-blend-mode: screen"></div>
        </div>
      </div>
      <div class="tc-silver" style="position: relative; height: 84px; flex: none; margin-top: auto; display: flex; align-items: flex-end; justify-content: center; font-family: ${f.family}, cursive; font-size: ${size}px; line-height: 1; padding: 0 8px; white-space: nowrap; overflow: visible; transform: translateY(0.2em) rotate(-3deg); transform-origin: 50% 100%; filter: drop-shadow(0 1px 1px rgba(0,0,0,0.9)) drop-shadow(0 0 6px rgba(255,255,255,0.18))">${esc(text)}</div>
      <div aria-hidden="true" style="position: relative; flex: none; margin: 0 10px; height: 1px; background: linear-gradient(90deg, rgba(200,205,214,0), rgba(220,225,232,0.8) 20%, rgba(220,225,232,0.8) 80%, rgba(200,205,214,0))"></div>
      <div class="tc-cond" style="position: relative; flex: none; margin-top: 14px; text-align: center; font-weight: 700; font-size: 18px; letter-spacing: 5px; color: #e6e9ee; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 0 rgba(0,0,0,0.8)">${esc(c.name)}</div>
      <div style="position: relative; flex: none; margin-top: 16px; display: flex; justify-content: space-between; align-items: baseline">
        <span style="font-size: 10px; letter-spacing: 2px; color: #9aa0aa; white-space: nowrap">AUTHENTIC SIGNATURE</span>
        <span class="tc-silver tc-cond" style="font-weight: 700; font-size: 17px; white-space: nowrap">${esc(serialText(c))}</span>
      </div>
    </div>
  </div>`;
}

// White and gold, with the name struck in gold. Long names get smaller so
// they stay on one line above the Legend plate.
function legendFace(c) {
  const lvl = lvlOf(c);
  const len = String(c.name).length;
  const size = len > 15 ? 24 : len > 13 ? 27 : len > 11 ? 30 : 34;
  // Prestige II turns the card black, with the gold brighter to read on it.
  const dark = lvl === 2;
  const gold = dark
    ? 'background: linear-gradient(100deg, #b8892c 0%, #fff3d0 30%, #d9a84a 50%, #ffe9a8 66%, #b8892c 100%); -webkit-background-clip: text; background-clip: text; color: transparent;'
    : 'background: linear-gradient(100deg, #6b4c10 0%, #c99b3c 28%, #7a5714 48%, #ddb75c 64%, #6b4c10 100%); -webkit-background-clip: text; background-clip: text; color: transparent;';
  const emboss = dark
    ? 'filter: drop-shadow(0 1px 0 rgba(0,0,0,0.9)) drop-shadow(0 0 10px rgba(255,214,90,0.55)) drop-shadow(0 0 22px rgba(255,214,90,0.25));'
    : 'filter: drop-shadow(0 1px 0 rgba(255,255,255,0.95)) drop-shadow(0 -1px 0 rgba(95,66,12,0.55)) drop-shadow(0 2px 2px rgba(120,88,24,0.3));';
  const frame = 'linear-gradient(135deg, #8a6a22 0%, #f6e3a1 22%, #b8892c 44%, #fff4cf 60%, #9c7424 80%, #e9cf86 100%)';
  const ground = dark ? 'radial-gradient(ellipse at 50% 30%, #2a2210 0%, #0f0c06 65%, #050403 100%)' : 'radial-gradient(ellipse at 50% 32%, #ffffff 0%, #faf7ef 62%, #eee6d2 100%)';
  const ink = dark ? '#e9cf86' : '#9c7a2e';
  // Prestige I puts a gold glow behind the player on the white card; Prestige
  // II turns the card black with a stronger glow and more sparkle.
  // The glow sits behind the player; the sliding shine and the sparkle go
  // over the photo, so they cross the cut-out player too.
  const back = lvl === 1
    ? layer('radial-gradient(ellipse at 50% 45%, rgba(246,227,161,0.45) 0%, rgba(246,227,161,0) 55%)')
    : dark ? layer('radial-gradient(ellipse at 50% 42%, rgba(255,214,90,0.32) 0%, rgba(255,214,90,0) 55%)') + hatch('rgba(233,207,134,0.05)') : '';
  const front = lvl === 1
    ? glint('rgba(255,244,207,0.55)')
    : dark ? glint('rgba(255,246,207,0.35)') + glint('rgba(255,246,207,0.2)', 40, 0.45)
      + spark(24, 52, 14, 0) + spark(252, 110, 16, 0.9) + spark(30, 250, 11, 1.6) + spark(250, 300, 12, 2.2) + spark(140, 40, 9, 1.2) + spark(60, 150, 8, 2.6) : '';
  return `<div class="tc-face${lvl ? ' tc-foil-move' : ''}" style="padding: ${[5, 7, 9][lvl]}px; background: ${frame}; ${lvl ? 'background-size: 300% 100%;' : ''} box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), inset 0 -2px 0 rgba(80,55,10,0.5)">
    <div style="position: relative; width: 100%; height: 100%; border-radius: 12px; overflow: hidden; background: ${ground}">
      ${back}
      <div aria-hidden="true" style="position: absolute; inset: 7px; border-radius: 8px; box-shadow: inset 0 0 0 1px #c9a24a, inset 0 0 0 3px ${dark ? '#0f0c06' : '#fffaf0'}, inset 0 0 0 4px rgba(201,162,74,0.55)"></div>
      <div class="tc-cond" style="position: absolute; left: 0; right: 0; top: 19px; display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 700; font-size: 11px; letter-spacing: 5px; color: ${ink}">
        <span aria-hidden="true">★</span><span>UoS DARTS · LEGENDS</span><span aria-hidden="true">★</span>
      </div>
      <div class="tc-cond" style="position: absolute; left: 0; right: 0; bottom: 13px; text-align: center; font-weight: 700; font-size: 9px; letter-spacing: 4px; color: ${dark ? '#bfa35a' : '#b8995a'}">${seasonText(c)}${prestigeTag(lvl)}</div>
      <div style="position: absolute; left: 18px; right: 18px; top: 38px; height: 252px; -webkit-mask-image: linear-gradient(180deg, #000 80%, rgba(0,0,0,0) 100%); mask-image: linear-gradient(180deg, #000 80%, rgba(0,0,0,0) 100%)">
        ${photo(c, 'legend', { style: `object-fit: contain; object-position: 50% 100%; filter: grayscale(1) contrast(1.1) ${dark ? 'sepia(0.35) brightness(1.05)' : ''} drop-shadow(0 6px 10px rgba(0,0,0,${dark ? 0.5 : 0.18}))` })}
      </div>
      ${front}
      <div aria-hidden="true" style="position: absolute; left: 40px; right: 40px; top: 298px; height: 1px; background: linear-gradient(90deg, rgba(201,162,74,0), #c9a24a, rgba(201,162,74,0))"></div>
      <div class="tc-cond" style="position: absolute; left: 12px; right: 12px; top: 306px; height: 40px; display: flex; align-items: center; justify-content: center; white-space: nowrap; font-weight: 800; font-size: ${size}px; letter-spacing: 2px; text-transform: uppercase; line-height: 1; ${gold} ${emboss}">${esc(c.name)}</div>
      <div style="position: absolute; left: 0; right: 0; bottom: 28px; display: flex; justify-content: center; align-items: center">
        ${lvl ? `<span class="tc-cond" style="font-weight: 800; font-size: 15px; letter-spacing: 8px; padding: 3px 8px 3px 16px; border-radius: 2px; color: ${dark ? '#0f0c06' : '#ffffff'}; background: linear-gradient(100deg, #9c7a2e, #f8e7b0 35%, #b8892c 55%, #fff3d0 75%, #a07c2c); box-shadow: 0 1px 3px rgba(0,0,0,0.35)${dark ? ', 0 0 14px rgba(255,214,90,0.45)' : ''}; ${dark ? '' : 'text-shadow: 0 1px 1px rgba(90,60,10,0.6);'}">LEGEND</span>` : '<span class="tc-gold tc-cond" style="font-weight: 800; font-size: 15px; letter-spacing: 8px; padding: 3px 8px 3px 16px; border: 1px solid #c9b98a; border-radius: 2px">LEGEND</span>'}${chevInline(lvl, dark ? '#ffe27a' : '#b8892c')}
      </div>
    </div>
  </div>`;
}

function stageFace(c) {
  const i = c.info || {};
  const lvl = lvlOf(c);
  const star = '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" fill="#a98af0"/></svg>';
  return `<div class="tc-face" style="background: #0c0814">
    <div style="position: absolute; left: 0; right: 0; top: 0; height: 270px; overflow: hidden; border-radius: 16px 16px 0 0">
      ${photo(c, 'stage-winner', { key: i.key || '', style: 'object-position: 50% 18%; filter: contrast(1.1) saturate(0.9)' })}
      <div aria-hidden="true" style="position: absolute; inset: 0; background: linear-gradient(180deg, rgba(12,8,20,0.55) 0%, rgba(12,8,20,0) 30%, rgba(12,8,20,0) 55%, rgba(12,8,20,1) 100%)"></div>
    </div>
    <div style="position: absolute; left: 14px; right: 14px; top: 14px; display: flex; justify-content: space-between; align-items: center">
      <span class="tc-sw" style="color: #ffffff; display: flex; align-items: center; gap: 6px; flex: none; white-space: nowrap">${star}STAGE WINNER</span>
      <span class="tc-sw" style="color: #d9ccf5">${esc(String(i.event || '').toUpperCase())}</span>
    </div>
    ${lvl ? `<div aria-hidden="true" style="position: absolute; right: 16px; top: 220px">${chevrons(lvl, lvl === 2 ? '#f0e2ff' : '#d8c8ff')}</div>` : ''}
    <div class="tc-cond" style="position: absolute; left: 16px; right: ${lvl ? 46 : 16}px; top: 214px; font-weight: 800; font-size: ${String(c.name).length > 14 ? 29 : 34}px; line-height: 1; letter-spacing: 1px; text-transform: uppercase; ${lvl === 2 ? 'background: linear-gradient(90deg, #ffffff 0%, #eadcff 30%, #ffc9ef 55%, #c9f0ff 80%, #ffffff 100%); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.85)) drop-shadow(0 0 10px rgba(200,160,255,0.55))' : 'text-shadow: 0 2px 8px rgba(0,0,0,0.8)'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(c.name)}</div>
    <div style="position: absolute; left: 16px; right: 16px; top: 262px; display: flex; align-items: center; gap: 14px">
      <div class="tc-cond" style="flex: none; white-space: nowrap; font-weight: 900; font-size: 64px; line-height: 1; ${lvl === 2 ? 'background: linear-gradient(180deg, #ffffff 0%, #f0e2ff 35%, #b48cff 70%, #e0c8ff 100%); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 0 12px rgba(180,140,255,0.8))' : lvl === 1 ? 'color: #ffffff; text-shadow: 0 0 14px rgba(180,140,255,0.9), 0 0 30px rgba(140,90,255,0.6)' : 'color: #ffffff; text-shadow: 0 0 18px rgba(169,138,240,0.6)'}">${esc(i.score || '')}</div>
      <div style="min-width: 0; display: flex; flex-direction: column; gap: 2px">
        <span style="font-size: 11px; letter-spacing: 3px; color: #a98af0; font-weight: 600">BEAT</span>
        <span class="tc-cond" style="font-weight: 700; font-size: 20px; line-height: 1.05">${esc(i.opponent || '')}</span>
      </div>
    </div>
    <div style="position: absolute; left: 16px; right: 16px; bottom: 16px">
      <div style="border-top: 1px solid rgba(169,138,240,0.35); padding-top: 10px; display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #b9aed0">
        <span>${esc((String(i.event || '').match(/\d{4}/) || [''])[0])}</span>
        <span class="tc-cond" style="font-weight: 700; font-size: 10px; letter-spacing: 2px; color: ${lvl ? '#d8c8ff' : '#a98af0'}">${seasonText(c)}${prestigeTag(lvl)}</span>
        ${i.result ? `<span class="tc-cond" style="border: 1px solid rgba(169,138,240,0.6); border-radius: 3px; padding: 2px 7px; color: #e3d9fa; font-weight: 700; letter-spacing: 1px">${esc(String(i.result).toUpperCase().replace(/\bUOS\b/, 'UoS'))}</span>` : ''}
      </div>
    </div>
    ${lvl === 1 ? layer('linear-gradient(180deg, rgba(150,90,255,0.35) 0%, rgba(150,90,255,0.12) 45%, rgba(90,40,200,0.35) 100%)').replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: overlay')
        + layer('radial-gradient(ellipse 80% 40% at 50% 0%, rgba(190,150,255,0.35), rgba(190,150,255,0) 70%)').replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: screen')
        + stars(10) + spark(255, 70, 11, 0) + spark(22, 300, 9, 1.4) + glint('rgba(216,200,255,0.4)')
        + '<div aria-hidden="true" class="tc-aura" style="position: absolute; inset: 0; border-radius: 16px; box-shadow: inset 0 0 0 4px #b48cff, inset 0 0 22px rgba(180,140,255,0.9), inset 0 0 50px rgba(140,90,255,0.45); pointer-events: none"></div>'
      : lvl === 2 ? layer('linear-gradient(180deg, rgba(170,110,255,0.45) 0%, rgba(150,90,255,0.16) 45%, rgba(110,50,230,0.45) 100%)').replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: overlay')
        + layer('radial-gradient(ellipse 90% 45% at 50% 0%, rgba(220,190,255,0.5), rgba(220,190,255,0) 70%)').replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: screen')
        + stars(16) + spark(250, 60, 15, 0) + spark(20, 170, 12, 1.1) + spark(262, 330, 13, 2) + spark(150, 30, 10, 1.6) + spark(40, 52, 9, 0.6) + spark(232, 250, 10, 1.9)
        + glint('rgba(240,225,255,0.45)') + glint('rgba(255,200,240,0.28)', 40, 0.45)
        + '<div aria-hidden="true" class="tc-aura" style="position: absolute; inset: 7px; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.55), inset 0 0 24px rgba(200,160,255,0.95), inset 0 0 60px rgba(255,140,220,0.35); pointer-events: none"></div>'
        + ring('linear-gradient(100deg, #6a3cc8, #f0e2ff, #b48cff, #ff9be3, #8fd8ff, #d8c8ff, #6a3cc8)', 7)
      : '<div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 16px; box-shadow: inset 0 0 0 2px #a98af0; pointer-events: none"></div>'}
  </div>`;
}

// Landscape, 420 x 300.
function momentsFace(c) {
  const i = c.info || {};
  return `<div class="tc-face" style="border-radius: 14px; background: #0b0f16">
    <div style="position: absolute; inset: 0">${photo(c, 'moments', { key: i.key || '', size: 96, style: 'filter: contrast(1.06) saturate(0.92)', initials: 'justify-content: flex-end; align-items: flex-start; padding: 52px 34px 0 0; opacity: 0.85' })}</div>
    <div aria-hidden="true" style="position: absolute; inset: 0; background: linear-gradient(180deg, rgba(8,11,18,0.5) 0%, rgba(8,11,18,0) 24%, rgba(8,11,18,0) 48%, rgba(8,11,18,0.94) 100%)"></div>
    <div aria-hidden="true" style="position: absolute; inset: 10px; border-radius: 6px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.5)"></div>
    <div class="tc-cond" style="position: absolute; left: 26px; top: 24px; font-weight: 600; font-size: 12px; letter-spacing: 6px; color: #ffffff">MOMENTS</div>
    <div class="tc-cond" style="position: absolute; right: 26px; top: 22px; font-weight: 600; font-size: 15px; letter-spacing: 2px; color: #ffffff">${esc(serialText(c))}</div>
    <div class="tc-cond" style="position: absolute; right: 26px; top: 42px; font-weight: 600; font-size: 10px; letter-spacing: 2px; color: rgba(255,255,255,0.75)">${seasonText(c)}</div>
    <div style="position: absolute; left: 26px; right: 26px; bottom: 24px; text-align: left">
      <div class="tc-cond" style="margin-bottom: 6px; font-weight: 700; font-size: 14px; letter-spacing: 3px; text-transform: uppercase; color: #d3d9e3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(c.name)}</div>
      <div class="tc-cond" style="max-width: 300px; font-weight: 800; font-size: 36px; line-height: 0.95; text-transform: uppercase; color: #ffffff">${esc(i.title || '')}</div>
      ${i.sub ? `<div style="margin: 8px 0; width: 36px; border-top: 1px solid rgba(255,255,255,0.7)"></div><div style="font-size: 12px; color: #d3d9e3">${esc(i.sub)}</div>` : ''}
    </div>
  </div>`;
}

function oneOfOneFace(c, ctx) {
  const corner = s => `<div class="tc-corner" aria-hidden="true" style="${s}"></div>`;
  return `<div class="tc-face tc-foil-move" style="padding: 7px; background: linear-gradient(100deg, #6b5118, #f8e7b0, #a07c2c, #fff6dc, #7d6020, #f8e7b0, #6b5118); background-size: 300% 100%; box-shadow: inset 0 1px 0 rgba(255,255,255,0.8), inset 0 -2px 0 rgba(60,40,5,0.7)">
    <div style="position: relative; width: 100%; height: 100%; border-radius: 10px; overflow: hidden; background: radial-gradient(ellipse at 50% 30%, #1c170e 0%, #070605 70%); box-shadow: inset 0 0 0 1px #3a2a08, inset 0 4px 12px rgba(0,0,0,0.9)">
      ${corner('left: 10px; top: 10px; border-left-width: 2px; border-top-width: 2px')}
      ${corner('right: 10px; top: 10px; border-right-width: 2px; border-top-width: 2px')}
      ${corner('left: 10px; bottom: 10px; border-left-width: 2px; border-bottom-width: 2px')}
      ${corner('right: 10px; bottom: 10px; border-right-width: 2px; border-bottom-width: 2px')}
      <div style="position: absolute; left: 0; right: 0; top: 10px; display: flex; justify-content: center">
        <img src="${LOGO}" alt="UoS Darts" style="width: 28px; filter: sepia(0.4) saturate(1.2) drop-shadow(0 1px 1px rgba(0,0,0,0.8))">
      </div>
      <div style="position: absolute; left: 22px; right: 22px; top: 52px; height: 186px; border-radius: 4px; overflow: hidden; box-shadow: 0 0 0 1px #e9cf86, 0 0 0 4px #070605, 0 0 0 5px rgba(233,207,134,0.6)">
        ${photo(c, 'one-of-one', { style: 'filter: contrast(1.08) saturate(0.95)' })}
      </div>
      <div class="tc-gold tc-cond" style="position: absolute; left: 10px; right: 10px; top: 254px; text-align: center; font-weight: 800; font-size: ${String(c.name).length > 14 ? 23 : String(c.name).length > 11 ? 26 : 28}px; letter-spacing: ${String(c.name).length > 14 ? 2 : 4}px; text-transform: uppercase; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(c.name)}</div>
      <div style="position: absolute; left: 0; right: 0; top: 290px; display: flex; align-items: center; justify-content: center; gap: 12px">
        <span style="width: 40px; border-top: 1px solid rgba(233,207,134,0.6)"></span>
        <span class="tc-gold tc-cond" style="font-weight: 900; font-size: 46px; line-height: 1; letter-spacing: 2px">1/1</span>
        <span style="width: 40px; border-top: 1px solid rgba(233,207,134,0.6)"></span>
      </div>
      <div class="tc-cond" style="position: absolute; left: 0; right: 0; top: 342px; text-align: center; font-weight: 600; font-size: 12px; letter-spacing: 9px; color: #cdb578">ONE OF ONE</div>
      <div style="position: absolute; left: 38px; right: 38px; bottom: 16px; display: flex; justify-content: space-between; align-items: center">
        <div class="tc-seal-spin" aria-hidden="true" style="flex: none; width: 22px; height: 22px; border-radius: 50%; background: conic-gradient(#ff8ad8, #8afcff, #fff38a, #9dffb0, #b99bff, #ff8ad8); box-shadow: 0 0 0 1px rgba(255,255,255,0.6), 0 1px 3px rgba(0,0,0,0.8)"></div>
        <span style="min-width: 0; margin-left: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11px; letter-spacing: 1px; color: #bfa35a">${ctx.owner ? `${seasonText(c)} · Opened by ${esc(ctx.owner)}` : seasonText(c)}</span>
      </div>
    </div>
  </div>`;
}

// Matte black with a silver edge, in memory of a member.
function tributeFace(c) {
  const url = cardImage(c.player_slug, 'tribute');
  const pic = url
    ? `<img class="tc-photo" src="${esc(url)}" alt="${esc(c.name)}" style="filter: grayscale(1) contrast(1.05)">`
    : `<div aria-hidden="true" style="position: absolute; left: 50%; top: 52px; width: 78px; height: 78px; margin-left: -39px; border-radius: 50%; background: #4a4e57"></div>
       <div aria-hidden="true" style="position: absolute; left: 50%; top: 138px; width: 150px; height: 110px; margin-left: -75px; border-radius: 75px 75px 0 0; background: #4a4e57"></div>`;
  return `<div class="tc-face tc-foil-move" style="padding: 4px; background: linear-gradient(100deg, #6a6f79, #e9ecf1, #8e939c, #ffffff, #6a6f79, #d5d9e0, #6a6f79); background-size: 300% 100%">
    <div style="position: relative; width: 100%; height: 100%; border-radius: 13px; overflow: hidden; background: radial-gradient(ellipse at 50% 30%, #1d1f24 0%, #0c0d10 75%)">
      <div aria-hidden="true" style="position: absolute; inset: 9px; border-radius: 8px; box-shadow: inset 0 0 0 1px rgba(213,217,224,0.4)"></div>
      <div class="tc-cond" style="position: absolute; left: 0; right: 0; top: 24px; text-align: center; font-weight: 600; font-size: 12px; letter-spacing: 7px; color: #b7bcc5">IN MEMORY OF</div>
      <div style="position: absolute; left: 50%; top: 46px; width: 188px; height: 202px; margin-left: -94px; border-radius: 94px 94px 4px 4px; overflow: hidden; background: linear-gradient(180deg, #34373e, #1f2126); box-shadow: 0 0 0 4px #0c0d10, 0 0 0 5px rgba(213,217,224,0.55)">${pic}</div>
      <div style="position: absolute; left: 16px; right: 16px; top: 264px; text-align: center">
        <div class="tc-silver" style="font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: 30px; line-height: 1.05">${esc(c.name)}</div>
        <div style="margin-top: 10px; font-family: 'Cormorant Garamond', serif; font-style: italic; font-weight: 500; font-size: 16px; color: #d5d9e0">Gone but never forgotten</div>
      </div>
      <div style="position: absolute; left: 28px; right: 28px; bottom: 18px; display: flex; justify-content: space-between; align-items: center">
        <img src="${LOGO}" alt="UoS Darts" style="width: 26px; filter: grayscale(1) brightness(1.6) contrast(0.9)">
        <span style="display: flex; flex-direction: column; align-items: flex-end; gap: 2px">
          <span class="tc-cond" style="font-weight: 600; font-size: 9px; letter-spacing: 2px; color: #9aa0aa">${seasonText(c)}</span>
          <span class="tc-silver tc-cond" style="font-weight: 700; font-size: 14px; letter-spacing: 3px">TRIBUTE · 1 / 1</span>
        </span>
      </div>
    </div>
  </div>`;
}

// One-off cards made for one person, like the Tribute. Each has its own
// design, named in info.design. They come up as 1 of 1s.
function specialFace(c) {
  const d = (c.info || {}).design;
  if (d === 'tight') return tightFace(c);
  if (NOTES[d]) return noteFace(c, NOTES[d]);
  return oneOfOneFace(c, {});
}

// The banknote 1 of 1s: one layout, each in its own currency. The Vendor is
// a green pound note; The Gambler is an oxblood casino note with a spade
// watermark and poker-chip denominations. The spade is drawn rather than
// typed, because some phones show the ♠ character as a solid emoji.
const NOTES = {
  vendor: { ink: '#0f4a30', deep: '#0a2e1e', paper: '#e3f0df', paperHi: '#eaf4e6', paperLo: '#d3e4cd', tint: '#d6ead2', accent: '#3f9a6a',
    rgb: '15,74,48', deepRgb: '10,46,30', lines: '120,150,110', mark: '£', serial: 'UD 000001', serialInk: '#9c2b20',
    frame: 'linear-gradient(100deg, #0a2e1e, #2f8a5a, #0f4a30, #7fcf9c, #0f4a30, #2f8a5a, #0a2e1e)',
    thread: 'linear-gradient(180deg, #9fb5ad, #eef7f2, #8faaa0, #ffffff, #9fb5ad, #d9b8ff, #8fd8ff, #b8f5d0, #9fb5ad)',
    title: 'The Vendor', role: 'Foundry Salesman' },
  gambler: { ink: '#6e1420', deep: '#3d0a12', paper: '#f2e6d4', paperHi: '#f8efe2', paperLo: '#e6d6bf', tint: '#efdcc6', accent: '#b8862c',
    rgb: '110,20,32', deepRgb: '61,10,18', lines: '150,110,90', mark: '♠', serial: 'UD 000002', serialInk: '#1d1a17',
    frame: 'linear-gradient(100deg, #2a070c, #8a1d2a, #4a0e16, #e0b45a, #4a0e16, #8a1d2a, #2a070c)',
    thread: 'linear-gradient(180deg, #b9a58a, #f6eedd, #a8916f, #ffffff, #b9a58a, #ffb3c2, #ffd98a, #d9b8ff, #b9a58a)',
    title: 'The Gambler', role: '£500 Profit' },
};

// A banknote: paper with grain and guilloche, the player engraved in an
// oval inside a rosette, 1/1 denominations in the corners, a serial number,
// a watermark, and two quiet security features that shift as the card moves:
// a thin windowed metal thread and a faint sheen on the portrait frame.
function noteFace(c, t) {
  const i = c.info || {};
  const { ink, deep, paper: mint, rgb, deepRgb } = t;
  const title = String(i.title || t.title).toUpperCase();
  const guilloche = `repeating-radial-gradient(circle at 0% 0%, rgba(${rgb},0) 0px, rgba(${rgb},0) 5px, rgba(${rgb},0.09) 5px, rgba(${rgb},0.09) 6px), repeating-radial-gradient(circle at 100% 100%, rgba(${rgb},0) 0px, rgba(${rgb},0) 5px, rgba(${rgb},0.09) 5px, rgba(${rgb},0.09) 6px), repeating-linear-gradient(60deg, rgba(${rgb},0) 0px, rgba(${rgb},0) 3px, rgba(${rgb},0.04) 3px, rgba(${rgb},0.04) 4px)`;
  const iridescent = 'linear-gradient(115deg, #b8f5d0, #8fd8ff, #d9b8ff, #fff1a8, #b8f5d0, #8fd8ff, #d9b8ff)';
  const denom = (pos, size) => `<div aria-hidden="true" style="position: absolute; ${pos}; width: ${size}px; height: ${size}px; border-radius: 50%; background: repeating-conic-gradient(${ink} 0deg 4deg, ${mint} 4deg 8deg); padding: 3px; box-shadow: 0 1px 2px rgba(0,0,0,0.25)">
      <div style="width: 100%; height: 100%; border-radius: 50%; background: ${mint}; display: flex; align-items: center; justify-content: center">
        <span style="display: block; font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: ${Math.round(size * 0.38)}px; line-height: 1; color: ${ink}; transform: translateY(-1px)">1/1</span>
      </div>
    </div>`;
  const micro = Array.from({ length: 14 }, () => 'UoS DARTS RESERVE').join(' · ');
  return `<div class="tc-face tc-foil-move" style="padding: 6px; background: ${t.frame}; background-size: 300% 100%; box-shadow: inset 0 1px 0 rgba(255,255,255,0.4), inset 0 -2px 0 rgba(0,0,0,0.5)">
    <div style="position: relative; width: 100%; height: 100%; border-radius: 10px; overflow: hidden; background: radial-gradient(ellipse at 50% 45%, ${t.paperHi} 0%, ${mint} 55%, ${t.paperLo} 100%)">
      ${layer(guilloche)}
      ${layer('url(/images/packs/tex/grain.jpg) 0 0 / 288px 408px').replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: multiply; opacity: 0.28')}
      ${layer(`repeating-linear-gradient(90deg, rgba(${t.lines},0) 0px, rgba(${t.lines},0) 37px, rgba(${t.lines},0.06) 37px, rgba(${t.lines},0.06) 38px)`)}
      ${t.mark === '♠'
        ? `<svg aria-hidden="true" viewBox="0 0 100 110" style="position: absolute; right: 2px; top: 178px; width: 136px; height: 150px"><path fill="rgba(${rgb},0.07)" d="M50 0C50 0 0 40 0 65c0 17 14 27 28 27 10 0 17-5 20-10-1 10-6 20-16 26h36c-10-6-15-16-16-26 3 5 10 10 20 10 14 0 28-10 28-27C100 40 50 0 50 0z"/></svg>`
        : `<div aria-hidden="true" style="position: absolute; right: -14px; top: 150px; font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: 220px; line-height: 1; color: rgba(${rgb},0.07)">${t.mark}</div>`}
      <div aria-hidden="true" style="position: absolute; inset: 6px; border-radius: 6px; box-shadow: inset 0 0 0 1px rgba(${rgb},0.6), inset 0 0 0 3px ${mint}, inset 0 0 0 4px rgba(${rgb},0.35)"></div>
      <div aria-hidden="true" style="position: absolute; left: 254px; top: 0; bottom: 0; width: 4px; overflow: hidden; -webkit-mask-image: repeating-linear-gradient(180deg, #000 0px, #000 22px, rgba(0,0,0,0.25) 22px, rgba(0,0,0,0.25) 30px); mask-image: repeating-linear-gradient(180deg, #000 0px, #000 22px, rgba(0,0,0,0.25) 22px, rgba(0,0,0,0.25) 30px); opacity: 0.75">
        <div class="tc-thread" style="position: absolute; left: 0; right: 0; top: -80px; bottom: -80px; background: ${t.thread}; background-size: 100% 240px"></div>
      </div>
      <div aria-hidden="true" class="tc-cond" style="position: absolute; left: 12px; right: 12px; top: 63px; font-size: 4px; letter-spacing: 1px; line-height: 1; color: rgba(${rgb},0.65); white-space: nowrap; overflow: hidden">${micro}</div>
      ${denom('left: 12px; top: 12px', 46)}
      ${denom('right: 12px; bottom: 12px', 46)}
      <div style="position: absolute; left: 62px; right: 14px; top: 16px; text-align: right">
        <div class="tc-cond" style="font-weight: 700; font-size: 9px; letter-spacing: 3px; color: ${ink}">UoS DARTS RESERVE</div>
        <div style="margin-top: 2px; font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: ${title.length > 10 ? Math.floor(300 / title.length) : 30}px; line-height: 1; letter-spacing: 1px; white-space: nowrap; color: ${deep}; text-shadow: 0 1px 0 rgba(255,255,255,0.6), 0 -1px 0 rgba(${deepRgb},0.25)">${esc(title)}</div>
      </div>
      <div aria-hidden="true" style="position: absolute; left: 50%; top: 58px; width: 232px; height: 238px; margin-left: -116px; border-radius: 50%; background: repeating-conic-gradient(from 0deg, rgba(${rgb},0.16) 0deg 2deg, rgba(${rgb},0) 2deg 5deg); -webkit-mask-image: radial-gradient(closest-side, rgba(0,0,0,0) 72%, #000 74%, #000 100%); mask-image: radial-gradient(closest-side, rgba(0,0,0,0) 72%, #000 74%, #000 100%)"></div>
      <div style="position: absolute; left: 50%; top: 70px; width: 176px; height: 214px; margin-left: -88px; border-radius: 50%; padding: 5px; background: repeating-conic-gradient(${ink} 0deg 3deg, ${t.accent} 3deg 6deg); box-shadow: 0 0 0 3px ${mint}, 0 0 0 4px rgba(${rgb},0.5)">
        <div class="tc-holo-move" aria-hidden="true" style="position: absolute; inset: 0; border-radius: 50%; background: ${iridescent}; background-size: 200% 100%; mix-blend-mode: color-dodge; opacity: 0.22; pointer-events: none"></div>
        <div style="position: relative; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; isolation: isolate; background: ${mint}">
          ${photo(c, 'special', { key: i.design || '', style: `object-position: ${i.pos || '50% 30%'}; filter: grayscale(1) contrast(1.25) brightness(1.08)` })}
          ${layer(deep).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: lighten')}
          ${layer(t.tint).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: darken')}
          ${layer(`repeating-linear-gradient(0deg, rgba(${deepRgb},0.22) 0px, rgba(${deepRgb},0.22) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 3px)`)}
        </div>
      </div>
      <div style="position: absolute; left: 14px; right: 14px; top: 290px; text-align: center">
        <div class="tc-cond" style="font-weight: 800; font-size: 24px; line-height: 26px; letter-spacing: 3px; text-transform: uppercase; color: ${deep}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 0 rgba(255,255,255,0.5)">${esc(c.name)}</div>
        ${i.nickname ? `<div style="margin-top: 2px; font-family: 'Cormorant Garamond', serif; font-style: italic; font-weight: 500; font-size: 16px; line-height: 18px; color: ${ink}">“${esc(i.nickname)}”</div>` : ''}
      </div>
      <div style="position: absolute; left: 70px; right: 70px; top: 343px; height: 1px; background: rgba(${rgb},0.45)"></div>
      <div style="position: absolute; left: 66px; right: 66px; top: 348px; text-align: center; font-family: 'Cormorant Garamond', serif; font-style: italic; font-size: 12px; line-height: 14px; color: ${ink}">${esc(i.role || t.role)} · ${seasonText(c).replace('SEASON', 'Season')}</div>
      <div class="tc-cond" style="position: absolute; left: 16px; bottom: 16px; font-weight: 700; font-size: 13px; letter-spacing: 2px; color: ${t.serialInk}">${t.serial}</div>
      <div class="tc-seal-spin" aria-hidden="true" style="position: absolute; left: 50%; bottom: 14px; width: 18px; height: 18px; margin-left: -9px; border-radius: 50%; background: conic-gradient(#ff8ad8, #8afcff, #fff38a, #9dffb0, #b99bff, #ff8ad8); box-shadow: 0 0 0 1px rgba(${rgb},0.6)"></div>
      ${glint('rgba(255,255,255,0.35)')}
    </div>
  </div>`;
}

// A street map drawn from the venue's name, so each venue without a photo
// still gets a map of its own. 420 x 300.
function streetMap(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const roads = [];
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI, cx = rnd() * 420, cy = rnd() * 300, w = i < 3 ? 9 : i < 6 ? 5 : 3;
    const dx = Math.cos(a) * 500, dy = Math.sin(a) * 500;
    roads.push(`<line x1="${(cx - dx).toFixed(0)}" y1="${(cy - dy).toFixed(0)}" x2="${(cx + dx).toFixed(0)}" y2="${(cy + dy).toFixed(0)}" stroke="rgba(232,214,160,${i < 3 ? 0.32 : 0.2})" stroke-width="${w}" stroke-linecap="round"/>`);
  }
  const blocks = [];
  for (let i = 0; i < 14; i++) {
    blocks.push(`<rect x="${(rnd() * 400).toFixed(0)}" y="${(rnd() * 280).toFixed(0)}" width="${(18 + rnd() * 40).toFixed(0)}" height="${(14 + rnd() * 30).toFixed(0)}" rx="2" fill="rgba(255,255,255,0.035)"/>`);
  }
  const ry = 60 + rnd() * 180;
  return `<svg width="420" height="300" viewBox="0 0 420 300" aria-hidden="true" style="position: absolute; inset: 0">
    <rect width="420" height="300" fill="#12322a"/>
    <path d="M-10 ${ry.toFixed(0)} C 120 ${(ry - 60).toFixed(0)}, 260 ${(ry + 70).toFixed(0)}, 430 ${(ry - 20).toFixed(0)}" stroke="rgba(120,170,190,0.25)" stroke-width="16" fill="none"/>
    ${blocks.join('')}${roads.join('')}
  </svg>`;
}

// Landscape, 420 x 300: a venue on its map (or its photo), with a pin and
// the address.
function locationFace(c) {
  const i = c.info || {};
  const lvl = lvlOf(c);
  const url = cardImage(c.player_slug, 'location');
  const pin = '<svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true"><path d="M7 0C3.1 0 0 3.1 0 7c0 5.2 7 11 7 11s7-5.8 7-11c0-3.9-3.1-7-7-7zm0 9.6A2.6 2.6 0 1 1 7 4.4a2.6 2.6 0 0 1 0 5.2z" fill="#e9cf86"/></svg>';
  return `<div class="tc-face" style="border-radius: 14px; background: #12322a">
    ${url ? `<img class="tc-photo" src="${esc(url)}" alt="${esc(c.name)}" style="position: absolute; inset: 0; filter: ${lvl === 1 ? 'sepia(0.45) saturate(1.1) contrast(1.05)' : lvl === 2 ? 'sepia(0.3) saturate(1.2) contrast(1.1) brightness(0.9)' : 'saturate(0.85) contrast(1.05)'}">` : streetMap(c.player_slug)}
    ${url ? '' : `<div aria-hidden="true" style="position: absolute; left: 268px; top: 72px; filter: drop-shadow(0 6px 6px rgba(0,0,0,0.5))"><svg width="34" height="44" viewBox="0 0 14 18"><path d="M7 0C3.1 0 0 3.1 0 7c0 5.2 7 11 7 11s7-5.8 7-11c0-3.9-3.1-7-7-7z" fill="#e9cf86"/><circle cx="7" cy="7" r="2.6" fill="#12322a"/></svg></div>`}
    <div aria-hidden="true" style="position: absolute; inset: 0; background: linear-gradient(180deg, rgba(6,18,14,0.55) 0%, rgba(6,18,14,0) 26%, rgba(6,18,14,0) 44%, rgba(6,18,14,0.95) 100%)"></div>
    ${lvl ? '' : '<div aria-hidden="true" style="position: absolute; inset: 10px; border-radius: 6px; box-shadow: inset 0 0 0 1px rgba(233,207,134,0.55)"></div>'}
    ${lvl === 1 ? hatch('rgba(233,207,134,0.06)') + glint('rgba(255,236,190,0.3)') + ring('linear-gradient(100deg, #5a3c12, #e0b36a, #8a6022, #f6dcaa, #6e4a18, #d2a258, #5a3c12)', 5, 14)
      : lvl === 2 ? glint('rgba(255,246,207,0.32)') + glint('rgba(255,246,207,0.2)', 40, 0.45) + spark(380, 70, 12, 0) + spark(300, 150, 10, 1.2) + spark(40, 130, 9, 2) + ring(GOLD_RING, 7, 14) : ''}
    <div class="tc-cond" style="position: absolute; left: 26px; top: 22px; display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 12px; letter-spacing: 6px; color: #e9cf86">${pin}LOCATION${chevInline(lvl, lvl === 2 ? '#ffe27a' : '#e9cf86')}</div>
    <div class="tc-cond" style="position: absolute; right: 26px; top: 23px; font-weight: 600; font-size: 11px; letter-spacing: 3px; color: rgba(255,255,255,0.75)">${lvl ? PRESTIGE_NAME[lvl].toUpperCase() : 'VENUES'} · ${seasonText(c)}</div>
    <div style="position: absolute; left: 26px; right: 120px; bottom: 24px; text-align: left">
      <div class="tc-cond${lvl === 2 ? ' tc-gold' : ''}" style="font-weight: 800; font-size: 32px; line-height: 0.95; text-transform: uppercase; ${lvl === 2 ? '' : lvl === 1 ? 'color: #f6e4b8; text-shadow: 0 1px 0 rgba(0,0,0,0.6), 0 0 12px rgba(233,207,134,0.45)' : 'color: #ffffff'}">${esc(c.name)}</div>
      <div style="margin: 8px 0; width: 36px; border-top: 1px solid rgba(233,207,134,0.8)"></div>
      <div style="font-size: 12px; line-height: 1.35; color: #d8e2dc">${esc(i.street || '')}${i.street && i.town ? '<br>' : ''}${esc(i.town || '')}</div>
    </div>
    ${i.postcode ? `<div class="tc-cond" style="position: absolute; right: 26px; bottom: 26px; padding: 4px 8px; border: 1px solid rgba(233,207,134,0.7); border-radius: 3px; font-weight: 700; font-size: 15px; letter-spacing: 2px; color: #e9cf86">${esc(i.postcode)}</div>` : ''}
  </div>`;
}

const NO_STATS = { avg: '–', f9: '–', co: '–' };

// ------------------------------------------------------------ season 2

// Landscape, 420 x 300. Two players split on a slant through the middle of
// the card, one in blue and one in red, with VS where the line crosses the
// centre.
function rivalryFace(c) {
  const i = c.info || {};
  const a = i.a || {}, b = i.b || {};
  const tone = (from, to) => layer(`linear-gradient(180deg, ${from}, ${to})`).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: multiply');
  return `<div class="tc-face" style="border-radius: 14px; background: #0b0b0e">
    <div style="position: absolute; left: 0; top: 0; width: 244px; height: 300px; clip-path: polygon(0 0, 100% 0, 72.5% 100%, 0 100%)">
      ${photo({ player_slug: a.slug, name: a.name }, 'rivalry', { style: `object-position: ${a.pos || '50% 30%'}; filter: grayscale(1) contrast(1.2) brightness(1.1)` })}
      ${tone('#5aa2ff', '#0d2a6b')}
    </div>
    <div style="position: absolute; left: 176px; top: 0; width: 244px; height: 300px; clip-path: polygon(27.5% 0, 100% 0, 100% 100%, 0 100%)">
      ${photo({ player_slug: b.slug, name: b.name }, 'rivalry', { style: `object-position: ${b.pos || '50% 30%'}; filter: grayscale(1) contrast(1.2) brightness(1.1)` })}
      ${tone('#ff6a5c', '#6e0f0a')}
    </div>
    <svg aria-hidden="true" width="420" height="300" viewBox="0 0 420 300" style="position: absolute; inset: 0">
      <line x1="244" y1="-4" x2="176" y2="304" stroke="#ffffff" stroke-width="10" opacity="0.18"></line>
      <line x1="244" y1="-4" x2="176" y2="304" stroke="#ffffff" stroke-width="3"></line>
    </svg>
    ${layer('linear-gradient(180deg, rgba(8,8,10,0.6) 0%, rgba(8,8,10,0) 22%, rgba(8,8,10,0) 52%, rgba(8,8,10,0.95) 100%)')}
    <div aria-hidden="true" style="position: absolute; inset: 10px; border-radius: 6px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.45)"></div>
    <div class="tc-cond" style="position: absolute; left: 26px; top: 22px; font-weight: 700; font-size: 12px; letter-spacing: 6px; color: #ffffff">RIVALRY</div>
    <div class="tc-cond" style="position: absolute; right: 26px; top: 20px; text-align: right; line-height: 1.25">
      <div style="font-weight: 600; font-size: 15px; letter-spacing: 2px; color: #ffffff">${esc(serialText(c))}</div>
      <div style="font-weight: 600; font-size: 10px; letter-spacing: 2px; color: rgba(255,255,255,0.75)">${seasonText(c)}</div>
    </div>
    <div style="position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 50%; background: radial-gradient(circle at 40% 35%, #2a2a30, #0b0b0e); box-shadow: 0 0 0 2px #0b0b0e, 0 0 0 4px #f5c400, 0 6px 18px rgba(0,0,0,0.7); display: flex; align-items: center; justify-content: center">
      <span class="tc-cond tc-gold" style="font-weight: 900; font-size: 30px; letter-spacing: 1px; padding-left: 1px">VS</span>
    </div>
    <div style="position: absolute; left: 26px; bottom: 26px; max-width: 170px">
      <div style="width: 26px; height: 3px; background: #4f97ff; margin-bottom: 7px"></div>
      <div class="tc-cond" style="font-weight: 800; font-size: 24px; line-height: 0.95; text-transform: uppercase; color: #ffffff">${esc(a.name)}</div>
    </div>
    <div style="position: absolute; right: 26px; bottom: 26px; max-width: 170px; text-align: right">
      <div style="width: 26px; height: 3px; background: #ff5446; margin: 0 0 7px auto"></div>
      <div class="tc-cond" style="font-weight: 800; font-size: 24px; line-height: 0.95; text-transform: uppercase; color: #ffffff">${esc(b.name)}</div>
    </div>
  </div>`;
}

// Quiet and dark: the photo fades into black, a thin gold rule frames the
// card, and a gold C in a ring marks the captain.
function captainFace(c) {
  const i = c.info || {};
  const len = String(c.name).length;
  return `<div class="tc-face" style="background: #0c0c0e">
    <div style="position: absolute; left: 0; right: 0; top: 0; height: 320px">
      ${photo(c, 'captain', { key: i.key || '', style: `object-position: ${i.pos || '50% 25%'}; filter: contrast(1.05) saturate(0.9)` })}
      ${layer('linear-gradient(180deg, rgba(12,12,14,0.5) 0%, rgba(12,12,14,0) 22%, rgba(12,12,14,0) 50%, #0c0c0e 100%)')}
    </div>
    <div aria-hidden="true" style="position: absolute; inset: 10px; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(233,207,134,0.55)"></div>
    <div style="position: absolute; left: 22px; top: 22px; width: 38px; height: 38px; border-radius: 50%; background: rgba(12,12,14,0.55); box-shadow: inset 0 0 0 1.5px #e9cf86; display: flex; align-items: center; justify-content: center">
      <span class="tc-gold tc-cond" style="font-weight: 800; font-size: 24px; line-height: 1">C</span>
    </div>
    <div class="tc-cond" style="position: absolute; right: 22px; top: 30px; font-weight: 700; font-size: 10px; letter-spacing: 2px; color: rgba(255,255,255,0.85); background: rgba(12,12,14,0.6); padding: 3px 7px; border-radius: 3px">${seasonText(c)}</div>
    <div style="position: absolute; left: 24px; right: 24px; top: 300px">
      <div class="tc-gold tc-cond" style="font-weight: 700; font-size: 12px; letter-spacing: 6px">${esc(String(i.label || 'Captain').toUpperCase())}</div>
      <div class="tc-cond" style="margin-top: 6px; font-weight: 800; font-size: ${len > 14 ? 30 : 34}px; line-height: 1; text-transform: uppercase; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(c.name)}</div>
      <div style="margin-top: 12px; height: 1px; background: linear-gradient(90deg, #e9cf86, rgba(233,207,134,0))"></div>
    </div>
    <div style="position: absolute; left: 24px; right: 24px; bottom: 22px; display: flex; justify-content: space-between; align-items: center">
      <span style="font-size: 12px; letter-spacing: 1px; color: #d8d2c4">${esc(i.team || '')}</span>
      <span class="tc-cond" style="font-weight: 600; font-size: 13px; letter-spacing: 2px; color: #a7a39a">${esc(i.years || '')}${serialText(c) ? ` · ${esc(serialText(c))}` : ''}</span>
    </div>
  </div>`;
}

// A society pass: cream card with a fine pattern, a lanyard slot, the photo
// with the society's stamp over its corner, and the role in navy.
function committeeFace(c) {
  const i = c.info || {};
  const role = String(i.role || '').toUpperCase();
  const ring = 'UoS DARTS SOCIETY · OFFICIAL · COMMITTEE · ';
  return `<div class="tc-face" style="background: #ece6d6">
    ${layer('repeating-radial-gradient(circle at 50% 118%, rgba(28,42,78,0) 0px, rgba(28,42,78,0) 6px, rgba(28,42,78,0.07) 6px, rgba(28,42,78,0.07) 7px)')}
    ${layer('repeating-radial-gradient(circle at 50% -18%, rgba(28,42,78,0) 0px, rgba(28,42,78,0) 6px, rgba(28,42,78,0.05) 6px, rgba(28,42,78,0.05) 7px)')}
    <div style="position: absolute; left: 0; right: 0; top: 0; height: 64px; background: linear-gradient(180deg, #1c2a4e, #142040)"></div>
    <div aria-hidden="true" style="position: absolute; left: 50%; top: 10px; width: 54px; height: 9px; margin-left: -27px; border-radius: 5px; background: #0a0f1d; box-shadow: inset 0 2px 3px rgba(0,0,0,0.8), 0 1px 0 rgba(255,255,255,0.15)"></div>
    <div style="position: absolute; left: 16px; right: 16px; top: 28px; display: flex; align-items: center; justify-content: space-between">
      <span style="display: flex; align-items: center; gap: 8px">
        <img src="${LOGO}" alt="UoS Darts" style="width: 22px">
        <span class="tc-cond" style="font-weight: 700; font-size: 12px; letter-spacing: 3px; color: #ffffff">UoS DARTS SOCIETY</span>
      </span>
      <span class="tc-cond" style="font-weight: 700; font-size: 12px; letter-spacing: 2px; color: #e9cf86">${esc(i.year || '')}</span>
    </div>
    <div class="tc-cond" style="position: absolute; left: 0; right: 0; top: 76px; text-align: center; font-weight: 700; font-size: 11px; letter-spacing: 7px; color: #1c2a4e">COMMITTEE</div>
    <div style="position: absolute; left: 70px; top: 98px; width: 160px; height: 184px; border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 3px #f7f3e8, 0 0 0 4px rgba(28,42,78,0.5), 0 6px 14px rgba(0,0,0,0.25)">
      ${photo(c, 'committee', { key: i.key || '', size: 72, style: `object-position: ${i.pos || '50% 25%'}; filter: contrast(1.03) saturate(0.95)` })}
    </div>
    <svg aria-hidden="true" width="92" height="92" viewBox="0 0 100 100" style="position: absolute; left: 192px; top: 192px; transform: rotate(-14deg); opacity: 0.78; mix-blend-mode: multiply">
      <defs><path id="cm-ring" d="M50,50 m-36,0 a36,36 0 1,1 72,0 a36,36 0 1,1 -72,0"></path></defs>
      <circle cx="50" cy="50" r="47" fill="none" stroke="#b3261e" stroke-width="3"></circle>
      <circle cx="50" cy="50" r="27" fill="none" stroke="#b3261e" stroke-width="1.5"></circle>
      <text font-family="Barlow Condensed" font-weight="700" font-size="10.5" letter-spacing="1.2" fill="#b3261e"><textPath href="#cm-ring">${ring}</textPath></text>
      <text x="50" y="56" text-anchor="middle" font-family="Barlow Condensed" font-weight="900" font-size="17" fill="#b3261e">${esc(i.year ? String(i.year).slice(-5) : '')}</text>
    </svg>
    <div class="tc-cond" style="position: absolute; left: 12px; right: 12px; top: 296px; text-align: center; font-weight: 900; font-size: ${role.length > 19 ? 25 : role.length > 15 ? 28 : role.length > 11 ? 32 : 36}px; line-height: 1; letter-spacing: 1px; color: #1c2a4e; white-space: nowrap">${esc(role)}</div>
    <div style="position: absolute; left: 60px; right: 60px; top: 340px; height: 1px; background: rgba(28,42,78,0.35)"></div>
    <div class="tc-cond" style="position: absolute; left: 12px; right: 12px; top: 348px; text-align: center; font-weight: 600; font-size: 17px; letter-spacing: 4px; color: #3a4565; text-transform: uppercase">${esc(c.name)}</div>
    <div style="position: absolute; left: 16px; right: 16px; bottom: 12px; display: flex; justify-content: space-between; font-size: 10px; letter-spacing: 1px; color: #6b7287">
      <span class="tc-cond" style="font-weight: 700; letter-spacing: 2px">${seasonText(c)}</span>
      <span class="tc-cond" style="font-weight: 700; letter-spacing: 2px">${esc(serialText(c))}</span>
    </div>
    <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 16px; box-shadow: inset 0 0 0 1px rgba(28,42,78,0.4); pointer-events: none"></div>
  </div>`;
}

const FA_HOLO = 'rgba(255,111,216,0.55), rgba(122,252,255,0.55), rgba(255,245,122,0.5), rgba(176,139,255,0.55), rgba(255,111,216,0.55)';
const FA_HOLO_GOLD = 'rgba(255,226,122,0.6), rgba(255,154,213,0.5), rgba(255,246,216,0.6), rgba(122,252,255,0.5), rgba(255,215,90,0.6), rgba(255,226,122,0.6)';
// The photo fills the card. A soft holo sweep, a hairline inside the edge
// and the name in gold at the foot.
function fullArtFace(c) {
  const i = c.info || {};
  const lvl = lvlOf(c);
  // Prestige I and II keep the same card (no border) and add holo foil that
  // answers the tilt, using the refractors' layers: it brightens and slides
  // as the card turns, with a spot of glare. Prestige II's foil is stronger
  // and warmer, adds fine diffraction lines, a gold flare from the top and a
  // glowing name.
  const holo = lvl === 2 ? FA_HOLO_GOLD : FA_HOLO;
  const bands = `linear-gradient(115deg, ${holo}, ${holo})`;
  return `<div class="tc-face" style="background: #0b0b0e${lvl ? `; --k: ${lvl === 2 ? 0.5 : 0.38}; --pk: ${lvl === 2 ? 0.34 : 0.26}` : ''}">
    ${photo(c, 'full-art', { style: `object-position: ${i.pos || '50% 30%'}; filter: contrast(1.08) saturate(1.05)` })}
    ${moving(`linear-gradient(115deg, rgba(255,111,216,0) 30%, rgba(255,111,216,${lvl ? 0.34 : 0.22}) 40%, rgba(122,252,255,${lvl ? 0.34 : 0.22}) 48%, rgba(255,245,122,${lvl ? 0.3 : 0.2}) 56%, rgba(255,111,216,0) 66%)`, 'mix-blend-mode: color-dodge')}
    ${lvl === 2 ? layer('radial-gradient(ellipse 90% 45% at 50% -5%, rgba(255,214,90,0.35) 0%, rgba(255,214,90,0) 70%)').replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: screen') : ''}
    ${layer('linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0) 18%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.9) 100%)')}
    ${lvl ? `<div class="tc-rf-bands" aria-hidden="true" style="background-image: ${bands}"></div>
      <div class="tc-rf-photo" aria-hidden="true" style="background-image: ${bands}; mix-blend-mode: screen"></div>
      ${lvl === 2 ? `<div class="tc-rf-diff" aria-hidden="true" style="background-image: repeating-linear-gradient(60deg, rgba(255,255,255,0) 0px, rgba(255,246,216,0.35) 1px, rgba(255,255,255,0) 3px, rgba(255,255,255,0) 9px)"></div>` : ''}
      <div class="tc-rf-glare" aria-hidden="true"></div>
      ${lvl === 2 ? '<div class="tc-rf-rimglare" aria-hidden="true"></div>' : ''}` : ''}
    <div class="tc-cond" style="position: absolute; left: 22px; top: 20px; font-weight: 700; font-size: 11px; letter-spacing: 5px; color: #f8e7b0">FULL ART${chevInline(lvl, lvl === 2 ? '#ffe27a' : '#f8e7b0')}</div>
    <div class="tc-cond" style="position: absolute; right: 22px; top: 20px; font-weight: 700; font-size: 10px; letter-spacing: 2px; color: rgba(255,255,255,0.8)">${seasonText(c)}</div>
    <div class="tc-gold tc-cond" style="position: absolute; left: 20px; right: 20px; bottom: 44px; font-weight: 900; font-size: ${lvl === 2 ? 44 : 40}px; line-height: 0.9; text-transform: uppercase; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.8))${lvl === 1 ? ' drop-shadow(0 0 8px rgba(255,226,122,0.3))' : lvl === 2 ? ' drop-shadow(0 0 10px rgba(255,214,90,0.6)) drop-shadow(0 0 22px rgba(255,214,90,0.3))' : ''}">${esc(c.name).replace(' ', '<br>')}</div>
    <div style="position: absolute; left: 22px; right: 22px; bottom: 22px; display: flex; justify-content: space-between; align-items: center">
      <img src="${LOGO}" alt="UoS Darts" style="width: 20px">
      <span class="tc-cond" style="font-weight: 700; font-size: 11px; letter-spacing: 3px; color: ${lvl === 2 ? '#ffe27a' : '#f8e7b0'}">${lvl ? PRESTIGE_NAME[lvl].toUpperCase() : esc(serialText(c))}</span>
    </div>
  </div>`;
}

// A screen print: the photo in two inks over a dartboard's rings, with the
// name stacked large behind.
// Alternate Art is limited to 50 of each and can't be prestiged.
function altArtFace(c) {
  const i = c.info || {};
  const [ink, paper] = i.inks || ['#141414', '#f5c400'];
  const word = String(c.name).split(' ').pop().toUpperCase();
  const dots = (size, from, to) => `<div aria-hidden="true" style="position: absolute; inset: 0; background: radial-gradient(${ink} 30%, rgba(0,0,0,0) 32%) 0 0 / ${size}px ${size}px; -webkit-mask-image: linear-gradient(${from}, rgba(0,0,0,0) 0%, #000 ${to}%); mask-image: linear-gradient(${from}, rgba(0,0,0,0) 0%, #000 ${to}%); pointer-events: none"></div>`;
  return `<div class="tc-face" style="background: ${paper}">
    <div style="position: absolute; left: 0; right: 0; top: 0; height: 330px; -webkit-mask-image: linear-gradient(180deg, #000 72%, rgba(0,0,0,0)); mask-image: linear-gradient(180deg, #000 72%, rgba(0,0,0,0))">
      <div style="position: absolute; inset: 0; isolation: isolate">
        ${photo(c, 'alt-art', { style: `object-position: ${i.pos || '50% 30%'}; filter: grayscale(1) contrast(1.6) brightness(1.05)` })}
        ${layer(ink).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: lighten')}
        ${layer(paper).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: darken')}
      </div>
    </div>
    ${dots(8, '180deg', 100).replace('inset: 0', 'left: 0; right: 0; top: 200px; height: 120px; opacity: 0.55')}
    <div class="tc-cond" aria-hidden="true" style="position: absolute; left: -6px; right: -6px; top: 14px; text-align: center; font-weight: 900; font-size: ${word.length > 6 ? 84 : word.length > 5 ? 100 : 118}px; line-height: 0.82; color: transparent; -webkit-text-stroke: 2px ${paper}; opacity: 0.6; word-break: break-all">${esc(word)}</div>
    <div class="tc-cond" style="position: absolute; left: 18px; right: 18px; top: 326px; font-weight: 900; font-size: 38px; line-height: 0.9; text-transform: uppercase; color: ${ink}">${esc(c.name)}</div>
    <div style="position: absolute; left: 18px; right: 18px; bottom: 16px; display: flex; justify-content: space-between; align-items: center; border-top: 2px solid ${ink}; padding-top: 6px">
      <span class="tc-cond" style="font-weight: 800; font-size: 12px; letter-spacing: 4px; color: ${ink}">ALTERNATE ART</span>
      <span class="tc-cond" style="font-weight: 700; font-size: 11px; letter-spacing: 2px; color: ${ink}">${seasonText(c)}${serialText(c) ? ` · ${esc(serialText(c))}` : ''}</span>
    </div>
  </div>`;
}


// Team of the Week: the four semi-finalists (or better) of that week's PC,
// in the club's black and yellow. The photo fills the top, a yellow foil
// frame moves round the edge, and a ribbon says how far they got. Only in
// packs from the PC until the Sunday after.
function totwFace(c) {
  const i = c.info || {};
  const day = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' }).toUpperCase();
  const week = i.from && i.to ? `${day(i.from)} – ${day(i.to)}` : '';
  const len = String(c.name).length;
  const win = i.result === 'winner';
  return `<div class="tc-face" style="background: #0b0b0c">
    ${layer('repeating-linear-gradient(135deg, rgba(245,197,24,0) 0px, rgba(245,197,24,0) 14px, rgba(245,197,24,0.06) 14px, rgba(245,197,24,0.06) 16px)')}
    <div style="position: absolute; left: 12px; right: 12px; top: 12px; height: 286px; border-radius: 10px 10px 0 0; overflow: hidden">
      ${photo(c, 'totw', { style: `object-position: ${i.pos || '50% 25%'}; filter: contrast(1.08) saturate(1.05)` })}
      ${moving('linear-gradient(115deg, rgba(245,197,24,0) 32%, rgba(245,197,24,0.28) 44%, rgba(255,255,255,0.22) 50%, rgba(245,197,24,0.28) 56%, rgba(245,197,24,0) 68%)', 'mix-blend-mode: screen')}
      ${layer('linear-gradient(180deg, rgba(11,11,12,0.55) 0%, rgba(11,11,12,0) 24%, rgba(11,11,12,0) 60%, #0b0b0c 100%)')}
    </div>
    <div style="position: absolute; left: 24px; top: 24px; display: flex; align-items: center; gap: 8px">
      <div style="width: 44px; height: 46px; background: #f5c518; clip-path: polygon(50% 0, 100% 14%, 100% 62%, 50% 100%, 0 62%, 0 14%); display: flex; align-items: center; justify-content: center">
        <span class="tc-cond" style="font-weight: 900; font-size: 12px; letter-spacing: 0.5px; color: #0b0b0c; margin-top: -6px">TOTW</span>
      </div>
      <span class="tc-cond" style="font-weight: 700; font-size: 11px; line-height: 1.15; letter-spacing: 3px; color: #ffffff; text-shadow: 0 1px 4px rgba(0,0,0,0.8)">TEAM OF<br>THE WEEK</span>
    </div>
    <div class="tc-cond" style="position: absolute; right: 24px; top: 26px; font-weight: 800; font-size: 13px; letter-spacing: 2px; color: #0b0b0c; background: #f5c518; padding: 3px 8px; border-radius: 3px">PC ${esc(String(i.pc ?? ''))}</div>
    <div class="tc-cond" style="position: absolute; left: 18px; right: 18px; top: 304px; text-align: center; font-weight: 900; font-size: ${len > 16 ? 30 : len > 12 ? 34 : 38}px; line-height: 1; text-transform: uppercase; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(c.name)}</div>
    <div style="position: absolute; left: 70px; right: 70px; top: 352px; height: 2px; background: linear-gradient(90deg, rgba(245,197,24,0), #f5c518, rgba(245,197,24,0))"></div>
    <div style="position: absolute; left: 24px; right: 24px; bottom: 22px; display: flex; justify-content: space-between; align-items: center">
      <img src="${LOGO}" alt="UoS Darts" style="width: 20px">
      <span class="tc-cond" style="font-weight: 700; font-size: 12px; letter-spacing: 2px; color: #f5c518">${esc(week)}</span>
      <span class="tc-cond" style="font-weight: 700; font-size: 10px; letter-spacing: 2px; color: #a7a39a">${seasonText(c)}</span>
    </div>
    ${win ? spark(250, 70, 13, 0) + spark(36, 200, 10, 1.2) + spark(232, 236, 11, 2) : ''}
    ${ring('linear-gradient(100deg, #8a6a00, #f5c518, #fff6c9, #f5c518, #3a2c00, #f5c518, #8a6a00)', 4)}
  </div>`;
}

// Christmas cards: the Christmas Series (a festive Base card every player
// with an account has), the Snow Globe and the Bauble. None are numbered.
const flake = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1f5c3a" stroke-width="2.2" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M12 2l-2.5 2.5M12 2l2.5 2.5M12 22l-2.5-2.5M12 22l2.5-2.5"></path></svg>';

// Christmas Series comes in three prestige levels like Base: red knit from
// packs, frosted midnight blue with an icy band and a moving holo frame at
// Prestige I, and green knit with gold trim at Prestige II.
const XMAS_LOOK = [
  { frame: 'repeating-linear-gradient(90deg, #a3192a 0px, #a3192a 5px, #8c1322 5px, #8c1322 6px), #a3192a', edge: '#e9d9b0', knit: '#b51e30', weave: ['rgba(255,255,255,0.05)', 'rgba(0,0,0,0.12)'],
    band: '#f1e4c3', bandLine: '#1f5c3a', flake: '#1f5c3a', name: '#fbf3df', nameShadow: '#6e0f1a', star: '#f1e4c3', ring: '0 0 0 3px #f1e4c3, 0 0 0 5px #1f5c3a',
    chip: '#f1e4c3', chipLine: '#1f5c3a', label: '#6e0f1a', value: '#3a0a12', foot: '#f6e7c4', footStrong: '#fbf3df', chev: '#f1e4c3' },
  { frame: HOLO_FRAME, edge: '#e8fbff', knit: 'radial-gradient(ellipse at 50% 0%, rgba(165,215,255,0.35), rgba(165,215,255,0) 60%), linear-gradient(180deg, #1d3a6e 0%, #12285a 55%, #0b1a40 100%)', weave: ['rgba(200,230,255,0.07)', 'rgba(0,0,20,0.18)'],
    band: 'linear-gradient(90deg, #cfe3f5, #ffffff 30%, #e3f1ff 50%, #ffffff 70%, #cfe3f5)', bandLine: '#7ab8e8', flake: '#3b7fc4', name: '#ffffff', nameShadow: 'rgba(122,190,255,0.9)', star: '#e8fbff', ring: '0 0 0 3px #e8f4ff, 0 0 0 5px #7ab8e8, 0 0 18px rgba(165,215,255,0.6)',
    chip: 'rgba(232,244,255,0.12)', chipLine: '#a9d6ff', label: '#cfe9ff', value: '#ffffff', foot: '#b9d8f5', footStrong: '#ffffff', chev: '#e8fbff' },
  { frame: GOLD_RING, edge: '#fff3c4', knit: '#1f6b3f', weave: ['rgba(255,255,255,0.06)', 'rgba(0,0,0,0.14)'],
    band: 'linear-gradient(90deg, #b8860b, #f6dc8a 30%, #fff3c4 50%, #e0b23a 70%, #b8860b)', bandLine: '#8c1322', flake: '#8c1322', name: '#fff4c4', nameShadow: '#0f2e1a', star: '#ffd75a', ring: '0 0 0 3px #f6dc8a, 0 0 0 5px #8c1322',
    chip: '#fbf1d4', chipLine: '#b8860b', label: '#1f5c3a', value: '#0f2e1a', foot: '#ffe9a8', footStrong: '#fff4c4', chev: '#ffd75a' },
];

function xmasFace(c, st) {
  const lvl = lvlOf(c);
  const L = XMAS_LOOK[lvl];
  const flakes = flake.replace('stroke="#1f5c3a"', `stroke="${L.flake}"`).repeat(7);
  return `<div class="tc-face${lvl === 2 ? ' tc-foil-move' : lvl === 1 ? ' tc-holo-move' : ''}" style="padding: 6px; background: ${L.frame}; ${lvl ? 'background-size: 200% 100%; ' : ''}box-shadow: inset 0 0 0 2px ${L.edge}">
    <div style="position: relative; height: 100%; border-radius: 11px; overflow: hidden; background: repeating-linear-gradient(135deg, ${L.weave[0]} 0px, ${L.weave[0]} 3px, rgba(0,0,0,0) 3px, rgba(0,0,0,0) 6px), repeating-linear-gradient(45deg, ${L.weave[1]} 0px, ${L.weave[1]} 3px, rgba(0,0,0,0) 3px, rgba(0,0,0,0) 6px), ${L.knit}; display: flex; flex-direction: column; gap: 7px; padding: 0 8px 8px">
      ${lvl === 1 ? `${moving('linear-gradient(115deg, rgba(255,255,255,0) 20%, rgba(255,111,216,0.10) 32%, rgba(122,252,255,0.16) 42%, rgba(255,245,122,0.10) 52%, rgba(255,255,255,0) 64%)')}${spark(10, 250, 9, 0.3)}${spark(268, 52, 9, 1.4)}${spark(12, 300, 8, 2.1)}${spark(270, 296, 10, 0.9)}${spark(140, 290, 7, 1.7)}` : ''}
      ${lvl === 2 ? glint('rgba(255,243,196,0.35)', 60) : ''}
      <div aria-hidden="true" style="position: relative; margin: 0 -8px; height: 26px; flex: none; background: ${L.band}; display: flex; align-items: center; justify-content: space-around; border-bottom: 3px solid ${L.bandLine}">${flakes}</div>
      <div style="position: relative; display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 30px">
        <div class="tc-name" style="flex: 1; min-width: 0; padding: 0; font-weight: 800; font-size: 26px; letter-spacing: 0.5px; color: ${L.name}; text-shadow: 0 2px 0 ${L.nameShadow}">${esc(c.name)}</div>
        ${chevrons(lvl, L.chev)}
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="${lvl ? L.star : 'none'}" stroke="${L.star}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.2 4.6 5 .7-3.6 3.5.9 5L12 14.4 7.5 16.8l.9-5L4.8 8.3l5-.7z"></path></svg>
      </div>
      <div style="position: relative; height: 224px; flex: none; border-radius: 10px; overflow: hidden; box-shadow: ${L.ring}">
        ${photo(c, 'xmas', { bg: lvl === 1 ? 'linear-gradient(160deg, #2a5a9a, #0b1a40)' : 'linear-gradient(160deg, #2a6b47, #123826)', ink: 'color: rgba(251,243,223,0.85);' })}
      </div>
      ${stats(st, { bg: L.chip, border: lvl === 1 ? `border: 1px solid ${L.chipLine}; box-shadow: inset 0 1px 0 rgba(255,255,255,0.25); padding: 5px 0;` : `border-bottom: 3px solid ${L.chipLine}; box-shadow: none; padding: 5px 0;`, label: L.label, value: `color: ${L.value}` })}
      <div class="tc-foot" style="position: relative; padding: 0 2px; color: ${L.foot}"><span>UoS Darts</span><span style="font-weight: 600; letter-spacing: 0.5px; color: ${L.footStrong}">CHRISTMAS SERIES${prestigeTag(lvl)}</span></div>
    </div>
  </div>`;
}

// The stand: a turned wooden plinth seen from just above, so its front rim
// curves down and the glass sits behind it. It flares out to a foot, a thin
// inlay runs round it, and an antique brass nameplate is screwed to the
// front. Drawn as one SVG; ids are numbered so several cards can share a page.
let globeIds = 0;
function globeBase() {
  const n = ++globeIds;
  const id = k => `gb${n}${k}`;
  return `<svg aria-hidden="true" width="204" height="60" viewBox="0 0 204 60" style="position: absolute; left: 50%; top: 194px; margin-left: -102px; overflow: visible">
      <defs>
        <linearGradient id="${id('w')}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#1c0b04"/><stop offset="0.14" stop-color="#5a2a12"/><stop offset="0.32" stop-color="#a35a2e"/><stop offset="0.4" stop-color="#c9773f"/><stop offset="0.6" stop-color="#7d3c1a"/><stop offset="0.84" stop-color="#3e1a0a"/><stop offset="1" stop-color="#170803"/></linearGradient>
        <linearGradient id="${id('s')}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.75" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></linearGradient>
        <pattern id="${id('g')}" width="204" height="4" patternUnits="userSpaceOnUse"><rect y="0" width="204" height="1" fill="#000" fill-opacity="0.14"/></pattern>
        <radialGradient id="${id('d')}"><stop offset="0" stop-color="#000" stop-opacity="0.6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      </defs>
      <ellipse cx="102" cy="52" rx="110" ry="8" fill="url(#${id('d')})"/>
      <path d="M2 42 Q102 57 202 42 L202 47 Q102 62 2 47 Z" fill="url(#${id('w')})"/>
      <path d="M2 42 Q102 57 202 42 L193 39 Q102 53 11 39 Z" fill="#5a2a12"/>
      <path d="M2 42 Q102 57 202 42 L202 47 Q102 62 2 47 Z" fill="url(#${id('s')})"/>
      <path d="M19 4 Q102 19 185 4 L193 39 Q102 53 11 39 Z" fill="url(#${id('w')})"/>
      <path d="M19 4 Q102 19 185 4 L193 39 Q102 53 11 39 Z" fill="url(#${id('g')})"/>
      <path d="M19 4 Q102 19 185 4 L193 39 Q102 53 11 39 Z" fill="url(#${id('s')})"/>
      <path d="M17 11 Q102 26 187 11" fill="none" stroke="#c4a068" stroke-opacity="0.45" stroke-width="0.8"/>
      <path d="M19 4 Q102 19 185 4" fill="none" stroke="#ffd6aa" stroke-opacity="0.3" stroke-width="1"/>
    </svg>
    <div class="tc-cond" style="position: absolute; left: 50%; top: 214px; width: 90px; height: 16px; margin-left: -45px; border-radius: 1px; display: flex; align-items: center; justify-content: center; background: radial-gradient(1.5px 1.5px at 6px 50%, #4d3815 60%, rgba(77,56,21,0) 100%), radial-gradient(1.5px 1.5px at 84px 50%, #4d3815 60%, rgba(77,56,21,0) 100%), linear-gradient(180deg, #d8c08a, #a8874a 55%, #7a5f2e); box-shadow: 0 0 0 1px rgba(40,26,8,0.8), 0 1px 2px rgba(0,0,0,0.5); font-weight: 800; font-size: 8.5px; letter-spacing: 2px; color: #2b1d08; text-shadow: 0 1px 0 rgba(255,240,200,0.35)">UOS DARTS</div>`;
}

function snowGlobeFace(c, st) {
  const fall = Array.from({ length: 22 }, (_, i) => `<span data-fall="${5 + (i % 5)},${-(i * 0.7).toFixed(1)}" aria-hidden="true" style="position: absolute; left: ${(i * 37 + 11) % 92 + 4}%; top: ${(i * 47) % 190 - 40}px; width: ${3 + (i % 3)}px; height: ${3 + (i % 3)}px; border-radius: 50%; background: #ffffff; opacity: 0.9"></span>`).join('');
  return `<div class="tc-face tc-holo-move" style="padding: 4px; background: ${HOLO_FRAME}; background-size: 200% 100%">
    <div style="position: relative; height: 100%; border-radius: 13px; overflow: hidden; padding: 10px; display: flex; flex-direction: column; gap: 8px; background: radial-gradient(ellipse at 50% 30%, #23407a 0%, #12224a 50%, #0a1430 100%)">
      ${layer('radial-gradient(1.5px 1.5px at 12% 18%, #ffffff, rgba(255,255,255,0)), radial-gradient(1px 1px at 82% 9%, #ffffff, rgba(255,255,255,0)), radial-gradient(1.5px 1.5px at 90% 52%, #ffffff, rgba(255,255,255,0)), radial-gradient(1px 1px at 7% 60%, #ffffff, rgba(255,255,255,0)), radial-gradient(1.5px 1.5px at 70% 92%, #ffffff, rgba(255,255,255,0)), radial-gradient(1px 1px at 30% 95%, #ffffff, rgba(255,255,255,0))')}
      <div class="tc-namerow"><div class="tc-name" style="padding: 0; font-weight: 800; font-size: 25px; color: #ffffff; text-shadow: 0 0 8px rgba(165,253,255,0.6), 0 0 14px rgba(255,155,227,0.35)">${esc(c.name)}</div><span class="tc-cond" style="font-weight: 700; font-size: 11px; letter-spacing: 3px; color: #cfe9ff">CHRISTMAS</span></div>
      <div style="position: relative; height: 252px; flex: none">
        <div style="position: absolute; inset: 0">
          <div data-live="snow" style="position: absolute; left: 50%; margin-left: -107px; top: 0; width: 214px; height: 214px; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 2px rgba(220,240,255,0.7), 0 0 22px rgba(122,252,255,0.35), inset 0 0 30px rgba(0,0,0,0.5)">
            ${photo(c, 'snowglobe', { bg: 'radial-gradient(ellipse at 50% 35%, #4b3d78, #1d2a44)', ink: 'color: rgba(232,251,255,0.85);', size: 84 })}
            <div aria-hidden="true" style="position: absolute; left: 0; right: 0; bottom: 0; height: 46px; background: radial-gradient(ellipse at 50% 100%, #ffffff 0%, #e8f3ff 55%, rgba(232,243,255,0) 75%)"></div>
            ${fall}
            <div aria-hidden="true" style="position: absolute; left: 28px; top: 18px; width: 70px; height: 110px; border-radius: 50%; background: linear-gradient(160deg, rgba(255,255,255,0.45), rgba(255,255,255,0)); transform: rotate(18deg)"></div>
            <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 50%; box-shadow: inset 0 0 30px rgba(0,0,0,0.5)"></div>
          </div>
          ${globeBase()}
        </div>
      </div>
      ${stats(st, { bg: 'rgba(18,30,66,0.92)', border: 'border: 1px solid rgba(181,200,255,0.5); padding: 5px 0;', label: '#cfe0ff', value: 'color: #ffffff' })}
      <div class="tc-foot" style="position: relative; padding: 0 2px; color: #c9d6ff"><span>UoS Darts</span><span style="font-weight: 600; letter-spacing: 0.5px; color: #e6eeff">SNOW GLOBE</span></div>
    </div>
  </div>`;
}

// The Bauble is the shape of a bauble, hanging from the top of the card,
// with the player's autograph across its band.
function baubleFace(c) {
  const text = (c.info || {}).sig || c.name;
  const size = Math.round(38 * Math.min(1, 15 / Math.max(15, String(text).length)) ** 0.8);
  return `<div class="tc-face" style="overflow: visible; border-radius: 0">
    <div class="tc-bb-swing" style="position: absolute; inset: 0">
      <div aria-hidden="true" style="position: absolute; left: 136px; top: 6px; width: 28px; height: 30px; border-radius: 50%; border: 3px solid #e0b23a; box-shadow: 0 1px 2px rgba(0,0,0,0.6)"></div>
      <div aria-hidden="true" style="position: absolute; left: 112px; top: 30px; width: 76px; height: 34px; border-radius: 6px 6px 3px 3px; background: repeating-linear-gradient(90deg, #6b4a06 0px, #ffe27a 4px, #c08a10 7px, #fff6cf 9px, #8a6206 12px); box-shadow: inset 0 2px 0 rgba(255,255,255,0.5), inset 0 -3px 4px rgba(0,0,0,0.45), 0 3px 5px rgba(0,0,0,0.6)"></div>
      <div style="position: absolute; left: 4px; top: 58px; width: 292px; height: 292px; border-radius: 50%; padding: 5px; background: linear-gradient(100deg, #6b4a06, #ffe27a 20%, #c08a10 40%, #fff6cf 55%, #b07c08 75%, #ffd75a); box-shadow: 0 12px 28px rgba(0,0,0,0.65)">
        <div style="position: relative; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; background: radial-gradient(ellipse at 40% 30%, #a3192a, #4a0a14)">
          <div style="position: absolute; left: 0; right: 0; top: 0; height: 190px">${photo(c, 'bauble', { bg: 'radial-gradient(ellipse at 40% 30%, #a3192a, #4a0a14)', ink: 'color: rgba(255,240,210,0.85); padding-top: 24px;', size: 82, style: 'object-position: 50% 25%' })}</div>
          <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 150px; height: 40px; background: linear-gradient(180deg, rgba(74,10,20,0), #4a0a14)"></div>
          <div style="position: absolute; left: 0; right: 0; top: 176px; height: 62px; display: flex; align-items: center; justify-content: center; background: repeating-linear-gradient(90deg, rgba(255,226,122,0.08) 0px, rgba(255,226,122,0.08) 2px, rgba(0,0,0,0) 2px, rgba(0,0,0,0) 5px), linear-gradient(180deg, #3a0712, #5a0f22 50%, #3a0712); border-top: 2px solid #e0b23a; border-bottom: 2px solid #e0b23a">
            <div style="font-family: 'Yellowtail', cursive; font-size: ${size}px; line-height: 1.2; color: #ffe27a; white-space: nowrap; transform: rotate(-3deg); text-shadow: 0 1px 1px rgba(0,0,0,0.9), 0 0 8px rgba(255,214,90,0.35)">${esc(text)}</div>
          </div>
          <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 238px; bottom: 0; background: radial-gradient(1.5px 1.5px at 30% 30%, #ffe27a, rgba(255,226,122,0)), radial-gradient(1px 1px at 62% 50%, #fff6cf, rgba(255,246,207,0)), radial-gradient(1.5px 1.5px at 48% 20%, #ffe27a, rgba(255,226,122,0)), radial-gradient(1px 1px at 72% 22%, #fff6cf, rgba(255,246,207,0)), #4a0a14"></div>
          <div class="tc-cond" style="position: absolute; left: 0; right: 0; top: 246px; text-align: center; font-weight: 700; font-size: 11px; letter-spacing: 3px; color: #e8cf86">UOS DARTS · BAUBLE</div>
          <div aria-hidden="true" style="position: absolute; left: 44px; top: 30px; width: 80px; height: 52px; border-radius: 50%; background: radial-gradient(ellipse, rgba(255,255,255,0.5), rgba(255,255,255,0) 70%); transform: rotate(-35deg)"></div>
          <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 50%; box-shadow: inset -18px -24px 40px rgba(0,0,0,0.5), inset 6px 8px 18px rgba(255,255,255,0.12)"></div>
        </div>
      </div>
    </div>
  </div>`;
}

// The Christmas Star: the reward for hanging every Bauble on the Christmas
// tree, of any player the winner picks. A night sky with nebula clouds and
// gold constellations in a fine gold frame, the photo in an oval under a
// slender north star.
const NORTH_STAR = 'M50 0 L55 42 L100 50 L55 58 L50 100 L45 58 L0 50 L45 42 Z M50 22 L53 47 L78 50 L53 53 L50 78 L47 53 L22 50 L47 47 Z';

function starFace(c, st) {
  const gold = 'linear-gradient(100deg, #8a6206, #f6dc8a 22%, #b8860b 45%, #fff3c4 60%, #a87808 80%, #e9c55a)';
  const corner = r => `<path transform="${r}" d="M6 40 V14 Q6 6 14 6 H40 M12 40 V18 Q12 12 18 12 H40 M22 22 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0" fill="none" stroke="url(#tcStarRule)" stroke-width="1.2"></path>`;
  const cell = (k, v) => `<div style="flex: 1; text-align: center"><div class="tc-cond" style="font-weight: 600; font-size: 9px; letter-spacing: 2.5px; color: #c9a54e">${k}</div><div style="font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: 24px; line-height: 1.05; color: #fbf1d4">${esc(v)}</div></div>`;
  const rule = '<div aria-hidden="true" style="width: 1px; align-self: stretch; background: linear-gradient(180deg, rgba(201,165,78,0), #c9a54e, rgba(201,165,78,0))"></div>';
  return `<div class="tc-face tc-foil-move" style="padding: 3px; background: ${gold}; background-size: 200% 100%">
    <div style="position: relative; height: 100%; border-radius: 13px; overflow: hidden; background: radial-gradient(1px 1px at 7px 9px, rgba(255,255,255,0.8) 0, rgba(255,255,255,0) 1.2px) 0 0 / 37px 41px, radial-gradient(1px 1px at 21px 30px, rgba(255,244,214,0.55) 0, rgba(255,244,214,0) 1.2px) 0 0 / 53px 47px, radial-gradient(1.5px 1.5px at 40px 12px, rgba(200,225,255,0.7) 0, rgba(200,225,255,0) 1.6px) 0 0 / 71px 89px, radial-gradient(ellipse 70% 45% at 18% 26%, rgba(122,52,170,0.55), rgba(122,52,170,0) 70%), radial-gradient(ellipse 60% 40% at 86% 18%, rgba(196,62,128,0.38), rgba(196,62,128,0) 70%), radial-gradient(ellipse 80% 45% at 78% 82%, rgba(36,128,150,0.42), rgba(36,128,150,0) 70%), radial-gradient(ellipse 55% 35% at 15% 88%, rgba(70,60,170,0.45), rgba(70,60,170,0) 70%), radial-gradient(circle at 50% 4%, rgba(255,236,190,0.3), rgba(255,236,190,0) 35%), linear-gradient(180deg, #0a0c24 0%, #070a1d 55%, #04061a 100%)">
      <svg aria-hidden="true" width="294" height="414" viewBox="0 0 294 414" style="position: absolute; inset: 0">
        <defs>
          <linearGradient id="tcStarRule" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6dc8a"></stop><stop offset="0.5" stop-color="#b8860b"></stop><stop offset="1" stop-color="#fff3c4"></stop></linearGradient>
          <linearGradient id="tcStarGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbe8"></stop><stop offset="0.45" stop-color="#f6dc8a"></stop><stop offset="1" stop-color="#b8860b"></stop></linearGradient>
        </defs>
        <rect x="6" y="6" width="282" height="402" rx="9" fill="none" stroke="url(#tcStarRule)" stroke-width="1"></rect>
        <rect x="11" y="11" width="272" height="392" rx="6" fill="none" stroke="rgba(201,165,78,0.45)" stroke-width="0.6"></rect>
        ${corner('')}${corner('translate(294 0) scale(-1 1)')}${corner('translate(0 414) scale(1 -1)')}${corner('translate(294 414) scale(-1 -1)')}
        <g stroke="url(#tcStarGold)" stroke-width="0.7" opacity="0.7"><path d="M147 8 V34 M147 64 V74 M120 41 L90 26 M174 41 L204 26 M126 54 L104 62 M168 54 L190 62"></path></g>
        <g fill="none" stroke="rgba(246,220,138,0.55)" stroke-width="0.6"><path d="M28 64 L52 84 L44 112 L70 130 L62 160"></path><path d="M262 140 L240 160 L252 188 L232 206 M252 188 L276 200"></path><path d="M34 252 L58 236 L80 252 L72 276"></path><path d="M226 250 L250 262 L264 244"></path><ellipse cx="147" cy="164" rx="122" ry="112" stroke="rgba(246,220,138,0.22)" stroke-dasharray="1 5"></ellipse></g>
        <g fill="#fff4d6">${[[28, 64, 1.6], [52, 84, 1.2], [44, 112, 1.8], [70, 130, 1.1], [62, 160, 1.5], [262, 140, 1.7], [240, 160, 1.1], [252, 188, 1.9], [232, 206, 1.2], [276, 200, 1.3], [34, 252, 1.3], [58, 236, 1.7], [80, 252, 1.1], [72, 276, 1.4], [226, 250, 1.2], [250, 262, 1.6], [264, 244, 1.1]].map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" style="filter: drop-shadow(0 0 2px rgba(255,236,190,0.9))"></circle>`).join('')}</g>
        <g class="tc-pulse" style="transform-origin: 147px 49px"><circle cx="147" cy="49" r="20" fill="rgba(255,240,200,0.35)" style="filter: blur(6px)"></circle><path d="${NORTH_STAR}" transform="translate(119 21) scale(0.56)" fill="url(#tcStarGold)" stroke="#8a6206" stroke-width="1.2" stroke-linejoin="round" style="filter: drop-shadow(0 0 6px rgba(246,220,138,0.8))"></path></g>
      </svg>
      <div class="tc-thread" aria-hidden="true" style="position: absolute; inset: 0; pointer-events: none; mix-blend-mode: screen; opacity: 0.55; background: radial-gradient(ellipse 120px 60px at 70px 60px, rgba(170,110,255,0.45), rgba(170,110,255,0) 70%), radial-gradient(ellipse 110px 70px at 230px 170px, rgba(80,200,230,0.35), rgba(80,200,230,0) 70%), radial-gradient(ellipse 90px 50px at 150px 220px, rgba(255,120,190,0.25), rgba(255,120,190,0) 70%); background-size: 294px 240px"></div>
      <div class="tc-stars" aria-hidden="true" style="position: absolute; inset: 0; pointer-events: none; background: radial-gradient(1.2px 1.2px at 13px 17px, rgba(255,236,170,0.9) 0, rgba(255,236,170,0) 1.6px) 0 0 / 43px 37px, radial-gradient(1px 1px at 29px 8px, rgba(255,255,255,0.85) 0, rgba(255,255,255,0) 1.4px) 0 0 / 61px 53px"></div>
      ${moving('linear-gradient(115deg, rgba(255,255,255,0) 18%, rgba(255,236,190,0.14) 32%, rgba(190,150,255,0.16) 42%, rgba(122,252,255,0.12) 52%, rgba(255,255,255,0) 66%)')}
      ${[[250, 40, -28, 0, 9], [120, 90, -18, 3.2, 11], [270, 230, -35, 6.1, 10], [180, 300, -22, 1.6, 13], [90, 190, -40, 8.3, 12]].map(([x, y, a, d, t]) => `<span class="tc-shoot" aria-hidden="true" style="left: ${x}px; top: ${y}px; --a: ${a}deg; animation-delay: -${d}s; animation-duration: ${t}s"></span>`).join('')}
      ${[[18, 182, 9, 0.4], [258, 96, 8, 1.6], [22, 322, 6, 2.2], [270, 296, 8, 1], [48, 40, 7, 0.8], [236, 30, 8, 2.4], [96, 112, 6, 1.2], [200, 120, 7, 0.2], [60, 260, 7, 1.9], [226, 238, 6, 0.6], [80, 392, 7, 1.5], [12, 112, 6, 2.7], [282, 200, 7, 0.9], [284, 356, 6, 2.3]].map(([x, y, z, d]) => spark(x, y, z, d)).join('')}
      <div style="position: absolute; left: 57px; top: 66px; width: 180px; height: 196px; border-radius: 50%; padding: 3px; background: ${gold}; box-shadow: 0 0 0 4px #070a1d, 0 0 0 5px #c9a54e, 0 0 26px rgba(150,110,220,0.45), 0 10px 24px rgba(0,0,0,0.6)">
        <div style="position: relative; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; background: #0a0c24">
          ${photo(c, 'star', { bg: 'radial-gradient(ellipse at 30% 30%, rgba(122,52,170,0.7), rgba(122,52,170,0) 60%), radial-gradient(ellipse at 75% 75%, rgba(36,128,150,0.6), rgba(36,128,150,0) 60%), #0a0c24', ink: 'color: #f6dc8a; text-shadow: none; font-family: \'Cormorant Garamond\', serif; font-weight: 600;', size: 64, style: 'object-position: 50% 22%' })}
          <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 50%; box-shadow: inset 0 0 18px rgba(5,10,28,0.55)"></div>
        </div>
      </div>
      <div style="position: absolute; left: 14px; right: 14px; top: 276px; text-align: center">
        <div style="display: flex; align-items: center; justify-content: center; gap: 8px">
          <span aria-hidden="true" style="flex: 1; max-width: 34px; height: 1px; background: linear-gradient(90deg, rgba(201,165,78,0), #c9a54e)"></span>
          <span aria-hidden="true" style="width: 5px; height: 5px; transform: rotate(45deg); background: #f6dc8a"></span>
          <div style="font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: ${Math.min(25, Math.floor(25 * 12 / Math.max(12, String(c.name).length)))}px; line-height: 1.1; letter-spacing: 2px; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: linear-gradient(180deg, #fffbe8 0%, #f6dc8a 55%, #c9a54e 100%); -webkit-background-clip: text; background-clip: text; color: transparent">${esc(c.name)}</div>
          <span aria-hidden="true" style="width: 5px; height: 5px; transform: rotate(45deg); background: #f6dc8a"></span>
          <span aria-hidden="true" style="flex: 1; max-width: 34px; height: 1px; background: linear-gradient(90deg, #c9a54e, rgba(201,165,78,0))"></span>
        </div>
        <div style="margin-top: 2px; font-family: 'Cormorant Garamond', serif; font-style: italic; font-weight: 500; font-size: 14px; letter-spacing: 1px; color: #d9c48a">The Christmas Star · MMXXVI</div>
      </div>
      <div style="position: absolute; left: 30px; right: 30px; top: 334px; display: flex; align-items: center; gap: 4px">${cell('AVG', st.avg)}${rule}${cell('F9', st.f9)}${rule}${cell('CHECKOUT', st.co)}</div>
      <div class="tc-cond" style="position: absolute; left: 0; right: 0; bottom: 18px; text-align: center; font-weight: 600; font-size: 9px; letter-spacing: 4px; color: #a8893f">UOS DARTS</div>
    </div>
  </div>`;
}

// ------------------------------------------------------------ refractors and gems
// info.tier picks the tier.
//
// Refractors refract as you move them. The tilt comes in as --rf-x and --rf-y
// (degrees, -22 to 22, set by the card viewer and the Card Lab), --rf-m (how far
// it's tilted, 0 to 1); the glare follows from those. Left alone, a
// refractor rocks itself gently (css/cards.css). Each tier refracts harder
// (--k) and lets more of it over the photo (--pk); the numbered ones add fine
// diffraction lines that shimmer as the card turns. Red, Blue and Green are
// one rarity (/20) and refract alike; only their colour differs.
// Passes a tilt to a card (and anything inside it) for the refractors.
// The settings go on the refracting layers themselves rather than the whole
// card, so a tilt only restyles the few elements that use them.
const RF_LAYERS = '.tc-rf-chrome, .tc-rf-bands, .tc-rf-diff, .tc-rf-photo, .tc-rf-photodiff, .tc-rf-glare, .tc-rf-rimglare';
const rfLayers = new WeakMap();
export function setTilt(el, rx, ry) {
  let list = rfLayers.get(el);
  if (!list || (list.length && !el.contains(list[0]))) { list = [...el.querySelectorAll(RF_LAYERS)]; rfLayers.set(el, list); }
  if (!list.length) return;
  const x = rx.toFixed(2), y = ry.toFixed(2), m = Math.min(1, Math.hypot(rx, ry) / 22).toFixed(3);
  for (const l of list) {
    l.style.setProperty('--rf-x', x);
    l.style.setProperty('--rf-y', y);
    l.style.setProperty('--rf-m', m);
  }
}
const RAINBOW_SPEC = '#ff4d5e, #ff9a3d, #ffe45c, #7dff8a, #4de1ff, #5c7bff, #c45cff, #ff4d5e';
export const REFRACTOR_TIERS = {
  refractor: { label: 'Refractor', run: null, k: 0.45, pk: 0.25, rimW: 4, diff: false, cross: false, contrast: 1, spec: RAINBOW_SPEC, wash: 'rgba(255,255,255,0)', rim: 'linear-gradient(135deg, #e9edf1, #9aa4ae 40%, #f6f8fa 60%, #8d97a2)', accent: '#9aa4ae', badge: '#59626d', name: '', panel: 'linear-gradient(180deg, #23272d, #111317)' },
  red: { label: 'Red Refractor', run: 20, k: 0.75, pk: 0.55, rimW: 6, diff: true, cross: true, contrast: 1.1, spec: '#ff2d48, #ff8a3d, #ffd0d4, #ff4d8a, #ff2d48, #ffb15c, #ff2d48', wash: 'linear-gradient(135deg, #ff8a92, #d01e2e 50%, #ffa3aa)', rim: 'linear-gradient(135deg, #ff8b95, #b3121f 40%, #ffd0d4 60%, #8a0a17)', accent: '#ff3b4b', badge: '#c81a2a', name: 'linear-gradient(180deg, #ffe3e6 0%, #ff7a86 45%, #a3101e 55%, #ffd0d4 100%)', panel: 'linear-gradient(180deg, #2a1215, #120708)' },
  blue: { label: 'Blue Refractor', run: 20, k: 0.75, pk: 0.55, rimW: 6, diff: true, cross: true, contrast: 1.1, spec: '#2d6bff, #4de1ff, #c45cff, #e3edff, #2d6bff, #7dffea, #5c7bff, #2d6bff', wash: 'linear-gradient(135deg, #9cc0ff, #1f5fd1 50%, #bcd3ff)', rim: 'linear-gradient(135deg, #a9c8ff, #1a4fb8 40%, #e3edff 60%, #0d2f7a)', accent: '#4d8dff', badge: '#1f5fd1', name: 'linear-gradient(180deg, #eef4ff 0%, #8fb6ff 45%, #133f99 55%, #d6e5ff 100%)', panel: 'linear-gradient(180deg, #121a2c, #070b14)' },
  green: { label: 'Green Refractor', run: 20, k: 0.75, pk: 0.55, rimW: 6, diff: true, cross: true, contrast: 1.1, spec: '#1fd66a, #c8ff5c, #4de1ff, #e0ffec, #1fd66a, #ffe45c, #3dffb0, #1fd66a', wash: 'linear-gradient(135deg, #8ae8ae, #0f8a3e 50%, #c2f7d6)', rim: 'linear-gradient(135deg, #a8f0c4, #0b7a37 40%, #e0ffec 60%, #05481f)', accent: '#3ddc84', badge: '#0f8a3e', name: 'linear-gradient(180deg, #ffffff 0%, #b8f5cf 45%, #0f8a3e 55%, #e0ffec 100%)', panel: 'linear-gradient(180deg, #0f2418, #06110b)' },
  super: { label: 'Superfractor', run: 1, k: 1, pk: 0.8, rimW: 8, diff: true, cross: true, contrast: 1.3, spec: '#ffd75a, #fff6d8, #ff9a3d, #ffe45c, #ff6fd8, #4de1ff, #fff6d8, #ffd75a', wash: 'linear-gradient(135deg, #ffd75a, #a87406 50%, #ffe27a)', rim: 'linear-gradient(135deg, #fff6d8, #b8860b 35%, #ffe27a 55%, #8a5a08 80%, #fff3c4)', accent: '#ffd75a', badge: '#8a5a08', name: 'linear-gradient(180deg, #fff6d8 0%, #ffe27a 40%, #b8860b 55%, #fff3c4 100%)', panel: 'linear-gradient(180deg, #2a2108, #120d03)' },
};

// The unnumbered Refractor can be prestiged. Each level refracts more
// strongly as the card turns: Prestige I in polished chrome with fine
// diffraction lines, Prestige II in a pearly opal with crossed lines.
// Neither uses gold or a colour, so they stay apart from the numbered tiers.
const REFRACTOR_PRESTIGE = [null,
  { ...REFRACTOR_TIERS.refractor, k: 0.62, pk: 0.4, rimW: 6, diff: true, contrast: 1.15, rim: 'linear-gradient(135deg, #ffffff, #aab4be 26%, #e4f4ff 44%, #ffe6f4 50%, #fffbe0 56%, #8d97a2 74%, #ffffff)', accent: '#c9d1d9', name: 'linear-gradient(180deg, #ffffff 0%, #e6ebf0 45%, #9aa4ae 56%, #ffffff 100%)' },
  { ...REFRACTOR_TIERS.refractor, k: 0.88, pk: 0.6, rimW: 7, diff: true, cross: true, contrast: 1.2, spec: '#ff7cc8, #7ad8ff, #fff08a, #8affc0, #b88aff, #ff7cc8', rim: 'linear-gradient(135deg, #fde2f3, #bfe9ff 25%, #fff7d6 45%, #c8f5dc 65%, #e4d4ff 85%, #fde2f3)', accent: '#d9c8ff', badge: '#6b5aa8', name: 'linear-gradient(180deg, #ffffff 0%, #ffd9f0 35%, #b9e8ff 60%, #fff6c8 100%)', panel: 'linear-gradient(180deg, #241f2e, #110e16)' },
];
function refractorFace(c, st) {
  const tier = (c.info || {}).tier || 'refractor';
  const lvl = tier === 'refractor' ? lvlOf(c) : 0;
  const T = lvl ? REFRACTOR_PRESTIGE[lvl] : REFRACTOR_TIERS[tier] || REFRACTOR_TIERS.refractor;
  const bands = `linear-gradient(115deg, ${T.spec}, ${T.spec})`;
  const lines = (a, p) => `repeating-linear-gradient(${a}deg, ${T.spec} ${p}px)`;
  const run = c.print_run || T.run;
  const serial = run ? (run === 1 ? '1/1' : `${String(c.serial || 1).padStart(2, '0')}/${run}`) : '';
  const name = T.name
    ? `<div class="tc-name" style="position: absolute; left: 10px; right: 10px; bottom: 9px; padding: 0; font-style: italic; font-weight: 800; font-size: 30px; line-height: 1.05; background: ${T.name}; -webkit-background-clip: text; background-clip: text; color: transparent">${esc(c.name)}</div>`
    : `<div class="tc-name" style="position: absolute; left: 10px; right: 10px; bottom: 9px; padding: 0; font-style: italic; font-weight: 800; font-size: 30px; line-height: 1.05; color: #ffffff">${esc(c.name)}</div>`;
  return `<div class="tc-face tc-rf" style="--k: ${T.k}; --pk: ${T.pk}; background: ${T.rim}">
    <div style="position: absolute; inset: ${T.rimW}px; border-radius: 11px; overflow: hidden">
      <div class="tc-rf-chrome" aria-hidden="true" style="filter: contrast(${T.contrast})"></div>
      ${layer(T.wash).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: multiply')}
      <div class="tc-rf-bands" aria-hidden="true" style="background-image: ${bands}"></div>
      ${T.diff ? `<div class="tc-rf-diff" aria-hidden="true" style="background-image: ${lines(60, 9)}"></div>` : ''}
      ${T.cross ? `<div class="tc-rf-diff tc-rf-diff2" aria-hidden="true" style="background-image: ${lines(-30, 7)}"></div>` : ''}
      ${layer('repeating-linear-gradient(45deg, rgba(255,255,255,0.14) 0px, rgba(255,255,255,0.14) 1px, rgba(255,255,255,0) 1px, rgba(255,255,255,0) 4px)')}
      <div style="position: absolute; left: 6px; right: 6px; top: 6px; height: 278px; border-radius: 6px 6px 0 0; overflow: hidden">
        ${photo(c, 'refractor', { style: 'object-position: 50% 25%' })}
        <div class="tc-rf-photo" aria-hidden="true" style="background-image: ${bands}"></div>
        ${T.cross ? `<div class="tc-rf-photodiff" aria-hidden="true" style="background-image: ${lines(60, 9)}"></div>` : ''}
        ${serial ? `<span class="tc-cond" style="position: absolute; right: 8px; top: 8px; padding: 2px 8px; border-radius: 3px; font-weight: 800; font-size: 14px; letter-spacing: 1px; color: #ffffff; background: ${T.badge}; box-shadow: inset 0 1px 0 rgba(255,255,255,0.5), 0 2px 4px rgba(0,0,0,0.5)">${serial}</span>` : ''}
        ${lvl ? `<span style="position: absolute; right: 8px; top: 8px; display: flex; padding: 3px 4px 1px; border-radius: 3px; background: ${T.badge}; box-shadow: inset 0 1px 0 rgba(255,255,255,0.5), 0 2px 4px rgba(0,0,0,0.5)">${chevrons(lvl, '#ffffff')}</span>` : ''}
      </div>
      <div style="position: absolute; left: 6px; right: 6px; top: 238px; height: 76px; clip-path: polygon(0 34%, 100% 0, 100% 100%, 0 100%); background: ${T.panel}">
        <div aria-hidden="true" style="position: absolute; inset: 0; clip-path: polygon(0 34%, 100% 0, 100% 8%, 0 42%); background: ${T.accent}"></div>
        ${name}
      </div>
      <div style="position: absolute; left: 6px; right: 6px; top: 320px">${stats(st, { bg: 'rgba(255,255,255,0.62)', label: '#3c4550', value: 'color: #10141a', border: 'box-shadow: inset 0 1px 0 #ffffff; padding: 4px 0;' })}</div>
      <div class="tc-cond" style="position: absolute; left: 10px; right: 10px; bottom: 6px; display: flex; justify-content: space-between; font-weight: 800; font-size: 11px; letter-spacing: 2px; color: #10141a"><span>UOS DARTS</span><span>${T.label.toUpperCase()}${prestigeTag(lvl)}</span></div>
      <div class="tc-rf-glare" aria-hidden="true"></div>
    </div>
    <div class="tc-rf-rimglare" aria-hidden="true"></div>
  </div>`;
}

// Precious Metal Gems: a mirror foil frame round a clean photo, with a quiet
// black panel. The frame is cut like a stone (facets, glitter, a polished
// bevel, metal rims and glints at the corners). Each rarer stone adds more:
// sparkles, deeper facets, light running round the frame, and for the
// Diamond a rainbow shine.
export const GEM_TIERS = {
  ruby: { label: 'Ruby', run: 100, deep: '#2a0206', mid: '#b0101f', light: '#ff8a95', shine: '#ffe3e6', frame: 14, sparks: 0, fast: false, facets: 0.55, runner: false, prism: false, foilName: '', holoName: '', foilNum: '', line: false, flare: false, edge: 'rgba(255,255,255,0.3)' },
  sapphire: { label: 'Sapphire', run: 50, deep: '#020f2c', mid: '#1a4fb8', light: '#8fb6ff', shine: '#e3edff', frame: 15, sparks: 6, fast: true, facets: 0.75, runner: false, prism: false, foilName: '', holoName: '', foilNum: 'linear-gradient(180deg, #ffffff, #8fb6ff 50%, #e3edff)', line: false, flare: false, edge: 'rgba(143,182,255,0.55)' },
  emerald: { label: 'Emerald', run: 10, deep: '#01200f', mid: '#0b7a37', light: '#7fe3a6', shine: '#e0ffec', frame: 16, sparks: 12, fast: true, facets: 1, runner: true, prism: false, foilName: 'linear-gradient(180deg, #ffffff 0%, #b8f5cf 45%, #3ddc84 55%, #e0ffec 100%)', holoName: '', foilNum: 'linear-gradient(180deg, #ffffff, #7fe3a6 50%, #e0ffec)', line: true, flare: false, edge: 'rgba(127,227,166,0.6)' },
  diamond: { label: 'Diamond', run: 1, deep: '#23272f', mid: '#8f99a6', light: '#ffffff', shine: '#ffffff', frame: 18, sparks: 24, fast: true, facets: 1, runner: true, prism: true, foilName: '', holoName: 'linear-gradient(90deg, #ffffff, #ffc9ec, #b8ecff, #fff3b0, #ffffff, #ffc9ec)', foilNum: 'linear-gradient(90deg, #ffffff, #ffd6f0, #c9f0ff, #fff7c2, #ffffff)', line: true, flare: true, edge: 'rgba(255,255,255,0.75)' },
};
// Sparkles in fixed spots, so a card looks the same every time it's drawn.
const GEM_SPARKS = [[22, 30, 10, 0.2], [262, 18, 8, 1.4], [8, 150, 12, 2.1], [282, 120, 9, 0.7], [140, 6, 8, 2.6], [10, 260, 10, 1.1], [284, 250, 12, 0.4], [60, 404, 8, 1.8], [236, 402, 10, 2.4], [150, 408, 9, 0.9], [4, 340, 8, 2.9], [286, 360, 9, 1.6], [100, 4, 7, 0.5], [200, 8, 10, 2.2], [2, 60, 9, 1.3], [288, 70, 7, 2.7], [6, 210, 8, 0.1], [286, 190, 10, 1.9], [30, 410, 7, 2.5], [270, 410, 8, 0.6], [6, 400, 9, 1.7], [288, 300, 7, 2.3], [176, 2, 9, 1.0], [120, 410, 8, 2.0]];
// Glitter caught in the foil: tiny points of light on a repeating tile.
const GEM_GLITTER = 'radial-gradient(1px 1px at 12% 18%, #ffffff, rgba(255,255,255,0)) 0 0 / 23px 29px, radial-gradient(1.5px 1.5px at 70% 40%, #ffffff, rgba(255,255,255,0)) 0 0 / 31px 37px, radial-gradient(1px 1px at 40% 80%, #ffffff, rgba(255,255,255,0)) 0 0 / 41px 43px';
const gemSpark = ([x, y, z, d], ink) => `<span class="tc-gm-spark" aria-hidden="true" style="left: ${x}px; top: ${y}px; width: ${z}px; height: ${z}px; animation-delay: ${d}s; background: radial-gradient(circle, ${ink} 0%, ${ink} 16%, rgba(255,255,255,0) 60%), linear-gradient(0deg, rgba(255,255,255,0) 44%, ${ink} 50%, rgba(255,255,255,0) 56%), linear-gradient(90deg, rgba(255,255,255,0) 44%, ${ink} 50%, rgba(255,255,255,0) 56%)"></span>`;

function gemFace(c, st) {
  const T = GEM_TIERS[(c.info || {}).tier] || GEM_TIERS.ruby;
  const foil = `linear-gradient(180deg, ${T.deep} 0%, ${T.mid} 9%, ${T.shine} 13%, ${T.mid} 18%, ${T.deep} 30%, ${T.mid} 41%, ${T.light} 46%, ${T.deep} 55%, ${T.mid} 66%, ${T.shine} 70%, ${T.mid} 75%, ${T.deep} 86%, ${T.mid} 94%, ${T.light} 100%)`;
  const f = T.frame;
  // The polished metal rim round the photo and the panel.
  const rim = `linear-gradient(135deg, #ffffff 0%, ${T.light} 18%, ${T.mid} 40%, ${T.shine} 55%, ${T.deep} 75%, ${T.light} 100%)`;
  const run = c.print_run || T.run;
  const num = run === 1 ? '1/1' : `${String(c.serial || 1).padStart(2, '0')}/${run}`;
  const nameStyle = 'position: absolute; left: 12px; right: 12px; top: 22px; padding: 0; font-weight: 700; font-size: 24px; letter-spacing: 3px; line-height: 1';
  const name = T.holoName
    ? `<div class="tc-name tc-gm-holo" style="${nameStyle}; background-image: ${T.holoName}; background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent">${esc(c.name)}</div>`
    : T.foilName
      ? `<div class="tc-name" style="${nameStyle}; background: ${T.foilName}; -webkit-background-clip: text; background-clip: text; color: transparent">${esc(c.name)}</div>`
      : `<div class="tc-name" style="${nameStyle}; color: #ffffff">${esc(c.name)}</div>`;
  const cell = (k, v) => `<div><div style="font-weight: 600; font-size: 9px; letter-spacing: 2px; color: #8b8f96">${k}</div><div style="font-weight: 700; font-size: 19px; color: #ffffff">${esc(v)}</div></div>`;
  const facets = 'conic-gradient(from 15deg at 30% 30%, rgba(255,255,255,0.25) 0deg 30deg, rgba(0,0,0,0.2) 30deg 75deg, rgba(255,255,255,0.12) 75deg 130deg, rgba(0,0,0,0.25) 130deg 190deg, rgba(255,255,255,0.3) 190deg 240deg, rgba(0,0,0,0.15) 240deg 300deg, rgba(255,255,255,0.18) 300deg 360deg), conic-gradient(from 80deg at 72% 74%, rgba(255,255,255,0.2) 0deg 50deg, rgba(0,0,0,0.22) 50deg 110deg, rgba(255,255,255,0.1) 110deg 170deg, rgba(0,0,0,0.18) 170deg 230deg, rgba(255,255,255,0.25) 230deg 290deg, rgba(0,0,0,0.12) 290deg 360deg)';
  return `<div class="tc-face" style="background: ${T.deep}">
    <div class="tc-gm-drift" aria-hidden="true" style="background-image: ${foil}"></div>
    ${T.prism ? `<div class="tc-gm-sheen" aria-hidden="true" style="background-image: linear-gradient(115deg, #ffc9ec, #b8ecff, #fff3b0, #c9ffd9, #e0c9ff, #ffc9ec, #b8ecff); mix-blend-mode: overlay; opacity: 0.75"></div>` : ''}
    ${layer(facets).replace('pointer-events: none', `pointer-events: none; mix-blend-mode: overlay; opacity: ${T.facets}`)}
    ${layer(GEM_GLITTER).replace('pointer-events: none', 'pointer-events: none; mix-blend-mode: overlay; opacity: 0.8')}
    ${T.runner ? `<div aria-hidden="true" style="position: absolute; inset: 0; overflow: hidden; pointer-events: none"><div class="tc-gm-run" style="background: conic-gradient(from 0deg, rgba(255,255,255,0) 0deg, rgba(255,255,255,0) 290deg, ${T.light} 335deg, #ffffff 350deg, rgba(255,255,255,0) 360deg)"></div></div>` : ''}
    <div class="tc-gm-glance${T.fast ? ' fast' : ''}" aria-hidden="true"></div>
    <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 16px; pointer-events: none; box-shadow: inset 2px 2px 0 rgba(255,255,255,0.55), inset -2px -2px 0 rgba(0,0,0,0.45), inset 0 0 0 4px rgba(255,255,255,0.08)"></div>
    ${GEM_SPARKS.slice(0, T.sparks).map(p => gemSpark(p, T.shine)).join('')}
    ${[[f - 11, f - 11], [300 - f - 11, f - 11], [f - 11, 420 - f - 11], [300 - f - 11, 420 - f - 11]].map(([x, y], i) => gemSpark([x, y, 22, i * 0.7], '#ffffff')).join('')}
    <div aria-hidden="true" style="position: absolute; left: ${f - 3}px; right: ${f - 3}px; top: ${f - 3}px; height: 268px; border-radius: 5px; background: ${rim}; box-shadow: 0 2px 6px rgba(0,0,0,0.5)"></div>
    <div aria-hidden="true" style="position: absolute; left: ${f - 3}px; right: ${f - 3}px; top: ${f + 269}px; bottom: ${f - 3}px; border-radius: 5px; background: ${rim}; box-shadow: 0 2px 6px rgba(0,0,0,0.5)"></div>
    <div style="position: absolute; left: ${f}px; right: ${f}px; top: ${f}px; height: 262px; border-radius: 3px; overflow: hidden; box-shadow: 0 0 0 1px rgba(0,0,0,0.5)">
      ${photo(c, 'gem', { style: 'object-position: 50% 22%' })}
      ${T.flare ? `<div class="tc-gm-sheen" aria-hidden="true" style="background-image: linear-gradient(115deg, rgba(255,201,236,0), rgba(255,201,236,0.35), rgba(184,236,255,0.35), rgba(255,243,176,0.35), rgba(255,201,236,0)); mix-blend-mode: screen"></div>` : ''}
    </div>
    <div class="tc-cond" style="position: absolute; left: ${f}px; right: ${f}px; top: ${f + 272}px; bottom: ${f}px; border-radius: 3px; overflow: hidden; background: #0b0c0e; box-shadow: 0 0 0 1px ${T.edge}">
      <div style="position: absolute; left: 12px; top: 9px; font-weight: 600; font-size: 10px; letter-spacing: 3px; color: ${T.light}; text-transform: uppercase">${T.label}</div>
      ${name}
      <div style="position: absolute; left: 12px; right: 12px; top: 50px; height: 1px; overflow: hidden; background: linear-gradient(90deg, ${T.light}, rgba(255,255,255,0.1))">${T.line ? '<div class="tc-gm-line"></div>' : ''}</div>
      <div style="position: absolute; left: 12px; right: 12px; top: 57px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr))">
        ${cell('AVG', st.avg)}${cell('F9', st.f9)}${cell('CHECKOUT', st.co)}
        <div style="text-align: right"><div style="font-weight: 600; font-size: 9px; letter-spacing: 2px; color: #8b8f96">NO.</div>${T.foilNum
          ? `<div style="font-weight: 800; font-size: 19px; white-space: nowrap; background: ${T.foilNum}; -webkit-background-clip: text; background-clip: text; color: transparent">${num}</div>`
          : `<div style="font-weight: 700; font-size: 19px; white-space: nowrap; color: ${T.light}">${num}</div>`}</div>
      </div>
    </div>
  </div>`;
}

// Pro: an SBC reward, pink and based on FIFA's pro cards. Whoever it's of,
// it plays at 90 overall (info.ovr), which sits on the photo. Deep magenta
// into near black, with pink foil only on the edges, name and rating.
const PRO = { top: '#c2186e', mid: '#7e0b47', base: '#2a0418', glow: 'rgba(255,120,190,0.45)', foil1: '#ffc9e4', foil2: '#ff7fbf', foil3: '#b83c7e', line: 'rgba(255,160,210,0.35)', shade: 'rgba(42,4,24,0.6)' };
function proFace(c, st) {
  const P = PRO, ovr = (c.info || {}).ovr || 90;
  const foilText = top => `background: linear-gradient(180deg, #ffffff ${top}, ${P.foil1} 100%); -webkit-background-clip: text; background-clip: text; color: transparent`;
  const cell = (k, v) => `<div style="display: flex; flex-direction: column; align-items: center; padding: 5px 0; border-radius: 5px; background: rgba(255,255,255,0.06); box-shadow: inset 0 0 0 1px ${P.line}"><span style="font-weight: 700; font-size: 10px; letter-spacing: 1.5px; color: ${P.foil1}">${k}</span><span style="font-weight: 800; font-size: 22px; color: #ffffff">${esc(v)}</span></div>`;
  return `<div class="tc-face tc-cond" style="background: linear-gradient(165deg, ${P.top} 0%, ${P.mid} 50%, ${P.base} 100%); color: #ffffff">
    <div aria-hidden="true" style="position: absolute; left: -40px; right: -40px; top: 10px; height: 300px; background: radial-gradient(ellipse at 50% 45%, ${P.glow} 0%, rgba(0,0,0,0) 62%); pointer-events: none"></div>
    <div aria-hidden="true" style="position: absolute; inset: 7px; border-radius: 11px; border: 1px solid ${P.foil2}; opacity: 0.55; pointer-events: none"></div>
    <div style="position: absolute; left: 14px; right: 14px; top: 14px; height: 34px; display: flex; align-items: center; justify-content: center">
      <span class="tc-name" style="display: block; max-width: 100%; text-align: center; padding: 0; font-weight: 800; font-size: 21px; letter-spacing: 3px; ${foilText('0%')}">${esc(c.name)}</span>
    </div>
    <div style="position: absolute; left: 14px; right: 14px; top: 56px; height: 236px; border-radius: 8px; padding: 2px; background: linear-gradient(160deg, ${P.foil1}, ${P.foil2} 45%, ${P.foil3} 70%, ${P.foil1}); box-shadow: 0 6px 16px rgba(0,0,0,0.5)">
      <div style="position: relative; width: 100%; height: 100%; border-radius: 6px; overflow: hidden">
        ${photo(c, 'pro', { style: 'object-position: 50% 30%', bg: `linear-gradient(160deg, ${P.mid}, ${P.base})` })}
        <div aria-hidden="true" style="position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0) 62%, ${P.shade} 100%); pointer-events: none"></div>
        <div style="position: absolute; left: 10px; top: 10px; width: 52px; padding: 7px 0 6px; display: flex; flex-direction: column; align-items: center; border-radius: 6px; background: ${P.base}; box-shadow: inset 0 0 0 1px ${P.foil2}, 0 4px 10px rgba(0,0,0,0.5)">
          <span style="font-weight: 900; font-size: 32px; line-height: 0.9; ${foilText('10%')}">${esc(ovr)}</span>
          <span style="margin-top: 2px; font-weight: 700; font-size: 10px; letter-spacing: 2.5px; color: ${P.foil1}">OVR</span>
        </div>
      </div>
    </div>
    <div style="position: absolute; left: 14px; right: 14px; top: 304px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px">${cell('AVG', st.avg)}${cell('F9', st.f9)}${cell('CHECKOUT', st.co)}</div>
    <div style="position: absolute; left: 18px; right: 18px; bottom: 14px; display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 11px; letter-spacing: 2px; color: ${P.foil1}">
      <span>UOS DARTS</span>
      <span aria-hidden="true" style="flex: 1; height: 1px; background: linear-gradient(90deg, rgba(255,255,255,0), ${P.foil2}, rgba(255,255,255,0))"></span>
      <span style="font-weight: 800; letter-spacing: 4px; color: #ffffff">PRO</span>
    </div>
    <div class="tc-pro-sheen" aria-hidden="true"></div>
    <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 16px; box-shadow: inset 0 0 0 2px ${P.foil2}, inset 0 0 0 3px rgba(0,0,0,0.5); pointer-events: none"></div>
  </div>`;
}

// Big Drinker: the card is the shape of a tulip pint glass, like the Bauble
// is a bauble (the outline is measured from a real glass). The player shows
// through the beer under a head of foam; bubbles rise and light catches the
// curved sides. Everything inside the glass outline is still; the bubbles and
// the name sit over it, inside the glass by position rather than by clipping,
// so moving bubbles never make the glass redraw.
const PINT = 'M 53 6 C 52.7 11.7 51.8 21.5 51 40 C 50.2 58.5 47.5 93 48 117 C 48.5 141 51.2 164.8 54 184 C 56.8 203.2 61.7 215.8 65 232 C 68.3 248.2 72 266.8 74 281 C 76 295.2 76.8 305 77 317 C 77.2 329 75.8 340.8 75 353 C 74.2 365.2 70.8 381.8 72 390 C 73.2 398.2 80.3 400 82 402 Q 90 416 150 416 Q 210 416 218 402 C 219.7 400 226.8 398.2 228 390 C 229.2 381.8 225.8 365.2 225 353 C 224.2 340.8 222.8 329 223 317 C 223.2 305 224 295.2 226 281 C 228 266.8 231.7 248.2 235 232 C 238.3 215.8 243.2 203.2 246 184 C 248.8 164.8 251.5 141 252 117 C 252.5 93 249.8 58.5 249 40 C 248.2 21.5 247.3 11.7 247 6 Z';
const PINT_IN = 'M 59 12 C 58.7 17.7 57.8 21.5 57 40 C 56.2 58.5 53.5 93 54 117 C 54.5 141 57.2 164.8 60 184 C 62.8 203.2 67.7 215.8 71 232 C 74.3 248.2 78 266.8 80 281 C 82 295.2 82.8 305 83 317 C 83.2 329 81.8 340.8 81 353 C 80.2 365.2 76.8 381.8 78 390 C 79.2 398.2 86.3 400 88 402 Q 96 404 150 404 Q 204 404 212 402 C 213.7 400 220.8 398.2 222 390 C 223.2 381.8 219.8 365.2 219 353 C 218.2 340.8 216.8 329 217 317 C 217.2 305 218 295.2 220 281 C 222 266.8 225.7 248.2 229 232 C 232.3 215.8 237.2 203.2 240 184 C 242.8 164.8 245.5 141 246 117 C 246.5 93 243.8 58.5 243 40 C 242.2 21.5 241.3 17.7 241 12 Z';
const PINT_L = 'M 62 40 C 61.5 52.8 58.5 93 59 117 C 59.5 141 62.2 164.8 65 184 C 67.8 203.2 72.7 215.8 76 232 C 79.3 248.2 83 266.8 85 281 C 87 295.2 87.8 305 88 317 C 88.2 329 86.3 347 86 353';
const PINT_R = 'M 238 40 C 238.5 52.8 241.5 93 241 117 C 240.5 141 237.8 164.8 235 184 C 232.2 203.2 227.3 215.8 224 232 C 220.7 248.2 217 266.8 215 281 C 213 295.2 212.2 305 212 317 C 211.8 329 213.7 347 214 353';
// Bubbles and condensation in fixed spots, so a card looks the same each time.
const seeded = (n, seed, f) => { let x = seed; const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280); return Array.from({ length: n }, () => f(rnd)); };
const PINT_BUBBLES = seeded(18, 7, rnd => [Math.round(84 + rnd() * 132), [2, 3, 3, 4, 5][Math.floor(rnd() * 5)], (rnd() * 4).toFixed(2), (3 + rnd() * 2.5).toFixed(2)]);
const PINT_DROPS = seeded(14, 3, rnd => { const w = [3, 4, 5, 6, 7][Math.floor(rnd() * 5)]; return [Math.round(70 + rnd() * 160), Math.round(110 + rnd() * 240), w, Math.round(w * (1.1 + rnd() * 0.5))]; });

function drinkerFace(c) {
  const foam = 84, base = 374;
  const size = Math.min(34, Math.round(280 / Math.max(8, String(c.name).length)));
  // The shadow is drawn once behind the glass. A CSS drop-shadow here would be
  // worked out again every frame the bubbles move.
  return `<div class="tc-face" style="overflow: visible; border-radius: 0">
    <svg aria-hidden="true" viewBox="0 0 300 420" style="position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible">
      <defs><filter id="tcPintShadow" x="-30%" y="-20%" width="160%" height="150%"><feGaussianBlur stdDeviation="9"></feGaussianBlur></filter></defs>
      <path d="${PINT}" transform="translate(0 16)" fill="rgba(0,0,0,0.55)" filter="url(#tcPintShadow)"></path>
    </svg>
    <div style="position: absolute; inset: 0; clip-path: path('${PINT}')">
      <div aria-hidden="true" style="position: absolute; inset: 0; background: #2a1606"></div>
      <div style="position: absolute; left: -6%; top: ${foam - 20}px; width: 112%; height: ${base - foam + 40}px">${photo(c, 'drinker', { style: 'object-position: 50% 20%' })}</div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: ${foam}px; bottom: 0; background: linear-gradient(180deg, rgba(246,190,70,0.55) 0%, rgba(214,132,28,0.72) 45%, rgba(150,78,10,0.88) 100%); mix-blend-mode: multiply"></div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: ${foam}px; bottom: 0; background: radial-gradient(ellipse at 30% 30%, rgba(255,214,120,0.45), rgba(255,180,60,0) 60%); mix-blend-mode: screen"></div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: ${base}px; bottom: 0; background: linear-gradient(180deg, rgba(255,255,255,0.32), rgba(255,255,255,0.12) 40%, rgba(255,255,255,0.28))"></div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 0; height: ${foam + 2}px; background: radial-gradient(ellipse 60px 14px at 30% 30%, rgba(255,255,255,0.7), rgba(255,255,255,0)), radial-gradient(ellipse 50px 12px at 72% 55%, rgba(255,255,255,0.5), rgba(255,255,255,0)), radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.6), rgba(255,255,255,0) 70%), linear-gradient(180deg, #fffcf3 0%, #fbf4e2 35%, #f4e8cc 75%, #e9d6ad 100%)"></div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: ${foam - 8}px; height: 26px; background: linear-gradient(180deg, rgba(233,214,173,0) 0%, rgba(233,214,173,0.95) 30%, rgba(214,160,70,0.5) 70%, rgba(214,160,70,0) 100%)"></div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: ${foam}px; height: 120px; background: radial-gradient(ellipse 16px 6px at 14% 12%, rgba(246,236,214,0.55), rgba(246,236,214,0)), radial-gradient(ellipse 10px 4px at 18% 30%, rgba(246,236,214,0.4), rgba(246,236,214,0)), radial-gradient(ellipse 14px 5px at 85% 18%, rgba(246,236,214,0.5), rgba(246,236,214,0)), radial-gradient(ellipse 9px 4px at 82% 42%, rgba(246,236,214,0.35), rgba(246,236,214,0))"></div>
      ${PINT_DROPS.map(([x, y, w, h]) => `<span aria-hidden="true" style="position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px; border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%; background: radial-gradient(circle at 35% 30%, rgba(255,255,255,0.9) 0%, rgba(255,255,255,0.25) 35%, rgba(255,255,255,0.05) 70%); box-shadow: 0 1px 1px rgba(0,0,0,0.25)"></span>`).join('')}
    </div>
    ${PINT_BUBBLES.map(([x, z, d, t]) => `<span class="tc-pint-rise" aria-hidden="true" style="left: ${x}px; top: ${base - 6}px; width: ${z}px; height: ${z}px; animation-delay: -${d}s; animation-duration: ${t}s"></span>`).join('')}
    <div class="tc-cond" style="position: absolute; left: 50%; top: ${foam + 50}px; width: 200px; margin-left: -100px; display: flex; flex-direction: column; align-items: center; text-align: center">
      <div style="font-weight: 700; font-size: 13px; letter-spacing: 5px; padding-left: 5px; color: #fff3c4; text-shadow: 0 1px 2px rgba(0,0,0,0.7)">BIG DRINKER</div>
      <div style="margin-top: 2px; font-weight: 800; font-size: ${size}px; line-height: 1; letter-spacing: 1px; padding-left: 1px; color: #ffffff; text-transform: uppercase; white-space: nowrap; text-shadow: 0 2px 0 rgba(90,45,5,0.7), 0 0 14px rgba(0,0,0,0.5)">${esc(c.name)}</div>
      <div aria-hidden="true" style="margin: 8px auto 0; width: 120px; height: 2px; background: linear-gradient(90deg, rgba(255,243,196,0), #fff3c4, rgba(255,243,196,0))"></div>
      <div style="margin-top: 6px; font-weight: 700; font-size: 10px; letter-spacing: 4px; padding-left: 4px; color: rgba(255,243,196,0.85); text-shadow: 0 1px 2px rgba(0,0,0,0.7)">UOS DARTS</div>
    </div>
    <svg aria-hidden="true" viewBox="0 0 300 420" style="position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none">
      <defs>
        <linearGradient id="tcPintHead" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffffff"></stop><stop offset="1" stop-color="#fbf4e2"></stop></linearGradient>
        <filter id="tcPintSoft" x="-20%" y="-5%" width="140%" height="110%"><feGaussianBlur stdDeviation="2.2"></feGaussianBlur></filter>
        <linearGradient id="tcPintEdge" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"></stop><stop offset="0.12" stop-color="#ffffff" stop-opacity="0.35"></stop><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.15"></stop><stop offset="0.88" stop-color="#ffffff" stop-opacity="0.35"></stop><stop offset="1" stop-color="#ffffff" stop-opacity="0.9"></stop></linearGradient>
      </defs>
      <path d="M 53 7 C 54 -4 100 -9 150 -9 C 200 -9 246 -4 247 7 Z" fill="url(#tcPintHead)"></path>
      <path d="M 70 -1 C 100 -7 200 -7 230 -1" fill="none" stroke="#ffffff" stroke-opacity="0.8" stroke-width="3" stroke-linecap="round" filter="url(#tcPintSoft)"></path>
      <path d="${PINT_L}" fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="9" stroke-linecap="round" filter="url(#tcPintSoft)"></path>
      <path d="${PINT_L}" fill="none" stroke="#ffffff" stroke-opacity="0.8" stroke-width="1.6" stroke-linecap="round" transform="translate(6 0)"></path>
      <path d="${PINT_R}" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="4" stroke-linecap="round" filter="url(#tcPintSoft)"></path>
      <path d="${PINT}" fill="none" stroke="url(#tcPintEdge)" stroke-width="3" stroke-linejoin="round"></path>
      <path d="${PINT_IN}" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1.2" stroke-linejoin="round"></path>
      <path d="M 53 6 Q 150 13 247 6" fill="none" stroke="#ffffff" stroke-opacity="0.75" stroke-width="1.6"></path>
      <ellipse cx="150" cy="${base}" rx="71" ry="5" fill="rgba(110,58,10,0.6)"></ellipse>
      <path d="M 79 ${base} A 71 5 0 0 0 221 ${base}" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="1.3"></path>
      <path d="M 92 401 Q 150 411 208 401" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"></path>
      <ellipse cx="150" cy="406" rx="40" ry="3" fill="rgba(255,255,255,0.16)"></ellipse>
    </svg>
  </div>`;
}

// Jack McTight, the Tight 1/1: he's in a hydraulic press. The ram drives the
// plate down and squashes his photo, and the gauge swings into the red.
function tightFace(c) {
  const YEL = 'linear-gradient(90deg, #b88f00, #f5c400 30%, #ffe066 50%, #f5c400 70%, #a88200)';
  const STEEL = 'linear-gradient(180deg, #d6dce3, #8d97a2 45%, #5e6670 55%, #b9c2ce)';
  const HAZARD = 'repeating-linear-gradient(-45deg, #f5c400 0px, #f5c400 8px, #16181c 8px, #16181c 16px)';
  const bolt = (x, y) => `<div aria-hidden="true" style="position: absolute; left: ${x}px; top: ${y}px; width: 12px; height: 12px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #ffffff, #8d97a2 55%, #3a3f46); box-shadow: 0 1px 2px rgba(0,0,0,0.6)"></div>`;
  const i = c.info || {};
  return `<div class="tc-face tc-cond" style="background: radial-gradient(ellipse at 50% 40%, #2b2f36, #101216 80%)">
    ${layer('repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 22px), repeating-linear-gradient(90deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 22px)')}
    <div aria-hidden="true" style="position: absolute; left: 12px; top: 14px; width: 32px; height: 312px; border-radius: 4px; background: ${YEL}; box-shadow: 3px 0 8px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(0,0,0,0.25)"></div>
    <div aria-hidden="true" style="position: absolute; right: 12px; top: 14px; width: 32px; height: 312px; border-radius: 4px; background: ${YEL}; box-shadow: -3px 0 8px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(0,0,0,0.25)"></div>
    <div style="position: absolute; left: 12px; right: 12px; top: 14px; height: 46px; border-radius: 4px; background: linear-gradient(180deg, #ffe066, #f5c400 40%, #c99a00); box-shadow: 0 4px 8px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(0,0,0,0.25); display: flex; align-items: center; justify-content: center">
      <span style="padding: 3px 10px 3px 12px; border-radius: 2px; background: #16181c; font-weight: 800; font-size: 14px; letter-spacing: 2px; color: #f5c400">${esc((i.title || 'Maximum Tightness').toUpperCase())}</span>
    </div>
    ${bolt(18, 20)}${bolt(270, 20)}${bolt(18, 44)}${bolt(270, 44)}${bolt(22, 300)}${bolt(266, 300)}
    <div aria-hidden="true" style="position: absolute; left: 50%; top: 56px; width: 64px; height: 30px; margin-left: -32px; border-radius: 0 0 6px 6px; background: ${STEEL}; box-shadow: 0 3px 6px rgba(0,0,0,0.6)"></div>
    <div class="tc-press-rod" aria-hidden="true" style="position: absolute; left: 50%; top: 84px; width: 26px; height: 18px; margin-left: -13px; background: linear-gradient(90deg, #6e7883, #f4f6f8 35%, #b9c2ce 55%, #ffffff 70%, #6e7883)"></div>
    <div class="tc-press-plate" aria-hidden="true" style="position: absolute; left: 50px; right: 50px; top: 100px; height: 16px; border-radius: 2px; background: ${STEEL}; box-shadow: 0 4px 8px rgba(0,0,0,0.6)"><div style="position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: ${HAZARD}"></div></div>
    <div class="tc-press-squash" style="position: absolute; left: 58px; right: 58px; top: 118px; height: 172px; border-radius: 4px; overflow: hidden; box-shadow: 0 4px 10px rgba(0,0,0,0.6)">
      ${photo(c, 'special', { size: 60, style: 'object-position: 50% 25%' })}
      <div aria-hidden="true" style="position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.45) 100%)"></div>
    </div>
    <div aria-hidden="true" style="position: absolute; left: 44px; right: 44px; top: 290px; height: 22px; border-radius: 2px; background: ${STEEL}; box-shadow: 0 4px 8px rgba(0,0,0,0.6)"></div>
    <div aria-hidden="true" style="position: absolute; left: 44px; right: 44px; top: 312px; height: 14px; background: ${HAZARD}; box-shadow: 0 3px 6px rgba(0,0,0,0.5)"></div>
    <svg aria-hidden="true" viewBox="0 0 300 420" style="position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible">
      <path d="M182 72 C 236 72 250 84 250 110 L 250 300 C 250 318 210 322 172 322" fill="none" stroke="#16181c" stroke-width="6" stroke-linecap="round"></path>
      <path d="M182 72 C 236 72 250 84 250 110 L 250 300 C 250 318 210 322 172 322" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2" stroke-linecap="round"></path>
    </svg>
    <div style="position: absolute; left: 50%; top: 296px; width: 52px; height: 52px; margin-left: -26px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #ffffff, #b9c2ce 55%, #4a515e); box-shadow: 0 3px 6px rgba(0,0,0,0.6)">
      <svg aria-hidden="true" viewBox="0 0 44 44" style="position: absolute; left: 4px; top: 4px; width: 44px; height: 44px">
        <circle cx="22" cy="22" r="21" fill="#f7f3ea"></circle>
        <path d="M29.5 5.6 A 18 18 0 0 1 40 22" fill="none" stroke="#d01e2e" stroke-width="4"></path>
        <g stroke="#16181c" stroke-width="1"><path d="M5 22 L9 22"></path><path d="M10 10 L13 13"></path><path d="M22 4 L22 8"></path><path d="M34 10 L31 13"></path></g>
        <g class="tc-press-needle" style="transform-origin: 22px 22px"><path d="M22 22 L22 7" stroke="#16181c" stroke-width="2" stroke-linecap="round"></path></g>
        <circle cx="22" cy="22" r="2.5" fill="#16181c"></circle>
      </svg>
    </div>
    <div style="position: absolute; left: 12px; right: 12px; top: 352px; bottom: 12px; border-radius: 6px; background: #0b0c0e; box-shadow: inset 0 0 0 1px rgba(245,196,0,0.6); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px">
      <div style="font-weight: 800; font-size: 30px; line-height: 1; letter-spacing: 2px; padding-left: 2px; color: #f5c400; white-space: nowrap; text-shadow: 0 2px 0 rgba(0,0,0,0.6)">${esc((i.nickname || c.name).replace(/^(.*?)(Mc)(.*)$/i, (m, a, b, d) => `${a.toUpperCase()}Mc${d.toUpperCase()}`))}</div>
      <div style="font-weight: 700; font-size: 12px; letter-spacing: 3px; padding-left: 3px; color: #e9e6df">1/1 · ${esc(c.name.toUpperCase().replace('MCK', 'McK'))} · UOS DARTS</div>
    </div>
    <div aria-hidden="true" style="position: absolute; inset: 0; border-radius: 16px; box-shadow: inset 0 0 0 3px #f5c400, inset 0 0 0 5px rgba(0,0,0,0.5); pointer-events: none"></div>
  </div>`;
}

// The face of a card: its markup, and whether it lies on its side.
// ctx: { stats: { slug: {avg, f9, co} }, owner: 'username' }
export function cardFace(c, ctx = {}) {
  const st = (ctx.stats || {})[c.player_slug] || NO_STATS;
  switch (c.kind) {
    case 'foil': return { html: tierFace(c, st, 'foil'), land: false };
    case 'holo': return { html: tierFace(c, st, 'holo'), land: false };
    case 'signature': return { html: signatureFace(c), land: false };
    case 'legend': return { html: legendFace(c), land: false };
    case 'stage-winner': return { html: stageFace(c), land: false };
    case 'moments': return { html: momentsFace(c), land: true };
    case 'one-of-one': return { html: oneOfOneFace(c, ctx), land: false };
    case 'tribute': return { html: tributeFace(c), land: false };
    case 'special': return { html: specialFace(c), land: false };
    case 'location': return { html: locationFace(c), land: true };
    case 'rivalry': return { html: rivalryFace(c), land: true };
    case 'captain': return { html: captainFace(c), land: false };
    case 'committee': return { html: committeeFace(c), land: false };
    case 'full-art': return { html: fullArtFace(c), land: false };
    case 'alt-art': return { html: altArtFace(c), land: false };
    case 'totw': return { html: totwFace(c), land: false };
    case 'xmas': return { html: xmasFace(c, st), land: false };
    case 'snowglobe': return { html: snowGlobeFace(c, st), land: false };
    case 'bauble': return { html: baubleFace(c), land: false };
    case 'star': return { html: starFace(c, st), land: false };
    case 'refractor': return { html: refractorFace(c, st), land: false };
    case 'gem': return { html: gemFace(c, st), land: false };
    case 'drinker': return { html: drinkerFace(c), land: false };
    case 'pro': return { html: proFace(c, st), land: false };
    default: return { html: tierFace(c, st, 'base'), land: false };
  }
}

// A whole card at scale s.
export function cardHTML(c, ctx, s = 1) {
  const f = cardFace(c, ctx);
  return `<div class="tc-card${f.land ? ' land' : ''}" style="--s: ${s}"><div class="tc-design">${f.html}</div></div>`;
}

// The face fitted into a 300 x 420 portrait box, with Moments turned on its
// side, for the pile in the pack opening.
export function portraitFace(c, ctx) {
  const f = cardFace(c, ctx);
  if (!f.land) return f.html;
  return `<div style="position: absolute; left: 0; top: 0; width: 420px; height: 300px; transform: translateY(420px) rotate(-90deg); transform-origin: 0 0">${f.html}</div>`;
}

export function cardBack() {
  return `<div class="tc-back"><div class="tc-back-in" aria-hidden="true">
    <div style="position: absolute; inset: 0; background: repeating-linear-gradient(104deg, rgba(255,255,255,0) 0 22px, rgba(255,255,255,0.03) 23px, rgba(255,255,255,0) 26px)"></div>
    <div style="position: absolute; left: -60px; top: 128px; width: 360px; height: 10px; transform: rotate(-16deg); background: linear-gradient(90deg, #9c7a2e, #f8e7b0, #b8892c, #fff3d0, #a07c2c); opacity: 0.85"></div>
    <img src="${LOGO}" alt="" style="position: absolute; left: 50%; top: 92px; width: 104px; margin-left: -52px">
    <div class="tc-cond" style="position: absolute; left: 0; right: 0; bottom: 22px; text-align: center; font-weight: 700; font-size: 11px; letter-spacing: 4px; color: #e8d08c">TRADING CARDS · SERIES 1</div>
    <div style="position: absolute; inset: 0; background: linear-gradient(90deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0) 14%, rgba(255,255,255,0.06) 32%, rgba(0,0,0,0) 55%, rgba(0,0,0,0) 86%, rgba(0,0,0,0.35) 100%)"></div>
  </div></div>`;
}

// ------------------------------------------------------------ packs

export const PACKS = {
  standard: {
    label: 'Standard', count: 5, blurb: 'Five cards.',
    bg: 'linear-gradient(165deg, #3d4148 0%, #24272c 50%, #2f3238 100%)',
    stripe: 'linear-gradient(90deg, #5d626b, #a9aeb6, #6c717a, #b6bac1, #5d626b)', stripeMove: false,
    title: 'tc-silver', sub: '#a9aeb6', chip: 'border: 1px solid rgba(169,174,182,0.6); color: #b6bac1',
    photo: '/images/packs/standard.jpg', small: 'Contains 5 collectible cards of UoS Darts players.', smallInk: '#80858e', seal: '#2a2d32', crumple: 0.8, glint: 0.2,
  },
  premium: {
    label: 'Premium', count: 5, blurb: 'Five cards. Holo or better in each pack.',
    bg: 'linear-gradient(165deg, #2c2150 0%, #150e2a 48%, #241944 100%)',
    stripe: 'linear-gradient(90deg, #ff6fd8, #7afcff, #fff57a, #8affa2, #b58cff, #ff6fd8)', stripeMove: true,
    title: 'tc-foil tc-holo-move', sub: '#c9c0e8', chip: 'border: 1px solid rgba(255,255,255,0.7); color: #ffffff',
    small: 'Contains 5 collectible cards of UoS Darts players.', smallInk: '#9d93c2', seal: '#1e1638', crumple: 0.75, glint: 0.32,
  },
  mythical: {
    label: 'Gold', count: 3, blurb: 'Three cards, all of them special.',
    bg: 'radial-gradient(ellipse at 60% 35%, #2a2214 0%, #0c0a07 60%, #050403 100%)',
    stripe: '', stripeMove: false,
    title: 'tc-gold', sub: '#bfae80', chip: 'border: 1px solid rgba(232,208,140,0.8); color: #e8d08c',
    photo: '/images/packs/gold.jpg', small: 'Contains 3 collectible cards of UoS Darts players.', smallInk: '#8c7a4f', seal: '#17120a', crumple: 0.7, glint: 0.26,
  },
  // Hidden until a super admin shows it or puts it on a flash sale.
  jumbo: {
    label: 'Jumbo', count: 15, blurb: 'Fifteen cards, two of them Holo or better.',
    bg: 'linear-gradient(165deg, #6b1d12 0%, #2c0b07 50%, #4a150d 100%)',
    stripe: 'linear-gradient(90deg, #ff8a3d, #ffd36e, #ff5a3d, #ffd36e, #ff8a3d)', stripeMove: false,
    title: 'tc-gold', sub: '#f0b48c', chip: 'border: 1px solid rgba(255,190,120,0.8); color: #ffd3a8',
    photo: '/images/packs/jumbo.jpg', small: 'Contains 15 collectible cards of UoS Darts players.', smallInk: '#b77d5f', seal: '#2a0c08', crumple: 0.8, glint: 0.28,
  },
  // Four Holo-or-better cards; you keep one. Hidden until a flash sale.
  pick: {
    label: 'Pick', name: 'Player Pick', count: 4, keep: 1, blurb: 'Four cards, each Holo or better. Choose one to keep.',
    bg: 'linear-gradient(165deg, #0f3b3a 0%, #06191b 50%, #0c2e30 100%)',
    stripe: 'linear-gradient(90deg, #3dffd2, #7ab8ff, #3dffd2, #c58cff, #3dffd2)', stripeMove: true,
    title: 'tc-foil tc-holo-move', sub: '#9fe3d6', chip: 'border: 1px solid rgba(160,240,220,0.8); color: #d6fff5',
    photo: '/images/packs/pick.jpg', small: 'Choose 1 of 4 collectible cards of UoS Darts players.', smallInk: '#6fa59b', seal: '#071d1e', crumple: 0.75, glint: 0.3,
  },
  // Christmas: three normal cards, a Christmas card, then a Christmas
  // Series or a special card. Only super admins see it while it's tested.
  christmas: {
    label: 'Christmas', count: 5, seasonal: 'Christmas · until 5pm, 28 Dec', blurb: 'Five cards. A Christmas card in every pack.',
    bg: 'linear-gradient(170deg, #17396e 0%, #0b1d42 55%, #13305f 100%)',
    stripe: 'repeating-linear-gradient(90deg, #d8283a 0px, #d8283a 10px, #fbf3df 10px, #fbf3df 20px)', stripeMove: false, stripeH: 12,
    title: '', titleStyle: 'font-size: 50px; background: linear-gradient(180deg, #ffffff 0%, #e6f2ff 55%, #9cc4f0 100%); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 2px 0 #7a1222) drop-shadow(0 0 10px rgba(165,215,255,0.45))',
    sub: '#e6f0ff', subText: 'TRADING CARDS · CHRISTMAS 2026', subStyle: 'font-weight: 600; text-shadow: 0 1px 3px rgba(0,0,0,0.9), 0 0 6px rgba(0,0,0,0.6)',
    chip: 'border: 1px solid rgba(255,255,255,0.75); color: #ffffff', extraChip: '<b style="padding: 2px 6px; background: #c41e30; color: #fff4f0">LIMITED</b>',
    photo: '/images/players/adam-butcher.jpg', photoPos: '50% 20%', small: 'Contains 5 collectible cards of UoS Darts players.', smallInk: '#a9c2e8', seal: '#081631', crumple: 0.7, glint: 0.26,
    extra: () => xmasSnow(),
  },
  // Christmas Day only, until midnight at the end of the 25th. Much better
  // odds of a special than the usual packs; the Jumbo guarantees one.
  xmasday: {
    label: 'Christmas Day', count: 5, seasonal: 'Christmas Day · until midnight', blurb: 'Five cards, with better odds of a special card.',
    bg: 'linear-gradient(170deg, #8e1422 0%, #4a0710 55%, #7a1020 100%)',
    stripe: 'linear-gradient(90deg, #b8862e, #f6d98a, #c9973a, #ffe9a8, #b8862e)', stripeMove: false, stripeH: 10,
    title: '', titleStyle: 'font-size: 36px; background: linear-gradient(180deg, #fff6d8 0%, #f3d27a 55%, #b8862e 100%); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 2px 0 #3a0509) drop-shadow(0 0 10px rgba(255,220,140,0.4))',
    sub: '#ffe3b0', subText: 'TRADING CARDS · CHRISTMAS DAY', subStyle: 'font-weight: 600; text-shadow: 0 1px 3px rgba(0,0,0,0.9), 0 0 6px rgba(0,0,0,0.6)',
    chip: 'border: 1px solid rgba(255,226,160,0.85); color: #ffe9b8', extraChip: '<b style="padding: 2px 6px; background: #e8c46a; color: #4a0710">CHRISTMAS DAY</b>',
    photo: '/images/players/james-henderson.jpg', photoPos: '50% 20%', small: 'Contains 5 collectible cards of UoS Darts players.', smallInk: '#e0a9a0', seal: '#3a0509', crumple: 0.7, glint: 0.3,
    extra: () => xmasSnow(),
  },
  xmasjumbo: {
    label: 'Jumbo', name: 'Christmas Day Jumbo', count: 15, seasonal: 'Christmas Day · until midnight', blurb: 'Fifteen cards. A special card in every pack, and better odds for the rest.',
    bg: 'linear-gradient(170deg, #0f4a2a 0%, #062414 55%, #0d3e23 100%)',
    stripe: 'linear-gradient(90deg, #b8862e, #f6d98a, #c9973a, #ffe9a8, #b8862e)', stripeMove: false, stripeH: 10,
    title: '', titleStyle: 'font-size: 50px; background: linear-gradient(180deg, #fff6d8 0%, #f3d27a 55%, #b8862e 100%); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 2px 0 #02140a) drop-shadow(0 0 10px rgba(255,220,140,0.4))',
    sub: '#d8f0c8', subText: 'TRADING CARDS · CHRISTMAS DAY', subStyle: 'font-weight: 600; text-shadow: 0 1px 3px rgba(0,0,0,0.9), 0 0 6px rgba(0,0,0,0.6)',
    chip: 'border: 1px solid rgba(255,226,160,0.85); color: #ffe9b8', extraChip: '<b style="padding: 2px 6px; background: #c41e30; color: #fff4f0">CHRISTMAS DAY</b>',
    photo: '/images/players/adam-khalil.jpg', photoPos: '50% 20%', small: 'Contains 15 collectible cards of UoS Darts players.', smallInk: '#9cc4a8', seal: '#02140a', crumple: 0.75, glint: 0.3,
    extra: () => xmasSnow(),
  },
  // A one-off pack a super admin makes for someone (card_gifts). Never in the
  // shop; it shows up for that player to open. Its count is set from the
  // gift before it's drawn.
  gift: {
    label: 'Special', name: 'Special Delivery', count: 10, blurb: 'A pack made just for you.',
    bg: 'radial-gradient(ellipse at 60% 30%, #2b1f3d 0%, #120c1c 60%, #07050b 100%)',
    stripe: 'linear-gradient(90deg, #b8862e, #f6d98a, #c9973a, #ffe9a8, #b8862e)', stripeMove: false, stripeH: 10,
    title: 'tc-gold', sub: '#d9c6f0', subText: 'A ONE-OFF PACK, JUST FOR YOU', subStyle: 'font-weight: 600; text-shadow: 0 1px 3px rgba(0,0,0,0.9)',
    chip: 'border: 1px solid rgba(232,208,140,0.85); color: #f3dc9a', extraChip: '<b style="padding: 2px 6px; background: #e8c46a; color: #1a1025">GIFT</b>',
    photo: '/images/packs/gold.jpg', small: 'A gift from UoS Darts.', smallInk: '#9d8ab8', seal: '#120c1c', crumple: 0.7, glint: 0.3,
    // A gold ribbon round the pack, tied in a bow.
    extra: () => `<div aria-hidden="true" style="position: absolute; left: 204px; top: 0; bottom: 0; width: 20px; background: linear-gradient(90deg, #8a5a08, #f6d98a 40%, #ffe9a8 55%, #b8862e)"></div>
      <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 170px; height: 20px; background: linear-gradient(180deg, #8a5a08, #f6d98a 40%, #ffe9a8 55%, #b8862e)"></div>
      <svg aria-hidden="true" width="90" height="60" viewBox="0 0 90 60" style="position: absolute; left: 169px; top: 150px; overflow: visible">
        <path d="M45 30 C 25 5, 2 8, 6 26 C 9 40, 30 38, 45 30 Z" fill="#e0b23a" stroke="#8a5a08" stroke-width="2"></path>
        <path d="M45 30 C 65 5, 88 8, 84 26 C 81 40, 60 38, 45 30 Z" fill="#e0b23a" stroke="#8a5a08" stroke-width="2"></path>
        <path d="M40 34 L 30 58 L 39 54 L 43 60 L 46 36 Z M50 34 L 60 58 L 51 54 L 47 60 L 44 36 Z" fill="#c9973a" stroke="#8a5a08" stroke-width="1.5"></path>
        <circle cx="45" cy="31" r="7" fill="#ffe27a" stroke="#8a5a08" stroke-width="2"></circle>
      </svg>`,
  },
};

// Snow drifts and falling flakes on the Christmas packs.
function xmasSnow() {
  const drift = (pos, at) => `<div aria-hidden="true" style="position: absolute; left: 0; right: 0; ${pos}; height: 16px; background: ${at}"></div>`;
  const flakes = Array.from({ length: 24 }, (_, i) => `<span class="tc-xp-flake" aria-hidden="true" style="position: absolute; left: ${(i * 41 + 7) % 250}px; top: ${(i * 53) % 360}px; width: ${2 + (i % 3)}px; height: ${2 + (i % 3)}px; border-radius: 50%; background: #ffffff; opacity: ${(0.5 + (i % 4) * 0.12).toFixed(2)}; animation-duration: ${7 + (i % 6)}s; animation-delay: -${(i * 0.9).toFixed(1)}s"></span>`).join('');
  return drift('top: 30px', 'radial-gradient(ellipse 22px 9px at 12px 0px, #ffffff 0%, #ffffff 70%, rgba(255,255,255,0) 72%), radial-gradient(ellipse 30px 11px at 60px 0px, #f4f9ff 0%, #f4f9ff 70%, rgba(255,255,255,0) 72%), radial-gradient(ellipse 26px 8px at 118px 0px, #ffffff 0%, #ffffff 70%, rgba(255,255,255,0) 72%), radial-gradient(ellipse 34px 12px at 180px 0px, #f4f9ff 0%, #f4f9ff 70%, rgba(255,255,255,0) 72%), radial-gradient(ellipse 24px 9px at 240px 0px, #ffffff 0%, #ffffff 70%, rgba(255,255,255,0) 72%)')
    + drift('bottom: 32px', 'radial-gradient(ellipse 40px 14px at 30px 16px, #eef6ff 0%, #eef6ff 70%, rgba(255,255,255,0) 72%), radial-gradient(ellipse 60px 12px at 120px 16px, #ffffff 0%, #ffffff 70%, rgba(255,255,255,0) 72%), radial-gradient(ellipse 50px 15px at 220px 16px, #eef6ff 0%, #eef6ff 70%, rgba(255,255,255,0) 72%)')
    + flakes;
}

// What a pack is called in the shop: "Gold pack", "Player Pick".
export const packName = k => PACKS[k].name || `${PACKS[k].label} pack`;

// The foil wrapper's crumple, glint, sparkle and grain. These were live SVG
// filters, which phones redraw every frame; they're now baked into small
// greyscale images (static/images/packs/tex) blended the same way.
export const FILTER_DEFS = '';
const TEX = '/images/packs/tex';

function overlays(p) {
  const ov = (name, blend, op, size = '260px 390px') => `<div class="tc-ov" aria-hidden="true" style="width: 260px; height: 390px; background: url(${TEX}/${name}.jpg) 0 0 / ${size} no-repeat; mix-blend-mode: ${blend}; opacity: ${op}"></div>`;
  return ov('crumple', 'soft-light', p.crumple) + ov('glint', 'screen', p.glint) + ov('spark', 'screen', 0.55)
    + '<div class="tc-reflect" aria-hidden="true"></div>' + ov('grain', 'soft-light', 0.18);
}

const arrow = ink => `<svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true"><path d="M9 4H1M4 1L1 4l3 3" fill="none" stroke="${ink}" stroke-width="1.2"></path></svg>`;

// The printed wrapper, 260 x 390. The top 32px is the crimped seal that
// tears off.
export function packArt(kind, { sheen = true, photo = true } = {}) {
  const p = PACKS[kind];
  return `<div class="tc-art" style="background: ${p.bg}">
    ${photo ? `<img src="${p.photo || PACK_PHOTO}" alt="" style="position: absolute; left: 50px; top: 48px; width: 220px; height: 280px; object-fit: cover;${p.photoPos ? ` object-position: ${p.photoPos};` : ''} filter: grayscale(1) contrast(1.25) brightness(1.05); mix-blend-mode: luminosity; opacity: 0.7; -webkit-mask-image: linear-gradient(90deg, rgba(0,0,0,0) 0%, #000 35%), linear-gradient(180deg, #000 60%, rgba(0,0,0,0) 100%); -webkit-mask-composite: source-in; mask-image: linear-gradient(90deg, rgba(0,0,0,0) 0%, #000 35%), linear-gradient(180deg, #000 60%, rgba(0,0,0,0) 100%); mask-composite: intersect">` : ''}
    ${p.stripe ? `<div class="${p.stripeMove ? 'tc-holo-move' : ''}" aria-hidden="true" style="position: absolute; left: -40px; top: 166px; width: 360px; height: ${p.stripeH || (p.stripeMove ? 14 : 8)}px; transform: rotate(-16deg); background: ${p.stripe}; background-size: 200% 100%; opacity: ${p.stripeMove ? 0.55 : 0.8}"></div>` : ''}
    ${p.extra ? p.extra() : ''}
    <img class="tc-pack-logo" src="${LOGO}" alt="UoS Darts">
    <div class="tc-pack-sub" style="color: ${p.sub}; ${p.subStyle || ''}">${p.subText || 'TRADING CARDS · SERIES 1'}</div>
    <div class="tc-pack-title ${p.title}" style="${p.titleStyle || ''}">${p.label.toUpperCase()}</div>
    <div class="tc-pack-info"><b style="${p.chip}">${p.count} CARDS</b>${p.extraChip || ''}</div>
    <div class="tc-pack-small" style="color: ${p.smallInk}">${p.small}</div>
    <div class="tc-seal top" style="background-color: ${p.seal}"></div>
    <div class="tc-seal bot" style="background-color: ${p.seal}"></div>
    <div class="tc-pack-tear" style="color: ${p.sub}">${arrow(p.sub)}TEAR HERE</div>
    <div class="tc-pillow" aria-hidden="true"></div>
    ${overlays(p)}
    ${sheen ? '<div class="tc-sheen" aria-hidden="true"></div>' : ''}
  </div>`;
}

// The crimped outline of a sealed pack.
export function packClip(w = 260, h = 390) {
  const top = [], bot = [];
  for (let x = 0; x <= w; x += 5) top.push(`${x}px ${(x / 5) % 2 ? 0 : 4}px`);
  for (let x = w; x >= 0; x -= 5) bot.push(`${x}px ${h - ((x / 5) % 2 ? 0 : 4)}px`);
  return `polygon(${top.concat(bot).join(', ')})`;
}

// A sealed pack with depth, for the shop.
export function packHTML(kind) {
  const clip = packClip();
  const back = PACKS[kind].seal;
  return `<div class="tc-pack" style="filter: drop-shadow(0 22px 22px rgba(0,0,0,0.6))">
    <div style="position: absolute; inset: 0; clip-path: ${clip}; background: #000; transform: translate(3px, 4px)"></div>
    <div style="position: absolute; inset: 0; clip-path: ${clip}; background: ${back}; transform: translate(1.5px, 2px)"></div>
    <div style="position: absolute; inset: 0; clip-path: ${clip}">${packArt(kind)}</div>
  </div>`;
}
