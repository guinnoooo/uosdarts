import { sb } from './db.js';

// Photos players have sent in from their account page, once a super admin
// has approved them. They take the place of the site's own photo
// (static/images/players/<slug>.jpg) everywhere it's shown: every page loads
// this, it swaps any of those images as they appear, and fills in the blank
// placeholders that stand in for a missing photo (marked with data-photo-slug).
// Cards ask for the map directly (card-images.js).

const KEY = 'uosdarts:player-photos';
const FRESH = 10 * 60 * 1000;
let map = null;
let loading = null;

export function loadPlayerPhotos() {
  if (map) return Promise.resolve(map);
  if (loading) return loading;
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (c && Date.now() - c.at < FRESH) { map = c.map; return Promise.resolve(map); }
  } catch { /* private mode */ }
  loading = sb.from('player_photos').select('url, updated_at, players(slug)').then(({ data }) => {
    map = {};
    for (const r of data ?? []) if (r.players?.slug) map[r.players.slug] = `${r.url}?v=${Date.parse(r.updated_at) || 0}`;
    try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), map })); } catch { /* private mode */ }
    return map;
  }, () => (map = {}));
  return loading;
}

// The approved photo for a player, if there is one and it's loaded.
export const playerPhoto = slug => (map && map[slug]) || null;

const SRC = /\/images\/players\/([a-z0-9-]+)\.(?:jpe?g|png|webp)(?:[?#]|$)/;

function swap(root) {
  if (!map || !root.querySelectorAll) return;
  const imgs = root.matches?.('img') ? [root] : root.querySelectorAll('img[src*="/images/players/"]');
  for (const img of imgs) {
    const m = SRC.exec(img.getAttribute('src') || '');
    if (m && map[m[1]]) img.src = map[m[1]];
  }
  const blanks = root.matches?.('[data-photo-slug]') ? [root] : root.querySelectorAll('[data-photo-slug]');
  for (const el of blanks) {
    const url = map[el.dataset.photoSlug];
    if (!url || el.tagName === 'IMG') continue;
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
