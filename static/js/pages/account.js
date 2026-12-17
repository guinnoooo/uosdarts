// Account: sign up with an email, log in and reset a password. Once logged in
// it's My Profile: your profile as others see it, with an Edit form for the
// banner, bio, hometown, pinned cards and favourite match, then your tokens.
// Bets are on GuinnessBet › My Bets. An account only exists once the email is confirmed (the
// database makes it then), and it's what the chat and betting need.
// Committee members log in here too, with their username, and are taken
// straight to the admin (or super admin) page.

import { sb, esc, toast, qs, toLoginEmail, FROM_RESET_LINK } from '../db.js';
import { loadAccount, fmtTokens } from '../betting.js';
import { profileHtml, loadExtras, extrasFrom, fitCards, setAccountLabel, fillFantasyRank } from '../profile-card.js';
import { KIND_LABEL, rank, loadStats } from '../cards.js';
import { loadCardImages } from '../card-images.js';
import { loadHistory } from '../history.js';
import { playerStatsHtml, wirePlayerStats } from '../player-stats.js';
import { cropImage } from '../cropper.js';

const app = document.getElementById('app');
const next = qs('next');
const here = `${location.origin}/account/${next ? `?next=${encodeURIComponent(next)}` : ''}`;

// Arrived from a password reset link: straight here (its details are in the
// address), or sent on from another page (reset=1).
let S = { view: 'login', email: '', sent: null, recovering: FROM_RESET_LINK || new URLSearchParams(location.search).has('reset'), scorer: false, editing: false, picks: null };

const roleNow = async () => (await sb.rpc('my_admin_role')).data ?? null;

// The player this account belongs to: linking one, and sending in a photo
// for their order of merit profile and cards. Both wait for a super admin.
async function loadProfile() {
  const { data: prof } = await sb.rpc('my_profile');
  if (!prof) return null;
  if (!prof.player && !prof.link_request) prof.players = (await sb.rpc('unlinked_players')).data ?? [];
  if (prof.photo_request) {
    const { data } = await sb.storage.from('photo-submissions').createSignedUrl(prof.photo_request.path, 3600);
    prof.photo_request.url = data?.signedUrl ?? null;
  }
  return prof;
}

// What the edit form picks from: the cards you own and your matches this
// season. Fetched the first time you open it.
async function loadPicks(d) {
  const { data } = await sb.rpc('card_collection');
  return {
    cards: (data ?? []).filter(c => c.copies > 0).sort((x, y) => rank(y.kind) - rank(x.kind) || x.name.localeCompare(y.name)),
    matches: d?.matches ?? [],
  };
}

// Your player's season, for the numbers strip and Advanced Stats.
async function loadPlayer(view) {
  const slug = view?.player?.slug;
  if (!slug) return { d: null, H: null };
  const [{ data: d }, H] = await Promise.all([
    sb.rpc('player_profile', { p_slug: slug, p_season: app.dataset.season || undefined }),
    loadHistory(app.dataset.history).catch(() => null),
  ]);
  return { d, H };
}

let YAML = {};
try { YAML = JSON.parse(document.getElementById('yaml-players')?.textContent || '{}') ?? {}; } catch { YAML = {}; }

// Linking a player, inside the edit form.
function linkHtml(p) {
  if (!p || p.player) return '';
  return `<div class="pf-field"><span class="pf-label">Your player</span>
    ${p.link_request ? `<p>Waiting for approval to link to <b>${esc(p.link_request.name)}</b>. <button class="link" data-act="cancel-link">Cancel request</button></p>`
    : `${p.last_link?.status === 'rejected' ? `<p class="muted small">Your request for ${esc(p.last_link.name)} wasn't approved.</p>` : ''}
      <div class="profile-link">
        <select id="link-player" aria-label="Player"><option value="">Pick yourself…</option>${(p.players ?? []).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <button class="primary" type="button" data-act="request-link">Request</button>
      </div>`}
  </div>`;
}

// One upload: it's your profile picture straight away, and if you're linked
// to a player it also goes to a super admin to be your card photo.
function pictureHtml(v, p) {
  const card = p?.player ? (p.photo_request
      ? `<div class="profile-pending">
          ${p.photo_request.url ? `<img class="profile-photo" src="${esc(p.photo_request.url)}" alt="">` : ''}
          <div><p>Card photo waiting for approval.</p><button class="link" type="button" data-act="cancel-photo">Cancel</button></div>
        </div>`
      : p.last_photo?.status === 'rejected' ? '<p class="muted small">Last card photo wasn\'t approved.</p>' : '')
    : '';
  return `<div class="pf-field"><span class="pf-label">Profile picture</span>
    <div class="pf-row">
      <label class="profile-upload"><span>${v.avatar ? 'Change picture' : 'Set profile picture'}</span><input type="file" accept="image/*" id="photo-file"></label>
      ${v.avatar ? '<button class="link" type="button" data-act="avatar-off">Remove</button>' : ''}
    </div>
    <p class="muted small">Square</p>
    ${card}
  </div>`;
}

function editHtml(v, prof) {
  const P = S.picks;
  const pinned = v.cards.map(c => c.id);
  const cardSelect = i => `<select name="card${i}" aria-label="Pinned card ${i + 1}"><option value="">None</option>
      ${(P?.cards ?? []).map(c => `<option value="${esc(c.id)}"${pinned[i] === c.id ? ' selected' : ''}>${esc(c.name)} · ${esc(KIND_LABEL[c.kind] ?? c.kind)}</option>`).join('')}</select>`;
  const mine = (P?.matches ?? []).filter(m => m.event);
  const cur = v.match?.id;
  return `<section class="panel pf-edit">
    <h2>Edit Profile</h2>
    <div class="pf-field"><span class="pf-label">Banner</span>
      <div class="pf-row">
        <label class="profile-upload"><span>${v.banner ? 'Change banner' : 'Add a banner'}</span><input type="file" accept="image/*" id="banner-file"></label>
        ${v.banner ? '<button class="link" type="button" data-act="banner-off">Remove</button>' : ''}
      </div>
      <p class="muted small">4:1, e.g. 1600 × 400</p>
    </div>
    ${pictureHtml(v, prof)}
    ${linkHtml(prof)}
    <form id="f-profile">
      <label>Bio <textarea name="bio" maxlength="200" rows="3">${esc(v.bio ?? '')}</textarea></label>
      <label>Hometown <input name="hometown" maxlength="40" value="${esc(v.hometown ?? '')}"></label>
      <div class="pf-field"><span class="pf-label">Pinned cards</span>
        ${P ? (P.cards.length ? `<div class="pf-picks">${[0, 1, 2].map(cardSelect).join('')}</div>` : '<p class="muted small">Open some packs first.</p>') : '<p class="muted small">Loading…</p>'}
      </div>
      <div class="pf-field"><span class="pf-label">Favourite match</span>
        ${P ? `<select name="match" aria-label="Favourite match"><option value="">None</option>
          ${cur && !mine.some(m => m.id === cur) ? `<option value="${esc(cur)}" selected>${esc(v.match.p1)} v ${esc(v.match.p2)} · ${esc(v.match.event ?? '')}</option>` : ''}
          ${mine.map(m => `<option value="${esc(m.id)}"${m.id === cur ? ' selected' : ''}>v ${esc(m.opponent ?? '?')} · ${esc(m.event)} · ${m.legs_for ?? 0}–${m.legs_against ?? 0}</option>`).join('')}
        </select>
        <input name="match_link" placeholder="Or paste a match link" autocapitalize="none" spellcheck="false">` : '<p class="muted small">Loading…</p>'}
      </div>
      <div class="pf-row"><button class="primary">Save</button><button class="link" type="button" data-act="edit-done">Cancel</button></div>
    </form>
  </section>`;
}

const when = d => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function backLink() {
  return next ? `<p><a href="${esc(next)}">‹ Back to where you were</a></p>` : '';
}

function formsHtml() {
  if (S.sent) {
    return `<section class="panel account-box">
      <h2>Check your email</h2>
      <p>Confirmation link sent to <b>${esc(S.sent)}</b>.</p>
      <p class="muted small"><button class="link" data-act="resend">Send it again</button> · <button class="link" data-act="view" data-v="login">Log in</button></p>
    </section>`;
  }
  const tabs = `<div class="tabs account-tabs">
      <button class="tab${S.view === 'login' ? ' active' : ''}" data-act="view" data-v="login">Log in</button>
      <button class="tab${S.view === 'signup' ? ' active' : ''}" data-act="view" data-v="signup">Sign up</button>
    </div>`;
  if (S.view === 'signup') {
    return `<section class="panel account-box">${tabs}
      <form id="f-signup" autocomplete="on">
        <label>Name <input name="name" maxlength="30" minlength="2" required autocomplete="name"></label>
        <label>Email <input name="email" type="email" required autocomplete="email" value="${esc(S.email)}"></label>
        <label>Password <input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
        <button class="primary">Sign up</button>
      </form>
    </section>`;
  }
  if (S.view === 'forgot') {
    return `<section class="panel account-box">
      <h2>Reset your password</h2>
      <form id="f-forgot">
        <label>Email <input name="email" type="email" required autocomplete="email" value="${esc(S.email)}"></label>
        <button class="primary">Send a reset link</button>
      </form>
      <p><button class="link" data-act="view" data-v="login">Back to log in</button></p>
    </section>`;
  }
  return `<section class="panel account-box">${tabs}
    ${S.scorer ? '<p class="muted small">You are scoring a match on this device. Logging in ends that, so hand the match over first.</p>' : ''}
    <form id="f-login" autocomplete="on">
      <label>Email or username <input name="email" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(S.email)}"></label>
      <label>Password <input name="password" type="password" required autocomplete="current-password"></label>
      <button class="primary">Log in</button>
    </form>
    <p><button class="link" data-act="view" data-v="forgot">Forgotten your password?</button></p>
  </section>`;
}

function recoverHtml() {
  return `<section class="panel account-box">
    <h2>Choose a new password</h2>
    <form id="f-newpw">
      <label>New password <input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="primary">Save password</button>
    </form>
  </section>`;
}


// Links to the committee pages, for admins and super admins.
function staffHtml(role) {
  if (!role) return '';
  return `<section class="panel account-box">
    <h2>Committee</h2>
    <p><a href="/admin/">Admin Page</a>${role === 'super' ? ' · <a href="/super/">Super Admin</a>' : ''}</p>
  </section>`;
}

function accountHtml(a, email, role, prof, view, x, pl) {
  if (!a && role) {
    return `${staffHtml(role)}<section class="panel account-box">
      <p class="muted small">${email ? `${esc(email)} · ` : ''}<button class="link" data-act="logout">Log out</button></p>
    </section>`;
  }
  if (!a) {
    return `<section class="panel account-box">
      <h2>Confirm your email</h2>
      <p>Click the link we sent to ${esc(email ?? 'your email')}.</p>
      <button data-act="logout">Log out</button>
    </section>`;
  }
  const actions = S.editing ? '' : `<button class="pf-btn" data-act="edit">Edit Profile</button>
    <a class="pf-btn ghost" href="${view?.player ? `/player/?p=${encodeURIComponent(view.player.slug)}` : `/profile/?u=${encodeURIComponent(a.display_name)}`}">View</a>`;
  const tokens = a.can_bet === false ? `<section class="panel account-box"><p class="muted">Admin account: chat only.</p></section>`
    : `<section class="panel account-box">
      <h2>Tokens</h2>
      ${a.banned ? '<p class="error">Blocked from chat and betting.</p>' : ''}
      <div class="token-row">
        <div><span class="muted small">Tokens</span><b>${fmtTokens(a.tokens)}</b></div>
        <div><span class="muted small">In open bets</span><b>${fmtTokens(a.in_play)}</b></div>
      </div>
      ${a.next_topup ? `<p class="muted small">+250 on ${when(a.next_topup)}</p>` : ''}
      <p><a href="/my-bets/">My bets ›</a></p>
    </section>`;
  return `<div class="pf-page">${backLink()}
    ${view ? profileHtml(view, x, actions, view.player ? { title: view.player.name } : {}) : ''}
    ${S.editing && view ? editHtml(view, prof) : ''}
    ${pl?.d ? `<details class="pf-more"><summary><h2>Advanced Stats</h2></summary>${playerStatsHtml(pl.d, view.player.slug, YAML, pl.H)}</details>` : ''}
    ${tokens}
    ${staffHtml(role)}
    <p class="muted small pf-foot">${a.email ? `${esc(a.email)} · ` : ''}<button class="link" data-act="logout">Log out</button></p></div>`;
}

// Only the newest render draws the page. Without this, a render started
// before the reset link was spotted could finish later and cover the new
// password form with the normal account page.
let renderGen = 0;

async function render() {
  const gen = ++renderGen;
  const { data: { session } } = await sb.auth.getSession();
  if (gen !== renderGen) return;
  // A new password needs the session the reset link made.
  if (S.recovering && session && !session.user.is_anonymous) { app.innerHTML = recoverHtml(); return; }
  S.recovering = false;
  if (!session || session.user.is_anonymous) {
    S.scorer = !!session?.user?.is_anonymous;
    setAccountLabel(false);
    app.innerHTML = backLink() + formsHtml();
    return;
  }
  setAccountLabel(true);
  const [a, role, prof, view] = await Promise.all([loadAccount(true), roleNow(), loadProfile().catch(() => null), sb.rpc('profile_view').then(r => r.data).catch(() => null)]);
  const [pl, cardStats] = await Promise.all([
    loadPlayer(view).catch(() => ({ d: null, H: null })),
    view?.cards?.length ? loadStats() : {},
    view?.cards?.length ? loadCardImages() : null,
  ]);
  const x = pl.d ? extrasFrom(pl.d, cardStats) : view ? await loadExtras(view).catch(() => ({})) : {};
  if (S.editing && view && !S.picks) S.picks = await loadPicks(pl.d).catch(() => ({ cards: [], matches: [] }));
  if (gen !== renderGen) return;
  // Fresh from the confirmation link, with somewhere to go back to.
  if (a && next && sessionStorage.getItem('uosdarts:justConfirmed')) {
    sessionStorage.removeItem('uosdarts:justConfirmed');
    location.replace(next);
    return;
  }
  if (a) document.title = `My Profile · ${document.title.split(' · ').at(-1)}`;
  app.innerHTML = accountHtml(a, session.user.email, role, prof, view, x, pl);
  fitCards(app);
  if (pl.d) wirePlayerStats(app, pl.d, view.player.slug);
  fillFantasyRank(app, view?.fantasy);
}

addEventListener('resize', () => fitCards(app));

// A banner goes up shrunk to 1600px wide; the old one is deleted once the
// new one is in place.
async function setBanner(blob) {
  const { data: { session } } = await sb.auth.getSession();
  let path = null;
  if (blob) {
    path = `${session.user.id}/${Date.now()}.jpg`;
    const up = await sb.storage.from('profile-banners').upload(path, blob, { contentType: 'image/jpeg' });
    if (up.error) throw new Error(/row-level|policy|security/i.test(up.error.message) ? 'Couldn\'t save that banner. Try again in a moment' : up.error.message);
  }
  const { data: old, error } = await sb.rpc('profile_set_banner', { p_path: path });
  if (error) { if (path) await sb.storage.from('profile-banners').remove([path]); throw error; }
  if (old) await sb.storage.from('profile-banners').remove([old]);
}

// Your profile picture, live straight away; the old file is deleted.
async function setAvatar(blob) {
  const { data: { session } } = await sb.auth.getSession();
  let path = null;
  if (blob) {
    path = `${session.user.id}/${Date.now()}.jpg`;
    const up = await sb.storage.from('profile-avatars').upload(path, blob, { contentType: 'image/jpeg' });
    if (up.error) throw new Error(/row-level|policy|security/i.test(up.error.message) ? 'Couldn\'t save that picture. Try again in a moment' : up.error.message);
  }
  const { data: old, error } = await sb.rpc('profile_set_avatar', { p_path: path });
  if (error) { if (path) await sb.storage.from('profile-avatars').remove([path]); throw error; }
  if (old) await sb.storage.from('profile-avatars').remove([old]);
}

// The same picture, sent to a super admin to be your player photo on cards
// and the order of merit. A photo still waiting is replaced.
async function sendCardPhoto(blob) {
  const { data: { session } } = await sb.auth.getSession();
  const path = `${session.user.id}/${Date.now()}.jpg`;
  const up = await sb.storage.from('photo-submissions').upload(path, blob, { contentType: 'image/jpeg' });
  if (up.error) throw new Error(/row-level|policy|security/i.test(up.error.message) ? 'Couldn\'t send it for your card. Cancel the one waiting first' : up.error.message);
  const old = (await sb.rpc('my_profile')).data?.photo_request?.path;
  const { error } = await sb.rpc('account_submit_photo', { p_path: path });
  if (error) { await sb.storage.from('photo-submissions').remove([path]); throw error; }
  if (old && old !== path) await sb.storage.from('photo-submissions').remove([old]);
}

// A match link: /match/?id=<uuid>, or just the id.
const matchId = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) ?? [])[0] ?? null;

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'view') { S.view = b.dataset.v; S.sent = null; render(); return; }
  if (act === 'edit') { S.editing = true; b.disabled = true; await render(); app.querySelector('.pf-edit')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (act === 'edit-done') { S.editing = false; render(); return; }
  if (act === 'avatar-off') {
    try { await setAvatar(null); toast('Picture removed', false); } catch (err) { toast(err.message); }
    render();
    return;
  }
  if (act === 'banner-off') {
    try { await setBanner(null); toast('Banner removed', false); } catch (err) { toast(err.message); }
    render();
    return;
  }
  if (act === 'logout') { await sb.auth.signOut(); toast('Logged out', false); render(); return; }
  if (act === 'request-link') {
    const id = app.querySelector('#link-player')?.value;
    if (!id) { toast('Pick a player'); return; }
    b.disabled = true;
    const { error } = await sb.rpc('account_request_link', { p_player: id });
    toast(error ? error.message : 'Request sent', !!error);
    render();
    return;
  }
  if (act === 'cancel-link') {
    await sb.rpc('account_cancel_link');
    render();
    return;
  }
  if (act === 'cancel-photo') {
    const { data: path } = await sb.rpc('account_cancel_photo');
    if (path) await sb.storage.from('photo-submissions').remove([path]);
    render();
    return;
  }
  if (act === 'resend' && S.sent) {
    const { error } = await sb.auth.resend({ type: 'signup', email: S.sent, options: { emailRedirectTo: here } });
    toast(error ? error.message : 'Sent again', !!error);
  }
});

app.addEventListener('change', async e => {
  const input = e.target;
  const file = input.files?.[0];
  if (!file || (input.id !== 'banner-file' && input.id !== 'photo-file')) return;
  const banner = input.id === 'banner-file';
  const label = input.closest('label');
  let blob;
  try {
    blob = await cropImage(file, banner
      ? { aspect: 4, out: [1600, 400], title: 'Crop banner' }
      : { aspect: 1, out: [600, 600], round: true, title: 'Crop picture' });
  } catch (err) { toast(err.message); }
  input.value = '';
  if (!blob) return;
  label.classList.add('busy');
  label.querySelector('span').textContent = 'Uploading…';
  try {
    if (banner) {
      await setBanner(blob);
      toast('Banner updated', false);
    } else {
      await setAvatar(blob);
      const linked = !!(await sb.rpc('my_profile')).data?.player;
      if (linked) {
        try { await sendCardPhoto(blob); toast('Picture updated. Sent for approval for your card', false); }
        catch (err) { toast(`Picture updated. ${err.message}`); }
      } else toast('Picture updated', false);
    }
  } catch (err) { toast(err.message); }
  render();
});

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button');
  const v = n => f.elements[n]?.value?.trim() ?? '';
  btn.disabled = true;
  try {
    if (f.id === 'f-profile') {
      const link = v('match_link');
      const match = link ? matchId(link) : (v('match') || null);
      if (link && !match) throw new Error('That doesn\'t look like a match link');
      const cards = ['card0', 'card1', 'card2'].map(v).filter(Boolean);
      const results = await Promise.all([
        sb.rpc('profile_save', { p_bio: f.elements.bio.value, p_hometown: v('hometown') }),
        f.elements.card0 ? sb.rpc('profile_pin_cards', { p_cards: cards }) : { error: null },
        sb.rpc('profile_pin_match', { p_match: match }),
      ]);
      const err = results.find(r => r.error)?.error;
      if (err) throw err;
      S.editing = false;
      toast('Profile saved', false);
      await render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (f.id === 'f-signup') {
      const name = v('name').replace(/\s+/g, ' ');
      const { data: free } = await sb.rpc('name_available', { p_name: name });
      if (free === false) throw new Error('That name is taken. Try another.');
      S.email = v('email');
      const { error } = await sb.auth.signUp({
        email: S.email, password: f.elements.password.value,
        options: { data: { display_name: name }, emailRedirectTo: here },
      });
      if (error) throw error;
      S.sent = S.email;
      render();
    } else if (f.id === 'f-login') {
      // A username (no @) is a committee login, kept under the site's own domain.
      S.email = v('email');
      const { error } = await sb.auth.signInWithPassword({ email: toLoginEmail(S.email), password: f.elements.password.value });
      if (error) {
        if (/confirm/i.test(error.message)) { S.sent = S.email; render(); return; }
        throw new Error(/invalid/i.test(error.message) ? 'Wrong email, username or password' : error.message);
      }
      if (next) { location.href = next; return; }
      const role = await roleNow();
      if (role === 'super') { location.href = '/super/'; return; }
      if (role) { location.href = '/admin/'; return; }
      render();
    } else if (f.id === 'f-forgot') {
      S.email = v('email');
      const { error } = await sb.auth.resetPasswordForEmail(S.email, { redirectTo: `${location.origin}/account/` });
      if (error) throw error;
      toast('Reset link sent', false);
      S.view = 'login';
      render();
    } else if (f.id === 'f-newpw') {
      const { error } = await sb.auth.updateUser({ password: f.elements.password.value });
      if (error) throw error;
      S.recovering = false;
      history.replaceState(null, '', '/account/');
      toast('Password changed', false);
      render();
    }
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { S.recovering = true; render(); }
  if (event === 'SIGNED_IN' && !S.recovering && /type=signup|access_token/.test(location.hash)) {
    sessionStorage.setItem('uosdarts:justConfirmed', '1');
  }
});

render().catch(err => { app.innerHTML = `<p class="error">${esc(err.message)}</p>`; });
