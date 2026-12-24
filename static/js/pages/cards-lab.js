// The Card Lab (super admins only): new card designs drawn by the real card
// code, with any player's photo and stats, before they go in a pack. Hover
// or drag a card to tilt it, or tap it to inspect it full size. Nothing here
// is saved and nobody else can see it.

import { sb, esc } from '../db.js';
import { cardHTML, setTilt, KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS } from '../cards.js';

const SETS = [
  { kind: 'refractor', title: 'Refractors', blurb: 'They refract as you move them. Red, Blue and Green are one rarity (/20) in three colours; the Superfractor refracts hardest of all.', tiers: REFRACTOR_TIERS },
  { kind: 'gem', title: 'Precious Metal Gems', blurb: 'A mirror foil frame. Each rarer stone adds sparkle, cut facets and light running round the frame.', tiers: GEM_TIERS },
];
const DEFAULT_PLAYER = 'luke-egan';

const clamp = v => Math.max(-22, Math.min(22, v));
const runText = t => (t.run === 1 ? '1/1' : t.run ? `/${t.run}` : 'Unnumbered');

export async function drawLab(panel, ctx) {
  const { data } = await sb.from('players').select('slug, name, is_team').order('name');
  const players = (data || []).filter(p => p.slug && !p.is_team);
  let slug = players.some(p => p.slug === DEFAULT_PLAYER) ? DEFAULT_PLAYER : players[0]?.slug;

  const draw = () => {
    const p = players.find(x => x.slug === slug) || { slug, name: 'Test Player' };
    const card = (kind, tier) => ({ id: `${kind}:${p.slug}:${tier}`, kind, player_slug: p.slug, name: p.name, info: { tier }, serial: 7 });
    panel.innerHTML = `<p class="tc-lab-note">Only super admins can see this page. These cards aren't in any pack yet, and nothing here is saved.</p>
      <label class="tc-lab-pick">Player <select data-player>${players.map(x => `<option value="${esc(x.slug)}"${x.slug === slug ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${SETS.map(set => `<h2 class="cn-sub">${set.title}</h2>
        <p class="muted small">${set.blurb} Hover or drag a card to tilt it, or tap it to look closer.</p>
        <div class="tc-lab-row">${Object.entries(set.tiers).map(([tier, t]) => `<div class="tc-lab-item">
          <div class="tc-lab-card" data-kind="${set.kind}" data-tier="${tier}">${cardHTML(card(set.kind, tier), ctx, 0.8)}</div>
          <span class="tc-cond">${esc(t.label)} <i>${runText(t)}</i></span>
        </div>`).join('')}</div>`).join('')}`;

    panel.querySelector('[data-player]').addEventListener('change', e => { slug = e.target.value; draw(); });
    panel.querySelectorAll('[data-kind]').forEach(el => {
      const c = card(el.dataset.kind, el.dataset.tier);
      let down = null;
      const tilt = e => {
        const r = el.getBoundingClientRect();
        const rx = clamp(-((e.clientY - r.top) / r.height - 0.5) * 44), ry = clamp(((e.clientX - r.left) / r.width - 0.5) * 44);
        el.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg)`;
        setTilt(el, rx, ry);
      };
      const rest = () => { el.classList.remove('tc-lab-live'); el.style.transform = ''; setTilt(el, 0, 0); };
      el.addEventListener('pointerenter', () => el.classList.add('tc-lab-live'));
      el.addEventListener('pointermove', tilt);
      el.addEventListener('pointerleave', rest);
      el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; el.classList.add('tc-lab-live'); tilt(e); });
      el.addEventListener('pointerup', e => {
        // A tap opens it; a drag was just a tilt.
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) inspect(c, ctx);
        down = null;
        if (e.pointerType !== 'mouse') rest();
      });
    });
  };
  draw();
}

// The card full size, tilted by dragging, as in the collection's viewer.
function inspect(c, ctx) {
  const s = Math.min(1.15, (window.innerWidth - 40) / 300, (window.innerHeight - 200) / 420);
  const root = document.createElement('div');
  root.className = 'tc-viewer tc-scope';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', `${c.name}, ${KIND_LABEL[c.kind]}`);
  const T = (c.kind === 'refractor' ? REFRACTOR_TIERS : GEM_TIERS)[c.info.tier];
  root.innerHTML = `<button class="tc-btn small tc-close" data-close>Close</button>
    <div class="tc-viewer-stage" data-stage>
      <div class="tc-viewer-card" data-card style="--s: ${s}; filter: drop-shadow(0 30px 30px rgba(0,0,0,0.7))">
        ${cardHTML(c, ctx, s)}<div class="tc-gloss" data-gloss style="background-position: 50% 0"></div>
      </div>
    </div>
    <div class="tc-viewer-info"><h2>${esc(c.name)}</h2>${esc(KIND_LABEL[c.kind])} · ${esc(T.label)} ${runText(T)}
      <br><span style="color: #8f8f8f; font-size: .85rem">Drag the card to tilt it</span></div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';

  const stage = root.querySelector('[data-stage]');
  const el = root.querySelector('[data-card]');
  const gloss = root.querySelector('[data-gloss]');
  let start = null;
  const tilt = (rx, ry) => {
    el.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    el.style.setProperty('--tilt', rx + ry);
    setTilt(el, rx, ry);
    gloss.style.backgroundPosition = `${50 + ry * 2.5}% 0`;
  };
  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.addEventListener('pointerdown', e => {
    e.preventDefault();
    start = { x: e.clientX, y: e.clientY };
    el.classList.add('dragging');
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!start) return;
    tilt(clamp(-(e.clientY - start.y) / 6), clamp((e.clientX - start.x) / 6));
  });
  const end = () => { start = null; el.classList.remove('dragging'); tilt(0, 0); };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  const close = () => { root.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('[data-close]').addEventListener('click', close);
  root.addEventListener('click', e => { if (e.target === root) close(); });
  tilt(0, 0);
}
