import { sb } from './db.js';

// Player photos. Everywhere on the site except trading cards, a player
// linked to an account shows that account's profile picture, which changes
// straight away. Trading cards only use a photo a super admin has approved
// (the cards map). Either takes the place of the site's own photo
// (static/images/players/<slug>.jpg): every page loads this, it swaps any of
// those images as they appear, and fills in the blank placeholders that stand
// in for a missing photo (marked with data-photo-slug). Card images are left
// alone here; cards ask for the cards map directly (card-images.js).

const KEY = 'uosdarts:player-photos';
const FRESH = 10 * 60 * 1000;
let map = null;      // slug -> photo for the site: profile picture, else approved
let cards = null;    // slug -> approved photo, for trading cards
let loading = null;

const avatarSrc = path => sb.storage.from('profile-avatars').getPublicUrl(path).data.publicUrl;

function load() {
  if (map) return Promise.resolve();
  if (loading) return loading;
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (c && Date.now() - c.at < FRESH && c.cards) { map = c.map; cards = c.cards; return Promise.resolve(); }
  } catch { /* private mode */ }
  loading = Promise.all([
    sb.from('player_photos').select('url, updated_at, players(slug)'),
    sb.rpc('player_avatars'),
  ]).then(([ph, av]) => {
    cards = {};
    for (const r of ph.data ?? []) if (r.players?.slug) cards[r.players.slug] = `${r.url}?v=${Date.parse(r.updated_at) || 0}`;
    map = { ...cards };
    for (const r of av.data ?? []) if (r.slug && r.path) map[r.slug] = avatarSrc(r.path);
    try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), map, cards })); } catch { /* private mode */ }
  }, () => { map = {}; cards = {}; });
  return loading;
}

export const loadPlayerPhotos = () => load().then(() => map);
export const loadCardPhotos = () => load().then(() => cards);

// The photo the site shows for a player, if there is one and it's loaded.
export const playerPhoto = slug => (map && map[slug]) || null;

// Trading cards and packs (tc- classes) keep their own pictures.
const onCard = el => !!el.closest('[class^="tc-"], [class*=" tc-"]');

const SRC = /\/images\/players\/([a-z0-9-]+)\.(?:jpe?g|png|webp)(?:[?#]|$)/;

function swap(root) {
  if (!map || !root.querySelectorAll) return;
  const imgs = root.matches?.('img') ? [root] : root.querySelectorAll('img[src*="/images/players/"]');
  for (const img of imgs) {
    if (onCard(img)) continue;
    const m = SRC.exec(img.getAttribute('src') || '');
    if (m && map[m[1]]) img.src = map[m[1]];
  }
  const blanks = root.matches?.('[data-photo-slug]') ? [root] : root.querySelectorAll('[data-photo-slug]');
  for (const el of blanks) {
    const url = map[el.dataset.photoSlug];
    if (!url || el.tagName === 'IMG' || onCard(el)) continue;
    const img = document.createElement('img');
    // Each placeholder becomes the photo class it stood in for.
    img.className = el.classList.contains('player-modal-placeholder') ? 'player-modal-photo'
      : el.classList.contains('pp-blank') ? 'pp-photo'
      : el.className.replace(/\b(fx|pf)-initials\b/, '').trim();
    img.src = url;
    img.alt = '';
    el.replaceWith(img);
  }
}

loadPlayerPhotos().then(m => {
  if (!Object.keys(m).length) return;
  swap(document.body);
  new MutationObserver(list => {
    for (const r of list) for (const n of r.addedNodes) if (n.nodeType === 1) swap(n);
  }).observe(document.body, { childList: true, subtree: true });
});
