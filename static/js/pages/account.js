// Account: sign up with an email, log in, reset a password, and see your
// tokens. Bets are on GuinnessBet › My Bets. An account only exists once the email is confirmed (the
// database makes it then), and it's what the chat and betting need.
// Committee members log in here too, with their username, and are taken
// straight to the admin (or super admin) page.

import { sb, esc, toast, qs, toLoginEmail, FROM_RESET_LINK } from '../db.js';
import { loadAccount, fmtTokens } from '../betting.js';

const app = document.getElementById('app');
const next = qs('next');
const here = `${location.origin}/account/${next ? `?next=${encodeURIComponent(next)}` : ''}`;

// Arrived from a password reset link: straight here (its details are in the
// address), or sent on from another page (reset=1).
let S = { view: 'login', email: '', sent: null, recovering: FROM_RESET_LINK || new URLSearchParams(location.search).has('reset'), scorer: false };

const roleNow = async () => (await sb.rpc('my_admin_role')).data ?? null;

// The player this account belongs to: linking one, and sending in a photo
// for their order of merit profile and cards. Both wait for a super admin.
async function loadProfile() {
  const { data: prof } = await sb.rpc('my_profile');
  if (!prof) return null;
  if (!prof.player && !prof.link_request) prof.players = (await sb.rpc('unlinked_players')).data ?? [];
  // A taste of their numbers: order of merit place and their averages.
  if (prof.player) {
    const [oom, pc, avgs] = await Promise.all([sb.rpc('oom_table'), sb.rpc('oom_table', { p_pc_only: true, p_people_only: true }), sb.rpc('player_averages')]);
    const slug = prof.player.slug;
    prof.stats = {
      oom: (oom.data ?? []).find(r => r.player_slug === slug && Number(r.total_points) > 0) ?? null,
      pc: (pc.data ?? []).find(r => r.player_slug === slug && Number(r.total_points) > 0) ?? null,
      avg: (avgs.data ?? []).find(r => r.player_slug === slug) ?? null,
    };
  }
  if (prof.photo_request) {
    const { data } = await sb.storage.from('photo-submissions').createSignedUrl(prof.photo_request.path, 3600);
    prof.photo_request.url = data?.signedUrl ?? null;
  }
  return prof;
}

function profileHtml(p) {
  if (!p) return '';
  if (!p.player) {
    return `<section class="panel account-box profile-box">
      <h2>Your player</h2>
      ${p.link_request ? `<p>Waiting for approval to link to <b>${esc(p.link_request.name)}</b>.</p>
        <button class="link" data-act="cancel-link">Cancel request</button>`
      : `${p.last_link?.status === 'rejected' ? `<p class="muted small">Your request for ${esc(p.last_link.name)} wasn't approved.</p>` : ''}
        <div class="profile-link">
          <select id="link-player" aria-label="Player"><option value="">Pick yourself…</option>${(p.players ?? []).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
          <button class="primary" data-act="request-link">Request</button>
        </div>`}
    </section>`;
  }
  const pl = p.player;
  const pic = pl.photo ? `<img class="profile-photo" src="${esc(pl.photo)}" alt="">`
    : `<img class="profile-photo" src="/images/players/${esc(pl.slug)}.jpg" alt="" onerror="this.outerHTML='&lt;span class=&quot;profile-photo blank&quot;&gt;&lt;/span&gt;'">`;
  return `<section class="panel account-box profile-box">
    <h2>Your player</h2>
    <div class="profile-head">${pic}<div><b>${esc(pl.name)}</b><a href="/player/?p=${esc(pl.slug)}">View profile ›</a></div></div>
    ${statsHtml(p.stats)}
    ${p.photo_request ? `<div class="profile-pending">
        ${p.photo_request.url ? `<img class="profile-photo" src="${esc(p.photo_request.url)}" alt="">` : ''}
        <div><p>New profile picture waiting for approval.</p><button class="link" data-act="cancel-photo">Cancel</button></div>
      </div>`
    : `${p.last_photo?.status === 'rejected' ? '<p class="muted small">Your last profile picture wasn\'t approved.</p>' : ''}
      <label class="profile-upload"><span>Set profile picture</span>
        <input type="file" accept="image/*" id="photo-file"></label>`}
  </section>`;
}

function statsHtml(st) {
  if (!st) return '';
  const cells = [
    ['Order of Merit', st.oom ? `#${st.oom.rank}` : null, st.oom ? `${Number(st.oom.total_points).toLocaleString('en-GB')} pts` : null],
    ['PC Order of Merit', st.pc ? `#${st.pc.rank}` : null, st.pc ? `${Number(st.pc.total_points).toLocaleString('en-GB')} pts` : null],
    ['Average', st.avg?.avg, st.avg?.first9 ? `First 9: ${st.avg.first9}` : null],
    ['Checkout', st.avg?.dbl_pct, null],
  ].filter(c => c[1]);
  if (!cells.length) return '';
  return `<div class="profile-stats">${cells.map(([k, v, sub]) => `<div><span class="muted small">${k}</span><b>${esc(String(v))}</b>${sub ? `<span class="muted small">${esc(sub)}</span>` : ''}</div>`).join('')}</div>`;
}

// Photos go up as a JPEG no bigger than 1200px, so a phone's 10MB picture
// doesn't take an age to send.
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1200 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      c.toBlob(b => (b ? resolve(b) : reject(new Error('Couldn\'t read that photo'))), 'image/jpeg', 0.88);
    };
    img.onerror = () => reject(new Error('Couldn\'t read that photo'));
    img.src = URL.createObjectURL(file);
  });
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

function accountHtml(a, email, role, prof) {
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
  if (a.can_bet === false) {
    return `${backLink()}${staffHtml(role)}<section class="panel account-box">
      <h2>${esc(a.display_name)}</h2>
      <p class="muted">Admin account: chat only.</p>
      <p class="muted small">${a.email ? `${esc(a.email)} · ` : ''}<button class="link" data-act="logout">Log out</button></p>
    </section>${profileHtml(prof)}`;
  }
  return `${backLink()}${staffHtml(role)}<section class="panel account-box">
      <h2>${esc(a.display_name)}</h2>
      ${a.banned ? '<p class="error">Blocked from chat and betting.</p>' : ''}
      <div class="token-row">
        <div><span class="muted small">Tokens</span><b>${fmtTokens(a.tokens)}</b></div>
        <div><span class="muted small">In open bets</span><b>${fmtTokens(a.in_play)}</b></div>
      </div>
      ${a.next_topup ? `<p class="muted small">+250 on ${when(a.next_topup)}</p>` : ''}
      <p><a href="/my-bets/">My bets ›</a></p>
      <p class="muted small">${a.email ? `${esc(a.email)} · ` : ''}<button class="link" data-act="logout">Log out</button></p>
    </section>${profileHtml(prof)}`;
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
    app.innerHTML = backLink() + formsHtml();
    return;
  }
  const [a, role, prof] = await Promise.all([loadAccount(true), roleNow(), loadProfile().catch(() => null)]);
  if (gen !== renderGen) return;
  // Fresh from the confirmation link, with somewhere to go back to.
  if (a && next && sessionStorage.getItem('uosdarts:justConfirmed')) {
    sessionStorage.removeItem('uosdarts:justConfirmed');
    location.replace(next);
    return;
  }
  app.innerHTML = accountHtml(a, session.user.email, role, prof);
}

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'view') { S.view = b.dataset.v; S.sent = null; render(); return; }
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
  if (e.target.id !== 'photo-file' || !e.target.files?.[0]) return;
  const label = e.target.closest('label');
  label.classList.add('busy');
  label.querySelector('span').textContent = 'Sending…';
  try {
    const { data: { session } } = await sb.auth.getSession();
    const blob = await shrink(e.target.files[0]);
    const path = `${session.user.id}/${Date.now()}.jpg`;
    const up = await sb.storage.from('photo-submissions').upload(path, blob, { contentType: 'image/jpeg' });
    // Storage refuses more than a couple waiting, or an account that isn't
    // linked to a player; say so in plain words.
    if (up.error) throw new Error(/row-level|policy|security/i.test(up.error.message) ? 'You can\'t send another one yet. Cancel the one waiting first' : up.error.message);
    // A photo still waiting is replaced, so its file goes.
    const old = (await sb.rpc('my_profile')).data?.photo_request?.path;
    const { error } = await sb.rpc('account_submit_photo', { p_path: path });
    if (error) throw error;
    if (old && old !== path) await sb.storage.from('photo-submissions').remove([old]);
    toast('Profile picture sent for approval', false);
  } catch (err) {
    toast(err.message);
  }
  render();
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
