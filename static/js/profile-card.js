// A profile, as everyone sees it: banner and picture, name, the account's
// username, hometown and bio, a strip of numbers, up to three pinned cards,
// a favourite match and their fantasy team. Player pages, account-only
// profiles and My Profile all draw it; a player with no account just gets
// the header and numbers.

import { sb, esc } from './db.js';
import { loadStats, cardHTML, KIND_LABEL, prestigeName } from './cards.js';
import { loadCardImages } from './card-images.js';
import { BADGE_ART } from './badge-art.js';

export const bannerUrl = path => path ? sb.storage.from('profile-banners').getPublicUrl(path).data.publicUrl : null;
export const avatarUrl = path => path ? sb.storage.from('profile-avatars').getPublicUrl(path).data.publicUrl : null;

const initials = name => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
const day = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const joined = d => d ? new Date(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '';
const avg = v => v != null ? Number(v).toFixed(2) : '–';

// Order of merit places and averages for the linked player, plus what the
// cards need to draw. Everything at once.
export async function loadExtras(p) {
  const slug = p?.player?.slug;
  const [oom, pc, avgs, stats] = await Promise.all([
    slug ? sb.rpc('oom_table') : null,
    slug ? sb.rpc('oom_table', { p_pc_only: true, p_people_only: true }) : null,
    slug ? sb.rpc('player_averages') : null,
    p?.cards?.length ? loadStats() : null,
    p?.cards?.length ? loadCardImages() : null,
  ]);
  return {
    oom: (oom?.data ?? []).find(r => r.player_slug === slug && Number(r.total_points) > 0) ?? null,
    pc: (pc?.data ?? []).find(r => r.player_slug === slug && Number(r.total_points) > 0) ?? null,
    avg: (avgs?.data ?? []).find(r => r.player_slug === slug) ?? null,
    cardStats: stats ?? {},
  };
}

// The same numbers, from what player_profile already gives.
export const extrasFrom = (d, cardStats = {}) => ({
  oom: d?.oom ? { rank: d.oom.rank } : null,
  pc: d?.pc_oom ? { rank: d.pc_oom.rank } : null,
  avg: d?.career ?? null,
  cardStats,
});

function avatarHtml(p) {
  const pl = p.player;
  const blank = `<span class="pf-avatar pf-initials"${pl ? ` data-photo-slug="${esc(pl.slug)}"` : ''}>${esc(initials(pl?.name || p.name))}</span>`;
  // Their own profile picture first, then the player's approved photo.
  if (p.avatar) return `<img class="pf-avatar" src="${esc(avatarUrl(p.avatar))}" alt="">`;
  if (!pl) return blank;
  if (pl.photo) return `<img class="pf-avatar" src="${esc(pl.photo)}" alt="">`;
  return `<img class="pf-avatar" src="/images/players/${esc(pl.slug)}.jpg" alt="" onerror="this.outerHTML=this.dataset.blank" data-blank="${esc(blank)}">`;
}

function statsHtml(p, x) {
  const cells = [
    ['OoM', x.oom ? `#${x.oom.rank}` : null],
    ['PC OoM', x.pc ? `#${x.pc.rank}` : null],
    ['Average', x.avg?.avg ?? null, 'avg'],
    ['First 9', x.avg?.first9 ?? null, 'first9'],
    ['Checkout', x.avg?.dbl_pct ?? null, 'dbl_pct'],
    ['Cards', p.cards_owned ? `${p.cards_owned}<small>/${p.cards_total}</small>` : null],
  ].filter(c => c[1] != null);
  if (!cells.length) return '';
  // data-pf-stat: the Advanced Stats friendlies filter updates these.
  return `<div class="pf-stats">${cells.map(([k, v, key]) => `<div><b${key ? ` data-pf-stat="${key}"` : ''}>${String(v).includes('<small>') ? v : esc(String(v))}</b><span>${k}</span></div>`).join('')}</div>`;
}

// Pinned cards as a row you swipe through: the middle card full size, the
// ones either side smaller (wireCarousel does the sizes).
function cardsHtml(p, x) {
  if (!p.cards?.length) return '';
  const ctx = { stats: x.cardStats, owner: p.name };
  const tag = c => esc(KIND_LABEL[c.kind] ?? c.kind) + (c.prestige ? ` · ${esc(prestigeName(c.prestige))}` : '') + (c.serial && c.print_run > 1 ? ` · #${String(c.serial).padStart(2, '0')}/${c.print_run}` : '');
  return `<details class="panel pf-sec" open><summary><h2>Pinned Cards</h2></summary>
    <div class="pf-carousel-wrap">
      <div class="pf-carousel">${p.cards.map(c => `<figure class="pf-slide">${cardHTML(c, ctx, 1)}<figcaption>${tag(c)}</figcaption></figure>`).join('')}</div>
      ${p.cards.length > 1 ? '<button type="button" class="pf-arrow prev" data-step="-1" aria-label="Previous card">‹</button><button type="button" class="pf-arrow next" data-step="1" aria-label="Next card">›</button>' : ''}
    </div>
    ${p.cards.length > 1 ? `<div class="pf-dots">${p.cards.map((_, i) => `<span${i ? '' : ' class="on"'}></span>`).join('')}</div>` : ''}
  </details>`;
}

// Badges: a rounded tile coloured like the card rarities (base, silver,
// legend, holo, one of one) with the set's icon in the middle and a dark tab
// in the corner saying how far it went (1k), or for match averages how many
// times. The tile's gradients are drawn once per page (badgeDefs).
const short = n => n >= 1000 ? `${n / 1000}k` : String(n);
const TILE = { 1: ['#30353e', '#454b55'], 2: ['url(#bdg-silver)', '#7f858e'], 3: ['#f3ead6', 'url(#bdg-gold)'],
  4: ['url(#bdg-holo)', 'url(#bdg-foil)'], 5: ['#0b0b0d', 'url(#bdg-gold)'] };
function badgeDefs() {
  if (document.getElementById('bdg-defs')) return;
  const g = (id, stops, x2 = 1, y1 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`;
  document.body.insertAdjacentHTML('beforeend', `<svg id="bdg-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    ${g('bdg-silver', [[0, '#f4f6f9'], [0.35, '#a7adb7'], [0.6, '#ffffff'], [1, '#7f858e']])}
    ${g('bdg-gold', [[0, '#f8e7b0'], [0.35, '#b8892c'], [0.6, '#fff3d0'], [1, '#9c7a2e']])}
    ${g('bdg-foil', [[0, '#ffb3ec'], [0.25, '#b8fdff'], [0.5, '#fff9b8'], [0.75, '#c4ffd0'], [1, '#d9c4ff']])}
    ${g('bdg-holo', [[0, '#1c2140'], [0.3, '#5b3fa8'], [0.5, '#2fb7c9'], [0.7, '#e0559b'], [1, '#1c2140']], 1, 1, 0)}
    ${g('bdg-glint', [[0.3, '#fff', 0], [0.45, '#fff', 0.35], [0.55, '#fff', 0]])}
  </defs></svg>`);
}
export function badgeTile(b, locked = false) {
  badgeDefs();
  const [fill, edge] = TILE[Math.min(5, Math.max(1, b.tier))];
  const corner = b.family === 'avg' ? (b.count > 1 ? `×${b.count}` : '') : b.key === 'pcwin-final' ? 'Final' : short(b.goal);
  let mid;
  if (b.family === 'avg' || b.family === '180') {
    const txt = b.family === 'avg' ? `${b.goal}+` : '180';
    const col = b.family === '180' ? '#e5383b' : (b.tier === 2 || b.tier === 3) ? '#1b1c1f' : '#ffffff';
    const size = b.family === '180' ? 44 : b.goal >= 100 ? 36 : 42;
    mid = `<text x="58" y="59" text-anchor="middle" dominant-baseline="central" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="900" font-size="${size}" fill="${col}">${txt}</text>`;
  } else {
    const art = BADGE_ART[b.family];
    mid = art ? `<g transform="${art.tr}">${art.parts.map(([d, f, s, w]) => `<path d="${d}" fill="${f}"${w ? ` stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"` : ''}/>`).join('')}</g>` : '';
  }
  return `<span class="bdg${locked ? ' locked' : ''}" title="${esc(b.label)}"><svg viewBox="4 4 108 108" aria-hidden="true">
    <rect x="6" y="6" width="104" height="104" rx="24" fill="${fill}" stroke="${edge}" stroke-width="3"/>
    ${b.tier >= 2 && b.tier <= 4 ? '<rect x="6" y="6" width="104" height="104" rx="24" fill="url(#bdg-glint)"/>' : ''}${mid}</svg>${corner ? `<span class="bdg-corner">${esc(corner)}</span>` : ''}</span>`;
}

function badgesHtml(p) {
  return `<details class="panel pf-sec" open><summary><h2>Badges (${p.badge_count})</h2>
      <button type="button" class="pf-badges-all" data-act="badges-all">See all ›</button></summary>
    ${p.badges.length ? `<div class="pf-badges-row">${p.badges.map(b => `<button type="button" class="pf-badge" data-tip="${esc(JSON.stringify({ l: b.label, c: b.stacks && b.count > 1 ? b.count : null, p: b.pct }))}" aria-label="${esc(b.label)}">${badgeTile(b)}</button>`).join('')}</div>` : ''}
  </details>`;
}

function playersHtml(list) {
  return `<details class="panel pf-sec" open><summary><h2>Favourite Players</h2></summary>
    <div class="pf-favs">${list.map(pl => `<a class="pf-fav" href="/player/?p=${esc(pl.slug)}">
        ${pl.photo ? `<img src="${esc(pl.photo)}" alt="">` : `<img src="/images/players/${esc(pl.slug)}.jpg" alt="" onerror="this.outerHTML='&lt;span class=&quot;pf-fav-blank&quot; data-photo-slug=&quot;${esc(pl.slug)}&quot;&gt;${esc(initials(pl.name))}&lt;/span&gt;'">`}
        <span>${esc(pl.name)}</span></a>`).join('')}</div>
  </details>`;
}

export const BADGE_FAMILIES = { avg: 'Match averages', 180: '180s', sheet: 'Legs in 21 darts or fewer', quick: 'Legs in 15 darts or fewer',
  pcwin: 'PCs won', pcplay: 'PCs played', bet: 'Bets won', laugh: 'Laughies', msg: 'Chat messages' };

// Every badge: what they have, what's left, and how many accounts have each.
export async function openBadges(who) {
  const back = document.createElement('div');
  back.className = 'crop-back';
  back.innerHTML = '<div class="crop-box bdg-sheet"><p class="muted">Loading…</p></div>';
  document.body.append(back);
  const close = () => { back.remove(); removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', key);
  back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  const { data, error } = await sb.rpc('profile_badges', who);
  const box = back.querySelector('.bdg-sheet');
  if (error) { box.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const got = (data ?? []).filter(b => b.count != null).length;
  
  const fams = [...new Set((data ?? []).map(b => b.family))];
  box.innerHTML = `<div class="bdg-head"><h2>Badges (${got}/${data.length})</h2><button type="button" class="link" data-close>Close</button></div>
    ${fams.map(f => `<h3 class="bdg-fam">${esc(BADGE_FAMILIES[f] ?? f)}</h3>
      <ul class="bdg-list">${data.filter(b => b.family === f).map(b => `<li class="${b.count != null ? '' : 'locked'}">
        ${badgeTile(b, b.count == null)}
        <span class="bdg-text"><b>${esc(b.label)}</b><small>${b.stacks && b.count ? `Done ${b.count} time${b.count === 1 ? '' : 's'} · ` : ''}${b.pct ?? 0}% of accounts have this</small></span>
      </li>`).join('')}</ul>`).join('')}`;
}

// Sizes the pinned-card row: the card in the middle full size, its
// neighbours shrinking the further they are from it.
export function wireCarousel(root) {
  const row = root.querySelector('.pf-carousel');
  if (!row) return;
  const slides = [...row.children];
  const cards = slides.map(f => f.querySelector('.tc-card'));
  const s = Math.min(0.8, Math.max(0.45, row.clientWidth * 0.62 / 300));
  cards.forEach(c => c?.style.setProperty('--s', s.toFixed(3)));
  const pad = Math.max(0, (row.clientWidth - 300 * s) / 2);
  row.style.paddingInline = `${pad}px`;
  const dots = [...(root.querySelector('.pf-dots')?.children ?? [])];
  // Where each card's middle is, measured once (and again on resize) so
  // scrolling only ever writes styles, never reads layout.
  let mids = [], width = 1, half = 0, shown = -1;
  const measure = () => {
    mids = slides.map(el => el.offsetLeft + el.offsetWidth / 2);
    width = slides[0]?.offsetWidth || 1;
    half = row.clientWidth / 2;
  };
  const draw = () => {
    const mid = row.scrollLeft + half;
    let best = 0, bestD = Infinity;
    slides.forEach((el, i) => {
      const d = Math.abs(mids[i] - mid);
      const k = Math.min(1, d / width);
      el.style.transform = `scale(${(1 - 0.2 * k).toFixed(3)})`;
      el.style.opacity = (1 - 0.35 * k).toFixed(2);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best !== shown) { shown = best; dots.forEach((d, i) => d.classList.toggle('on', i === best)); }
  };
  // On a computer: arrows, clicking a side card, or dragging with the mouse.
  const centre = i => {
    const j = Math.max(0, Math.min(slides.length - 1, i));
    row.scrollTo({ left: mids[j] - half, behavior: 'smooth' });
  };
  const current = () => shown;
  if (!row.dataset.wired) {
    row.dataset.wired = '1';
    let raf = 0;
    row.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }, { passive: true });
    addEventListener('resize', () => { measure(); draw(); }, { passive: true });
    root.querySelectorAll('.pf-arrow').forEach(b => b.addEventListener('click', () => centre(Math.max(0, current()) + Number(b.dataset.step))));
    let drag = null, moved = false;
    row.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, left: row.scrollLeft };
      moved = false;
    });
    addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4 && !moved) { moved = true; row.classList.add('dragging'); }
      if (moved) row.scrollLeft = drag.left - dx;
    });
    addEventListener('pointerup', () => {
      if (!drag) return;
      drag = null;
      row.classList.remove('dragging');
      if (moved) centre(current());
    });
    row.addEventListener('click', e => {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; return; }
      const i = slides.indexOf(e.target.closest('.pf-slide'));
      if (i >= 0 && i !== current()) { e.preventDefault(); centre(i); }
    }, true);
  }
  measure();
  draw();
}

function matchHtml(m) {
  if (!m) return '';
  const side = (n, slug, legs, sets, a, won) => `<div class="pf-side${won ? ' won' : ''}">
      <span class="pf-name">${slug ? `<a href="/player/?p=${esc(slug)}">${esc(n ?? '?')}</a>` : esc(n ?? '?')}</span>
      <span class="pf-avg">${avg(a)}</span>
      <b>${m.sets ? `${sets ?? 0}<small> (${legs ?? 0})</small>` : (legs ?? 0)}</b>
    </div>`;
  return `<details class="panel pf-sec" open><summary><h2>Favourite Match</h2></summary>
    <div class="pf-match">
      <p class="pf-match-head"><span>${esc(m.event ?? '')}</span><span>${esc(day(m.at))}</span></p>
      ${side(m.p1, m.p1_slug, m.p1_legs, m.p1_sets, m.p1_avg, m.winner === 1)}
      ${side(m.p2, m.p2_slug, m.p2_legs, m.p2_sets, m.p2_avg, m.winner === 2)}
      <p class="pf-match-foot"><span>Match average</span><a href="/match/?id=${esc(m.id)}">Open the match ›</a></p>
    </div>
  </details>`;
}

const ptsWeek = d => `w/c ${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
const thumb = (slug, name) => slug
  ? `<img class="fx-thumb" src="/images/players/${esc(slug)}.jpg" alt="" loading="lazy" onerror="this.onerror=null;this.outerHTML='&lt;span class=&quot;fx-thumb fx-initials&quot;&gt;${esc(initials(name))}&lt;/span&gt;'">`
  : `<span class="fx-thumb fx-initials">${esc(initials(name))}</span>`;

// Their fantasy team in the latest week that has started. rank and total
// arrive later from the leaderboard (data-fx-rank).
function fantasyHtml(f) {
  if (!f) return '';
  const w = f.week;
  const row = (slug, name, role, pts) => `<li><a class="fx-row" href="/player/?p=${esc(slug)}">
      ${thumb(slug, name)}
      <span class="fx-row-text"><span class="fx-row-role">${esc(role)}</span><span class="fx-row-name">${esc(name)}</span></span>
      <span class="fx-row-pts">${pts}</span></a></li>`;
  return `<details class="panel pf-sec" open><summary><h2>Fantasy</h2></summary>
    <p class="pf-fx-head"><b>${esc(f.name)}</b><span class="muted small" data-fx-rank>${w ? `${ptsWeek(w.gw)} · ${w.total} pts` : ''}</span></p>
    ${w?.starters?.length ? `<ul class="fx-rows">
      ${w.starters.map(s => row(s.slug, s.name, s.role, s.played ? s.points : '–')).join('')}
      ${w.bench_name ? row(w.bench_slug, w.bench_name, w.bench_came_on ? `Bench, on as ${w.bench_role}` : 'Bench',
          w.bench_came_on ? w.bench_points : w.bench_boost ? w.bench_boost : '–') : ''}
    </ul>` : '<p class="muted small">No team in a week that has started yet.</p>'}
  </details>`;
}

// Rank and season total, from the leaderboard. After the page is drawn, as
// the leaderboard takes a moment.
export async function fillFantasyRank(root, f) {
  const el = root.querySelector('[data-fx-rank]');
  if (!el || !f) return;
  const { data } = await sb.rpc('fantasy_leaderboard');
  const i = (data ?? []).findIndex(r => r.user_id === f.user_id);
  if (i < 0) return;
  el.textContent = [`#${i + 1} of ${data.length}`, `${data[i].total} pts`, f.week ? `${ptsWeek(f.week.gw)}: ${f.week.total}` : null].filter(Boolean).join(' · ');
}

// The sections they've turned on, in their order, that have something in.
export const shownSections = p => (p?.sections ?? []).filter(k =>
  (k === 'cards' && p.cards?.length) || (k === 'match' && p.match) || (k === 'fantasy' && p.fantasy)
  || (k === 'badges' && p.badge_count) || (k === 'players' && p.players?.length));

// The whole profile. actions is extra markup for the buttons by the picture.
// o.title replaces the name (a player's full name), o.nick is their
// nickname for the line under it, o.sub goes under that (your tokens) and
// o.awards under that (playerExtras makes nick and awards).
export function profileHtml(p, x, actions = '', o = {}) {
  const banner = bannerUrl(p.banner);
  // Their own display name big, with their real name (the player's) small
  // and grey under it.
  const real = o.title ?? p.player?.name ?? null;
  const big = p.title || real || p.name;
  const under = p.title && real && p.title !== real ? real : null;
  // Under the name: their nickname in italics, hometown and when they joined.
  const meta = [
    o.nick ? `<span class="pp-nick">${esc(o.nick)}</span>` : null,
    p.hometown ? `<span>${esc(p.hometown)}</span>` : null,
    p.joined ? `<span>Joined ${esc(joined(p.joined))}</span>` : null,
  ].filter(Boolean);
  return `<section class="pf">
      <div class="pf-banner${banner ? '' : ' none'}"${banner ? ` style="background-image: url('${esc(banner)}')"` : ''}></div>
      <div class="pf-id">
        ${avatarHtml(p)}
        <div class="pf-actions">${actions}</div>
      </div>
      <div class="pf-body">
        <h1>${esc(big)}</h1>
        ${under ? `<p class="pf-real">${esc(under)}</p>` : ''}
        ${meta.length ? `<p class="pf-meta">${meta.join('<span class="pf-dot">·</span>')}</p>` : ''}
        ${o.sub ?? ''}
        ${o.awards ?? ''}
        ${p.bio ? `<p class="pf-bio">${esc(p.bio)}</p>` : ''}
        ${statsHtml(p, x)}
      </div>
    </section>
    ${shownSections(p).map(k => ({ cards: () => cardsHtml(p, x), match: () => matchHtml(p.match), fantasy: () => fantasyHtml(p.fantasy),
      badges: () => badgesHtml(p), players: () => playersHtml(p.players) })[k]()).join('')}`;
}

// A linked player's nickname and their National Champion and Stage Winner
// stars, from the database and their yaml file.
export function playerExtras(pl, y = {}) {
  const stars = (n, label, cls) => Number(n) > 0 ? `<span class="award ${cls}">${'<span class="award-star">★</span>'.repeat(Number(n))} ${label}</span>` : '';
  const awards = stars(y.national_champion, 'National Champion', 'award-gold') + stars(y.stage_winner, 'Stage Winner', 'award-purple');
  return { nick: pl?.nickname || y.nickname || null, awards: awards ? `<div class="pp-awards">${awards}</div>` : '' };
}

// Kept for the pages that call it: the pinned cards are a carousel now.
export function fitCards(root) {
  wireCarousel(root);
}

// The See all button on the badges section opens every badge. Hovering on
// a pinned badge, or tapping it, says what it's for.
export function wireBadges(root, who) {
  root.querySelector('[data-act="badges-all"]')?.addEventListener('click', e => { e.preventDefault(); openBadges(who); });
  const row = root.querySelector('.pf-badges-row');
  if (!row) return;
  let tip = null, on = null;
  const hide = () => { tip?.remove(); tip = null; on = null; };
  const show = btn => {
    if (on === btn) return;
    hide();
    let d;
    try { d = JSON.parse(btn.dataset.tip); } catch { return; }
    on = btn;
    tip = document.createElement('div');
    tip.className = 'bdg-tip';
    tip.setAttribute('role', 'tooltip');
    const bits = [d.c ? `Done ${d.c} times` : null, d.p != null ? `${d.p}% of accounts have this` : null].filter(Boolean);
    tip.innerHTML = `<b>${esc(d.l)}</b>${bits.length ? `<small>${esc(bits.join(' · '))}</small>` : ''}`;
    document.body.append(tip);
    const r = btn.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    const above = r.top - t.height - 8 > 8;
    tip.style.left = `${left + scrollX}px`;
    tip.style.top = `${(above ? r.top - t.height - 8 : r.bottom + 8) + scrollY}px`;
    tip.style.setProperty('--x', `${r.left + r.width / 2 - left}px`);
    tip.classList.add(above ? 'above' : 'below');
  };
  row.addEventListener('pointerover', e => { const b = e.target.closest('.pf-badge'); if (b && e.pointerType === 'mouse') show(b); });
  row.addEventListener('pointerout', e => { const b = e.target.closest('.pf-badge'); if (b && e.pointerType === 'mouse' && !b.contains(e.relatedTarget)) hide(); });
  row.addEventListener('click', e => {
    const b = e.target.closest('.pf-badge');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    if (on === b && e.pointerType !== 'mouse' && e.detail) hide(); else show(b);
  });
  row.addEventListener('focusin', e => { const b = e.target.closest('.pf-badge'); if (b && b.matches(':focus-visible')) show(b); });
  row.addEventListener('focusout', hide);
  hideTip?.();
  hideTip = hide;
  if (tipWired) return;
  tipWired = true;
  document.addEventListener('click', e => { if (!e.target.closest('.pf-badge')) hideTip(); });
  addEventListener('scroll', () => hideTip(), { passive: true });
  addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });
}
let hideTip = null, tipWired = false;

// The account link in the menu and on the home page says My Profile once
// you're logged in.
export function setAccountLabel(loggedIn) {
  const from = loggedIn ? 'Log In / Account' : 'My Profile', to = loggedIn ? 'My Profile' : 'Log In / Account';
  document.querySelectorAll('a[href="/account/"], .site-menu-here').forEach(el => {
    const t = el.querySelector('b') ?? el;
    if (t.textContent.trim() === from) t.textContent = to;
  });
}
