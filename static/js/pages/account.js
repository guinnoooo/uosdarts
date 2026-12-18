// Account: sign up with an email, log in and reset a password. Once logged in
// it's My Profile: your profile as others see it (edited on /edit-profile/),
// then your tokens.
// Bets are on GuinnessBet › My Bets. An account only exists once the email is confirmed (the
// database makes it then), and it's what the chat and betting need.
// Committee members log in here too, with their username, and are taken
// straight to the admin (or super admin) page.

import { sb, esc, toast, qs, toLoginEmail, FROM_RESET_LINK } from '../db.js';
import { loadAccount, fmtTokens } from '../betting.js';
import { profileHtml, loadExtras, extrasFrom, fitCards, setAccountLabel, fillFantasyRank, wireBadges } from '../profile-card.js';
import { loadStats } from '../cards.js';
import { loadCardImages } from '../card-images.js';
import { loadHistory } from '../history.js';
import { playerStatsHtml, wirePlayerStats } from '../player-stats.js';

const app = document.getElementById('app');
const next = qs('next');
const here = `${location.origin}/account/${next ? `?next=${encodeURIComponent(next)}` : ''}`;

// Arrived from a password reset link: straight here (its details are in the
// address), or sent on from another page (reset=1).
let S = { view: 'login', email: '', sent: null, recovering: FROM_RESET_LINK || new URLSearchParams(location.search).has('reset'), scorer: false };

const roleNow = async () => (await sb.rpc('my_admin_role')).data ?? null;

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

function accountHtml(a, email, role, view, x, pl) {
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
  const actions = `<a class="pf-btn" href="/edit-profile/">Edit Profile</a>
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
  const [a, role, view] = await Promise.all([loadAccount(true), roleNow(), sb.rpc('profile_view').then(r => r.data).catch(() => null)]);
  const [pl, cardStats] = await Promise.all([
    loadPlayer(view).catch(() => ({ d: null, H: null })),
    view?.cards?.length ? loadStats() : {},
    view?.cards?.length ? loadCardImages() : null,
  ]);
  const x = pl.d ? extrasFrom(pl.d, cardStats) : view ? await loadExtras(view).catch(() => ({})) : {};
  if (gen !== renderGen) return;
  // Fresh from the confirmation link, with somewhere to go back to.
  if (a && next && sessionStorage.getItem('uosdarts:justConfirmed')) {
    sessionStorage.removeItem('uosdarts:justConfirmed');
    location.replace(next);
    return;
  }
  if (a) document.title = `My Profile · ${document.title.split(' · ').at(-1)}`;
  app.innerHTML = accountHtml(a, session.user.email, role, view, x, pl);
  fitCards(app);
  if (pl.d) wirePlayerStats(app, pl.d, view.player.slug);
  fillFantasyRank(app, view?.fantasy);
  wireBadges(app, {});
  // You've seen your profile: the "1" in the menu goes.
  try { localStorage.setItem('uosdarts:profile-seen', '1'); } catch {}
  document.querySelectorAll('[data-profile-new]').forEach(el => { el.hidden = true; });
  if (view && view.intro_seen === false) showIntro();
}

// The first time you open your profile, once ever: what you can do with it.
let introShown = false;
function showIntro() {
  if (introShown) return;
  introShown = true;
  sb.rpc('profile_intro_done').then(() => {}, () => {});
  const back = document.createElement('div');
  back.className = 'crop-back';
  back.innerHTML = `<div class="crop-box pf-intro" role="dialog" aria-modal="true" aria-labelledby="pf-intro-title">
    <h2 id="pf-intro-title">Your profile is here</h2>
    <p>You can now customise your own profile. Set your profile picture and banner, show off your favourite trading cards, matches and players, pick the badges you've earned, and more.</p>
    <div class="pf-row"><button type="button" class="link" data-intro="later">Not now</button><a class="pf-btn" href="/edit-profile/" data-intro="edit">Customise it</a></div>
  </div>`;
  const close = () => { back.remove(); removeEventListener('keydown', esc_); };
  const esc_ = e => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', esc_);
  back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-intro="later"]')) close(); });
  document.body.append(back);
  back.querySelector('[data-intro="edit"]').focus();
}

addEventListener('resize', () => fitCards(app));

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'view') { S.view = b.dataset.v; S.sent = null; render(); return; }
  if (act === 'logout') { await sb.auth.signOut(); toast('Logged out', false); render(); return; }
  if (act === 'resend' && S.sent) {
    const { error } = await sb.auth.resend({ type: 'signup', email: S.sent, options: { emailRedirectTo: here } });
    toast(error ? error.message : 'Sent again', !!error);
  }
});

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button');
  const v = n => f.elements[n]?.value?.trim() ?? '';
  btn.disabled = true;
  try {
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
