import { sb, showLoadError, esc, toast, fmtDate, matchLabel, toUsername, MATCH_SELECT } from '../db.js';
import { roundRobin, allocateGroups, buildBracket, standings, bracketPlan, roundName } from '../fixtures.js';

const app = document.getElementById('app');
// Which collapsible boxes are open is remembered on this device.
const KEPT_KEY = 'uosdarts:adminFolds';
let kept = new Map();
try { kept = new Map(Object.entries(JSON.parse(localStorage.getItem(KEPT_KEY) || '{}'))); } catch { /* private mode */ }
const S = { kept, role: null, players: [], tournaments: [], sel: null, entrants: [], matches: [], entrantsOpen: false, advOpen: { create: false, manage: false }, picked: null, archiveOpen: false, allPlayersOpen: false, playerFilter: '', pcsAll: false, editMatch: null,
  editLegs: null };                   // advanced settings on the manage panel

// The new-player profile form, while it's open: { name } prefilled from the
// search box. Opening it is followed by a refresh that redraws the panel, so
// rather than focus once (and lose it to the redraw) the cursor is put in the
// form on any redraw in the first couple of seconds after it opens.
S.newPlayer = null;
S.focusNewPlayerUntil = 0;

const check = r => { if (r.error) throw r.error; return r.data; };

// ---------------------------------------------------------------- auth

async function initInner() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.is_anonymous) { location.replace('/account/?next=/admin/'); return; }
  const { data } = await sb.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (!data) {
    app.innerHTML = `<div class="panel"><p>You're not an admin.</p>
      <div class="row"><a href="/">Back to the public site</a><button id="signout-2">Sign in as someone else</button></div></div>`;
    document.getElementById('signout-2').addEventListener('click', async () => {
      await sb.auth.signOut();
      location.reload();
    });
    return;
  }
  S.role = (await sb.rpc('my_admin_role')).data ?? 'admin';
  await refresh();
}

async function signOut() {
  await sb.auth.signOut();
  location.reload();
}

// ---------------------------------------------------------------- data

// Everything is fetched at once rather than one request after another, so an
// action on a phone isn't kept waiting on six round trips in a row. The
// purge of anything deleted over 24 hours ago runs first, so the list
// doesn't show what it's about to clear.
async function refresh() {
  await sb.rpc('admin_purge_expired');
  const selId = S.sel?.id;
  const [players, acc, tournaments, entrants, matches] = await Promise.all([
    sb.from('players').select('*').order('name'),
    sb.rpc('admin_list_accounts'),
    sb.from('tournaments')
      .select('*, champion:players!tournaments_champion_id_fkey(id,name)')
      .order('starts_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    selId ? sb.from('tournament_players').select('*, players(id,name)').eq('tournament_id', selId) : null,
    selId ? sb.from('matches').select(MATCH_SELECT).eq('tournament_id', selId)
      .order('stage').order('round').order('slot') : null,
  ]);
  S.players = check(players);
  S.accounts = acc.error ? null : acc.data ?? [];
  S.tournaments = check(tournaments);
  S.sel = selId ? S.tournaments.find(t => t.id === selId) ?? null : null;
  if (S.sel) {
    S.entrants = check(entrants);
    S.matches = check(matches);
  }
  render();
}

// A box that's closed until you need it, and stays how you left it when the
// page redraws.
function fold(key, title, body, { open = false, force = false } = {}) {
  const isOpen = force || (S.kept.has(key) ? S.kept.get(key) : open);
  return `<details class="fold-box" data-keep="${key}"${isOpen ? ' open' : ''}><summary>${title}</summary>
    <div class="fold-body">${body}</div></details>`;
}

// ---------------------------------------------------------------- advanced settings

// How many players reach the knockout. For groups that's the qualifiers,
// not the whole entry list.
function koFieldSize(format, players, groupCount, advancePerGroup) {
  if (format === 'groups') return 0;
  if (format === 'groups_knockout') return Math.max(0, groupCount * advancePerGroup);
  return players;
}

// What each format means, shown under the format picker.
const FORMAT_HELP = {
  knockout: 'Lose and you\'re out. The last player standing wins.',
  groups_knockout: 'Players are split into groups and play everyone in their group. The top of each group go into a knockout.',
  groups: 'Round robin: everyone plays everyone in their group (use 1 group for the whole field). No knockout: the top of the table wins.',
};

const PLURALS = { match: 'matches' };
function plural(n, word) {
  return `${n} ${n === 1 ? word : (PLURALS[word] ?? word + 's')}`;
}

const REACH_LABELS = [
  ['winner', 'Winner'], ['final', 'Runner-up'], ['semi', 'Semi-final'],
  ['quarter', 'Quarter-final'], ['last_16', 'Last 16'], ['last_32', 'Last 32'],
  ['last_64', 'Last 64'], ['groups', 'Group stage only'],
];

const PC_SCHEDULE = { winner: 1000, final: 700, semi: 400, quarter: 300, last_16: 200, last_32: 0, last_64: 0, groups: 0 };

const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

// Order of merit points for one tournament, by how far a player got. With a
// group stage, anyone who doesn't qualify scores by where they finished in
// their group; the qualifiers score by how far they get in the knockout.
// players: how many are in it, to know how big the groups are.
function pointsPanel(t, players = 0) {
  const sched = { ...PC_SCHEDULE, ...(t?.points_schedule ?? {}) };
  const isNew = !t;
  const groups = t?.format === 'groups_knockout';
  const rr = t?.format === 'groups';
  const biggest = groups ? Math.max(t.advance_per_group + 1, Math.ceil(players / Math.max(1, t.group_count)))
    : rr ? Math.max(2, Math.ceil(players / Math.max(1, t.group_count))) : 0;
  // Round robin: points by finishing position in the table.
  const rows = rr
    ? Array.from({ length: biggest }, (_, i) => [`group_${i + 1}`, `${ordinal(i + 1)}${t.group_count > 1 ? ' in group' : ''}`])
    : groups
    ? REACH_LABELS.filter(([k]) => k !== 'groups').concat(
        Array.from({ length: Math.max(0, biggest - t.advance_per_group) }, (_, i) => {
          const pos = t.advance_per_group + 1 + i;
          return [`group_${pos}`, `${ordinal(pos)} in group`];
        }))
    : REACH_LABELS;
  for (const [k] of rows) if (k.startsWith('group_') && sched[k] == null) sched[k] = sched.groups ?? 0;
  return `<div class="oom-box">
    <label class="chk">
      <input type="checkbox" data-oom-counts ${isNew || t.counts_for_oom ? 'checked' : ''}>
      Counts towards the order of merit
    </label>
    <label class="chk">
      <input type="checkbox" data-oom-major ${t?.is_major ? 'checked' : ''}>
      Major (counts towards Major Best and Major Wins on player profiles)
    </label>
    ${t?.is_pc ? `<p class="muted small">Weekly PC ${t.pc_number ?? ''}: also counts towards the PC order of merit.</p>` : ''}
    <table class="points-plan" ${isNew || t.counts_for_oom ? '' : 'hidden'}>
      <thead><tr><th>Reached</th><th>Points</th></tr></thead>
      <tbody>${rows.map(([k, label]) => `<tr>
        <td>${label}</td>
        <td><input type="number" min="0" step="50" data-pts="${k}" value="${sched[k] ?? 0}"></td>
      </tr>`).join('')}</tbody>
    </table>
    ${isNew ? '<p class="muted small">Saved with the tournament when you press Create.</p>'
      : `<div class="row">
          <span class="muted small">Applied when you award points for this tournament.</span>
          <button data-act="save-points" class="primary">Save points</button>
        </div>`}
  </div>`;
}

// opts: { format, players, groupCount, advancePerGroup, legs, koDefault, groupDefault, idPrefix, countLabel }
function advBody(opts) {
  const { format, players, groupCount, advancePerGroup, legs, koDefault, groupDefault, countLabel, koOnly } = opts;
  const size = koFieldSize(format, players, groupCount, advancePerGroup);
  const plan = bracketPlan(size);

  const groupRow = !koOnly && (format === 'groups_knockout' || format === 'groups')
    ? `<tr><td>Group matches</td><td class="muted">${plural(groupCount, 'group')}${format === 'groups' ? '' : `, ${plural(advancePerGroup, 'qualifier')} each`}</td>
         <td><input type="number" min="1" data-legs="group" value="${legs.group ?? groupDefault}"></td></tr>`
    : '';

  if (format === 'groups') {
    return `<p class="muted">${countLabel}. Round robin, so there are no knockout rounds.</p>
      <table class="legs-plan"><tbody>${groupRow}</tbody></table>`;
  }
  if (!plan.length) {
    return `<p class="muted">${countLabel}. Add at least 2 players to see the rounds.</p>
      <table class="legs-plan"><tbody>${groupRow}</tbody></table>`;
  }

  return `<p class="muted">${countLabel}${format === 'groups_knockout'
      ? `, so ${size} reach the knockout` : ''}.</p>
    <table class="legs-plan">
      <thead><tr><th>Round</th><th>Matches</th><th>Legs to win</th></tr></thead>
      <tbody>
        ${plan.map(r => `<tr${r.isPrelim ? ' class="prelim"' : ''}>
          <td>${r.name}${r.isPrelim ? ' <span class="tag">preliminary round</span>' : ''}</td>
          <td class="muted">${r.isPrelim
            ? `${plural(r.contested, 'match')}, ${plural(r.byes, 'bye')}`
            : plural(r.slots, 'match')}</td>
          <td><input type="number" min="1" data-legs="${r.fromEnd}" value="${legs.ko?.[r.fromEnd] ?? koDefault}"></td>
        </tr>`).join('')}
        ${groupRow}
      </tbody></table>`;
}

function legsFrom(elId) {
  const el = document.getElementById(elId);
  return el ? collectLegs(el) : {};
}

// Reads the numbers currently on screen into the round_legs shape.
function collectLegs(scope) {
  const out = { ko: {} };
  scope.querySelectorAll('[data-legs]').forEach(i => {
    const v = parseInt(i.value, 10);
    if (!v || v < 1) return;
    if (i.dataset.legs === 'group') out.group = v;
    else out.ko[i.dataset.legs] = v;
  });
  return out;
}

// Reads the order of merit controls on the create form.
function createFlags() {
  const box = app.querySelector('[data-form="tournament"] .oom-box');
  if (!box) return {};
  const sched = {};
  box.querySelectorAll('[data-pts]').forEach(i => { sched[i.dataset.pts] = parseInt(i.value, 10) || 0; });
  return {
    points_schedule: sched,
    counts_for_oom: box.querySelector('[data-oom-counts]').checked,
    is_major: box.querySelector('[data-oom-major]').checked,
  };
}

// ---------------------------------------------------------------- rendering

// The order of merit pages render a CSV at build time so the table is never
// blank. These download a fresh copy of that fallback to commit to the repo.
// A shareable picture of one night's betting: money in and out, the biggest
// wins and losses, and the games with the most staked. A night runs from 6am
// to 6am, so a Monday evening is still Monday after midnight.
function bettingSummarySection() {
  const uk = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/London' }));
  if (uk.getHours() < 12) uk.setDate(uk.getDate() - 1);
  const def = `${uk.getFullYear()}-${String(uk.getMonth() + 1).padStart(2, '0')}-${String(uk.getDate()).padStart(2, '0')}`;
  return `<section class="panel fold-panel">${fold('bet-summary', 'Betting summary', `
    <div class="row">
      <label>Night of <input type="date" id="bet-sum-day" value="${S.betSumDay ?? def}"></label>
      <button data-act="bet-summary" class="primary">Make image</button>
    </div>`)}
  </section>`;
}

function snapshotSection() {
  return `<section class="panel fold-panel">${fold('fallback', 'Published fallback', `
    <p class="muted small">Backup standings, used if live points can't load. Download them, drop them in
      <code>assets/data/</code> and push.</p>
    <div class="row">
      <button data-act="snap-main">Download rankings.csv</button>
      <button data-act="snap-pc">Download pc-rankings.csv</button>
    </div>`)}
  </section>`;
}

async function downloadSnapshot(pcOnly) {
  const { data, error } = await sb.rpc('oom_table', { p_season: '2026/27', p_pc_only: pcOnly, p_people_only: true });
  if (error) throw error;
  const esc = v => (/[",\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v);
  const csv = ['player_name,total_points']
    .concat(data.map(r => `${esc(r.player_name)},${Number(r.total_points)}`))
    .join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = pcOnly ? 'pc-rankings.csv' : 'rankings.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

function newTournamentSection() {
  return `<section class="panel fold-panel">${fold('new-t', 'New tournament', `
    <form data-form="tournament" class="grid-form">
      <label>Name <input name="name" required></label>
      <label>Start <input name="starts_at" type="datetime-local"></label>
      <label>Format
        <select name="format">
          <option value="knockout">Straight knockout</option>
          <option value="groups_knockout">Groups into a knockout</option>
          <option value="groups">Round robin</option>
        </select></label>
      <p class="muted small fmt-help" style="grid-column:1/-1">${FORMAT_HELP.knockout}</p>
      <label class="check" style="grid-column:1/-1"><input type="checkbox" name="is_doubles"> Doubles: players enter in pairs (doesn't count for the order of merit or anyone's own stats)</label>
      <label>Starting score <input name="start_score" type="number" value="501" min="101" step="100"></label>
      <label class="groups-only" hidden>Number of groups <input name="group_count" type="number" value="2" min="1"></label>
      <label class="groups-only ko-groups" hidden>Qualifiers per group <input name="advance_per_group" type="number" value="2" min="1"></label>
      <label class="groups-only" hidden>Group legs to win <input name="group_legs_to_win" type="number" value="2" min="1"></label>
      <label class="ko-only">Knockout legs to win <input name="knockout_legs_to_win" type="number" value="3" min="1"></label>
      <label>Scoring password <input name="scoring_password" type="text" autocomplete="off" placeholder="Leave blank for none"></label>
      <section class="panel settings-block" style="display:block;grid-column:1/-1">
        <details class="adv-fold" style="display:block" ${S.advOpen.create ? 'open' : ''}>
        <summary>Advanced settings</summary>
        <div>
          ${pointsPanel(null)}
          <p class="muted small">Legs for each round are set once the players are in. With groups, the knockout rounds can be changed until the knockout is drawn.</p>
        </div>
        </details>
      </section>
      <button class="primary">Create</button>
    </form>`)}
  </section>`;
}

function tournamentsSection() {
  const alive = S.tournaments.filter(t => !t.deleted_at && !t.is_friendly && !t.kind);
  const pcs = alive.filter(t => t.is_pc);
  const byId = new Map(alive.map(t => [t.id, t]));
  // Europas sit under their PC. One only joins the general lists once its PC
  // has started, so the twelve weeks of empty ones stay out of the way.
  const europas = alive.filter(t => t.parent_id);
  const tonight = europas.filter(t => t.status === 'upcoming'
    && ['live', 'complete'].includes(byId.get(t.parent_id)?.status));
  const other = alive.filter(t => !t.is_pc && !t.parent_id);
  const live = other.concat(europas).filter(t => t.status === 'live').concat(pcs.filter(t => t.status === 'live'));
  const upcoming = tonight.concat(other.filter(t => t.status === 'upcoming'));
  const done = alive.filter(t => t.status === 'complete');

  const row = t => {
    const champ = t.champion?.name;
    return `<div class="t-row${S.sel?.id === t.id ? ' current' : ''}">
      <span class="t-row-main">
        <b>${esc(t.name)}</b>
        <span class="muted small">${fmtDate(t.starts_at)}${champ ? ` · won by ${esc(champ)}` : ''}</span>
      </span>
      <button data-manage="${t.id}">${S.sel?.id === t.id ? 'Managing' : 'Manage'}</button>
    </div>`;
  };

  return `
    ${live.length ? `<section class="panel live-panel">
      <h2>Running now</h2>
      ${live.map(row).join('')}
    </section>` : ''}

    ${pcSection(pcs)}

    ${deletedSection()}

    ${friendliesSection()}

    <section class="panel">
      <h2>Other tournaments</h2>
      ${upcoming.length ? upcoming.map(row).join('') : '<p class="muted">Nothing else scheduled.</p>'}
      ${done.length ? `<details class="archive-box" ${S.archiveOpen ? 'open' : ''}>
        <summary>Archive <span class="count">${done.length}</span></summary>
        <div class="archive-body">${done.map(row).join('')}</div>
      </details>` : ''}
    </section>`;
}

// Friendlies and UDUK / Franny matches from the last week, so a junk or
// abandoned one can be removed.
function friendliesSection() {
  const week = Date.now() - 7 * 86400000;
  const list = S.tournaments.filter(t => (t.is_friendly || t.kind) && !t.deleted_at && new Date(t.created_at) > week);
  if (!list.length) return '';
  return `<details class="archive-box friendlies-box">
    <summary>Friendlies and team matches this week <span class="count">${list.length}</span></summary>
    <div class="archive-body">${list.map(t => `<div class="t-row">
      <span class="t-row-main"><b>${esc(t.name.replace(/^Friendly: /, ''))}</b>
        <span class="muted small">${t.kind ? `${t.kind === 'uduk' ? 'UDUK' : 'Franny'} · ` : ''}${fmtDate(t.created_at)} · ${t.status}</span></span>
      <a href="/${t.kind ? 'fixture' : 'tournament'}/?id=${t.id}" class="muted small">View</a>
      <button data-remove="${t.id}" data-name="${esc(t.name)}" data-notpc="1">Delete</button>
    </div>`).join('')}</div>
  </details>`;
}

// Deleting marks a tournament rather than removing it, so there is a day to
// change your mind. Nothing inside it is touched in the meantime.
function deletedSection() {
  const gone = S.tournaments.filter(t => t.deleted_at)
    .sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));
  if (!gone.length) return '';

  const left = t => {
    const ms = new Date(t.deleted_at).getTime() + 24 * 3600 * 1000 - Date.now();
    if (ms <= 0) return 'due to be cleared';
    const h = Math.floor(ms / 3600000);
    return h >= 1 ? `${h} hour${h === 1 ? '' : 's'} left` : `${Math.ceil(ms / 60000)} minutes left`;
  };

  return `<section class="panel deleted-panel">
    <h2>Recently deleted</h2>
    ${gone.map(t => `<div class="t-row">
      <span class="t-row-main">
        <b>${esc(t.name)}</b>
        <span class="muted small">${fmtDate(t.starts_at)} · ${left(t)}</span>
      </span>
      <button data-act="restore" data-id="${t.id}" class="primary">Restore</button>
      <button data-act="purge" data-id="${t.id}">Delete now</button>
    </div>`).join('')}
    <p class="muted small">Restorable for 24 hours.</p>
  </section>`;
}

// The weekly Monday fixtures. Numbers follow date order and are maintained
// by the database, so moving or cancelling one reshuffles the rest.
const europaOf = pc => S.tournaments.find(t => t.parent_id === pc.id && !t.deleted_at) ?? null;

function pcSection(pcs) {
  const future = pcs.filter(t => t.status !== 'complete' && t.status !== 'cancelled')
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const shown = S.pcsAll ? future : future.slice(0, 6);

  const row = t => {
    const local = t.starts_at ? new Date(t.starts_at) : null;
    const value = local ? new Date(local.getTime() - local.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 16) : '';
    return `<div class="t-row pc-row${S.sel?.id === t.id ? ' current' : ''}">
      <span class="pc-num">${t.pc_number ?? '?'}</span>
      <span class="t-row-main">
        <b>${esc(t.name)}</b>
        <span class="muted small">${fmtDate(t.starts_at)}${t.status === 'live' ? ' · live' : ''}</span>
      </span>
      <input type="datetime-local" data-move="${t.id}" value="${value}" title="Move this fixture">
      <button data-remove="${t.id}" data-name="${esc(t.name)}">Remove</button>
      ${europaOf(t) ? `<button data-manage="${europaOf(t).id}" title="The Europa that goes with this PC">${S.sel?.id === europaOf(t).id ? 'Managing Europa' : 'Europa'}</button>` : ''}
      <button data-manage="${t.id}">${S.sel?.id === t.id ? 'Managing' : 'Manage'}</button>
    </div>`;
  };

  return `<section class="panel pc-panel">
    <h2>Weekly PCs</h2>
    ${shown.length ? shown.map(row).join('')
      : '<p class="muted">No fixtures scheduled yet.</p>'}
    <div class="row">
      <span class="muted small">${future.length} scheduled. Mondays at 7pm; numbers follow the date order.</span>
      ${future.length > 6 ? `<button data-act="pcs-toggle">${S.pcsAll ? 'Show fewer' : `Show all ${future.length}`}</button>` : ''}
      <button data-act="schedule-pcs">Schedule more weeks</button>
    </div>
  </section>`;
}

function manageSection() {
  const t = S.sel;
  if (!t) return '';
  const hasFixtures = S.matches.length > 0;
  const groupMatches = S.matches.filter(m => m.stage === 'group');
  const koMatches = S.matches.filter(m => m.stage === 'knockout');
  const koRounds = Math.max(0, ...koMatches.map(m => m.round));
  const canDrawKo = t.format === 'groups_knockout' && groupMatches.length > 0 &&
    groupMatches.every(m => m.status === 'complete') && koMatches.length === 0;
  // Starts empty: players are added by name rather than unticked from everyone.
  const picked = currentPicked();

  return `<section class="panel manage">
    <h2>${esc(t.name)}${t.is_pc && !/^PC \d+$/.test(t.name) ? ` <span class="tag">PC ${t.pc_number ?? '–'}</span>` : ''}${t.is_doubles ? ' <span class="tag">Doubles</span>' : ''}</h2>
    <div class="row">
      <label>Status
        <select data-status>
          ${['upcoming', 'live', 'complete', 'cancelled'].map(x =>
            `<option ${t.status === x ? 'selected' : ''}>${x}</option>`).join('')}
        </select></label>
      ${hasFixtures ? '' : `<label class="check"><input type="checkbox" data-doubles ${t.is_doubles ? 'checked' : ''}> Doubles</label>`}
      <a href="/tournament/?id=${t.id}" target="_blank">Open public page</a>
    </div>

    <div class="row pw-row">
      <label>Scoring password
        <input type="text" id="pw-set" autocomplete="off" placeholder="${t.requires_password ? 'Set: type to change' : 'None: anyone can score'}">
      </label>
      <span class="muted small">Scorers type this once before their first match.</span>
      <button data-act="set-pw" class="primary">Save password</button>
      ${t.requires_password ? '<button data-act="clear-pw">Remove</button>' : ''}
    </div>

    ${hasFixtures ? '' : `
      <div class="entrant-box">
        <div class="entrant-head">
          <b>Players in this tournament</b><span class="count">${picked.length}${t.is_doubles ? ` · ${(S.teams ?? []).length} teams` : ''}</span>
        </div>
        <div class="entrant-body">
          ${S.newPlayer ? newPlayerForm() : `<div class="player-add">
            <input type="text" id="player-search" list="player-options" autocomplete="off"
                   placeholder="Type a name, then press Enter">
            <datalist id="player-options">
              ${S.players.filter(p => !p.is_team && !picked.some(x => x.player_id === p.id))
                .map(p => `<option value="${esc(p.name)}"></option>`).join('')}
            </datalist>
            <button data-act="add-entrant" class="primary">Add</button>
          </div>
          <p class="muted small">A new name creates a new profile.</p>`}

          ${t.is_doubles ? doublesPicked(picked) : picked.length ? `<div class="picked">${picked.map(e => {
            const pl = S.players.find(x => x.id === e.player_id);
            return `<div class="picked-row">
              <span class="picked-name">${esc(pl?.name ?? 'Unknown')}</span>
              <input type="number" min="1" placeholder="seed" data-seed="${e.player_id}" value="${e.seed ?? ''}">
              <button data-drop="${e.player_id}" title="Remove">&times;</button>
            </div>`;
          }).join('')}</div>` : '<p class="muted">No players added yet.</p>'}

          <div class="row">
            <span class="muted small">${t.is_doubles ? 'Team seeds are optional; 1 is the top seed, any team without one is drawn at random.' : 'Seeds are optional; 1 is the top seed, anyone without one is drawn at random.'}</span>
            <span class="muted small entrant-saved" data-entrant-state>${esc(S.entrantState ?? '')}</span>
          </div>
        </div>
      </div>`}

    <section class="panel settings-block" style="display:block">
      <details class="adv-fold" style="display:block" ${S.advOpen.manage ? 'open' : ''}>
      <summary>Advanced settings</summary>
      <div id="adv-manage">
        <div class="row dart-limit-row">
          <label>Dart limit per leg
            <input type="number" min="3" max="300" step="3" data-dartlimit value="${t.dart_limit ?? ''}" placeholder="None">
          </label>
          <span class="muted small">Once both players have thrown this many darts in a leg without a checkout, the scorer can settle it with a bull off. Leave blank for no limit.</span>
        </div>
        <hr>
        ${pointsPanel(t, picked.length)}
        ${hasFixtures && !(t.format === 'groups_knockout' && !koMatches.length) ? '' : `<hr>${advBody({
          // Groups into a knockout: once the groups are drawn, the knockout
          // rounds can still be set until the knockout is drawn.
          koOnly: hasFixtures,
          format: t.format,
          players: picked.length,
          groupCount: t.group_count,
          advancePerGroup: t.advance_per_group,
          legs: S.editLegs ?? t.round_legs ?? {},
          koDefault: t.knockout_legs_to_win,
          groupDefault: t.group_legs_to_win,
          countLabel: `${plural(picked.length, 'player')} added`,
        })}`}
      </div>
      </details>
    </section>

    ${formatBlock(t, picked.length, hasFixtures, koMatches.length > 0)}

    ${hasFixtures ? '' : `<div class="row">
      <span class="muted">${picked.length < 2 ? 'Add at least 2 players.' : `Ready to draw with ${picked.length} players.`}</span>
      <button data-act="draw" class="primary" ${picked.length < 2 ? 'disabled' : ''}>Draw fixtures</button>
    </div>`}

    ${hasFixtures && t.draw_provisional ? `<div class="row provisional-draw">
      <span><b>Provisional draw.</b> Only admins can see it, and no match can start yet. Redraw as many times as you like, then start the event to show the draw to everyone.</span>
      <button data-act="redraw">Redraw</button>
      <button data-act="start-event" class="primary">Start event</button>
    </div>` : ''}

    ${canDrawKo ? '<div class="row"><button data-act="draw-ko" class="primary">Group stage done: draw knockout</button><span class="muted small">Legs for each knockout round are in Advanced settings.</span></div>' : ''}

    ${lateEntryBlock()}

    ${withdrawBlock()}

    ${boardsPanel(t)}

    ${hasFixtures ? boardCallsBlock(koRounds) : ''}

    ${hasFixtures && t.status !== 'complete' ? roundLegsBlock(koRounds) : ''}
    ${hasFixtures ? matchesBlock(koRounds) : ''}

    ${finishBlock()}

    ${allPlayersBlock(picked)}

    <div class="row danger"><button data-act="delete">Delete tournament</button></div>
  </section>`;
}

// The format, until the knockout is drawn. Before any fixtures everything can
// change, so a PC can be run as groups into a knockout; once the groups are
// drawn only the number who qualify from each group can. Europas are always
// a straight knockout.
function formatBlock(t, players, hasFixtures, hasKo) {
  if (t.parent_id || hasKo || t.status === 'complete') return '';
  const groups = t.format === 'groups_knockout';
  const rr = t.format === 'groups';
  if (hasFixtures && !groups) return '';
  const sizes = groups && players ? `${plural(t.group_count, 'group')} of ${Math.floor(players / t.group_count)}${players % t.group_count ? `–${Math.ceil(players / t.group_count)}` : ''}, ` : '';
  // The group settings show as soon as groups is picked, before saving.
  const g = groups || rr ? '' : ' hidden';
  const q = groups ? '' : ' hidden';
  return `<div class="entrant-box format-box">
    <div class="entrant-head"><b>Format</b></div>
    <div class="entrant-body"><div class="row">
      ${hasFixtures ? '' : `<label>Format <select data-fmt="format">
        <option value="knockout"${groups ? '' : ' selected'}>Straight knockout</option>
        <option value="groups_knockout"${groups ? ' selected' : ''}>Groups into a knockout</option>
        <option value="groups"${rr ? ' selected' : ''}>Round robin</option></select></label>`}
      ${hasFixtures ? '' : `<label class="fmt-groups"${g}>Groups <input type="number" min="1" data-fmt="group_count" value="${t.group_count ?? 2}"></label>`}
      <label class="fmt-groups fmt-ko-groups"${q}>Qualify from each group <input type="number" min="1" data-fmt="advance_per_group" value="${t.advance_per_group ?? 2}"></label>
      ${hasFixtures ? '' : `<label class="fmt-groups"${g}>Group legs to win <input type="number" min="1" data-fmt="group_legs_to_win" value="${t.group_legs_to_win ?? 2}"></label>`}
      <button data-act="save-format" class="primary">Save format</button>
    </div>
    <p class="muted small fmt-help">${FORMAT_HELP[t.format] ?? ''}</p>
    <p class="muted small fmt-groups fmt-ko-groups"${q}>${groups ? `${sizes}${plural(t.group_count * t.advance_per_group, 'player')} reach the knockout.` : ''}${t.is_pc ? ' Anyone who doesn\'t get out of their group goes into the Europa.' : ''}</p>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- late entries

// Who a late entrant could be drawn against, best first. Someone with a
// first-round bye whose next match hasn't been called, claimed or started
// plays them instead of the bye. Only if the draw has no byes at all, anyone
// in a first-round match that hasn't been called, claimed or started can be
// sent into a new preliminary round against them (everyone else gets a bye
// through it). The database checks all of this again when it's done.
function lateOptions() {
  const t = S.sel;
  if (!t || t.format !== 'knockout' || t.status === 'complete') return [];
  const ko = S.matches.filter(m => m.stage === 'knockout');
  if (!ko.length) return [];
  const free = m => m && m.status === 'pending' && !m.board && !m.called_at && !m.scorer_id;
  const byId = new Map(ko.map(m => [m.id, m]));
  const r1 = ko.filter(m => m.round === 1);
  const oneSeat = m => (m.player1_id == null) !== (m.player2_id == null);
  const byes = r1.filter(m => oneSeat(m) && m.status === 'complete' && free(byId.get(m.next_match_id)));
  if (byes.length) return byes.map(m => ({ id: m.player1_id ?? m.player2_id, bye: true }));
  if (r1.some(oneSeat)) return [];
  return r1.filter(m => free(m) && m.player1_id && m.player2_id)
    .flatMap(m => [m.player1_id, m.player2_id]).map(id => ({ id, bye: false }));
}

function lateEntryBlock() {
  const t = S.sel;
  if (!t || t.format !== 'knockout' || t.status === 'complete' || !S.matches.some(m => m.stage === 'knockout')) return '';
  const opts = lateOptions();
  const name = id => S.players.find(p => p.id === id)?.name ?? 'Unknown';
  const inIt = new Set(S.entrants.map(e => e.player_id));
  return fold('late', 'Add a player late', `
    ${opts.length ? `
      <div class="row">
        <label>Player <input type="text" id="late-player" list="late-options" autocomplete="off" placeholder="Type a name"></label>
        <datalist id="late-options">${S.players.filter(p => !inIt.has(p.id) && !!p.is_team === !!t.is_doubles).map(p => `<option value="${esc(p.name)}"></option>`).join('')}</datalist>
        <label>Plays <select id="late-opp"><option value="">Random${opts[0].bye ? ' (someone with a bye)' : ''}</option>${opts.map(o => `<option value="${o.id}">${esc(name(o.id))}${o.bye ? ' (instead of their bye)' : ''}</option>`).join('')}</select></label>
        <button data-act="late-add" class="primary">Add</button>
      </div>
      <p class="muted small">${opts[0].bye
        ? 'They play a preliminary match against someone who had a bye, picked at random unless you choose. The winner goes through to that player\'s next match.'
        : 'There are no byes, so a preliminary round is added: they play someone from a first-round match that hasn\'t started (picked at random unless you choose), the winner takes that person\'s place, and everyone else goes straight through.'}
        Only players who already have a profile can be added here.</p>`
      : '<p class="muted small">No space for a late entry: every first-round match, and every bye\'s next match, has already been called or started.</p>'}`);
}

// Taking someone out once the draw's made. Their unfinished match goes to
// their opponent as a walkover (or to whoever arrives, if that isn't known
// yet), bets on it are void, accas carry on without that leg, and bets on
// them to win are void. The rounds they did play still count for points.
const voidAllNote = who => ` All bets on ${who} this tournament are voided too, even paid ones.`;

function withdrawBlock() {
  const t = S.sel;
  if (!t || t.status === 'complete' || !S.matches.length) return '';
  const name = id => S.players.find(p => p.id === id)?.name ?? 'Unknown';
  const still = S.entrants.filter(e => !e.withdrawn_at).sort((a, b) => name(a.player_id).localeCompare(name(b.player_id)));
  const gone = S.entrants.filter(e => e.withdrawn_at);
  return fold('withdraw', `Withdraw or replace a player${gone.length ? ` <span class="count">${gone.length} out</span>` : ''}`, `
      <div class="row">
        <label>Player <select id="withdraw-player"><option value="">Pick one</option>${still.map(e => `<option value="${e.player_id}">${esc(name(e.player_id))}</option>`).join('')}</select></label>
        <button data-act="withdraw" class="danger">Withdraw</button>
      </div>
      <div class="row">
        <label>Replace with <input type="text" id="replace-player" list="replace-options" autocomplete="off" placeholder="Type a name"></label>
        <datalist id="replace-options">${S.players.filter(p => !S.entrants.some(e => e.player_id === p.id)).map(p => `<option value="${esc(p.name)}"></option>`).join('')}</datalist>
        <button data-act="replace">Replace</button>
      </div>
      <label class="check"><input type="checkbox" id="withdraw-void-all"> Void all their bets, even paid ones</label>
      <p class="muted small">Withdraw gives their opponent a walkover. Bets on affected matches are void.</p>
      ${gone.length ? `<p class="muted small">Withdrawn: ${gone.map(e => esc(name(e.player_id))).join(', ')}</p>` : ''}`);
}

// Everyone with a profile, closed by default and below the working parts of
// the panel. It's there to look things up, so it shows whether the
// tournament has been drawn or not. Filtering hides rows in place rather
// than re-rendering, so the box keeps focus while you type.
function allPlayersBlock(inThis) {
  const ids = new Set(inThis.map(e => e.player_id));
  const q = S.playerFilter.trim().toLowerCase();
  return `<details class="players-box" ${S.allPlayersOpen ? 'open' : ''}>
    <summary>All players <span class="count">${S.players.filter(p => !p.is_team).length}</span></summary>
    <div class="players-body">
      <input type="search" id="all-players-filter" placeholder="Filter by name"
             autocomplete="off" value="${esc(S.playerFilter)}">
      <ul class="players-list">
        ${S.players.filter(p => !p.is_team).map(p => `<li data-name="${esc(p.name.toLowerCase())}"${q && !p.name.toLowerCase().includes(q) ? ' hidden' : ''}>
          <span>${esc(p.name)}</span>${ids.has(p.id) ? '<span class="tag">In this tournament</span>' : ''}
        </li>`).join('')}
      </ul>
      <p class="muted small">Everyone with a profile on the site. ${ids.size} of them ${ids.size === 1 ? 'is' : 'are'} in this tournament.</p>
    </div>
  </details>`;
}

// Ready matches that haven't started can be called to a board. Tick the ones
// going on now, give each a board, and they move into "Board calls" on the
// tournament page. Called or not, anyone can still start scoring them.
// Who's refereeing a called match. Filled in automatically when automatic
// board calls are on; the admin can swap them here either way.
function refSelect(m) {
  const opts = S.entrants
    .filter(e => e.player_id !== m.player1_id && e.player_id !== m.player2_id)
    .sort((a, b) => a.players.name.localeCompare(b.players.name))
    .map(e => `<option value="${e.player_id}" ${m.referee_id === e.player_id ? 'selected' : ''}>${esc(e.players.name)}</option>`)
    .join('');
  return `<label class="ref-pick">Ref <select data-referee="${m.id}"><option value="" ${m.referee_id ? '' : 'selected'}>None</option>${opts}</select></label>`;
}

// How many boards there are, best first. With automatic calls on, the
// database calls the earliest ready match to the best free board whenever
// one frees up, and gives each called match a referee. Both can be changed
// while the tournament is running.
function boardsPanel(t) {
  if (!('boards' in t)) return '';   // migration-024 not run yet
  const boards = t.boards ?? [];
  return `<section class="panel boards-panel">
    <h3>Boards</h3>
    <div class="row">
      <label>Boards available
        <input type="number" min="0" max="40" data-boardcount value="${boards.length}" inputmode="numeric">
      </label>
      <label class="check-row"><input type="checkbox" data-autoboards ${t.auto_boards ? 'checked' : ''}>
        Call matches and referees automatically</label>
    </div>
    ${boards.length ? `<p class="muted small">Ranked best to worst. Matches go to the best free board first.</p>
      <ol class="board-rank">${boards.map((b, i) => `<li>
        <span>Board ${esc(b)}</span>
        <button data-boardmove="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
        <button data-boardmove="${i}" data-dir="1" ${i === boards.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      </li>`).join('')}</ol>` : ''}
  </section>`;
}

async function saveBoards(patch, msg) {
  await run(async () => check(await sb.from('tournaments').update(patch).eq('id', S.sel.id)), msg);
}

// Matches on a board now, started or not. The board, the marker and the
// scorer's device can all be changed here if people end up on the wrong
// board or someone else marks. Moving a match to a board another match is on
// swaps the two.
function boardCallsBlock(koRounds) {
  const ready = S.matches.filter(m => m.status === 'pending' && m.player1_id && m.player2_id);
  const playing = S.matches.filter(m => m.status === 'live');
  if (!ready.length && !playing.length) return '';
  const byBoard = (a, b) => String(a.board ?? '').localeCompare(String(b.board ?? ''), undefined, { numeric: true });
  const called = ready.filter(m => m.called_at).sort(byBoard);
  const waiting = ready.filter(m => !m.called_at);
  const name = m => `${esc(m.p1?.name ?? m.p1_name ?? 'TBC')} v ${esc(m.p2?.name ?? m.p2_name ?? 'TBC')}`;
  const onBoard = m => `<li>
        <label class="call-board">Board <input class="board" data-board="${m.id}" value="${esc(m.board ?? '')}" size="3" inputmode="numeric"></label>
        <span class="call-name">${name(m)}</span>
        ${refSelect(m)}
        ${m.scorer_id ? `<button data-release="${m.id}">Release scorer</button>` : ''}
        ${m.status === 'pending' ? `<button data-uncall="${m.id}">Uncall</button>` : ''}</li>`;
  return `<section class="panel board-calls">
    <h3>Board calls</h3>
    ${playing.length ? fold('calls-playing', `Playing now <span class="count">${playing.length}</span>`, `<ul class="call-list">${playing.sort(byBoard).map(onBoard).join('')}</ul>`, { open: true }) : ''}
    ${playing.length && called.length ? '<h4>Called</h4>' : ''}
    ${called.length ? `<ul class="call-list">${called.map(onBoard).join('')}</ul>`
      : playing.length ? '' : '<p class="muted small">Nothing called yet.</p>'}
    ${waiting.length ? `<ul class="call-list pick">${waiting.map(m => `<li>
        <label><input type="checkbox" data-callpick="${m.id}">
          <span class="call-name">${name(m)}</span>
          <span class="muted small">${esc(matchLabel(m, koRounds))}</span></label>
        <input class="board" data-callboard="${m.id}" value="${esc(m.board ?? '')}" size="3" placeholder="Board" inputmode="numeric">
      </li>`).join('')}</ul>
      <div class="row"><span class="muted small">Tick matches and give each a board.</span>
        <button data-act="call-boards" class="primary">Call to boards</button></div>` : ''}
  </section>`;
}

// Every match, split three ways. Live and ready ones are closed by default
// because board calls above already covers them on the night; open it to
// set a result. Finished ones and later rounds still waiting on players
// have their own boxes, so a big draw isn't a wall of TBC rows.
// Legs to win for rounds still to come, once fixtures are out. Only matches
// that haven't started change.
function roundLegsBlock(koRounds) {
  const rows = [];
  const group = S.matches.filter(m => m.stage === 'group');
  if (group.length) rows.push({ stage: 'group', round: 0, name: 'Group matches', list: group });
  for (let r = 1; r <= koRounds; r++) {
    rows.push({ stage: 'knockout', round: r, name: roundName(r, koRounds), list: S.matches.filter(m => m.stage === 'knockout' && m.round === r) });
  }
  const open = rows.filter(r => r.list.some(m => m.status === 'pending' && !m.started_at));
  if (!open.length) return '';
  const legsOf = list => {
    const todo = list.filter(m => m.status === 'pending' && !m.started_at);
    return (todo[0] ?? list[0]).legs_to_win;
  };
  return fold('round-legs', 'Legs per round', `
    <table class="legs-plan"><thead><tr><th>Round</th><th>To play</th><th>Legs to win</th><th></th></tr></thead><tbody>
    ${open.map(r => {
      const todo = r.list.filter(m => m.status === 'pending' && !m.started_at).length;
      return `<tr><td>${esc(r.name)}</td><td class="muted">${todo} of ${r.list.length}</td>
        <td><input type="number" min="1" max="15" value="${legsOf(r.list)}" data-rlegs="${r.stage}:${r.round}"></td>
        <td><button data-act="round-legs" data-rl="${r.stage}:${r.round}">Save</button></td></tr>`;
    }).join('')}
    </tbody></table>
    <p class="muted small">Only changes matches that haven't started. Bets on those matches are voided and refunded.</p>`);
}

function matchesBlock(koRounds) {
  const table = list => `<table class="admin-matches"><thead><tr><th>Match</th><th>Players</th><th>Legs</th><th>Status</th><th>Board</th><th>Scorer</th><th>Result</th></tr></thead>
    <tbody>${list.map(m => matchRow(m, koRounds)).join('')}</tbody></table>`;
  const done = S.matches.filter(m => m.status === 'complete');
  const later = S.matches.filter(m => m.status !== 'complete' && m.status !== 'live' && !(m.player1_id && m.player2_id));
  const now = S.matches.filter(m => !done.includes(m) && !later.includes(m));
  // A match being edited stays visible wherever it is.
  const editing = S.editMatch ? S.matches.find(m => m.id === S.editMatch) : null;
  return `<h3>Matches</h3>
    ${now.length ? fold('m-now', `Live and ready <span class="count">${now.length}</span>`, table(now), { force: now.includes(editing) }) : '<p class="muted small">Nothing live or ready to play.</p>'}
    ${done.length ? fold('m-done', `Finished <span class="count">${done.length}</span>`, table(done), { force: done.includes(editing) }) : ''}
    ${later.length ? fold('m-later', `Later rounds, waiting on players <span class="count">${later.length}</span>`, table(later), { force: later.includes(editing) }) : ''}
    <div class="row danger"><button data-act="reset">Delete all fixtures</button></div>`;
}

function matchRow(m, koRounds) {
  const editing = S.editMatch === m.id;
  const main = `<tr${editing ? ' class="editing"' : ''}>
    <td>${esc(matchLabel(m, koRounds))}</td>
    <td><a href="/match/?id=${m.id}" target="_blank">${esc(m.p1?.name ?? 'TBC')} v ${esc(m.p2?.name ?? 'TBC')}</a></td>
    <td>${m.p1_legs}–${m.p2_legs}</td>
    <td>${m.status}</td>
    <td><input class="board" data-board="${m.id}" value="${esc(m.board ?? '')}" size="3"></td>
    <td>${m.scorer_id ? `<button data-release="${m.id}">Release</button>` : '<span class="muted">none</span>'}</td>
    <td><button data-edit="${m.id}">${editing ? 'Close' : 'Set'}</button></td>
  </tr>`;
  if (!editing) return main;

  const canEdit = m.player1_id && m.player2_id;
  return main + `<tr class="edit-row"><td colspan="7">
    ${canEdit ? `<div class="result-edit">
      <label>${esc(m.p1.name)} legs <input type="number" min="0" data-rlegs="1" value="${m.p1_legs}"></label>
      <label>${esc(m.p2.name)} legs <input type="number" min="0" data-rlegs="2" value="${m.p2_legs}"></label>
      <label>Winner
        <select data-rwinner>
          <option value="1" ${m.winner_id === m.player1_id ? 'selected' : ''}>${esc(m.p1.name)}</option>
          <option value="2" ${m.winner_id === m.player2_id ? 'selected' : ''}>${esc(m.p2.name)}</option>
          <option value="" ${!m.winner_id ? 'selected' : ''}>No winner</option>
        </select></label>
      <button data-setresult="${m.id}" class="primary">Save result</button>
      <button data-reopen="${m.id}">Reopen match</button>
      <p class="muted small">For forfeits, set the legs to the walkover score (for example 3–0) and pick the winner.
        Reopening wipes every dart recorded for this match.</p>
    </div>` : '<p class="muted">Both players need to be decided first.</p>'}
  </td></tr>`;
}

// Works out who won, so the admin only has to confirm it.
function likelyChampion() {
  const ko = S.matches.filter(m => m.stage === 'knockout');
  if (ko.length) {
    const last = Math.max(...ko.map(m => m.round));
    const final = ko.find(m => m.round === last && m.status === 'complete');
    if (final?.winner_id) return final.winner_id;
    return null;
  }
  const labels = [...new Set(S.entrants.map(e => e.group_label).filter(Boolean))].sort();
  if (labels.length === 1) {
    const table = standings(
      S.entrants.filter(e => e.group_label === labels[0]).map(e => e.players),
      S.matches.filter(m => m.stage === 'group'),
    );
    return table[0]?.id ?? null;
  }
  return null;
}

function finishBlock() {
  const t = S.sel;
  if (!S.matches.length) return '';

  if (t.status === 'complete') {
    const champ = S.entrants.find(e => e.player_id === t.champion_id)?.players?.name;
    return `<div class="row finished">
      <span>Finished${champ ? `. Winner: <b>${esc(champ)}</b>` : ', no winner recorded'}</span>
      <button data-act="unfinish">Reopen tournament</button>
    </div>
    <div class="row oom-award">
      <span class="muted small">${t.counts_for_oom
        ? `Awards points as <b>${esc(t.is_pc && t.pc_number ? 'pc' + t.pc_number : 'the tournament name')}</b>. Safe to run again after fixing a result.`
        : 'This tournament is set not to count towards the order of merit.'}</span>
      <button data-act="award" class="primary" ${t.counts_for_oom ? '' : 'disabled'}>Award order of merit points</button>
      <button data-act="clear-points">Remove its points</button>
    </div>`;
  }

  const left = S.matches.filter(m => m.status !== 'complete' && m.player1_id && m.player2_id).length;
  const guess = likelyChampion();
  return `<div class="row finish-box">
    <label>Winner
      <select data-champion>
        <option value="">Not set</option>
        ${S.entrants.map(e => `<option value="${e.player_id}" ${guess === e.player_id ? 'selected' : ''}>${esc(e.players.name)}</option>`).join('')}
      </select></label>
    <span class="muted">${left ? `${left} match${left > 1 ? 'es' : ''} still to play.` : 'All matches are done.'}</span>
    <button data-act="finish" class="primary">Confirm finished</button>
  </div>`;
}

function render() {
  app.innerHTML = `<div class="admin-head"><h1>Admin</h1>
    <span>${S.role === 'super' ? '<a href="/super/" class="muted small">Super Admin</a> · ' : ''}<button data-act="signout" class="link">Sign out</button></span>
    </div>${switcher()}${manageSection()}<div id="t-lists">${tournamentsSection()}</div>${newTournamentSection()}${accountsSection()}${bettingSummarySection()}${snapshotSection()}`;
  const form = app.querySelector('[data-form="tournament"]');
  if (form) syncFormatFields(form);
  if (S.newPlayer && Date.now() < S.focusNewPlayerUntil) {
    app.querySelector('.new-player [name="nickname"]')?.focus();
  }
}

// While managing a tournament, everything running now is one tap away at the
// top, rather than below the whole management panel.
function switcher() {
  if (!S.sel) return '';
  const live = S.tournaments.filter(t => !t.deleted_at && !t.is_friendly && !t.kind && t.status === 'live');
  const list = live.some(t => t.id === S.sel.id) ? live : [S.sel, ...live];
  return `<nav class="t-switch">${list.map(t => `<button data-manage="${t.id}"${t.id === S.sel.id ? ' class="on"' : ''}>${esc(t.name)}</button>`).join('')}
    <a href="#t-lists" class="small">All tournaments</a></nav>`;
}

// ---------------------------------------------------------------- accounts

// Everyone who has signed up for the chat and betting, newest first, with
// anyone still waiting on their confirmation email at the bottom. Read
// only: blocking and tokens are on the super admin page.
function accountsSection() {
  const list = S.accounts;
  if (!list) return '';
  const q = (S.accQ ?? '').toLowerCase();
  const shown = q ? list.filter(a => `${a.display_name ?? ''} ${a.email ?? ''}`.toLowerCase().includes(q)) : list;
  const confirmed = list.filter(a => a.confirmed).length;
  const day = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `<details class="panel accounts-section"${S.accOpen ? ' open' : ''}>
    <summary><h2>Accounts (${confirmed}${confirmed < list.length ? `, ${list.length - confirmed} not confirmed` : ''})</h2></summary>
    ${list.length > 8 ? `<input id="acc-q" placeholder="Search name or email" value="${esc(S.accQ ?? '')}">` : ''}
    ${shown.length ? `<table class="points-list"><tbody>${shown.map(a => `<tr>
      <td><b>${esc(a.display_name ?? '(no name)')}</b>
        ${a.is_admin ? ' <span class="muted small">admin</span>' : ''}
        ${a.banned ? ' <span class="error small">blocked</span>' : ''}
        ${a.confirmed ? '' : ' <span class="muted small">not confirmed</span>'}
        <span class="muted small" style="display:block">${esc(a.email ?? '')}</span></td>
      <td class="muted small">${a.confirmed && !a.is_admin ? `${Number(a.tokens).toLocaleString('en-GB')} tokens · ${a.bets} bets · ` : ''}${a.confirmed ? `${a.messages} message${a.messages === 1 ? '' : 's'} · ` : ''}joined ${day(a.created_at)}</td>
    </tr>`).join('')}</tbody></table>` : '<p class="muted">Nobody yet.</p>'}
  </details>`;
}

// ---------------------------------------------------------------- entrants

// Reads the tick boxes on screen. If the panel isn't rendered, everyone plays.
async function saveEntrants(t, { min = 2 } = {}) {
  if (t.is_doubles) return saveDoubles(t, { min });
  syncSeeds();
  const rows = (S.picked ?? S.entrants.map(e => ({ player_id: e.player_id, seed: e.seed })))
    .map(e => ({ tournament_id: t.id, player_id: e.player_id, seed: e.seed ?? null }));
  if (rows.length < min) throw new Error('Add at least 2 players');
  check(await sb.from('tournament_players').delete().eq('tournament_id', t.id));
  if (rows.length) check(await sb.from('tournament_players').insert(rows));
}

// Entrants save themselves a moment after any change (adding, removing,
// pairing or a seed), so there's no Save button to forget. A doubles event
// only saves once everyone is in a team, since loose players aren't a team
// yet; the draw saves too.
let entrantTimer = null;
let entrantSaving = Promise.resolve();
function setEntrantState(msg) {
  S.entrantState = msg;
  const el = app.querySelector('[data-entrant-state]');
  if (el) el.textContent = msg;
}
function autosaveEntrants() {
  const t = S.sel;
  if (!t) return;
  clearTimeout(entrantTimer);
  setEntrantState('Saving…');
  entrantTimer = setTimeout(async () => {
    entrantTimer = null;
    // One save at a time: each one deletes and rewrites the list.
    const before = entrantSaving;
    let done;
    entrantSaving = new Promise(r => { done = r; });
    await before;
    try {
      if (t.is_doubles) {
        syncTeamSeeds();
        const paired = pairedIds();
        if (currentPicked().some(e => !paired.has(e.player_id))) { setEntrantState('Saves once everyone is in a team'); return; }
        await saveDoubles(t, { min: 0 });
      } else {
        await saveEntrants(t, { min: 0 });
      }
      setEntrantState('Saved');
    } catch (e) {
      setEntrantState(`Not saved: ${e.message}`);
    } finally {
      done();
    }
  }, 500);
}

// Seeds live in the inputs until something needs them.
function syncSeeds() {
  if (!S.picked) return;
  app.querySelectorAll('[data-seed]').forEach(i => {
    const row = S.picked.find(e => e.player_id === i.dataset.seed);
    if (row) row.seed = parseInt(i.value, 10) || null;
  });
}

function currentPicked() {
  if (!S.picked) {
    if (S.sel?.is_doubles) {
      // Saved entrants of a doubles event are teams: split them back into
      // their two players, keeping the pairs.
      S.teams = S.entrants.map(e => {
        const team = S.players.find(x => x.id === e.player_id);
        return team?.team_members?.length === 2 ? { a: team.team_members[0], b: team.team_members[1], seed: e.seed } : null;
      }).filter(Boolean);
      S.picked = S.teams.flatMap(x => [{ player_id: x.a, seed: null }, { player_id: x.b, seed: null }]);
    } else {
      S.picked = S.entrants.map(e => ({ player_id: e.player_id, seed: e.seed }));
    }
  }
  S.teams ??= [];
  return S.picked;
}

// ---------------------------------------------------------------- doubles

const nameOf = id => S.players.find(p => p.id === id)?.name ?? 'Unknown';
const pairedIds = () => new Set((S.teams ?? []).flatMap(x => [x.a, x.b]));

// The doubles entrant list: the teams made so far, then everyone not in a
// team yet, with tick boxes to pair two of them up.
function doublesPicked(picked) {
  const paired = pairedIds();
  const loose = picked.filter(e => !paired.has(e.player_id));
  return `${S.teams.length ? `<div class="picked teams">${S.teams.map((x, i) => `<div class="picked-row">
      <span class="picked-name">${esc(nameOf(x.a))} &amp; ${esc(nameOf(x.b))}</span>
      <input type="number" min="1" placeholder="seed" data-tseed="${i}" value="${x.seed ?? ''}">
      <button data-unteam="${i}" title="Split this team">Split</button>
    </div>`).join('')}</div>` : ''}
    ${loose.length ? `<p class="muted small">Not in a team yet${loose.length > 1 ? ': tick two to pair them, or pair the rest at random' : ''}.</p>
      <div class="picked">${loose.map(e => `<div class="picked-row">
        <label class="picked-name"><input type="checkbox" data-pairpick="${e.player_id}"> ${esc(nameOf(e.player_id))}</label>
        <button data-drop="${e.player_id}" title="Remove">&times;</button>
      </div>`).join('')}</div>
      <div class="row">
        <button data-act="pair-ticked">Pair the two ticked</button>
        <button data-act="pair-random">Pair the rest at random</button>
      </div>` : picked.length ? '' : '<p class="muted">No players added yet.</p>'}`;
}

function syncTeamSeeds() {
  app.querySelectorAll('[data-tseed]').forEach(i => {
    const x = S.teams?.[Number(i.dataset.tseed)];
    if (x) x.seed = parseInt(i.value, 10) || null;
  });
}

function pairTicked() {
  syncTeamSeeds();
  const ids = [...app.querySelectorAll('[data-pairpick]:checked')].map(i => i.dataset.pairpick);
  if (ids.length !== 2) { toast('Tick exactly two players to pair'); return; }
  S.teams.push({ a: ids[0], b: ids[1], seed: null });
  render();
}

function pairRandom() {
  syncTeamSeeds();
  const paired = pairedIds();
  const loose = currentPicked().map(e => e.player_id).filter(id => !paired.has(id))
    .map(id => [Math.random(), id]).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  for (let i = 0; i + 1 < loose.length; i += 2) S.teams.push({ a: loose[i], b: loose[i + 1], seed: null });
  if (loose.length % 2) toast(`${nameOf(loose[loose.length - 1])} is left over: add one more player or remove them`);
  render();
}

// Saves a doubles event's entrants: each pair becomes (or reuses) its team,
// and the teams are what's drawn.
async function saveDoubles(t, { min = 2 } = {}) {
  syncTeamSeeds();
  const paired = pairedIds();
  const loose = currentPicked().filter(e => !paired.has(e.player_id));
  if (loose.length) throw new Error(`${loose.map(e => nameOf(e.player_id)).join(', ')} ${loose.length === 1 ? 'isn\'t' : 'aren\'t'} in a team yet`);
  if (S.teams.length < min) throw new Error('Make at least 2 teams');
  const rows = [];
  for (const x of S.teams) {
    const id = check(await sb.rpc('admin_make_team', { p_a: x.a, p_b: x.b }));
    rows.push({ tournament_id: t.id, player_id: id, seed: x.seed ?? null });
  }
  check(await sb.from('tournament_players').delete().eq('tournament_id', t.id));
  if (rows.length) check(await sb.from('tournament_players').insert(rows));
  // The new teams are players now, so load them before anything draws.
  S.players = check(await sb.from('players').select('*').order('name'));
}

// Adds whoever is typed in the search box, creating the player if the name
// isn't one of the ones already on file.
async function addEntrant() {
  const input = app.querySelector('#player-search');
  const name = (input?.value ?? '').trim();
  if (!name) return;
  syncSeeds();

  const match = S.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  let id = match?.id;

  if (!id) {
    // Not on file: open a profile form for them rather than creating a bare name.
    S.newPlayer = { name };
    S.focusNewPlayerUntil = Date.now() + 2500;
    render();
    return;
  }
  const picked = currentPicked();
  if (picked.some(e => e.player_id === id)) {
    toast(`${name} is already in this tournament`);
    return;
  }
  picked.push({ player_id: id, seed: null });
  render();
  autosaveEntrants();
  app.querySelector('#player-search')?.focus();
}

// A new player's profile, filled in once when they're first added. It is
// stored with the player in the database, and the order of merit pages build
// their profile from it, so there's no yaml file to write.
function newPlayerForm() {
  return `<form class="new-player" data-form="new-player" autocomplete="off">
    <p class="new-player-title">New player profile</p>
    <div class="new-player-grid">
      <label>Name <input name="name" required value="${esc(S.newPlayer.name)}"></label>
      <label>Nickname <input name="nickname" placeholder="Optional"></label>
    </div>
    <div class="seg" role="radiogroup" aria-label="Student or alumni">
      <label><input type="radio" name="year" value="Student" checked> Student</label>
      <label><input type="radio" name="year" value="Alumni"> Alumni</label>
    </div>
    <p class="muted small">Their totals so far, from before live scoring. Leave at 0 if there are none.
      Anything scored on this site from now on is added automatically.</p>
    <div class="new-player-stats">
      <label>180s <input type="number" name="s180" min="0" step="1" value="0" inputmode="numeric"></label>
      <label>100+ checkouts <input type="number" name="s100" min="0" step="1" value="0" inputmode="numeric"></label>
      <label>Sheet legs <input type="number" name="sheets" min="0" step="1" value="0" inputmode="numeric"></label>
    </div>
    <div class="row">
      <button type="button" data-act="cancel-new-player">Cancel</button>
      <button class="primary">Create and add</button>
    </div>
  </form>`;
}

async function refreshSelection(t) {
  S.entrants = check(await sb.from('tournament_players').select('*, players(id,name)').eq('tournament_id', t.id));
}

// ---------------------------------------------------------------- fixture drawing

function orderedEntrantIds() {
  const seeded = S.entrants.filter(e => e.seed != null).sort((a, b) => a.seed - b.seed);
  const unseeded = S.entrants.filter(e => e.seed == null)
    .map(e => [Math.random(), e]).sort((a, b) => a[0] - b[0]).map(([, e]) => e);
  return [...seeded, ...unseeded].map(e => e.player_id);
}

// byes: false leaves the byes for Start event to settle (a provisional draw).
async function insertBracket(t, seededIds, { byes = true } = {}) {
  const { rows, rounds } = buildBracket(seededIds, {
    tournament_id: t.id, legs_to_win: t.knockout_legs_to_win, start_score: t.start_score,
  });
  // Per-round overrides from advanced settings, default for anything not set.
  // Keys count back from the final: 0 is the final, 1 the semi-finals.
  const perRound = t.round_legs?.ko ?? {};
  for (const r of rows) r.legs_to_win = perRound[rounds - r.round] ?? t.knockout_legs_to_win;
  // Insert later rounds first so next_match_id always points at an existing row
  for (let r = rounds; r >= 1; r--) {
    check(await sb.from('matches').insert(rows.filter(x => x.round === r)));
  }
  // Byes: a first-round match with one player is won automatically (the trigger
  // advances them). The database does the whole set in one statement, so a 40 or
  // 80 player draw is one request rather than 24 or 48, and it cannot half-finish.
  if (byes) check(await sb.rpc('admin_resolve_byes', { p_tournament: t.id }));
}

async function drawFixtures() {
  const t = S.sel;
  const ids = orderedEntrantIds();
  if (t.format === 'knockout') return insertBracket(t, ids, { byes: false });

  const groups = allocateGroups(ids, Math.min(t.group_count, Math.floor(ids.length / 2) || 1));
  const rows = [];
  for (const [gi, g] of groups.entries()) {
    const label = String.fromCharCode(65 + gi);
    check(await sb.from('tournament_players').update({ group_label: label })
      .eq('tournament_id', t.id).in('player_id', g));
    roundRobin(g).forEach((pairs, r) => pairs.forEach(([a, b], s) => rows.push({
      tournament_id: t.id, stage: 'group', group_label: label, round: r + 1, slot: s + 1,
      player1_id: a, player2_id: b,
      legs_to_win: t.round_legs?.group ?? t.group_legs_to_win,
      start_score: t.start_score,
    })));
  }
  check(await sb.from('matches').insert(rows));
}

async function drawKnockoutFromGroups() {
  const t = S.sel;
  const labels = [...new Set(S.entrants.map(e => e.group_label).filter(Boolean))].sort();
  const tables = labels.map(g => standings(
    S.entrants.filter(e => e.group_label === g).map(e => e.players),
    S.matches.filter(m => m.stage === 'group' && m.group_label === g),
  ));
  // Everyone's place in their group, for group-stage points, and (for a PC)
  // the Europa takes everyone who didn't qualify.
  const places = tables.flatMap(tb => tb.map((row, i) => ({ player_id: row.id, pos: i + 1 })));
  const toEuropa = check(await sb.rpc('admin_group_places', { p_tournament: t.id, p_places: places }));
  if (toEuropa) toast(`${plural(toEuropa, 'player')} added to the Europa`, false);
  // Seed group winners first (A1, B1, ...), then runners-up, so groupmates avoid each other early
  const qualifiers = [];
  for (let pos = 0; pos < t.advance_per_group; pos++) {
    for (const tb of tables) if (tb[pos]) qualifiers.push(tb[pos].id);
  }
  await insertBracket(t, qualifiers);
}

// ---------------------------------------------------------------- events

async function run(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg, false);
  } catch (e) {
    toast(e.message);
  }
  await refresh();
}

app.addEventListener('input', e => {
  if (e.target.id === 'acc-q') {
    // Filter the rows in place, so typing isn't interrupted by a redraw.
    S.accQ = e.target.value;
    const q = S.accQ.trim().toLowerCase();
    e.target.closest('details').querySelectorAll('tbody tr').forEach(tr => {
      tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q);
    });
    return;
  }
  if (e.target.id !== 'all-players-filter') return;
  S.playerFilter = e.target.value;
  const q = S.playerFilter.trim().toLowerCase();
  app.querySelectorAll('.players-list li').forEach(li => {
    li.hidden = !!q && !li.dataset.name.includes(q);
  });
});

app.addEventListener('keydown', async e => {
  if (e.target.id === 'player-search' && e.key === 'Enter') {
    e.preventDefault();
    await run(addEntrant);
  }
});

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const data = Object.fromEntries(new FormData(f));
  const kind = f.dataset.form;

  if (kind === 'new-player') {
    const name = (data.name ?? '').trim();
    await run(async () => {
      if (!name) throw new Error('Give the player a name');
      if (S.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
        throw new Error(`${name} is already on file. Cancel and add them from the box.`);
      }
      const n = k => Math.max(0, parseInt(data[k], 10) || 0);
      const id = check(await sb.rpc('admin_add_player', {
        p_name: name,
        p_year: data.year || null,
        p_nickname: (data.nickname ?? '').trim() || null,
        p_180s: n('s180'),
        p_100_plus: n('s100'),
        p_sheet_legs: n('sheets'),
      }));
      syncSeeds();
      const picked = currentPicked();
      if (!picked.some(e => e.player_id === id)) picked.push({ player_id: id, seed: null });
      S.newPlayer = null;
      autosaveEntrants();
    }, `${name} created and added`);
    return;
  }
  if (kind === 'tournament') {
    await run(async () => {
      const row = check(await sb.from('tournaments').insert({
        name: data.name.trim(),
        format: data.format,
        starts_at: data.starts_at ? new Date(data.starts_at).toISOString() : null,
        start_score: Number(data.start_score),
        group_count: Number(data.group_count),
        advance_per_group: Number(data.advance_per_group),
        group_legs_to_win: Number(data.group_legs_to_win),
        knockout_legs_to_win: Number(data.knockout_legs_to_win),
        ...createFlags(),
        // Doubles never counts for the order of merit (the database insists).
        ...(data.is_doubles ? { is_doubles: true, counts_for_oom: false, is_major: false } : {}),
      }).select().single());
      if (data.scoring_password?.trim()) {
        check(await sb.rpc('admin_set_scoring_password', {
          p_tournament: row.id, p_password: data.scoring_password.trim(),
        }));
      }
      S.sel = row;
      S.picked = [];
    }, 'Tournament created');
  }
});

app.addEventListener('click', async e => {
  if (e.target.closest('[data-act="cancel-new-player"]')) {
    S.newPlayer = null;
    render();
    app.querySelector('#player-search')?.focus();
    return;
  }
  const el = e.target.closest('button');
  if (!el || el.closest('form')) return;
  const t = S.sel;

  if (el.dataset.manage) {
    S.sel = S.tournaments.find(x => x.id === el.dataset.manage);
    S.picked = null;   // rebuilt from whatever that tournament already has
    S.entrantState = '';
    S.teams = null;
    await refresh();
    window.scrollTo(0, 0);
    return;
  }
  if (el.dataset.boardmove) {
    const b = [...(S.sel.boards ?? [])];
    const i = Number(el.dataset.boardmove), j = i + Number(el.dataset.dir);
    if (j < 0 || j >= b.length) return;
    [b[i], b[j]] = [b[j], b[i]];
    await saveBoards({ boards: b }, 'Board order saved');
    return;
  }
  if (el.dataset.uncall) {
    await run(async () => check(await sb.rpc('admin_uncall', { p_match: el.dataset.uncall })), 'Call removed');
    return;
  }
  if (el.dataset.act === 'call-boards') {
    const picks = [...app.querySelectorAll('[data-callpick]:checked')].map(c => ({
      id: c.dataset.callpick,
      board: app.querySelector(`[data-callboard="${c.dataset.callpick}"]`)?.value.trim() ?? '',
    }));
    if (!picks.length) { toast('Tick at least one match'); return; }
    const missing = picks.filter(p => !p.board).length;
    if (missing) { toast(`Give ${missing === 1 ? 'that match' : 'each ticked match'} a board number`); return; }
    const now = new Date().toISOString();
    await run(async () => {
      for (const p of picks) {
        check(await sb.from('matches').update({ board: p.board, called_at: now }).eq('id', p.id));
      }
    }, picks.length === 1 ? 'Match called' : `${picks.length} matches called`);
    return;
  }
  if (el.dataset.release) {
    await run(async () => check(await sb.rpc('release_match', { p_match: el.dataset.release })), 'Scorer released');
    return;
  }
  if (el.dataset.drop) {
    syncSeeds();
    S.picked = currentPicked().filter(e => e.player_id !== el.dataset.drop);
    S.teams = (S.teams ?? []).filter(x => x.a !== el.dataset.drop && x.b !== el.dataset.drop);
    render();
    autosaveEntrants();
    return;
  }
  if (el.dataset.unteam != null) {
    syncTeamSeeds();
    S.teams.splice(Number(el.dataset.unteam), 1);
    render();
    autosaveEntrants();
    return;
  }
  if (el.dataset.remove) {
    const pc = !el.dataset.notpc;
    if (!confirm(`Remove ${el.dataset.name}?${pc ? ' Fixtures after it move up a number.' : ''} `
      + 'You can restore it from Recently deleted for 24 hours.')) return;
    await run(async () => {
      check(await sb.rpc('admin_delete_tournament', { p_tournament: el.dataset.remove }));
      if (S.sel?.id === el.dataset.remove) S.sel = null;
    }, 'Removed, restorable for 24 hours');
    return;
  }
  if (el.dataset.edit) {
    S.editMatch = S.editMatch === el.dataset.edit ? null : el.dataset.edit;
    render();
    return;
  }
  if (el.dataset.setresult) {
    const box = el.closest('.result-edit');
    const legs = n => parseInt(box.querySelector(`[data-rlegs="${n}"]`).value, 10) || 0;
    const w = box.querySelector('[data-rwinner]').value;
    await run(async () => {
      check(await sb.rpc('admin_set_result', {
        p_match: el.dataset.setresult,
        p_p1_legs: legs(1),
        p_p2_legs: legs(2),
        p_winner: w === '' ? null : Number(w),
      }));
      S.editMatch = null;
    }, 'Result saved');
    return;
  }
  if (el.dataset.reopen) {
    if (confirm('Reopen this match? Every dart recorded for it will be deleted.')) {
      await run(async () => {
        check(await sb.rpc('admin_reopen_match', { p_match: el.dataset.reopen }));
        S.editMatch = null;
      }, 'Match reopened');
    }
    return;
  }

  switch (el.dataset.act) {
    case 'replace': {
      const pid = app.querySelector('#withdraw-player')?.value;
      if (!pid) { toast('Pick who\'s going out first'); break; }
      const typed = (app.querySelector('#replace-player')?.value ?? '').trim().toLowerCase();
      const pl = S.players.find(p => p.name.toLowerCase() === typed);
      if (!pl) { toast(typed ? 'No player with that name' : 'Type who\'s coming in'); break; }
      const who = S.players.find(p => p.id === pid)?.name ?? 'them';
      const all = !!app.querySelector('#withdraw-void-all')?.checked;
      if (!confirm(`Replace ${who} with ${pl.name} in ${t.name}? ${all ? voidAllNote(who) : ''}`)) break;
      await run(async () => {
        check(await sb.rpc('admin_replace_player', { p_tournament: t.id, p_old: pid, p_new: pl.id, p_void_all: all }));
        await refreshSelection(t);
      }, `${pl.name} is in for ${who}`);
      break;
    }
    case 'withdraw': {
      const pid = app.querySelector('#withdraw-player')?.value;
      if (!pid) { toast('Pick a player first'); break; }
      const who = S.players.find(p => p.id === pid)?.name ?? 'them';
      const all = !!app.querySelector('#withdraw-void-all')?.checked;
      if (!confirm(`Withdraw ${who} from ${t.name}? ${all ? voidAllNote(who) : ''}`)) break;
      await run(async () => {
        check(await sb.rpc('admin_withdraw_player', { p_tournament: t.id, p_player: pid, p_void_all: all }));
        await refreshSelection(t);
      }, `${who} withdrawn`);
      break;
    }
    case 'late-add': {
      const typed = (app.querySelector('#late-player')?.value ?? '').trim().toLowerCase();
      const pl = S.players.find(p => p.name.toLowerCase() === typed);
      if (!pl) { toast(typed ? 'No player with that name. Only players who already have a profile can be added.' : 'Type a player first'); break; }
      const opp = app.querySelector('#late-opp')?.value || null;
      const oppName = opp ? S.players.find(p => p.id === opp)?.name ?? 'them' : 'someone picked at random';
      if (!confirm(`Add ${pl.name} to ${t.name}, playing ${oppName} in a preliminary match?`)) break;
      await run(async () => {
        check(await sb.rpc('admin_add_late_player', { p_tournament: t.id, p_player: pl.id, p_opponent: opp }));
        await refreshSelection(t);
      }, `${pl.name} added`);
      break;
    }
    case 'add-entrant':
      await run(addEntrant);
      break;
    case 'pair-ticked':
      pairTicked();
      autosaveEntrants();
      break;
    case 'pair-random':
      pairRandom();
      autosaveEntrants();
      break;
    case 'draw':
      if (confirm('Draw fixtures now? This locks in who is playing.')) {
        clearTimeout(entrantTimer);
        await entrantSaving;
        await run(async () => {
          await saveEntrants(t);   // whatever is ticked on screen, including the default of everyone
          const legs = S.editLegs ?? legsFrom('adv-manage');
          check(await sb.from('tournaments').update({ round_legs: legs }).eq('id', t.id));
          S.editLegs = null;
          await refreshSelection(t);
          S.sel = check(await sb.from('tournaments').select('*').eq('id', t.id).single());
          // Provisional first, so the matches are hidden from the moment they exist.
          check(await sb.from('tournaments').update({ draw_provisional: true }).eq('id', t.id));
          await drawFixtures();
        }, 'Provisional draw made. Only admins can see it until you start the event.');
      }
      break;
    case 'redraw':
      if (confirm('Throw this draw away and draw again?')) {
        await run(async () => {
          check(await sb.rpc('admin_clear_draw', { p_tournament: t.id }));
          await refreshSelection(t);
          S.sel = check(await sb.from('tournaments').select('*').eq('id', t.id).single());
          await drawFixtures();
        }, 'Redrawn');
      }
      break;
    case 'start-event':
      if (confirm('Start the event? Everyone will see the draw, and it can\'t be redrawn after this.')) {
        await run(async () => { check(await sb.rpc('admin_start_event', { p_tournament: t.id })); }, 'Event started. The draw is live.');
      }
      break;
    case 'round-legs': {
      const [stage, round] = el.dataset.rl.split(':');
      const v = parseInt(app.querySelector(`[data-rlegs="${el.dataset.rl}"]`)?.value, 10);
      if (!(v >= 1 && v <= 15)) { toast('Legs to win must be between 1 and 15'); break; }
      await run(async () => {
        const n = check(await sb.rpc('admin_set_round_legs', { p_tournament: t.id, p_stage: stage, p_round: Number(round), p_legs: v }));
        toast(n ? `${n} match${n === 1 ? '' : 'es'} now first to ${v}` : `Saved: first to ${v}`, false);
      });
      break;
    }
    case 'draw-ko':
      await run(async () => {
        // Save the legs for each knockout round first, so the draw uses them.
        const legs = S.editLegs ?? legsFrom('adv-manage');
        const saved = { ...(t.round_legs ?? {}), ko: legs.ko ?? {} };
        S.sel = check(await sb.from('tournaments').update({ round_legs: saved }).eq('id', t.id).select().single());
        S.editLegs = null;
        await drawKnockoutFromGroups();
      }, 'Knockout drawn');
      break;
    case 'set-pw': {
      const v = app.querySelector('#pw-set')?.value.trim() ?? '';
      if (!v) { toast('Type a password first, or press Remove'); break; }
      await run(async () => check(await sb.rpc('admin_set_scoring_password', {
        p_tournament: t.id, p_password: v,
      })), 'Password saved');
      break;
    }
    case 'clear-pw':
      if (confirm('Remove the password? Anyone will be able to score this tournament.')) {
        await run(async () => check(await sb.rpc('admin_set_scoring_password', {
          p_tournament: t.id, p_password: null,
        })), 'Password removed');
      }
      break;
    case 'bet-summary': {
      const day = app.querySelector('#bet-sum-day')?.value;
      if (!day) { toast('Pick a date'); break; }
      S.betSumDay = day;
      await run(async () => {
        const data = check(await sb.rpc('admin_betting_summary', { p_day: day }));
        if (!data) throw new Error('Admins only');
        const { bettingSummaryCard, share } = await import('../share-card.js');
        await share(await bettingSummaryCard(data), { filename: `betting-${day}.png`, title: 'GuinnessBet summary' });
      });
      break;
    }
    case 'signout':
      await signOut();
      break;
    case 'snap-main':
      await run(() => downloadSnapshot(false), 'rankings.csv downloaded');
      break;
    case 'snap-pc':
      await run(() => downloadSnapshot(true), 'pc-rankings.csv downloaded');
      break;
    case 'pcs-toggle':
      S.pcsAll = !S.pcsAll;
      render();
      break;
    case 'schedule-pcs': {
      const weeks = parseInt(prompt('How many more weeks of Monday PCs?', '12'), 10);
      if (!weeks || weeks < 1) break;
      await run(async () => {
        const added = check(await sb.rpc('admin_schedule_pcs', { p_weeks: weeks }));
        toast(added ? `${added} fixture${added > 1 ? 's' : ''} added` : 'Those weeks already have fixtures', false);
      });
      break;
    }
    case 'save-format': {
      const box = el.closest('.format-box');
      const v = k => box.querySelector(`[data-fmt="${k}"]`);
      const upd = {};
      if (v('format')) upd.format = v('format').value;
      for (const k of ['group_count', 'advance_per_group', 'group_legs_to_win']) {
        if (!v(k) || v(k).closest('[hidden]')) continue;
        const n = parseInt(v(k).value, 10);
        if (!(n >= 1)) { toast('Use whole numbers of 1 or more'); return; }
        upd[k] = n;
      }
      // Everyone can't qualify: each group needs at least one more player than goes through.
      const fmt = upd.format ?? t.format, gc = upd.group_count ?? t.group_count, adv = upd.advance_per_group ?? t.advance_per_group;
      const n = currentPicked().length || S.entrants.length;
      if (fmt === 'groups_knockout' && n && adv >= Math.floor(n / gc)) {
        toast(`With ${n} players in ${plural(gc, 'group')}, fewer than ${Math.floor(n / gc)} can qualify from each`);
        return;
      }
      await run(async () => {
        S.sel = check(await sb.from('tournaments').update(upd).eq('id', t.id).select().single());
      }, 'Format saved');
      break;
    }
    case 'save-points': {
      const box = app.querySelector('#adv-manage .oom-box');
      const sched = {};
      box.querySelectorAll('[data-pts]').forEach(i => {
        sched[i.dataset.pts] = parseInt(i.value, 10) || 0;
      });
      await run(async () => check(await sb.from('tournaments').update({
        points_schedule: sched,
        counts_for_oom: box.querySelector('[data-oom-counts]').checked,
        is_major: box.querySelector('[data-oom-major]').checked,
      }).eq('id', t.id)), 'Points saved');
      break;
    }
    case 'award':
      await run(async () => {
        const n = check(await sb.rpc('admin_award_tournament', { p_tournament: t.id }));
        toast(`Points awarded to ${n} player${n === 1 ? '' : 's'}`, false);
      });
      break;
    case 'clear-points':
      if (confirm('Remove this tournament\'s order of merit points?')) {
        await run(async () => check(await sb.rpc('admin_clear_points', { p_tournament: t.id })), 'Points removed');
      }
      break;
    case 'finish': {
      const champ = app.querySelector('[data-champion]')?.value || null;
      const left = S.matches.filter(m => m.status !== 'complete' && m.player1_id && m.player2_id).length;
      if (left && !confirm(`${left} match(es) are still unfinished. Close the tournament anyway?`)) break;
      if (!champ && !confirm('No winner selected. Close it without recording one?')) break;
      await run(async () => {
        // Round robin: record where everyone finished in their table, which
        // decides their order of merit points.
        if (t.format === 'groups') {
          const labels = [...new Set(S.entrants.map(e => e.group_label).filter(Boolean))];
          const places = labels.flatMap(g => standings(
            S.entrants.filter(e => e.group_label === g).map(e => e.players),
            S.matches.filter(m => m.stage === 'group' && m.group_label === g),
          ).map((row, i) => ({ player_id: row.id, pos: i + 1 })));
          check(await sb.rpc('admin_group_places', { p_tournament: t.id, p_places: places }));
        }
        check(await sb.rpc('admin_finish_tournament', { p_tournament: t.id, p_champion: champ }));
      }, 'Tournament finished');
      break;
    }
    case 'unfinish':
      await run(async () => check(await sb.rpc('admin_unfinish_tournament', { p_tournament: t.id })), 'Tournament reopened');
      break;
    case 'reset':
      if (confirm('Delete every match and score in this tournament?')) {
        await run(async () => {
          check(await sb.from('matches').delete().eq('tournament_id', t.id));
          check(await sb.from('tournament_players').update({ group_label: null, group_pos: null }).eq('tournament_id', t.id));
        }, 'Fixtures deleted');
      }
      break;
    case 'delete':
      if (confirm(`Delete ${t.name}? You can restore it from Recently deleted for 24 hours.`)) {
        await run(async () => {
          check(await sb.rpc('admin_delete_tournament', { p_tournament: t.id }));
          S.sel = null;
        }, 'Deleted, restorable for 24 hours');
      }
      break;
    case 'restore':
      await run(async () => check(await sb.rpc('admin_restore_tournament', {
        p_tournament: el.dataset.id,
      })), 'Restored');
      break;
    case 'purge':
      if (confirm('Delete this permanently? It cannot be undone.')) {
        await run(async () => check(await sb.rpc('admin_purge_tournament', {
          p_tournament: el.dataset.id,
        })), 'Deleted permanently');
      }
      break;
  }
});

app.addEventListener('toggle', e => {
  if (e.target.dataset?.keep) {
    S.kept.set(e.target.dataset.keep, e.target.open);
    try { localStorage.setItem(KEPT_KEY, JSON.stringify(Object.fromEntries(S.kept))); } catch { /* private mode */ }
  }
  if (e.target.matches('details.entrant-box')) S.entrantsOpen = e.target.open;
  if (e.target.matches('details.accounts-section')) S.accOpen = e.target.open;
  if (e.target.matches('details.archive-box')) S.archiveOpen = e.target.open;
  if (e.target.matches('details.players-box')) S.allPlayersOpen = e.target.open;
  if (e.target.matches('details.adv-fold')) {
    S.advOpen[e.target.closest('form') ? 'create' : 'manage'] = e.target.open;
  }
}, true);

function syncFormatFields(form) {
  const fmt = form.querySelector('[name=format]').value;
  form.querySelectorAll('.groups-only').forEach(el => { el.hidden = fmt === 'knockout'; });
  form.querySelectorAll('.ko-groups').forEach(el => { el.hidden = fmt !== 'groups_knockout'; });
  form.querySelectorAll('.ko-only').forEach(el => { el.hidden = fmt === 'groups'; });
  const help = form.querySelector('.fmt-help');
  if (help) help.textContent = FORMAT_HELP[fmt];
  // A round robin is usually one table of everyone.
  const gc = form.querySelector('[name=group_count]');
  if (fmt === 'groups' && gc && gc.value === '2' && !gc.dataset.touched) gc.value = '1';
}

app.addEventListener('change', async e => {
  // The points for each finishing spot only matter while the tournament
  // counts towards the order of merit.
  if (e.target.matches('[data-oom-counts]')) {
    const table = e.target.closest('.oom-box')?.querySelector('.points-plan');
    if (table) table.hidden = !e.target.checked;
    return;
  }
  if (e.target.matches('[data-fmt="format"]')) {
    const box = e.target.closest('.format-box');
    box.querySelectorAll('.fmt-groups').forEach(el => { el.hidden = e.target.value === 'knockout'; });
    box.querySelectorAll('.fmt-ko-groups').forEach(el => { el.hidden = e.target.value !== 'groups_knockout'; });
    const help = box.querySelector('.fmt-help');
    if (help) help.textContent = FORMAT_HELP[e.target.value];
    return;
  }
  if (e.target.matches('[data-seed], [data-tseed]')) { autosaveEntrants(); return; }
  if (e.target.matches('[name=group_count]')) e.target.dataset.touched = '1';
  if (e.target.matches('[name=format]')) {
    syncFormatFields(e.target.closest('form'));
  } else if (e.target.matches('#adv-manage [data-legs]')) {
    S.editLegs = legsFrom('adv-manage');
  } else if (e.target.matches('[data-doubles]')) {
    // Only before the draw. Doubles can't count for the order of merit, and
    // a doubles event's entrants are teams, so switching back clears them.
    const t = S.sel, on = e.target.checked;
    if (on && t.is_pc) { e.target.checked = false; toast('A PC can\'t be a doubles event'); return; }
    if (on && (t.counts_for_oom || t.is_major) && !confirm('Doubles events don\'t count for the order of merit. Turn that off and make this doubles?')) { e.target.checked = false; return; }
    if (!on && S.entrants.length && !confirm('Switch back to singles? The teams entered so far will be cleared.')) { e.target.checked = true; return; }
    await run(async () => {
      if (!on && S.entrants.length) check(await sb.from('tournament_players').delete().eq('tournament_id', t.id));
      check(await sb.from('tournaments').update(on ? { is_doubles: true, counts_for_oom: false, is_major: false } : { is_doubles: false }).eq('id', t.id));
      S.picked = null;
      S.teams = null;
    }, on ? 'Now a doubles event' : 'Now a singles event');
  } else if (e.target.matches('[data-status]')) {
    await run(async () => check(await sb.from('tournaments').update({ status: e.target.value }).eq('id', S.sel.id)));
  } else if (e.target.matches('[data-move]')) {
    const v = e.target.value;
    if (!v) return;
    await run(async () => check(await sb.rpc('admin_move_tournament', {
      p_tournament: e.target.dataset.move,
      p_starts_at: new Date(v).toISOString(),
    })), 'Fixture moved');
  } else if (e.target.matches('[data-boardcount]')) {
    const n = Number(e.target.value);
    if (!Number.isInteger(n) || n < 0 || n > 40) { toast('Boards must be a whole number from 0 to 40'); return; }
    let b = [...(S.sel.boards ?? [])];
    // More boards: add the next unused numbers. Fewer: drop the worst ranked.
    for (let k = 1; b.length < n; k++) if (!b.includes(String(k))) b.push(String(k));
    b = b.slice(0, n);
    await saveBoards({ boards: b }, `${n} board${n === 1 ? '' : 's'}`);
  } else if (e.target.matches('[data-autoboards]')) {
    await saveBoards({ auto_boards: e.target.checked },
      e.target.checked ? 'Automatic board calls on' : 'Automatic board calls off');
  } else if (e.target.matches('[data-referee]')) {
    await run(async () => check(await sb.rpc('admin_set_referee',
      { p_match: e.target.dataset.referee, p_player: e.target.value || null })), 'Referee changed');
  } else if (e.target.matches('[data-dartlimit]')) {
    const raw = e.target.value.trim();
    const v = raw === '' ? null : Number(raw);
    if (v !== null && (!Number.isInteger(v) || v < 3 || v > 300)) { toast('Dart limit must be a whole number from 3 to 300'); return; }
    await run(async () => check(await sb.from('tournaments').update({ dart_limit: v }).eq('id', S.sel.id)),
      v ? `Dart limit set to ${v}` : 'Dart limit removed');
  } else if (e.target.matches('[data-board]')) {
    const board = e.target.value.trim();
    let msg = null;
    await run(async () => {
      const swapped = check(await sb.rpc('admin_set_board', { p_match: e.target.dataset.board, p_board: board || null }));
      msg = swapped ? `Swapped boards with ${swapped}` : board ? `Moved to board ${board}` : 'Board cleared';
    });
    if (msg) toast(msg, false);
  }
});

init();

// ---------------------------------------------------------------- live updates

// The public pages update themselves as matches are scored; this does the same
// here. A score change for the tournament being managed is merged straight
// into what's on screen. Anything bigger (a new round filled in, a tournament
// added or moved, a Europa gaining players) reloads the data.
//
// The panel is redrawn from scratch, which would throw away anything half
// typed. So while you're typing in a box, or have changed a box or tick
// without saving it, the update waits and is applied once you're done.
const live = { fetch: false, timer: null };

function editingNow() {
  const a = document.activeElement;
  if (a && app.contains(a) && a.matches('input, select, textarea') && a.id !== 'all-players-filter') return true;
  if (S.newPlayer) return true;
  return [...app.querySelectorAll('input, select, textarea')].some(el => {
    if (el.id === 'all-players-filter') return false;
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if (el.tagName === 'SELECT') {
      const def = [...el.options].findIndex(o => o.defaultSelected);
      return el.selectedIndex !== (def === -1 ? 0 : def);
    }
    return el.value !== el.defaultValue;
  });
}

function liveSoon(delay = 400) {
  clearTimeout(live.timer);
  live.timer = setTimeout(applyLive, delay);
}

async function applyLive() {
  if (!S.role) return;                                  // not signed in yet
  if (editingNow()) { liveSoon(1500); return; }
  try {
    if (live.fetch) {
      live.fetch = false;
      await refresh();
    } else {
      render();
    }
  } catch {
    live.fetch = true;
    liveSoon(5000);
  }
}

function onMatchChange({ eventType, new: row, old }) {
  if (!S.sel) return;
  if (eventType === 'UPDATE') {
    // A result in a PC can add players to the Europa being managed.
    if (S.sel.parent_id && row.tournament_id === S.sel.parent_id && row.winner_id !== undefined) {
      live.fetch = true;
      return liveSoon();
    }
    if (row.tournament_id !== S.sel.id) return;
    const i = S.matches.findIndex(m => m.id === row.id);
    const prev = S.matches[i];
    // New players in a match (the next round filling in) need their names fetched.
    if (!prev || prev.player1_id !== row.player1_id || prev.player2_id !== row.player2_id) {
      live.fetch = true;
    } else {
      S.matches[i] = { ...prev, ...row, p1: prev.p1, p2: prev.p2 };
    }
    return liveSoon();
  }
  if ((row && row.tournament_id === S.sel.id) || S.matches.some(m => m.id === old?.id)) {
    live.fetch = true;
    liveSoon();
  }
}

sb.channel('admin-live')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, onMatchChange)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments' }, () => { live.fetch = true; liveSoon(); })
  .subscribe(status => {
    // After a dropped connection, catch up on anything missed.
    if (status === 'SUBSCRIBED' && S.role) { live.fetch = true; liveSoon(); }
  });

// Phones and sleeping laptops miss messages; catch up when the page is back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.role) { live.fetch = true; liveSoon(); }
});

async function init() {
  try {
    await initInner();
  } catch (e) {
    showLoadError(app, e);
  }
}
