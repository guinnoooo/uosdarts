import { sb, esc, qs, showLoadError, toast } from '../db.js';

// The UoS Premier League. Players sit in groups and play everyone else in
// their group once, best of 8, so a game can be drawn: 2 points a win, 1 a
// draw. Each game has a week as a guide only. The top 3 in each group go to
// finals night, with the winner of 4th v 5th. Only admins see a league until
// it's made public; everyone else gets "coming soon". Every change goes
// through the pl_admin_ functions, which check the rules again.

const app = document.getElementById('app');
const AUTO = 3;                 // straight through to finals night
const S = {
  tab: 'table', show: 'mine', isAdmin: false, me: null,
  leagues: [], view: null, players: [], editing: null,
};
const GROUPS = n => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
const nameOf = id => S.view.entries.find(e => e.player_id === id)?.name ?? S.players.find(p => p.id === id)?.name ?? 'Someone';
const played = f => f.home_legs != null;
const fmtDay = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function weekStart(w) {
  const s = S.view.league.starts_on;
  if (!s || !w) return null;
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() + 7 * (w - 1));
  return d;
}

// Points, then leg difference, then legs won, then whoever won when they met.
function standings(g) {
  const rows = new Map(S.view.entries.filter(e => e.group_label === g)
    .map(e => [e.player_id, { id: e.player_id, name: e.name, P: 0, W: 0, D: 0, L: 0, LF: 0, LA: 0, Pts: 0 }]));
  const games = S.view.fixtures.filter(f => f.stage === 'group' && f.group_label === g && played(f));
  for (const f of games) {
    const h = rows.get(f.home_id), a = rows.get(f.away_id);
    if (!h || !a) continue;
    h.P++; a.P++;
    h.LF += f.home_legs; h.LA += f.away_legs; a.LF += f.away_legs; a.LA += f.home_legs;
    if (f.home_legs > f.away_legs) { h.W++; a.L++; h.Pts += 2; }
    else if (f.home_legs < f.away_legs) { a.W++; h.L++; a.Pts += 2; }
    else { h.D++; a.D++; h.Pts++; a.Pts++; }
  }
  const met = (x, y) => {
    const f = games.find(m => (m.home_id === x.id && m.away_id === y.id) || (m.home_id === y.id && m.away_id === x.id));
    if (!f || f.home_legs === f.away_legs) return 0;
    const xWon = (f.home_id === x.id) === (f.home_legs > f.away_legs);
    return xWon ? -1 : 1;
  };
  return [...rows.values()].sort((x, y) => y.Pts - x.Pts || (y.LF - y.LA) - (x.LF - x.LA) || y.LF - x.LF || met(x, y) || x.name.localeCompare(y.name));
}

// ------------------------------------------------------------ loading

async function load() {
  try {
    const { data: { session } } = await sb.auth.getSession();
    const signedIn = !!session && !session.user.is_anonymous;
    const [role, me, list] = await Promise.all([
      signedIn ? sb.rpc('my_admin_role') : { data: null },
      signedIn ? sb.rpc('my_account') : { data: null },
      sb.rpc('pl_list'),
    ]);
    if (list.error) throw list.error;
    S.isAdmin = !!role.data;
    S.me = me.data?.player_id ?? null;
    S.leagues = list.data ?? [];
    if (!S.leagues.length) { S.view = null; S.isAdmin ? drawCreate() : drawSoon(); return; }
    const id = S.leagues.some(l => l.id === qs('id')) ? qs('id') : S.leagues[0].id;
    const [v, ps] = await Promise.all([
      sb.rpc('pl_view', { p_league: id }),
      S.isAdmin && !S.players.length ? sb.from('players').select('id, name, is_team').order('name') : { data: null },
    ]);
    if (v.error) throw v.error;
    if (ps.data) S.players = ps.data.filter(p => !p.is_team);
    S.view = v.data;
    if (!S.view) { drawSoon(); return; }
    if (S.show === 'mine' && !mine()) S.show = 'all';
    draw();
  } catch (e) { showLoadError(app, e); }
}

// After an admin change: run it, say what went wrong if anything, reload.
async function act(call, done) {
  const { error } = await call;
  if (error) { toast(error.message); return false; }
  if (done) toast(done, false);
  await load();
  return true;
}

// The player whose games "My games" shows: theirs if their account is linked
// to someone in the league, or whoever they last picked.
function mine() {
  const ids = new Set(S.view.entries.map(e => e.player_id));
  if (S.me && ids.has(S.me)) return S.me;
  try { const k = localStorage.getItem('pl-who'); if (ids.has(k)) return k; } catch { }
  return null;
}

// ------------------------------------------------------------ pages

function drawSoon() {
  app.innerHTML = `<section class="pl-soon">
    <p class="pl-kicker">UoS Darts</p>
    <h1>Premier League</h1>
    <p class="pl-soon-tag">Coming soon</p>
    <p class="muted">A league running from January to April. Players are split into groups and play one best of 8 a week, with the best going through to a finals night.</p>
  </section>`;
}

function drawCreate(extra = '') {
  app.innerHTML = `<div class="page-head"><h1>Premier League</h1></div>
    ${extra}
    <section class="panel pl-create">
      <h2>Set up a league</h2>
      <p class="muted small">Only admins can see it until you choose to show it to everyone.</p>
      <label>Name <input data-c="name" value="UoS Premier League"></label>
      <label>Season <input data-c="season" value="2026/27"></label>
      <label>First week starts <input type="date" data-c="starts"></label>
      <label>Groups <input type="number" min="1" max="8" value="4" data-c="groups"></label>
      <button class="primary" data-create>Create</button>
    </section>`;
  app.querySelector('[data-create]').addEventListener('click', async e => {
    const v = k => app.querySelector(`[data-c="${k}"]`).value;
    e.currentTarget.disabled = true;
    const { data, error } = await sb.rpc('pl_admin_create', { p_name: v('name'), p_season: v('season'), p_starts_on: v('starts') || null, p_group_count: Number(v('groups')) || 4 });
    if (error) { toast(error.message); e.currentTarget.disabled = false; return; }
    history.replaceState(null, '', `?id=${data}`);
    S.tab = 'manage';
    load();
  });
}

function draw() {
  const l = S.view.league;
  const tabs = [['table', 'Table'], ['fixtures', 'Games'], ['finals', 'Finals night'], ...(S.isAdmin ? [['manage', 'Manage']] : [])];
  if (!tabs.some(([k]) => k === S.tab)) S.tab = 'table';
  const y = window.scrollY;
  app.innerHTML = `
    ${S.isAdmin && !l.is_public ? '<p class="pl-admin-note">Only admins can see this. Everyone else sees a "coming soon" page until you show it to everyone in Manage.</p>' : ''}
    <div class="page-head pl-head">
      <h1>${esc(l.name)}</h1>
      <p class="muted">${esc(l.season)}${l.starts_on ? ` · starts w/c ${fmtDay(`${l.starts_on}T12:00:00`)}` : ''} · best of 8 · win 2, draw 1</p>
      ${S.leagues.length > 1 ? `<select class="pl-pick" data-league aria-label="League">${S.leagues.map(x => `<option value="${x.id}"${x.id === l.id ? ' selected' : ''}>${esc(x.name)} (${esc(x.season)})</option>`).join('')}</select>` : ''}
    </div>
    <nav class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" class="${S.tab === k ? 'active' : ''}" aria-selected="${S.tab === k}" data-tab="${k}">${t}</button>`).join('')}</nav>
    <div class="pl-body">${{ table: tableTab, fixtures: gamesTab, finals: finalsTab, manage: manageTab }[S.tab]()}</div>`;
  window.scrollTo(0, y);
  app.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; S.editing = null; draw(); }));
  app.querySelector('[data-league]')?.addEventListener('change', e => { history.replaceState(null, '', `?id=${e.target.value}`); load(); });
  ({ table: () => {}, fixtures: wireGames, finals: wireResults, manage: wireManage })[S.tab]();
}

// ------------------------------------------------------------ table

function tableTab() {
  const groups = GROUPS(S.view.league.group_count).filter(g => S.view.entries.some(e => e.group_label === g));
  if (!groups.length) return '<p class="muted">No players yet.</p>';
  const you = mine();
  return `<div class="pl-groups">${groups.map(g => `<section class="pl-group">
      <h2>Group ${g}</h2>
      <table class="standings pl-table"><thead><tr><th></th><th class="l">Player</th><th>P</th><th>W</th><th>D</th><th>L</th><th>+/-</th><th>Pts</th></tr></thead>
      <tbody>${standings(g).map((r, i) => `<tr class="${i < AUTO ? 'qualify' : i < AUTO + 2 ? 'playoff' : ''}${r.id === you ? ' me' : ''}">
        <td>${i + 1}</td><td class="l">${esc(r.name)}</td><td>${r.P}</td><td>${r.W}</td><td>${r.D}</td><td>${r.L}</td>
        <td>${r.LF - r.LA > 0 ? '+' : ''}${r.LF - r.LA}</td><td><b>${r.Pts}</b></td></tr>`).join('')}</tbody></table>
    </section>`).join('')}</div>
    <p class="pl-key"><span class="pl-dot q"></span>Top ${AUTO} go to finals night <span class="pl-dot p"></span>4th and 5th play off for one more place</p>`;
}

// ------------------------------------------------------------ games

function fixtureRow(f) {
  const done = played(f);
  const win = done && f.home_legs !== f.away_legs ? (f.home_legs > f.away_legs ? 'h' : 'a') : '';
  const edit = S.isAdmin && S.editing === f.id;
  return `<div class="pl-game${done ? ' done' : ''}${edit ? ' editing' : ''}">
    <span class="pl-side h${win === 'h' ? ' win' : ''}">${esc(nameOf(f.home_id))}${f.home_avg ? `<small>${Number(f.home_avg).toFixed(2)}</small>` : ''}</span>
    <span class="pl-score">${done ? `${f.home_legs}<i>–</i>${f.away_legs}` : 'v'}</span>
    <span class="pl-side a${win === 'a' ? ' win' : ''}">${esc(nameOf(f.away_id))}${f.away_avg ? `<small>${Number(f.away_avg).toFixed(2)}</small>` : ''}</span>
    ${done && f.played_on ? `<span class="pl-when">${fmtDay(`${f.played_on}T12:00:00`)}</span>` : ''}
    ${S.isAdmin && !edit ? `<button class="link pl-edit" data-edit="${f.id}">${done ? 'Edit' : 'Result'}</button>` : ''}
    ${edit ? `<div class="pl-result">
      <label>${esc(nameOf(f.home_id))} <input type="number" min="0" max="8" data-r="hl" value="${f.home_legs ?? ''}"></label>
      <label>${esc(nameOf(f.away_id))} <input type="number" min="0" max="8" data-r="al" value="${f.away_legs ?? ''}"></label>
      <label>Average <input type="number" step="0.01" min="0" data-r="ha" value="${f.home_avg ?? ''}" placeholder="optional"></label>
      <label>Average <input type="number" step="0.01" min="0" data-r="aa" value="${f.away_avg ?? ''}" placeholder="optional"></label>
      <label>Played <input type="date" data-r="on" value="${f.played_on ?? new Date().toISOString().slice(0, 10)}"></label>
      <p class="muted small">${f.stage === 'group' ? 'Best of 8: the legs add up to 8, and 4–4 is a draw.' : 'A play-off needs a winner.'}</p>
      <div class="pl-result-btns"><button class="primary" data-save="${f.id}">Save</button>${done ? `<button data-clear="${f.id}">Clear result</button>` : ''}<button data-cancel>Cancel</button></div>
    </div>` : ''}
  </div>`;
}

function gamesTab() {
  const groups = GROUPS(S.view.league.group_count);
  const you = mine();
  const pick = S.show;
  const list = S.view.fixtures.filter(f => f.stage === 'group').filter(f =>
    pick === 'all' ? true : pick === 'mine' ? you && (f.home_id === you || f.away_id === you) : f.group_label === pick);
  if (!S.view.fixtures.some(f => f.stage === 'group')) return '<p class="muted">The games haven\'t been drawn yet.</p>';
  const weeks = [...new Set(list.map(f => f.week ?? 0))].sort((a, b) => (a || 99) - (b || 99));
  const done = list.filter(played).length;
  return `<div class="pl-filter">
      <select data-show aria-label="Whose games">
        <option value="mine"${pick === 'mine' ? ' selected' : ''}>${you ? `${esc(nameOf(you))}'s games` : 'My games'}</option>
        <option value="all"${pick === 'all' ? ' selected' : ''}>Every game</option>
        ${groups.map(g => `<option value="${g}"${pick === g ? ' selected' : ''}>Group ${g}</option>`).join('')}
      </select>
      ${pick === 'mine' ? `<select data-who aria-label="Player"><option value="">Pick a player</option>${S.view.entries.map(e => `<option value="${e.player_id}"${e.player_id === you ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select>` : ''}
    </div>
    <p class="muted small pl-guide">Each game has a week as a guide. Play them whenever suits you both, a few in one night is fine.${list.length ? ` ${done} of ${list.length} played.` : ''}</p>
    ${pick === 'mine' && !you ? '<p class="muted">Pick a player to see their games.</p>' : weeks.map(w => {
      const games = list.filter(f => (f.week ?? 0) === w);
      const d = weekStart(w);
      return `<section class="pl-week"><h3>${w ? `Week ${w}` : 'To arrange'}${d ? ` <span class="muted">w/c ${fmtDay(d)}</span>` : ''}</h3>
        ${pick === 'all' ? groups.filter(g => games.some(f => f.group_label === g)).map(g => `<p class="pl-week-group">Group ${g}</p>${games.filter(f => f.group_label === g).map(fixtureRow).join('')}`).join('') : games.map(fixtureRow).join('')}
      </section>`;
    }).join('')}`;
}

function wireGames() {
  app.querySelector('[data-show]')?.addEventListener('change', e => { S.show = e.target.value; S.editing = null; draw(); });
  app.querySelector('[data-who]')?.addEventListener('change', e => {
    try { localStorage.setItem('pl-who', e.target.value); } catch { }
    draw();
  });
  wireResults();
}

function wireResults() {
  app.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => { S.editing = Number(b.dataset.edit); draw(); }));
  app.querySelector('[data-cancel]')?.addEventListener('click', () => { S.editing = null; draw(); });
  app.querySelector('[data-save]')?.addEventListener('click', async e => {
    const box = e.currentTarget.closest('.pl-result');
    const v = k => box.querySelector(`[data-r="${k}"]`).value;
    const num = x => (x === '' ? null : Number(x));
    if (v('hl') === '' || v('al') === '') { toast('Fill in both scores'); return; }
    e.currentTarget.disabled = true;
    const ok = await act(sb.rpc('pl_admin_set_result', {
      p_fixture: S.editing, p_home_legs: num(v('hl')), p_away_legs: num(v('al')),
      p_home_avg: num(v('ha')), p_away_avg: num(v('aa')), p_played_on: v('on') || null,
    }), 'Result saved');
    if (ok) { S.editing = null; draw(); } else e.currentTarget.disabled = false;
  });
  app.querySelector('[data-clear]')?.addEventListener('click', async e => {
    if (!confirm('Clear this result?')) return;
    const id = Number(e.currentTarget.dataset.clear);
    if (await act(sb.rpc('pl_admin_set_result', { p_fixture: id, p_home_legs: null, p_away_legs: null }), 'Result cleared')) { S.editing = null; draw(); }
  });
}

// ------------------------------------------------------------ finals night

// With four groups the last 16 is drawn so that each group has one player in
// each quarter: group-mates can't meet before the semi-finals.
const LAST16 = [['A1', 'PD'], ['B2', 'C3'], ['C1', 'PB'], ['D2', 'A3'], ['B1', 'PC'], ['A2', 'D3'], ['D1', 'PA'], ['C2', 'B3']];

function finalsTab() {
  const l = S.view.league;
  const groups = GROUPS(l.group_count).filter(g => S.view.entries.some(e => e.group_label === g));
  if (!groups.length) return '<p class="muted">No players yet.</p>';
  const tables = Object.fromEntries(groups.map(g => [g, standings(g)]));
  const posName = (g, n) => tables[g]?.[n - 1]?.name ?? `${g}${n}`;
  const po = g => S.view.fixtures.find(f => f.stage === 'playoff' && f.group_label === g);
  const poWinner = g => {
    const f = po(g);
    if (f && played(f)) return nameOf(f.home_legs > f.away_legs ? f.home_id : f.away_id);
    return `Group ${g} play-off winner`;
  };
  const slot = k => (k[0] === 'P' ? poWinner(k[1]) : posName(k[0], Number(k[1])));
  const label = k => (k[0] === 'P' ? `${k[1]} play-off` : `${k[0]}${k[1]}`);
  const when = l.finals_at ? new Date(l.finals_at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : null;
  return `<p class="pl-finals-when">${when ? `<b>${esc(when)}</b>` : 'Date to be confirmed'}${l.finals_venue ? ` · ${esc(l.finals_venue)}` : ''}</p>
    <p class="muted small">Provisional: drawn from the tables as they stand, and it changes as results come in.</p>
    <section class="pl-po"><h2>Play-offs</h2>
      <div class="pl-po-list">${groups.map(g => {
        const f = po(g);
        if (f) return `<div class="pl-po-row"><span class="pl-po-g">Group ${g}</span>${fixtureRow(f)}</div>`;
        return `<div class="pl-po-row"><span class="pl-po-g">Group ${g}</span><div class="pl-game"><span class="pl-side h">${esc(posName(g, 4))}</span><span class="pl-score">v</span><span class="pl-side a">${esc(posName(g, 5))}</span></div></div>`;
      }).join('')}</div>
    </section>
    <section class="pl-l16"><h2>Last 16</h2>
      ${l.group_count === 4 ? `<div class="pl-l16-grid">${LAST16.map(([a, b], i) => `<div class="pl-l16-match${i % 2 ? '' : ' first'}">
          <div><span class="pl-pos">${label(a)}</span>${esc(slot(a))}</div>
          <div><span class="pl-pos">${label(b)}</span>${esc(slot(b))}</div>
        </div>`).join('')}</div>`
      : `<ul class="pl-qualified">${groups.flatMap(g => [...Array(AUTO)].map((_, i) => `<li><span class="pl-pos">${g}${i + 1}</span>${esc(posName(g, i + 1))}</li>`).concat(`<li><span class="pl-pos">${g} play-off</span>${esc(poWinner(g))}</li>`)).join('')}</ul>`}
    </section>`;
}

// ------------------------------------------------------------ manage (admins)

function manageTab() {
  const l = S.view.league;
  const groups = GROUPS(l.group_count);
  const playedBy = id => S.view.fixtures.some(f => played(f) && (f.home_id === id || f.away_id === id));
  const hasGames = id => S.view.fixtures.some(f => f.home_id === id || f.away_id === id);
  const inLeague = new Set(S.view.entries.map(e => e.player_id));
  const free = S.players.filter(p => !inLeague.has(p.id));
  const opts = list => list.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const groupGames = S.view.fixtures.filter(f => f.stage === 'group');
  const weeks = Math.max(0, ...groupGames.map(f => f.week ?? 0));
  const local = at => { if (!at) return ''; const d = new Date(at); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  return `<section class="panel pl-manage">
      <h2>Settings</h2>
      <div class="pl-form">
        <label>Name <input data-s="name" value="${esc(l.name)}"></label>
        <label>Season <input data-s="season" value="${esc(l.season)}"></label>
        <label>First week starts <input type="date" data-s="starts_on" value="${l.starts_on ?? ''}"></label>
        <label>Groups <input type="number" min="1" max="8" data-s="group_count" value="${l.group_count}"></label>
        <label>Finals night <input type="datetime-local" data-s="finals_at" value="${local(l.finals_at)}"></label>
        <label>Finals venue <input data-s="finals_venue" value="${esc(l.finals_venue ?? '')}"></label>
      </div>
      <label class="pl-check"><input type="checkbox" data-s="is_public"${l.is_public ? ' checked' : ''}> Show it to everyone (otherwise they see "coming soon")</label>
      <button class="primary" data-save-settings>Save settings</button>
    </section>
    <section class="panel pl-manage">
      <h2>Players <span class="muted small">${S.view.entries.length}</span></h2>
      <div class="pl-add">
        <select data-add-player><option value="">Add a player…</option>${opts(free)}</select>
        <select data-add-group>${groups.map(g => `<option>${g}</option>`).join('')}</select>
        <button data-add>Add</button>
      </div>
      <p class="muted small">Players can be moved between groups until they have games, and removed or replaced until they've played one. Someone added to a group that already has its games gets a game against everyone there, under "To arrange".</p>
      ${groups.map(g => {
        const es = S.view.entries.filter(e => e.group_label === g);
        return `<h3 class="pl-mg">Group ${g} <span class="muted small">${es.length}</span></h3>
          ${es.length ? es.map(e => {
            const locked = playedBy(e.player_id);
            return `<div class="pl-entry" data-entry="${e.player_id}">
              <span class="pl-entry-name">${esc(e.name)}${locked ? ' <span class="muted small">has played</span>' : ''}</span>
              <select data-move aria-label="Group"${hasGames(e.player_id) ? ' disabled title="Has games: remake the schedule or remove and add them again"' : ''}>${groups.map(x => `<option${x === g ? ' selected' : ''}>${x}</option>`).join('')}</select>
              ${locked ? '' : `<select data-replace aria-label="Replace with"><option value="">Replace with…</option>${opts(free)}</select>
              <button class="link" data-remove>Remove</button>`}
            </div>`;
          }).join('') : '<p class="muted small">Nobody yet.</p>'}`;
      }).join('')}
    </section>
    <section class="panel pl-manage">
      <h2>Schedule</h2>
      <p class="muted small">${groupGames.length ? `${groupGames.length} games over ${weeks} week${weeks === 1 ? '' : 's'}.` : 'No games yet.'} Everyone plays everyone in their group once, one game a week, in a random order. It can be remade until a group game has a result.</p>
      <button data-schedule${groupGames.some(played) ? ' disabled' : ''}>${groupGames.length ? 'Remake the schedule' : 'Make the schedule'}</button>
    </section>
    <section class="panel pl-manage">
      <h2>Play-offs</h2>
      <p class="muted small">Sets 4th v 5th in a group from the table as it stands now. Do it once the group's games are done.</p>
      <div class="pl-po-btns">${groups.map(g => {
        const t = standings(g);
        const f = S.view.fixtures.find(x => x.stage === 'playoff' && x.group_label === g);
        return `<div><b>Group ${g}</b> ${f ? `<span class="muted small">${esc(nameOf(f.home_id))} v ${esc(nameOf(f.away_id))}</span>` : ''}
          <button data-po="${g}"${t.length < 5 || (f && played(f)) ? ' disabled' : ''}>${f ? 'Reset from table' : 'Set from table'}</button></div>`;
      }).join('')}</div>
    </section>
    <section class="panel pl-manage">
      <h2>Other leagues</h2>
      <button data-new>Set up another league</button>
      <button class="link danger" data-delete>Delete this league</button>
    </section>`;
}

function wireManage() {
  const l = S.view.league;
  app.querySelector('[data-save-settings]').addEventListener('click', () => {
    const v = k => app.querySelector(`[data-s="${k}"]`);
    act(sb.rpc('pl_admin_update', {
      p_league: l.id, p_patch: {
        name: v('name').value, season: v('season').value, starts_on: v('starts_on').value || null,
        group_count: Number(v('group_count').value), is_public: v('is_public').checked,
        finals_at: v('finals_at').value ? new Date(v('finals_at').value).toISOString() : null, finals_venue: v('finals_venue').value,
      },
    }), 'Saved');
  });
  app.querySelector('[data-add]').addEventListener('click', () => {
    const p = app.querySelector('[data-add-player]').value;
    if (!p) { toast('Pick a player'); return; }
    act(sb.rpc('pl_admin_add_player', { p_league: l.id, p_player: p, p_group: app.querySelector('[data-add-group]').value }), 'Added');
  });
  app.querySelectorAll('[data-entry]').forEach(row => {
    const id = row.dataset.entry;
    row.querySelector('[data-move]').addEventListener('change', e => act(sb.rpc('pl_admin_set_group', { p_league: l.id, p_player: id, p_group: e.target.value }), 'Moved'));
    row.querySelector('[data-replace]')?.addEventListener('change', e => {
      const to = e.target.value;
      if (!to) return;
      if (!confirm(`Replace ${nameOf(id)} with ${nameOf(to)}? ${nameOf(to)} takes over all their games.`)) { e.target.value = ''; return; }
      act(sb.rpc('pl_admin_replace_player', { p_league: l.id, p_old: id, p_new: to }), 'Replaced');
    });
    row.querySelector('[data-remove]')?.addEventListener('click', () => {
      if (!confirm(`Remove ${nameOf(id)}? Their games go too.`)) return;
      act(sb.rpc('pl_admin_remove_player', { p_league: l.id, p_player: id }), 'Removed');
    });
  });
  app.querySelector('[data-schedule]').addEventListener('click', async () => {
    const has = S.view.fixtures.some(f => f.stage === 'group');
    if (has && !confirm('Remake the schedule? Every group game is drawn again.')) return;
    const { data, error } = await sb.rpc('pl_admin_schedule', { p_league: l.id });
    if (error) { toast(error.message); return; }
    toast(`${data} games scheduled`, false);
    load();
  });
  app.querySelectorAll('[data-po]').forEach(b => b.addEventListener('click', () => {
    const t = standings(b.dataset.po);
    if (t.length < 5) return;
    if (!confirm(`Group ${b.dataset.po} play-off: ${t[3].name} v ${t[4].name}?`)) return;
    act(sb.rpc('pl_admin_set_playoff', { p_league: l.id, p_group: b.dataset.po, p_home: t[3].id, p_away: t[4].id }), 'Play-off set');
  }));
  app.querySelector('[data-new]').addEventListener('click', () => {
    drawCreate(`<p><button class="link" data-back>‹ Back to ${esc(l.name)}</button></p>`);
    app.querySelector('[data-back]').addEventListener('click', draw);
  });
  app.querySelector('[data-delete]').addEventListener('click', async () => {
    if (!confirm(`Delete ${l.name}, with all its players and games? This can't be undone.`)) return;
    const { error } = await sb.rpc('pl_admin_delete', { p_league: l.id });
    if (error) { toast(error.message); return; }
    history.replaceState(null, '', location.pathname);
    toast('Deleted', false);
    S.tab = 'table';
    load();
  });
}

load();
