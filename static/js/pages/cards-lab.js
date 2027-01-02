// The Card Lab (super admins only): every Refractor, Precious Metal Gem, Big
// Drinker and the Tight 1/1, drawn by the real card code from the catalogue,
// live or not. Cards sit still until you hover or drag one, which tilts it;
// tap one to inspect it full size. Nothing here is saved and nobody else can
// see it.

import { sb, esc, showLoadError, toast } from '../db.js';
import { cardHTML, setTilt, KIND_LABEL, REFRACTOR_TIERS, GEM_TIERS } from '../cards.js';

const SETS = [
  { key: 'refractor', title: 'Refractors', blurb: 'Unnumbered, then Red, Blue and Green numbered to 20, then a Superfractor 1/1. They refract as they move.', tiers: Object.keys(REFRACTOR_TIERS) },
  { key: 'gem', title: 'Precious Metal Gems', blurb: 'Ruby /100, Sapphire /50, Emerald /10 and a Diamond 1/1.', tiers: Object.keys(GEM_TIERS) },
  { key: 'drinker', title: 'Big Drinkers', blurb: 'Shaped like a pint glass, unnumbered.' },
  { key: 'pro', title: 'Pro cards', blurb: 'The Pro Card SBC reward: any player, always 90 overall. Never in packs, and can\'t be traded.' },
  { key: 'special', title: 'Specials', blurb: 'One of one.' },
];

const clamp = v => Math.max(-22, Math.min(22, v));
const tierName = c => (c.kind === 'refractor' ? REFRACTOR_TIERS : c.kind === 'gem' ? GEM_TIERS : {})[(c.info || {}).tier]?.label || KIND_LABEL[c.kind];
const runText = c => (c.print_run === 1 ? '1/1' : c.print_run ? `/${c.print_run}` : 'Unnumbered');

export async function drawLab(panel, ctx) {
  const [{ data, error }, { data: odds }, { data: bonus }] = await Promise.all([sb.rpc('card_lab'), sb.rpc('card_get_odds'), sb.rpc('card_xmas_bonus_preview')]);
  if (error) { showLoadError(panel, error); return; }
  const s3 = odds?.season3;
  const cards = data || [];
  const names = [...new Set(cards.map(c => c.name))].sort();
  let who = '';

  const draw = () => {
    const shown = cards.filter(c => !who || c.name === who);
    const live = cards.filter(c => c.active).length;
    // One button puts every card here live, with their drop rates, and opens
    // the Christmas Day packs (if it's still Christmas Day).
    const xmasOn = s3 && Date.now() < Date.parse(s3.ends);
    const packs = p => Object.entries(p || {}).map(([k, n]) => `${n} ${k === 'xmasjumbo' ? 'Jumbo' : 'Christmas Day'} pack${n > 1 ? 's' : ''}`).join(', ');
    const tiers = (bonus || []).map(t => `<tr><td>${esc(t.name)}</td><td>${t.accounts}</td><td>${t.tokens.toLocaleString('en-GB')} tokens${t.packs && Object.keys(t.packs).length ? `, ${packs(t.packs)}` : ''}</td></tr>`).join('');
    const launch = s3 && !s3.live ? `<div class="tc-sales">
        <div><b>Season 3 is ready</b><br><span class="muted small">Launching puts the ${s3.cards} cards below into packs with their drop rates${xmasOn ? ', opens the Christmas Day and Christmas Day Jumbo packs until midnight tonight' : ''}, and gives everyone their Christmas Day bonus. The rates can be changed on the Drop Rates page afterwards.</span>
          ${tiers ? `<table class="tc-lab-bonus"><thead><tr><th>Bonus tier</th><th>Accounts</th><th>Each gets</th></tr></thead><tbody>${tiers}</tbody></table>
          <p class="muted small">Tiers come from games played, matches scored, packs opened and tokens spent on them, bets placed and staked, daily games, chat, trades and market sales, and fantasy gameweeks, each capped so no one thing decides it.</p>` : ''}</div>
        <button class="tc-btn gold" data-launch>Launch Season 3</button>
      </div>` : '';
    panel.innerHTML = `${launch}<p class="tc-lab-note">Only super admins can see this page. ${live ? `${live} of these ${cards.length} cards are live.` : `None of these ${cards.length} cards are live yet, so nobody else can get them.`}</p>
      <label class="tc-lab-pick">Player <select data-player><option value="">Everyone</option>${names.map(n => `<option${n === who ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      ${SETS.map(set => {
        const list = shown.filter(c => c.kind === set.key);
        if (!list.length) return '';
        // Refractors and Gems: one row per player, tiers in order.
        const rows = set.tiers
          ? [...new Set(list.map(c => c.name))].map(n => set.tiers.map(t => list.find(c => c.name === n && c.info?.tier === t)).filter(Boolean))
          : [list];
        return `<h2 class="cn-sub">${set.title} <span class="muted small">${list.length}</span></h2>
          <p class="muted small">${set.blurb} Hover or drag a card to tilt it, or tap it to look closer.</p>
          ${rows.map(row => `${set.tiers ? `<h3 class="tc-lab-who">${esc(row[0].name)}</h3>` : ''}<div class="tc-lab-row">${row.map(c => `<div class="tc-lab-item">
            <div class="tc-lab-card tc-still" data-id="${esc(c.id)}">${cardHTML(c, ctx, 0.55)}</div>
            <span class="tc-cond">${set.tiers ? esc(tierName(c)) : esc(c.name)} <i>${runText(c)}</i>${c.active || !live ? '' : ' <i>· not live</i>'}</span>
          </div>`).join('')}</div>`).join('')}`;
      }).join('')}`;

    panel.querySelector('[data-launch]')?.addEventListener('click', async e => {
      if (!confirm(`Launch Season 3 now? ${s3.cards} new cards go into packs straight away${xmasOn ? ', the Christmas Day packs open' : ''} and everyone gets their Christmas bonus. This can't be undone from here.`)) return;
      e.currentTarget.disabled = true;
      const { data: res, error: err } = await sb.rpc('card_launch_season3');
      if (err) { toast(err.message); e.currentTarget.disabled = false; return; }
      toast(`Season 3 is live: ${res.cards} new cards, and ${res.bonus.accounts} players got their Christmas bonus`, false);
      drawLab(panel, ctx);
    });
    panel.querySelector('[data-player]').addEventListener('change', e => { who = e.target.value; draw(); });
    panel.querySelectorAll('[data-id]').forEach(el => {
      const c = cards.find(x => x.id === el.dataset.id);
      let down = null;
      const tilt = e => {
        const r = el.getBoundingClientRect();
        const rx = clamp(-((e.clientY - r.top) / r.height - 0.5) * 44), ry = clamp(((e.clientX - r.left) / r.width - 0.5) * 44);
        el.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg)`;
        setTilt(el, rx, ry);
      };
      // A card only moves while you're on it, so a page of them stays light.
      const wake = () => { el.classList.remove('tc-still'); el.classList.add('tc-lab-live'); };
      const rest = () => { el.classList.remove('tc-lab-live'); el.classList.add('tc-still'); el.style.transform = ''; setTilt(el, 0, 0); };
      el.addEventListener('pointerenter', wake);
      el.addEventListener('pointermove', tilt);
      el.addEventListener('pointerleave', rest);
      el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; wake(); tilt(e); });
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
  root.innerHTML = `<button class="tc-btn small tc-close" data-close>Close</button>
    <div class="tc-viewer-stage" data-stage>
      <div class="tc-viewer-card" data-card style="--s: ${s}; filter: drop-shadow(0 30px 30px rgba(0,0,0,0.7))">
        ${cardHTML(c, ctx, s)}<div class="tc-gloss" data-gloss style="background-position: 50% 0"></div>
      </div>
    </div>
    <div class="tc-viewer-info"><h2>${esc(c.name)}</h2>${esc(KIND_LABEL[c.kind])}${c.kind === 'refractor' || c.kind === 'gem' ? ` · ${esc(tierName(c))}` : ''}${c.kind === 'special' ? '' : ` · ${runText(c)}`}${c.active ? '' : ' · not live yet'}
      <br><span style="color: #8f8f8f; font-size: .85rem">Drag the card to tilt it</span></div>`;
  document.body.appendChild(root);
  document.body.style.overflow = 'hidden';
  document.body.classList.add('tc-viewing');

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
  const close = () => { root.remove(); document.body.style.overflow = ''; document.body.classList.remove('tc-viewing'); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('[data-close]').addEventListener('click', close);
  root.addEventListener('click', e => { if (e.target === root) close(); });
  tilt(0, 0);
}
