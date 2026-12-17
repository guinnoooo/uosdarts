// A profile, as everyone sees it: banner and picture, name, the account's
// username, hometown and bio, a strip of numbers, up to three pinned cards,
// a favourite match and their fantasy team. Player pages, account-only
// profiles and My Profile all draw it; a player with no account just gets
// the header and numbers.

import { sb, esc } from './db.js';
import { loadStats, cardHTML, KIND_LABEL, prestigeName } from './cards.js';
import { loadCardImages } from './card-images.js';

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
    ['Average', x.avg?.avg ?? null],
    ['First 9', x.avg?.first9 ?? null],
    ['Checkout', x.avg?.dbl_pct ?? null],
    ['Cards', p.cards_owned ? `${p.cards_owned}<small>/${p.cards_total}</small>` : null],
  ].filter(c => c[1] != null);
  if (!cells.length) return '';
  return `<div class="pf-stats">${cells.map(([k, v]) => `<div><b>${String(v).includes('<small>') ? v : esc(String(v))}</b><span>${k}</span></div>`).join('')}</div>`;
}

function cardsHtml(p, x) {
  if (!p.cards?.length) return '';
  const ctx = { stats: x.cardStats, owner: p.name };
  const tag = c => esc(KIND_LABEL[c.kind] ?? c.kind) + (c.prestige ? ` · ${esc(prestigeName(c.prestige))}` : '') + (c.serial && c.print_run > 1 ? ` · #${String(c.serial).padStart(2, '0')}/${c.print_run}` : '');
  return `<details class="panel pf-sec" open><summary><h2>Pinned Cards</h2></summary>
    <div class="pf-cards">${p.cards.map(c => `<figure class="pf-card">${cardHTML(c, ctx, 1)}<figcaption>${tag(c)}</figcaption></figure>`).join('')}</div>
  </details>`;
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
  (k === 'cards' && p.cards?.length) || (k === 'match' && p.match) || (k === 'fantasy' && p.fantasy));

// The whole profile. actions is extra markup for the buttons by the picture.
// o.title replaces the name (a player's full name), o.meta adds to the line
// under it and o.awards goes under that.
export function profileHtml(p, x, actions = '', o = {}) {
  const banner = bannerUrl(p.banner);
  // Their own display name big, with their real name (the player's) small
  // and grey under it.
  const real = o.title ?? p.player?.name ?? null;
  const big = p.title || real || p.name;
  const under = p.title && real && p.title !== real ? real : null;
  const meta = [
    ...(o.meta ?? []),
    p.joined ? `<span class="pf-handle">@${esc(p.name)}</span>` : null,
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
        ${o.awards ?? ''}
        ${p.bio ? `<p class="pf-bio">${esc(p.bio)}</p>` : ''}
        ${statsHtml(p, x)}
      </div>
    </section>
    ${shownSections(p).map(k => k === 'cards' ? cardsHtml(p, x) : k === 'match' ? matchHtml(p.match) : fantasyHtml(p.fantasy)).join('')}`;
}

// Cards are drawn 300 x 420; fit three across the space there is.
export function fitCards(root) {
  const box = root.querySelector('.pf-cards');
  if (!box) return;
  // Side by side if they fit: portrait cards are 300 wide, landscape 420.
  const cards = [...box.querySelectorAll('.tc-card')];
  const design = cards.reduce((t, c) => t + (c.classList.contains('land') ? 420 : 300), 0);
  const s = Math.min(0.62, Math.max(0.2, (box.clientWidth - 12 * (cards.length - 1) - 2) / design));
  cards.forEach(c => c.style.setProperty('--s', s.toFixed(3)));
}

// The account link in the menu and on the home page says My Profile once
// you're logged in.
export function setAccountLabel(loggedIn) {
  const from = loggedIn ? 'Log In / Account' : 'My Profile', to = loggedIn ? 'My Profile' : 'Log In / Account';
  document.querySelectorAll('a[href="/account/"], .site-menu-here').forEach(el => {
    const t = el.querySelector('b') ?? el;
    if (t.textContent.trim() === from) t.textContent = to;
  });
}
