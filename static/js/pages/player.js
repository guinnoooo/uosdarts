// A player's page, /player/?p=<slug>, which is their profile. If an account
// is linked to the player it shows that account's banner, bio, pinned cards,
// favourite match and fantasy team; then everything else about how they've
// done sits under Advanced Stats.

import { sb, esc, qs } from '../db.js';
import { loadHistory } from '../history.js';
import { loadStats } from '../cards.js';
import { loadCardImages } from '../card-images.js';
import { profileHtml, fitCards, fillFantasyRank, extrasFrom, shownSections, wireBadges } from '../profile-card.js';
import { playerStatsHtml, wirePlayerStats } from '../player-stats.js';

const app = document.getElementById('app');
const season = app.dataset.season;
const slug = qs('p') ?? '';
let YAML = {};
try {
  YAML = JSON.parse(document.getElementById('yaml-players')?.textContent || '{}') ?? {};
  if (typeof YAML === 'string') YAML = JSON.parse(YAML);   // if the page wrote it as a string
} catch { YAML = {}; }

async function run() {
  if (!slug) { app.innerHTML = '<p class="muted">No player chosen. Pick one from the <a href="/order-of-merit/">order of merit</a>.</p>'; return; }
  const [{ data: d, error }, H, { data: acct }, { data: role }] = await Promise.all([
    sb.rpc('player_profile', { p_slug: slug, p_season: season }),
    loadHistory(app.dataset.history).catch(() => null),
    sb.rpc('profile_view', { p_slug: slug }).then(r => r, () => ({ data: null })),
    sb.rpc('my_admin_role').then(r => r, () => ({ data: null })),
  ]);
  if (error) throw error;
  if (!d) { app.innerHTML = `<p class="muted">No player called "${esc(slug)}".</p>`; return; }
  const p = d.player;
  const y = YAML[slug] ?? {};
  const [cardStats] = await Promise.all([acct?.cards?.length ? loadStats() : {}, acct?.cards?.length ? loadCardImages() : null]);
  document.title = `${p.name} · ${document.title.split(' · ').at(-1)}`;

  // No account: the player's own details stand in.
  const view = acct ?? { name: p.name, player: { name: p.name, slug, photo: null }, cards: [] };
  const stars = (n, label, cls) => Number(n) > 0 ? `<span class="award ${cls}">${'<span class="award-star">★</span>'.repeat(Number(n))} ${label}</span>` : '';
  const awards = stars(y.national_champion, 'National Champion', 'award-gold') + stars(y.stage_winner, 'Stage Winner', 'award-purple');
  const actions = [
    acct?.me ? '<a class="pf-btn" href="/edit-profile/">Edit Profile</a>' : '',
    role === 'super' && acct?.banner ? '<button class="pf-btn ghost" data-act="clear-banner">Remove banner</button>' : '',
  ].join('');
  const meta = [p.nickname || y.nickname ? `<span class="pp-nick">${esc(p.nickname || y.nickname)}</span>` : null,
    p.year || y.year ? `<span>${esc(p.year || y.year)}</span>` : null];
  // Advanced Stats starts open when there's nothing else on the profile.
  const open = !shownSections(acct).length;
  app.innerHTML = `<div class="pf-page">
    ${profileHtml(view, extrasFrom(d, cardStats), actions, { title: p.name, meta, awards: awards ? `<div class="pp-awards">${awards}</div>` : '' })}
    ${d.linked ? `<p class="small muted">Account: ${esc(d.linked.name)} · ${esc(d.linked.email ?? '')}</p>` : ''}
    <details class="pf-more"${open ? ' open' : ''}><summary><h2>Advanced Stats</h2></summary>
      ${playerStatsHtml(d, slug, YAML, H)}
    </details>
  </div>`;
  fitCards(app);
  wirePlayerStats(app, d, slug);
  fillFantasyRank(app, acct?.fantasy);
  wireBadges(app, { p_slug: slug });
  app.querySelector('[data-act="clear-banner"]')?.addEventListener('click', async e => {
    if (!confirm('Remove this banner?')) return;
    e.target.disabled = true;
    const { data: old } = await sb.rpc('super_clear_banner', { p_name: acct.name });
    if (old) await sb.storage.from('profile-banners').remove([old]);
    run();
  });
}

addEventListener('resize', () => fitCards(app));

run().catch(err => { app.innerHTML = `<p class="error">${esc(err.message ?? String(err))}</p>`; });
