import { loadPlayerPhotos } from './player-photos.js';

// Card images: Base, Foil and Holo cards always use the player's main photo
// (the one on the Order of Merit), from static/images/players/. Every other
// card type can have its own picture: drop it into
// static/images/cards/<type>/<player-slug>.jpg (or .png / .webp) and it is
// used from the next build. When a type has no picture for a player, the card
// falls back to their main photo, and when
// there is no main photo either, cardImage gives null so the card can draw its
// own blank. Hugo lists the files at build time
// (layouts/partials/card-images-json.html), so the page never asks the server
// for pictures that are not there.
//
// Types a player can have more than one of (Moments, Stage Winner) take a key
// after two dashes: stage-winner/mikey-guinness--dartsity-2026.jpg. Without a
// matching keyed file, the type's plain <slug> file is used, then the main
// photo.

export const CARD_TYPES = ['base', 'foil', 'holo', 'legend', 'moments', 'stage-winner', 'signature', 'one-of-one', 'tribute', 'location', 'rivalry', 'captain', 'committee', 'full-art', 'alt-art', 'special', 'totw'];

// The types that never have their own picture.
export const MAIN_PHOTO_TYPES = ['base', 'foil', 'holo'];

const EMPTY = { cards: {}, players: {} };
let manifest = null;
let loading = null;

export function loadCardImages() {
  if (manifest) return Promise.resolve(manifest);
  if (!loading) {
    const url = document.body.dataset.cardImages;
    loading = Promise.all([
      url ? fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null) : null,
      loadPlayerPhotos(),
    ]).then(([m, photos]) => {
      manifest = m || { cards: {}, players: {} };
      // A photo a player sent in (and a super admin approved) is their main
      // photo now, so it beats the one in static/images/players/.
      manifest.players = { ...manifest.players, ...photos };
      return manifest;
    });
  }
  return loading;
}

// The picture for one card, or null. Call loadCardImages() once first; before
// it has finished this only knows nothing and gives null.
export function cardImage(slug, type, key = '') {
  const m = manifest || EMPTY;
  const own = (!MAIN_PHOTO_TYPES.includes(type) && m.cards[type]) || {};
  return (key && own[`${slug}--${key}`]) || own[slug] || m.players[slug] || null;
}

// Whether the picture is one made for this card type, rather than the fallback.
export function hasOwnCardImage(slug, type, key = '') {
  const own = (!MAIN_PHOTO_TYPES.includes(type) && (manifest || EMPTY).cards[type]) || {};
  return !!((key && own[`${slug}--${key}`]) || own[slug]);
}
