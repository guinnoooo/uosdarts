// An account's profile: /profile/?u=<username>. An account linked to a
// player has its profile on the player's page, so this goes there. Your own
// has a link to edit it on My Profile; super admins can take a banner down.

import { sb, esc, qs, toast } from '../db.js';
import { profileHtml, loadExtras, fitCards, fillFantasyRank, wireBadges } from '../profile-card.js';

const app = document.getElementById('app');
const name = qs('u') ?? '';

async function render() {
  if (!name) { app.innerHTML = '<p class="muted">No profile chosen.</p>'; return; }
  const [{ data: p, error }, { data: role }] = await Promise.all([sb.rpc('profile_view', { p_name: name }), sb.rpc('my_admin_role')]);
  if (error) throw error;
  if (!p) { app.innerHTML = `<p class="muted">No one called "${esc(name)}".</p>`; return; }
  if (p.player) { location.replace(`/player/?p=${encodeURIComponent(p.player.slug)}`); return; }
  const x = await loadExtras(p).catch(() => ({}));
  document.title = `${p.name} · ${document.title.split(' · ').at(-1)}`;
  const actions = [
    p.me ? '<a class="pf-btn" href="/edit-profile/">Edit Profile</a>' : '',
    role === 'super' && p.banner ? '<button class="pf-btn ghost" data-act="clear-banner">Remove banner</button>' : '',
  ].join('');
  app.innerHTML = `<div class="pf-page">${profileHtml(p, x, actions)}</div>`;
  fitCards(app);
  fillFantasyRank(app, p.fantasy);
  wireBadges(app, { p_name: name });
}

addEventListener('resize', () => fitCards(app));

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act="clear-banner"]');
  if (!b || !confirm('Remove this banner?')) return;
  b.disabled = true;
  const { data: old, error } = await sb.rpc('super_clear_banner', { p_name: name });
  if (!error && old) await sb.storage.from('profile-banners').remove([old]);
  toast(error ? error.message : 'Banner removed', !!error);
  render();
});

render().catch(err => { app.innerHTML = `<p class="error">${esc(err.message ?? String(err))}</p>`; });
