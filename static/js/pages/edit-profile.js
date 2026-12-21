// Edit Profile: /edit-profile/. Banner and picture (each cropped, and live
// as soon as they're up), linking a player, your display name, bio and
// hometown, and which of pinned cards, badges, favourite players, favourite
// match and fantasy team show on your profile, in your order.

import { sb, esc, toast } from '../db.js';
import { KIND_LABEL, rank } from '../cards.js';
import { cropImage } from '../cropper.js';
import { badgeTile } from '../profile-card.js';

const app = document.getElementById('app');
const SECTIONS = { cards: 'Pinned Cards', badges: 'Badges', players: 'Favourite Players', match: 'Favourite Match', fantasy: 'Fantasy Team' };
let S = { v: null, prof: null, picks: null };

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

// What the form picks from: the cards and badges you have, every match
// you've played, and every player (not doubles pairs).
async function loadPicks(v) {
  const [col, pp, bd, pls] = await Promise.all([
    sb.rpc('card_collection'),
    v.player ? sb.rpc('profile_match_options') : null,
    sb.rpc('profile_badges'),
    sb.from('players').select('id, name').order('name'),
  ]);
  return {
    cards: (col.data ?? []).filter(c => c.copies > 0).sort((x, y) => rank(y.kind) - rank(x.kind) || x.name.localeCompare(y.name)),
    matches: pp?.data ?? [],
    badges: (bd.data ?? []).filter(b => b.count != null),
    players: (pls.data ?? []).filter(x => !x.name.includes(' & ')),
  };
}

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

function sectionBody(k, v) {
  const P = S.picks;
  if (k === 'cards') {
    if (!P.cards.length) return '<p class="muted small">Open some packs first.</p>';
    const pinned = v.cards.map(c => c.id);
    const sel = i => `<select name="card${i}" aria-label="Pinned card ${i + 1}"><option value="">None</option>
      ${P.cards.map(c => `<option value="${esc(c.id)}"${pinned[i] === c.id ? ' selected' : ''}>${esc(c.name)} · ${esc(KIND_LABEL[c.kind] ?? c.kind)}</option>`).join('')}</select>`;
    return `<div class="pf-picks">${[0, 1, 2, 3, 4].map(sel).join('')}</div>`;
  }
  if (k === 'badges') {
    if (!P.badges.length) return '<p class="muted small">No badges yet.</p>';
    // Tap up to three; the number on each says where it goes.
    const pinned = v.badges.map(b => b.key);
    return `<p class="muted small">Tap up to 3</p>
      <input type="hidden" name="badges" value="${esc(pinned.join(','))}">
      <div class="bdg-pick">${P.badges.map(b => {
        const n = pinned.indexOf(b.key);
        return `<button type="button" class="bdg-opt${n >= 0 ? ' on' : ''}" data-badge="${esc(b.key)}" aria-pressed="${n >= 0}">
          ${badgeTile(b)}<span class="bdg-opt-label">${esc(b.label)}</span>${n >= 0 ? `<span class="bdg-opt-n">${n + 1}</span>` : ''}</button>`;
      }).join('')}</div>`;
  }
  if (k === 'players') {
    const pinned = v.players.map(x => x.id);
    const sel = i => `<select name="fav${i}" aria-label="Favourite player ${i + 1}"><option value="">None</option>
      ${P.players.map(x => `<option value="${esc(x.id)}"${pinned[i] === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
    return `<div class="pf-picks">${[0, 1, 2].map(sel).join('')}</div>`;
  }
  if (k === 'match') {
    const cur = v.match?.id ?? '';
    const top = P.matches.filter(m => m.avg != null && TOP_TYPES.has(m.type))
      .sort((a, b) => b.avg - a.avg).slice(0, 5);
    const shown = top.some(m => m.id === cur) ? '' : matchCurrent(v.match, P.matches.find(m => m.id === cur));
    return `<input type="hidden" name="match" value="${esc(cur)}">
      ${shown}
      ${top.length ? `<span class="pf-sub">Top picks</span>
        <div class="fm-list" data-fm-top>${top.map(m => matchRow(m, m.id === cur)).join('')}</div>` : ''}
      ${P.matches.length ? `<button type="button" class="fm-more" data-act="more-matches">Find more games (${P.matches.length})</button>`
        : `<p class="muted small">${v.player ? 'No finished matches yet.' : 'Link your player to pick from your matches.'}</p>`}
      <input name="match_link" placeholder="Or paste a match link" autocapitalize="none" spellcheck="false">`;
  }
  return v.fantasy ? `<p class="muted small">${esc(v.fantasy.name)}</p>` : '<p class="muted small">No fantasy team yet.</p>';
}

// Favourite match. Top picks are your best averages, leaving out games
// against DartBot and doubles; Find more games lists everything.
const MATCH_TYPES = { pc: 'PCs', major: 'Majors', tournament: 'Tournaments', friendly: 'Friendlies', team: 'Team', doubles: 'Doubles', bot: 'DartBot' };
const TOP_TYPES = new Set(['pc', 'major', 'tournament', 'friendly', 'team']);
const day = d => {
  if (!d) return '';
  const t = new Date(d);
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(t.getFullYear() !== new Date().getFullYear() ? { year: '2-digit' } : {}) });
};

// "PC 12 · Final", "Cabin Cup · Group", or just "Friendly".
function matchWhere(m) {
  if (m.type === 'friendly') return 'Friendly';
  if (m.type === 'bot') return 'DartBot';
  if (m.type === 'team' || m.type === 'doubles') return m.event;
  const f = m.from_final;
  const round = m.stage === 'group' ? 'Group' : f === 0 ? 'Final' : f === 1 ? 'Semi-final' : f === 2 ? 'Quarter-final' : f > 2 ? `Last ${2 ** (f + 1)}` : '';
  return round ? `${m.event} · ${round}` : m.event;
}

function matchRow(m, on) {
  const won = m.score_for > m.score_against;
  return `<button type="button" class="fm-row${on ? ' on' : ''}" data-fm="${esc(m.id)}" aria-pressed="${on}">
    <span class="fm-main"><b>v ${esc(m.opponent ?? '?')}</b>
      <small>${esc(matchWhere(m))} · ${day(m.day)}</small></span>
    <span class="fm-score ${won ? 'won' : 'lost'}">${m.score_for ?? 0}–${m.score_against ?? 0}</span>
    <span class="fm-avg">${m.avg != null ? Number(m.avg).toFixed(2) : '–'}<small>avg</small></span>
  </button>`;
}

// The match pinned now, when it isn't one of the top picks.
function matchCurrent(pinned, mine) {
  if (!pinned) return '<div class="fm-current" data-fm-current hidden></div>';
  const row = mine ? matchRow(mine, true)
    : `<div class="fm-row on"><span class="fm-main"><b>${esc(pinned.p1)} v ${esc(pinned.p2)}</b><small>${esc(pinned.event ?? '')}</small></span></div>`;
  return `<div class="fm-current" data-fm-current><span class="pf-sub">Pinned</span>${row}</div>`;
}

// Choosing something in a section shows that section.
function turnOn(el) {
  const box = el?.closest('[data-sec]')?.querySelector('input[name^="show_"]');
  if (box && !box.disabled) box.checked = true;
}

// Picking a match, from the top picks or the full list.
function setMatch(id) {
  const input = app.querySelector('input[name="match"]');
  input.value = input.value === id ? '' : id;
  if (input.value) turnOn(input);
  app.querySelectorAll('[data-fm-top] .fm-row').forEach(b => {
    const on = b.dataset.fm === input.value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const cur = app.querySelector('[data-fm-current]');
  if (cur) {
    const m = S.picks.matches.find(x => x.id === input.value);
    const inTop = !!app.querySelector(`[data-fm-top] [data-fm="${CSS.escape(input.value)}"]`);
    cur.hidden = !m || inTop;
    cur.innerHTML = m && !inTop ? `<span class="pf-sub">Pinned</span>${matchRow(m, true)}` : '';
  }
}

// Every match you've played, filtered by kind of event and searchable.
function openMatches() {
  const all = S.picks.matches;
  const types = Object.keys(MATCH_TYPES).filter(t => all.some(m => m.type === t));
  let type = '', q = '';
  const back = document.createElement('div');
  back.className = 'crop-back';
  back.innerHTML = `<div class="crop-box fm-sheet">
    <div class="bdg-head"><h2>Your matches</h2><button type="button" class="link" data-close>Close</button></div>
    <div class="chips fm-chips"><button type="button" class="chip on" data-type="">All (${all.length})</button>
      ${types.map(t => `<button type="button" class="chip" data-type="${t}">${MATCH_TYPES[t]} (${all.filter(m => m.type === t).length})</button>`).join('')}</div>
    <input type="search" class="fm-search" placeholder="Search opponent or event" autocapitalize="none" spellcheck="false">
    <div class="fm-list fm-all"></div>
  </div>`;
  document.body.append(back);
  const list = back.querySelector('.fm-all');
  const draw = () => {
    const cur = app.querySelector('input[name="match"]').value;
    const rows = all.filter(m => (!type || m.type === type)
      && (!q || `${m.opponent ?? ''} ${m.event}`.toLowerCase().includes(q)));
    let last = '';
    list.innerHTML = rows.length ? rows.map(m => {
      const head = m.season && m.season !== last ? `<span class="pf-sub">${esc(m.season)}</span>` : '';
      last = m.season ?? last;
      return head + matchRow(m, m.id === cur);
    }).join('') : '<p class="muted small">No matches.</p>';
  };
  draw();
  const close = () => { back.remove(); removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', key);
  back.addEventListener('click', e => {
    if (e.target === back || e.target.closest('[data-close]')) { close(); return; }
    const chip = e.target.closest('[data-type]');
    if (chip) {
      type = chip.dataset.type;
      back.querySelectorAll('[data-type]').forEach(c => c.classList.toggle('on', c === chip));
      draw();
      return;
    }
    const row = e.target.closest('[data-fm]');
    if (row) {
      const input = app.querySelector('input[name="match"]');
      if (input.value !== row.dataset.fm) setMatch(row.dataset.fm);
      close();
    }
  });
  back.querySelector('.fm-search').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); draw(); });
}

// Every section is on unless they've turned it off, and picking something
// in one turns it back on. Shown sections first in their order, then the
// ones they've turned off.
function sectionsHtml(v) {
  const on = (v.sections ?? []).filter(k => SECTIONS[k]);
  const order = [...on, ...Object.keys(SECTIONS).filter(k => !on.includes(k))];
  return `<ol class="pf-secs">${order.map(k => `<li class="pf-sec-edit" data-sec="${k}">
      <div class="pf-sec-top">
        <label class="pf-toggle"><input type="checkbox" name="show_${k}"${on.includes(k) ? ' checked' : ''}${k === 'fantasy' && !v.fantasy ? ' disabled' : ''}> <b>${SECTIONS[k]}</b></label>
        <span class="pf-move"><button type="button" class="link" data-move="-1" aria-label="Move up">↑</button><button type="button" class="link" data-move="1" aria-label="Move down">↓</button></span>
      </div>
      <div class="pf-sec-body">${sectionBody(k, v)}</div>
    </li>`).join('')}</ol>`;
}

function editHtml(v, prof) {
  const real = v.player?.name ?? '';
  return `<p><a href="/account/">‹ My Profile</a></p>
  <section class="panel pf-edit">
    <h1>Edit Profile</h1>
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
      <label>Display name <input name="title" maxlength="40" value="${esc(v.title ?? '')}" placeholder="${esc(real || v.name)}"></label>
      ${real ? `<p class="muted small pf-under">${esc(real)} shows under it</p>` : ''}
      <label>Bio <textarea name="bio" maxlength="200" rows="3">${esc(v.bio ?? '')}</textarea></label>
      <label>Hometown <input name="hometown" maxlength="40" value="${esc(v.hometown ?? '')}"></label>
      <div class="pf-field"><span class="pf-label">Sections</span>${sectionsHtml(v)}</div>
      <div class="pf-row"><button class="primary">Save</button><a href="/account/">Cancel</a></div>
    </form>
  </section>`;
}

async function load() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/edit-profile/'); return; }
  const [{ data: v }, prof] = await Promise.all([sb.rpc('profile_view'), loadProfile().catch(() => null)]);
  if (!v) { app.innerHTML = '<p class="muted">Confirm your email first.</p>'; return; }
  S.v = v; S.prof = prof;
  S.picks ??= await loadPicks(v).catch(() => ({ cards: [], matches: [] }));
  // Keep what's typed if this is a redraw after a picture upload.
  const f = app.querySelector('#f-profile');
  const kept = f ? Object.fromEntries(['title', 'bio', 'hometown'].map(n => [n, f.elements[n].value])) : null;
  app.innerHTML = editHtml(v, prof);
  if (kept) for (const [n, val] of Object.entries(kept)) app.querySelector('#f-profile').elements[n].value = val;
}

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
  // The site shows it in place of their player photo: load it afresh.
  try { sessionStorage.removeItem('uosdarts:player-photos'); } catch { /* private mode */ }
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

// Badge picker: tapping adds a badge to the end, tapping again takes it off.
function pickBadge(btn) {
  const input = app.querySelector('input[name="badges"]');
  let keys = input.value ? input.value.split(',') : [];
  const k = btn.dataset.badge;
  if (keys.includes(k)) keys = keys.filter(x => x !== k);
  else if (keys.length < 3) keys.push(k);
  else { toast('Show up to 3 badges'); return; }
  input.value = keys.join(',');
  if (keys.length) turnOn(input);
  app.querySelectorAll('.bdg-opt').forEach(b => {
    const n = keys.indexOf(b.dataset.badge);
    b.classList.toggle('on', n >= 0);
    b.setAttribute('aria-pressed', String(n >= 0));
    b.querySelector('.bdg-opt-n')?.remove();
    if (n >= 0) b.insertAdjacentHTML('beforeend', `<span class="bdg-opt-n">${n + 1}</span>`);
  });
}

app.addEventListener('click', async e => {
  const pick = e.target.closest('[data-badge]');
  if (pick) { pickBadge(pick); return; }
  const fm = e.target.closest('[data-fm]');
  if (fm) { setMatch(fm.dataset.fm); return; }
  const mv = e.target.closest('[data-move]');
  if (mv) {
    const li = mv.closest('li');
    const to = Number(mv.dataset.move) < 0 ? li.previousElementSibling : li.nextElementSibling?.nextElementSibling;
    if (Number(mv.dataset.move) < 0 && to) li.parentNode.insertBefore(li, to);
    else if (Number(mv.dataset.move) > 0 && li.nextElementSibling) li.parentNode.insertBefore(li, to ?? null);
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'more-matches') {
    openMatches();
  } else if (act === 'avatar-off') {
    try { await setAvatar(null); toast('Picture removed', false); } catch (err) { toast(err.message); }
    load();
  } else if (act === 'banner-off') {
    try { await setBanner(null); toast('Banner removed', false); } catch (err) { toast(err.message); }
    load();
  } else if (act === 'request-link') {
    const id = app.querySelector('#link-player')?.value;
    if (!id) { toast('Pick a player'); return; }
    b.disabled = true;
    const { error } = await sb.rpc('account_request_link', { p_player: id });
    toast(error ? error.message : 'Request sent', !!error);
    load();
  } else if (act === 'cancel-link') {
    await sb.rpc('account_cancel_link');
    load();
  } else if (act === 'cancel-photo') {
    const { data: path } = await sb.rpc('account_cancel_photo');
    if (path) await sb.storage.from('photo-submissions').remove([path]);
    load();
  }
});

app.addEventListener('change', async e => {
  const input = e.target;
  if ((input.matches('select') || input.name === 'match_link') && input.value) turnOn(input);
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
  load();
});

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button.primary');
  const v = n => f.elements[n]?.value?.trim() ?? '';
  btn.disabled = true;
  try {
    const link = v('match_link');
    const match = link ? matchId(link) : (v('match') || null);
    if (link && !match) throw new Error('That doesn\'t look like a match link');
    const cards = [0, 1, 2, 3, 4].map(i => v(`card${i}`)).filter(Boolean);
    const badges = v('badges').split(',').filter(Boolean);
    const favs = [0, 1, 2].map(i => v(`fav${i}`)).filter(Boolean);
    const secs = [...f.querySelectorAll('[data-sec]')].map(li => li.dataset.sec);
    const sections = secs.filter(k => f.elements[`show_${k}`]?.checked);
    // Only the ones they've unticked are hidden. Fantasy is greyed out with
    // no team, so it isn't hidden for when they make one.
    const hidden = secs.filter(k => !f.elements[`show_${k}`]?.checked && !f.elements[`show_${k}`]?.disabled);
    const results = await Promise.all([
      sb.rpc('profile_save', { p_bio: f.elements.bio.value, p_hometown: v('hometown'), p_title: v('title'), p_sections: sections }),
      sb.rpc('profile_hide_sections', { p_hidden: hidden }),
      f.elements.card0 ? sb.rpc('profile_pin_cards', { p_cards: cards }) : { error: null },
      sb.rpc('profile_pin_match', { p_match: match }),
      f.elements.badges ? sb.rpc('profile_pin_badges', { p_badges: badges }) : { error: null },
      sb.rpc('profile_pin_players', { p_players: favs }),
    ]);
    const err = results.find(r => r.error)?.error;
    if (err) throw err;
    toast('Profile saved', false);
    location.href = '/account/';
  } catch (err) {
    toast(err.message ?? String(err));
    btn.disabled = false;
  }
});

load().catch(err => { app.innerHTML = `<p class="error">${esc(err.message ?? String(err))}</p>`; });
