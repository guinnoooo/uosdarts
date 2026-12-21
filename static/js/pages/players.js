// Every player in one alphabetical list, each linking to their profile,
// grouped by first letter with a search box on top.

import { sb, esc } from '../db.js';

const box = document.getElementById('ap-list');
const search = document.getElementById('ap-search');
let players = [];

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`]/g, '');

// The site's own photo where there is one; player-photos.js swaps in a
// profile picture, and fills the placeholder for anyone without a photo.
const photo = p => `<img class="ap-photo" loading="lazy" decoding="async" src="/images/players/${esc(p.slug)}.jpg" alt=""
  onerror="this.onerror=null;this.outerHTML='&lt;span class=&quot;ap-photo ap-blank&quot; data-photo-slug=&quot;${esc(p.slug)}&quot;&gt;&lt;/span&gt;'">`;

function render() {
  const q = norm(search?.value.trim());
  const shown = q ? players.filter(p => norm(p.name).includes(q) || norm(p.nickname).includes(q)) : players;
  if (!shown.length) { box.innerHTML = '<p class="muted">Nobody matches that.</p>'; return; }
  const groups = new Map();
  for (const p of shown) {
    const letter = /[a-z]/i.test(p.name[0]) ? p.name[0].toUpperCase() : '#';
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(p);
  }
  box.innerHTML = [...groups].map(([letter, ps]) => `<section class="ap-group">
      <h2 class="ap-letter">${letter}</h2>
      <div class="ap-grid">${ps.map(p => `<a class="ap-row" href="/player/?p=${encodeURIComponent(p.slug)}">
        ${photo(p)}
        <span class="ap-name">${esc(p.name)}${p.nickname ? `<i>${esc(p.nickname)}</i>` : ''}</span>
      </a>`).join('')}</div>
    </section>`).join('');
}

async function run() {
  const { data, error } = await sb.from('players').select('slug, name, nickname, is_team');
  if (error) { box.innerHTML = '<p class="muted">Couldn\'t load the players. Try again in a minute.</p>'; return; }
  players = (data ?? []).filter(p => !p.is_team && p.slug && p.name)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  render();
}

search?.addEventListener('input', render);
if (box) run();
