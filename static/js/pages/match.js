import {
  sb, showLoadError, showMissing, validId, qs, esc, debounce, toast, ensureSignedIn, currentUserId, matchLabel, hasPlayers, winnerSide, formatText, HUBS, MATCH_SELECT,
} from '../db.js';
import { mountChat } from '../chat.js';
import { loadSeeds, seedTag } from '../ui.js';
import { oomScores, liveChance, pctPair, isThin, teamPreview } from '../winprob.js';
import { matchPrices, fewDarts } from '../prices.js';
import { loadAccount, account, slipEvent, myBetsOn, myBetsHtml, betBarHtml, accaHas, accaToggle, accaPicks, setBuilderPricer } from '../betting.js';
import { marketsAllowed, pickLabel, legTitle } from '../markets.js';
import { matchBook, marketGroups, outcomeOf } from '../builder.js';
import { checkout, minDarts, isValidVisit, playerStats, QUICK_SCORES, maxDoubles } from '../darts.js';
import { makeBot, botLevel, throwVisit } from '../dartbot.js';

const app = document.getElementById('app');
const id = qs('id');

const S = {
  match: null, legs: [], visits: [], koRounds: 0, uid: null,
  entry: '', busy: false, pendingCheckout: null, pendingDoubles: null, pendingBull: false, askPw: false,
  shotTimer: null, preview: undefined, watchers: 0, watch: null, trackedAs: null,
  // Picking players for a UDUK or Franny game.
  editPlayers: false, pick: null, oomPlayers: null,
  // DartBot: the bots on side 2, and the visit being thrown.
  bots: null, botThrow: null, botBusy: false,
};

// ---------------------------------------------------------------- data

async function loadInner() {
  const [m, l, v] = await Promise.all([
    sb.from('matches').select(`${MATCH_SELECT}, tournament:tournaments(*)`).eq('id', id).single(),
    sb.from('legs').select('*').eq('match_id', id).order('leg_no'),
    sb.from('visits').select('*').eq('match_id', id).order('id'),
    loadSeeds({ match: id }),
  ]);
  // Gone: deleted by whoever set it up, or a DartBot game left too long.
  if (m.error?.code === 'PGRST116' || (!m.error && !m.data)) {
    app.innerHTML = `<section class="panel narrow"><h1>Match not found</h1>
      <p class="muted">This match has been deleted.</p>
      <p><a href="/match-hub/">Back to the match hub</a> · <a href="/dartbot/">Play DartBot</a></p></section>`;
    S.match = null;
    return;
  }
  const err = m.error || l.error || v.error;
  if (err) {
    app.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  S.match = m.data;
  S.legs = l.data;
  S.visits = v.data;
  S.uid = await currentUserId();
  // A DartBot game: build the bots once, from the players they copy.
  if (isBotGame() && !S.bots) {
    const { data } = await sb.rpc('dartbot_players');
    const byId = new Map((data ?? []).map(p => [p.id, p]));
    S.bots = S.match.tournament.bot_ids.map(b => {
      const p = byId.get(b);
      return {
        id: b, slug: p?.slug, taunt: p?.bot_taunt ?? null, pace: Number(p?.bot_pace) || 1, theme: p?.bot_theme ?? null,
        bot: makeBot(botLevel(p?.career, p?.provisional_avg, p?.dbl_darts)),
      };
    });
    // Some bots bring their own look to the page (The Villain: dark red).
    const theme = S.bots.find(x => x.theme)?.theme;
    if (theme) document.body.classList.add(`theme-${theme}`);
  }

  if (S.match.stage === 'knockout' && !S.koRounds) {
    const r = await sb.from('matches').select('round').eq('tournament_id', S.match.tournament_id)
      .eq('stage', 'knockout').order('round', { ascending: false }).limit(1);
    S.koRounds = r.data?.[0]?.round ?? 1;
  }
  // Before a match starts, spectators get both players' figures and their
  // head-to-head. Fetched once; it doesn't change while the match waits.
  // UDUK / Franny games waiting for players: the OoM list to pick from.
  if (S.match.tournament?.kind && S.match.status === 'pending' && !S.oomPlayers) {
    S.oomPlayers = (await sb.from('players').select('id,name').eq('is_team', false).order('name')).data ?? [];
  }
  // A finished match's win probability chart uses what the model knew when
  // the match started, saved as it went live, so it never changes afterwards.
  if (S.match.status === 'complete' && S.preview === undefined) {
    const [ms, ps] = await Promise.all([
      sb.from('model_snapshots').select('features').eq('match_id', id).maybeSingle(),
      sb.from('preview_snapshots').select('names, oom').eq('match_id', id).maybeSingle(),
    ]);
    if (ms.data?.features) S.preview = ms.data.features;
    else if (ps.data?.names) {
      S.names = ps.data.names;
      S.preview = teamPreview(ps.data.names, ps.data.oom ?? []);
      if (S.preview && !S.preview.unavailable) S.preview.h2h = ps.data.names?.h2h ?? [];
    }
  }
  // Upcoming matches use it for the preview, finished ones for the win probability chart.
  if (S.match.status !== 'live' && S.match.player1_id && S.match.player2_id && S.preview === undefined) {
    S.preview = null;   // so a second load doesn't fetch it again
    // The scoring markets also need each player's visit record; only before the match.
    const wantFigs = S.match.status === 'pending' && marketsAllowed(S.match).stats;
    const [pv, fg] = await Promise.all([
      sb.rpc('match_preview', { p_match: id }),
      wantFigs ? sb.rpc('market_figures', { p_match: id }) : Promise.resolve({ data: null }),
    ]);
    S.preview = pv.error ? null : pv.data;
    S.figs = fg.error ? null : fg.data;
    S.markets = undefined;
    // Order of merit standing, a small extra factor in the GuinnessBet prices.
    if (S.preview) {
      const oom = await sb.rpc('oom_table');
      if (!oom.error) S.preview.oom = oomScores(oom.data ?? [], nameOf(1), nameOf(2));
    }
  } else if (S.match.status !== 'live' && hasPlayers(S.match) && S.preview === undefined) {
    // Doubles, trebles, guests and friendlies: typed-in names, rated player by player.
    S.preview = null;
    const [np, oom] = await Promise.all([sb.rpc('names_preview', { p_match: id }), sb.rpc('oom_table')]);
    if (!np.error) {
      S.names = np.data;
      S.preview = teamPreview(np.data, oom.data ?? []);
      if (S.preview && !S.preview.unavailable) S.preview.h2h = np.data?.h2h ?? [];
    }
  }
  // Your own bets on it: fetched once, and again when the match starts or
  // finishes (to show the result).
  if (S.betsFor !== S.match.status) {
    S.betsFor = S.match.status;
    if (S.myBets === undefined) S.myBets = [];
    loadAccount().then(a => (a ? refreshBets().then(render) : null)).catch(() => {});
  }
  render();
  watch();
  // Spectators get a short intro card as the match starts.
  if (S.match.status === 'live' && !isScorer()) {
    import('../intro-card.js').then(x => x.maybeShowIntro({ match: S.match, round: matchLabel(S.match, S.koRounds), scoring: isScorer(), nameOf })).catch(() => {});
  }
}
const reload = debounce(load, 120);

// Pulls only the visits recorded since the last one we hold, instead of the
// whole match every time a dart is thrown. Returns false when a plain top-up
// can't be trusted, in which case the caller does a full reload.
// Goes up by at least one every time a leg is won, including the leg that
// wins a set (where the legs go back to 0). Going down means an undo.
const progress = r => ((r.p1_sets ?? 0) + (r.p2_sets ?? 0)) * 1000 + r.p1_legs + r.p2_legs;

async function topUp(row) {
  const prev = S.match;
  if (!prev || row.id !== prev.id) return false;
  // Scores going backwards means an undo or an admin edit: refetch properly.
  if (progress(row) < progress(prev)) return false;
  if (row.status !== prev.status) return false;

  // A leg has been won, so the legs table has changed underneath us: the old
  // leg gained a winner and a new one was inserted.
  const legWon = progress(row) > progress(prev);

  const lastId = S.visits.length ? S.visits[S.visits.length - 1].id : 0;
  const { data, error } = await sb.from('visits').select('*')
    .eq('match_id', id).gt('id', lastId).order('id');
  if (error) return false;

  // Two updates can describe the same visit, so never add one twice.
  const known = new Set(S.visits.map(v => v.id));
  const fresh = data.filter(v => !known.has(v.id));

  // Nothing new and no leg change, but the row moved anyway: reload properly.
  if (!fresh.length && !legWon) return false;
  S.visits.push(...fresh);

  if (legWon || fresh.some(v => !S.legs.some(l => l.id === v.leg_id))) {
    const legs = await sb.from('legs').select('*').eq('match_id', id).order('leg_no');
    if (legs.error) return false;
    S.legs = legs.data;
  }

  S.match = { ...prev, ...row, p1: prev.p1, p2: prev.p2, tournament: prev.tournament };
  render();
  return true;
}

// Realtime updates are handled one at a time. record_visit can emit two row
// updates for a single visit, and letting them overlap used to fetch the same
// visit twice and count its darts at double twice.
let queue = Promise.resolve();
async function onMatchRow(row) {
  if (S.busy) return;                       // our own write, load() follows it
  const prev = S.match;
  const legWon = prev && progress(row) > progress(prev);
  const winner = !legWon ? null
    : (row.p1_sets ?? 0) !== (prev.p1_sets ?? 0) ? 1
    : (row.p2_sets ?? 0) !== (prev.p2_sets ?? 0) ? 2
    : row.p1_legs > prev.p1_legs ? 1 : 2;
  const legNo = S.legs.filter(l => l.winner).length + 1;

  if (!await topUp(row)) await load();

  // Spectators get a brief confirmation, then the next leg. The scorer already
  // knows, having just entered it, and the end of the match has its own banner.
  if (legWon && (!isScorer() || isRemote()) && row.status !== 'complete') {
    showGameShot(winner, legNo);
  }
}

// Lives on <body>, outside the markup render() replaces. Keeping it inside
// meant the second update for the same leg rebuilt the node and restarted its
// fade-in, which looked like the card flashing twice.
function showGameShot(player, legNo) {
  clearTimeout(S.shotTimer);
  let el = document.getElementById('game-shot');
  if (!el) {
    el = document.createElement('div');
    el.id = 'game-shot';
    el.className = 'modal shot';
    document.body.appendChild(el);
  }
  el.innerHTML = `<div class="shot-box">
    <div class="shot-title">Game shot</div>
    <div class="shot-name">${esc(nameOf(player))}</div>
    <div class="shot-leg">wins leg ${legNo}</div>
  </div>`;
  S.shotTimer = setTimeout(() => el.remove(), 2600);
}

function derive() {
  const m = S.match;
  const leg = S.legs[S.legs.length - 1] ?? null;
  const legVisits = leg ? S.visits.filter(v => v.leg_id === leg.id) : [];
  const rem = { 1: m.start_score, 2: m.start_score };
  for (const v of legVisits) rem[v.player] = v.remaining;
  const turn = m.status === 'live' && leg && !leg.winner
    ? (legVisits.length % 2 === 0 ? leg.starter : 3 - leg.starter)
    : null;
  return { leg, legVisits, rem, turn };
}

const nameOf = n => (n === 1 ? S.match.p1?.name ?? S.match.p1_name : S.match.p2?.name ?? S.match.p2_name) ?? 'TBC';
const isFriendly = () => !!S.match.tournament?.is_friendly;
// DartBot games: side 2 is the bot (or two bots in pairs).
const isBotGame = () => !!S.match?.tournament?.bot_ids?.length;
const botTurn = d => isBotGame() && d.turn === 2;
const hubKind = () => S.match.tournament?.kind ?? null;   // 'uduk' or 'franny' for a team match game
// A remote friendly has two scorers, one per player, each on their own phone.
const isRemote = () => !!S.match.tournament?.is_remote;
const mySeat = () => !S.uid ? 0
  : S.match.scorer_id === S.uid ? 1
  : isRemote() && S.match.scorer2_id === S.uid ? 2 : 0;
const isScorer = () => mySeat() > 0;
// Whether this scorer enters the visit being thrown now. Always, except in a
// remote friendly, where it has to be their own player's turn.
const myTurn = d => !isRemote() || (d.turn !== null && d.turn === mySeat());

// Team match games have a set throw (the database applies the same rule).
// UDUK: bull off winners throw first in the odd numbered games, and in a
// cup decider. Franny: the away team in the odd games. null = ask who won the bull.
function setThrower(m) {
  const t = m.tournament;
  if (!t?.kind) return null;
  if (m.game_type === 'decider') return t.bull_winner ?? null;
  const odd = m.slot % 2 === 1;
  if (t.kind === 'franny') return odd ? 2 : 1;
  if (!t.bull_winner) return null;
  return odd ? t.bull_winner : 3 - t.bull_winner;
}

// ---------------------------------------------------------------- rendering

function playerPanel(n, d) {
  const m = S.match;
  const st = playerStats(S.visits, S.legs, n);
  const rem = d.rem[n];
  const co = d.turn === n ? checkout(rem) : null;
  const legDarts = d.legVisits.filter(v => v.player === n).reduce((a, v) => a + v.darts, 0);
  // Side by side, so the score each player has left can be as big as possible.
  return `<div class="pp${d.turn === n ? ' on' : ''}${winnerSide(m) === n ? ' won' : ''}">
    <div class="pp-top">
      <span class="pp-name">${d.leg?.starter === n && m.status === 'live' ? '<span class="dot" title="Threw first this leg"></span>' : ''}${esc(nameOf(n))}${seedTag(n === 1 ? m.player1_id : m.player2_id)}</span>
      ${m.sets_to_win ? `<span class="pp-sets" title="Sets won">${n === 1 ? m.p1_sets : m.p2_sets}</span>` : ''}
      <span class="pp-legs" title="${m.sets_to_win ? 'Legs won in this set' : 'Legs won'}">${n === 1 ? m.p1_legs : m.p2_legs}</span>
    </div>
    <div class="pp-rem">${m.status === 'pending' ? m.start_score : rem}</div>
    <div class="pp-co">${co ? co.join(' ') : '&nbsp;'}</div>
    <div class="pp-stats">Avg ${st.avg ? st.avg.toFixed(1) : '–'} · ${legDarts} darts</div>
  </div>`;
}

// A finished match: one final score across the middle, so it can't be
// mistaken for what each player had left.
function finalBoard() {
  const m = S.match, w = winnerSide(m);
  const sets = !!m.sets_to_win;
  const side = n => {
    const st = playerStats(S.visits, S.legs, n);
    return `<div class="fb-side${w === n ? ' won' : ''}">
      <span class="fb-name">${esc(nameOf(n))}${seedTag(n === 1 ? m.player1_id : m.player2_id)}</span>
      <span class="fb-stats">Avg ${st.avg ? st.avg.toFixed(1) : '–'}</span>
    </div>`;
  };
  return `<div class="final-board">
    ${side(1)}
    <div class="fb-score">
      <span class="fb-big">${sets ? m.p1_sets : m.p1_legs}<i>–</i>${sets ? m.p2_sets : m.p2_legs}</span>
      <span class="fb-label">Full time · ${sets ? 'sets' : 'legs'}</span>
    </div>
    ${side(2)}
  </div>`;
}

// The result as a picture card, for the share sheet.
async function shareResult(url, title) {
  const m = S.match, sets = !!m.sets_to_win;
  const a = playerStats(S.visits, S.legs, 1), b = playerStats(S.visits, S.legs, 2);
  const f = v => (v == null || Number.isNaN(v) ? null : v);
  const { resultCard, share } = await import('../share-card.js');
  const c = await resultCard({
    event: isFriendly() ? 'Friendly' : m.tournament?.name, round: isFriendly() ? null : matchLabel(m, S.koRounds),
    date: new Date(m.finished_at ?? m.updated_at ?? Date.now()).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    name1: nameOf(1), name2: nameOf(2),
    score1: sets ? m.p1_sets : m.p1_legs, score2: sets ? m.p2_sets : m.p2_legs, unit: sets ? 'sets' : 'legs',
    winner: winnerSide(m),
    stats: S.visits.length ? [
      ['Average', f(a.avg?.toFixed(2)), f(b.avg?.toFixed(2))],
      ['First 9', f(a.first9?.toFixed(2)), f(b.first9?.toFixed(2))],
      ['100+', a.ton, b.ton],
      ['140+', a.ton40, b.ton40],
      ['180s', a.max, b.max],
      ['High checkout', a.hiCheckout || null, b.hiCheckout || null],
      ['Best leg', a.bestLeg ? `${a.bestLeg} darts` : null, b.bestLeg ? `${b.bestLeg} darts` : null],
      ['Doubles', a.dblAt ? `${a.dblHit}/${a.dblAt} (${a.dblPct.toFixed(0)}%)` : null, b.dblAt ? `${b.dblHit}/${b.dblAt} (${b.dblPct.toFixed(0)}%)` : null],
    ] : [],
  });
  await share(c, { filename: `${title.replace(/[^\w]+/g, '-').toLowerCase()}.png`, title, text: title, url });
}

// Which set a leg is in, and which leg of that set: the first leg of set 4
// is { set: 4, leg: 1 }.
function setOf(leg) {
  let set = 1, n = 0, a = 0, b = 0;
  for (const l of [...S.legs].sort((x, y) => x.leg_no - y.leg_no)) {
    n++;
    if (l.id === leg.id) return { set, leg: n };
    if (l.winner === 1) a++; else if (l.winner === 2) b++;
    if (Math.max(a, b) >= S.match.legs_to_win) { set++; n = 0; a = 0; b = 0; }
  }
  return { set, leg: n };
}

// "Leg 3", or "Set 4 Leg 1" in a match played in sets. short gives "4.1"
// for a chart with lots of legs.
function legName(leg, short = false) {
  if (!S.match.sets_to_win) return short ? String(leg.leg_no) : `Leg ${leg.leg_no}`;
  const s = setOf(leg);
  return short ? `${s.set}.${s.leg}` : `Set ${s.set} Leg ${s.leg}`;
}

function legTable(leg) {
  if (!leg) return '';
  const legVisits = S.visits.filter(v => v.leg_id === leg.id);
  const starter = leg.starter;
  const a = legVisits.filter(v => v.player === starter);
  const b = legVisits.filter(v => v.player !== starter);
  // Chronological order: the first visit of the leg is the top row and each new
  // one is appended underneath, the way a paper scoresheet reads.
  const rows = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const byPlayer = { [starter]: a[i], [3 - starter]: b[i] };
    const cell = v => (v
      ? `<td class="${v.is_bust ? 'bust' : v.score >= 100 ? 'ton' : ''}">${v.is_bust ? 'BUST' : v.score}</td><td class="rem">${v.remaining}</td>`
      : '<td></td><td></td>');
    rows.push(`<tr>${cell(byPlayer[1])}<td class="darts">${(i + 1) * 3}</td>${cell(byPlayer[2])}</tr>`);
  }
  const darts = legVisits.filter(v => v.player === leg.winner).reduce((t, v) => t + v.darts, 0);
  const result = !leg.winner ? ''
    : leg.bull_off ? ` <span class="leg-result">${esc(nameOf(leg.winner))} on the bull off</span>`
    : ` <span class="leg-result">${esc(nameOf(leg.winner))} in ${darts} darts</span>`;
  return `<section><h2>${legName(leg)}${result}</h2>
    <table class="leg"><thead><tr><th colspan="2">${esc(nameOf(1))}</th><th></th><th colspan="2">${esc(nameOf(2))}</th></tr></thead>
    <tbody>${rows.join('') || '<tr><td colspan="5" class="muted">No darts thrown yet</td></tr>'}</tbody></table></section>`;
}

// Every leg in the match, first leg at the top. On a live match the current
// leg is already shown above the stats, so it's left out here.
function allLegs(skipCurrent) {
  const legs = skipCurrent ? S.legs.slice(0, -1) : S.legs;
  return legs.filter(l => S.visits.some(v => v.leg_id === l.id)).map(legTable).join('');
}

function statsTable() {
  if (!S.visits.length) return '';
  const a = playerStats(S.visits, S.legs, 1);
  const b = playerStats(S.visits, S.legs, 2);
  const row = (label, x, y) => `<tr><td>${x ?? '–'}</td><th>${label}</th><td>${y ?? '–'}</td></tr>`;
  return `<section><h2>Match stats</h2><table class="stats">
    ${row('3-dart average', a.avg?.toFixed(2), b.avg?.toFixed(2))}
    ${row('First 9 average', a.first9?.toFixed(2), b.first9?.toFixed(2))}
    ${row('100+', a.ton, b.ton)}
    ${row('140+', a.ton40, b.ton40)}
    ${row('180s', a.max, b.max)}
    ${row('High checkout', a.hiCheckout, b.hiCheckout)}
    ${row('Best leg (darts)', a.bestLeg, b.bestLeg)}
    ${row('Doubles', a.dblAt ? `${a.dblHit}/${a.dblAt} (${a.dblPct.toFixed(0)}%)` : null,
                     b.dblAt ? `${b.dblHit}/${b.dblAt} (${b.dblPct.toFixed(0)}%)` : null)}
  </table>${setAverages()}</section>`;
}

// ---------------------------------------------------------------- advanced stats

// After the match: a drop-down with each player's scoring rates, holds and
// breaks of throw, quick legs and a chart of the darts each leg took to win,
// for either player or both.
const scoringVisit = v => !v.is_bust && (v.remaining >= 51 || (v.score >= 100 && v.remaining > 0));

function advSide(p) {
  const m = S.match;
  const vs = S.visits.filter(v => v.player === p);
  const sv = vs.filter(scoringVisit);
  const legs = S.legs.filter(l => l.winner && !l.bull_off);
  const won = legs.filter(l => l.winner === p);
  const onThrow = legs.filter(l => l.starter === p), against = legs.filter(l => l.starter && l.starter !== p);
  const dtw = won.filter(() => m.start_score === 501)
    .map(l => vs.filter(v => v.leg_id === l.id).reduce((t, v) => t + v.darts, 0));
  const outs = vs.filter(v => v.remaining === 0).map(v => v.score);
  return {
    legs: S.legs.filter(l => l.winner === p).length,
    held: onThrow.filter(l => l.winner === p).length, heldOf: onThrow.length,
    broke: against.filter(l => l.winner === p).length, brokeOf: against.length,
    sv: sv.length,
    v100: sv.filter(v => v.score >= 100).length, v140: sv.filter(v => v.score >= 140).length,
    v180: sv.filter(v => v.score === 180).length,
    dtw, wonCount: won.length,
    top: vs.length ? Math.max(...vs.map(v => v.is_bust ? 0 : v.score)) : null,
    avgOut: outs.length ? outs.reduce((t, x) => t + x, 0) / outs.length : null,
  };
}

function advancedStats() {
  if (!S.visits.length) return '';
  const a = advSide(1), b = advSide(2);
  const pc = (n, of) => of ? `${(n / of * 100).toFixed(1)}%` : '–';
  const frac = (n, of) => of ? `${n}/${of}` : '–';
  const within = x => max => x.dtw.filter(d => d <= max).length;
  const mean = x => x.dtw.length ? (x.dtw.reduce((t, d) => t + d, 0) / x.dtw.length).toFixed(1) : '–';
  const row = (label, x, y) => `<tr><td>${x ?? '–'}</td><th>${label}</th><td>${y ?? '–'}</td></tr>`;
  const sets = !!S.match.sets_to_win;
  return `<details class="pf-more m-adv"${S.advOpen ? ' open' : ''}><summary><h2>Advanced stats</h2></summary>
    <section><table class="stats">
      <tr class="stats-names"><td>${esc(nameOf(1))}</td><th></th><td>${esc(nameOf(2))}</td></tr>
      ${row(sets ? 'Total legs won' : 'Legs won', a.legs, b.legs)}
      ${row('Held throw', frac(a.held, a.heldOf), frac(b.held, b.heldOf))}
      ${row('Breaks of throw', frac(a.broke, a.brokeOf), frac(b.broke, b.brokeOf))}
      ${row('100+ visit %', pc(a.v100, a.sv), pc(b.v100, b.sv))}
      ${row('140+ visit %', pc(a.v140, a.sv), pc(b.v140, b.sv))}
      ${row('180 visit %', pc(a.v180, a.sv), pc(b.v180, b.sv))}
      ${row('Legs in ≤15 darts', within(a)(15), within(b)(15))}
      ${row('Legs in ≤18 darts', within(a)(18), within(b)(18))}
      ${row('Legs in ≤21 darts', within(a)(21), within(b)(21))}
      ${row('Darts per leg won', mean(a), mean(b))}
      ${row('Highest score', a.top, b.top)}
      ${row('Average checkout', a.avgOut?.toFixed(1), b.avgOut?.toFixed(1))}
    </table>
    <h3 class="set-avg-head">Darts to win a leg</h3>
    <div data-m-legs>${dartsChart(a, b)}</div></section>
  </details>`;
}

let advBars = [];
function dartsChart(a, b) {
  const show = S.advShow ?? (S.advShow = { 1: true, 2: true });
  const count = list => { const c = new Map(); for (const d of list) { const k = Math.min(d, 51); c.set(k, (c.get(k) ?? 0) + 1); } return c; };
  const A = count(a.dtw), B = count(b.dtw);
  const keys = `<div class="chips pp-legs-keys" role="group" aria-label="Show legs won by">
      <button type="button" class="chip m-key-1${show[1] ? ' on' : ''}" data-adv-p="1" aria-pressed="${show[1]}"><i></i>${esc(nameOf(1))}</button>
      <button type="button" class="chip m-key-2${show[2] ? ' on' : ''}" data-adv-p="2" aria-pressed="${show[2]}"><i></i>${esc(nameOf(2))}</button></div>`;
  if (!a.dtw.length && !b.dtw.length) return `${keys}<p class="small muted">No legs of 501 won.</p>`;
  if (!show[1] && !show[2]) return `${keys}<p class="small muted">Pick a player to show.</p>`;
  advBars = [];
  for (let d = 9; d <= 51; d++) advBars.push({ label: d === 51 ? '51+' : String(d), a: show[1] ? A.get(d) ?? 0 : 0, b: show[2] ? B.get(d) ?? 0 : 0 });
  const W = Math.max(300, Math.min(760, (app.clientWidth || 640) - 40)), H = 180, L = 26, R = 8, T = 10, Bm = 24;
  const top = Math.max(1, ...advBars.map(x => Math.max(x.a, x.b)));
  const step = top > 8 ? 5 : top > 4 ? 2 : 1;
  const hi = Math.ceil(top / step) * step;
  const bw = (W - L - R) / advBars.length;
  const y = v => T + (hi - v) * (H - T - Bm) / hi;
  const ticks = [];
  for (let v = 0; v <= hi; v += step) ticks.push(v);
  const bar = (i, n, cls) => n ? `<rect x="${(L + i * bw + 1).toFixed(1)}" y="${y(n).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${(y(0) - y(n)).toFixed(1)}" rx="${Math.min(3, bw / 3).toFixed(1)}" class="pp-bar ${cls}"/>` : '';
  return `${keys}<figure class="pp-chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Darts each player took to win each leg">
      ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pp-grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="pp-axis">${v}</text>`).join('')}
      ${advBars.map((x, i) => `<g class="pp-pt pp-col" tabindex="0" data-adv-i="${i}"><rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - Bm}" class="pp-hit"/>${
        x.a >= x.b ? bar(i, x.a, 'm-p1') + bar(i, x.b, 'm-p2') : bar(i, x.b, 'm-p2') + bar(i, x.a, 'm-p1')}</g>`).join('')}
      ${advBars.map((x, i) => (Number(x.label) % 3 === 0 && Number(x.label) <= 48) || x.label === '51+'
        ? `<text x="${(L + (i + .5) * bw).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="pp-axis">${x.label}</text>` : '').join('')}
    </svg>
    <figcaption class="pp-tip small muted">Tap a bar to see the legs.</figcaption></figure>`;
}

function advTip(g) {
  const fig = g.closest('.pp-chart');
  const x = advBars[Number(g.dataset.advI)];
  if (!fig || !x) return;
  fig.querySelectorAll('.pp-pt.on').forEach(e => e.classList.remove('on'));
  g.classList.add('on');
  const show = S.advShow;
  fig.querySelector('.pp-tip').innerHTML = `<b>${x.label} darts</b>${show[1] ? ` · <span class="m-t1">${esc(nameOf(1))} ${x.a}</span>` : ''}${show[2] ? ` · <span class="m-t2">${esc(nameOf(2))} ${x.b}</span>` : ''}`;
}

// In a match played in sets, each player's average in each set, with the
// legs score of the set. The set winner's average is in gold.
function setAverages() {
  if (!S.match.sets_to_win) return '';
  const sets = new Map();
  for (const leg of S.legs) {
    const n = setOf(leg).set;
    if (!sets.has(n)) sets.set(n, []);
    sets.get(n).push(leg);
  }
  const rows = [...sets].sort((x, y) => x[0] - y[0]).map(([n, legs]) => {
    const ids = new Set(legs.map(l => l.id));
    const avg = p => {
      const vs = S.visits.filter(v => ids.has(v.leg_id) && v.player === p);
      const darts = vs.reduce((t, v) => t + v.darts, 0);
      return darts ? (vs.reduce((t, v) => t + v.score, 0) / darts * 3).toFixed(2) : null;
    };
    const won = p => legs.filter(l => l.winner === p).length;
    const done = Math.max(won(1), won(2)) >= S.match.legs_to_win;
    const winner = done ? (won(1) > won(2) ? 1 : 2) : 0;
    const cell = p => `<td${winner === p ? ' class="set-won"' : ''}>${avg(p) ?? '–'}</td>`;
    return `<tr>${cell(1)}<th>Set ${n} <small>${won(1)}–${won(2)}${done ? '' : ' so far'}</small></th>${cell(2)}</tr>`;
  });
  if (!rows.length) return '';
  return `<h3 class="set-avg-head">Average by set</h3><table class="stats">${rows.join('')}</table>`;
}

// The last visit entered in the match, so the scorer can check what went in.
function lastVisitLine() {
  const v = S.visits[S.visits.length - 1];
  if (!v) return 'No scores entered yet';
  return `Last: <b>${v.is_bust ? 'Bust' : v.score}</b>`;
}

// True once both players have thrown the tournament's dart limit in this leg
// without anyone checking out.
function limitReached(d) {
  const lim = S.match.tournament?.dart_limit;
  if (!lim || !d.leg || d.leg.winner) return false;
  const thrown = n => d.legVisits.filter(v => v.player === n).reduce((a, v) => a + v.darts, 0);
  return Math.min(thrown(1), thrown(2)) >= lim;
}

function keypad(d) {
  const rem = d.rem[d.turn];
  const canFinish = minDarts(rem) !== null;
  return `<div class="pad">
    <div class="pad-top">
      <div class="pad-last">${lastVisitLine()}</div>
      <div class="pad-entry">${S.entry || '<span class="muted">0</span>'}</div>
    </div>
    <div class="quick">${QUICK_SCORES.map(q => `<button data-quick="${q}">${q}</button>`).join('')}</div>
    <div class="keys">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<button data-key="${k}">${k}</button>`).join('')}
      <button data-key="back" class="back-btn" aria-label="Delete last digit"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      <button data-key="0">0</button>
      <button data-act="enter" class="primary">Enter</button>
    </div>
    <div class="pad-actions">
      <button data-act="noscore">No score</button>
      ${canFinish ? `<button data-act="checkout" class="good">Checkout ${rem}</button>` : ''}
      ${limitReached(d) ? '<button data-act="bulloff" class="primary">Bull off</button>' : ''}
      <button data-act="undo">Undo</button>
    </div>
    ${!S.visits.length && !isRemote() ? `<button data-act="swap-first" class="link">Change throw</button>` : ''}
    <button data-act="release" class="link">Stop scoring this match</button>
  </div>`;
}

// Remote friendlies: each player joins with the match password, then scores
// their own throws. Returns null when the normal panels apply.
function remoteZone(d) {
  const m = S.match, seat = mySeat();
  const other = n => esc(nameOf(n));
  const leave = '<button data-act="release" class="link">Leave this match</button>';
  if (S.askPw && !seat) {
    return `<div class="panel center pw-panel">
      <h3>Match password</h3>
      <p class="muted">Use the password ${other(1)} set for this match.</p>
      <input id="pw-input" type="password" autocomplete="off" placeholder="Password" autofocus>
      <div class="modal-btns">
        <button data-act="pw-submit" class="primary">Join</button>
        <button data-act="pw-cancel">Cancel</button>
      </div></div>`;
  }
  const free = [1, 2].filter(n => !(n === 1 ? m.scorer_id : m.scorer2_id));
  if (!seat) {
    if (free.length) {
      return `<div class="panel center">
        <p>Remote match. Each player scores their own throws on their own phone.</p>
        <div class="modal-btns">${free.map(n => `<button data-act="claim" data-seat="${n}" class="primary">Join as ${other(n)}</button>`).join('')}</div>
        <p class="muted small">You'll need the match password.</p></div>`;
    }
    return `<p class="muted center">${m.status === 'live' ? 'Being scored live by both players.' : 'Both players are in. Starting soon.'}</p>`;
  }
  if (m.status === 'pending') {
    if (seat === 1 && !m.scorer2_id) {
      return `<div class="panel center">
        <h3>Waiting for ${other(2)} to join</h3>
        <p class="muted small">Send them this page and the match password.</p>
        <div class="modal-btns"><button data-act="share" class="primary">Share link</button></div></div>`;
    }
    if (seat === 2) return `<div class="panel center"><p>Waiting for ${other(1)} to start the match.</p>${leave}</div>`;
    return `<div class="panel center"><h3>Who throws first?</h3>
      <div class="modal-btns">
        <button data-first="1" class="primary">${other(1)}</button>
        <button data-first="2" class="primary">${other(2)}</button>
      </div></div>`;
  }
  if (m.status === 'live') {
    if (myTurn(d)) return keypad(d);
    const gone = seat === 1 ? !m.scorer2_id : !m.scorer_id;
    return `<div class="panel center">
      <p>${gone ? `${other(3 - seat)} has left the match. They can rejoin with the password.` : `Waiting for ${other(d.turn ?? 3 - seat)} to throw…`}</p>
      <div class="modal-btns"><button data-act="undo">Undo my last visit</button></div>
      ${leave}
</div>`;
  }
  return null;
}

// Two questions on a checkout: total darts thrown, then how many of those
// were aimed at a double. The second one gives the doubles percentage.
function checkoutModal() {
  const { min, darts, score } = S.pendingCheckout;
  if (darts === null) {
    return `<div class="modal"><div class="modal-box">
      <h3>Game shot!</h3>
      <p class="modal-q">How many darts?</p>
      <div class="modal-btns">${[1, 2, 3].filter(n => n >= min)
        .map(n => `<button data-codarts="${n}" class="primary">${n}</button>`).join('')}</div>
      <button data-act="cancel-co" class="link">Cancel</button>
    </div></div>`;
  }
  return `<div class="modal"><div class="modal-box">
    <h3>${darts} dart${darts > 1 ? 's' : ''} thrown</h3>
    <p class="modal-q">How many darts at double?</p>
    <div class="modal-btns">${Array.from({ length: Math.max(1, maxDoubles(score, score, { darts, checkout: true })) }, (_, i) => i + 1)
      .map(n => `<button data-codbl="${n}" class="primary">${n}</button>`).join('')}</div>
    <button data-act="back-co" class="link">Back</button>
  </div></div>`;
}

// Asked after a visit that left the player still on a finish, so misses count
// towards the doubles percentage rather than being invisible.
function doublesModal() {
  const { wasOn, max } = S.pendingDoubles;
  return `<div class="modal"><div class="modal-box">
    <h3>Was on ${wasOn}</h3>
    <p class="modal-q">How many darts at double?</p>
    <div class="modal-btns">${Array.from({ length: max + 1 }, (_, i) => i)
      .map(n => `<button data-missdbl="${n}" class="primary">${n}</button>`).join('')}</div>
    <button data-act="cancel-dbl" class="link">Cancel</button>
  </div></div>`;
}

function bullModal() {
  return `<div class="modal"><div class="modal-box">
    <h3>Bull off</h3>
    <p class="modal-q">Both players have thrown ${S.match.tournament.dart_limit} darts. Who was closest to the bull?</p>
    <div class="modal-btns">
      <button data-bull="1" class="primary">${esc(nameOf(1))}</button>
      <button data-bull="2" class="primary">${esc(nameOf(2))}</button>
    </div>
    <button data-act="cancel-bull" class="link">Cancel, keep playing</button>
  </div></div>`;
}

// ---------------------------------------------------------------- win probability

// The whole match replayed visit by visit: the win probability after each
// one, from the same model as GuinnessBet. Returns player 1's chance at the
// start, after every visit, and 1 or 0 at the end, plus where each leg began.
function probTimeline() {
  const m = S.match, pv = S.preview;
  const st = { ...m, status: 'live', p1_legs: 0, p2_legs: 0, p1_sets: 0, p2_sets: 0 };
  const form = { p1: { darts: 0, scored: 0 }, p2: { darts: 0, scored: 0 } };
  const pts = [], legStarts = [];
  const legs = [...S.legs].sort((a, b) => a.leg_no - b.leg_no);
  st.first = legs[0]?.starter ?? null;   // who threw first: the throw alternates from there
  for (const leg of legs) {
    st.p1_rem = st.p2_rem = m.start_score;
    st.turn = leg.starter;
    legStarts.push(pts.length);
    pts.push(liveChance(pv, st, form));
    for (const v of S.visits.filter(x => x.leg_id === leg.id)) {
      const f = v.player === 1 ? form.p1 : form.p2;
      f.darts += v.darts; f.scored += v.score;
      if (v.remaining === 0) break;            // leg over: the next point is the next leg
      if (v.player === 1) st.p1_rem = v.remaining; else st.p2_rem = v.remaining;
      st.turn = 3 - v.player;
      pts.push(liveChance(pv, st, form));
    }
    if (!leg.winner) continue;
    if (leg.winner === 1) st.p1_legs++; else st.p2_legs++;
    if (st.sets_to_win && Math.max(st.p1_legs, st.p2_legs) >= st.legs_to_win) {
      if (st.p1_legs > st.p2_legs) st.p1_sets++; else st.p2_sets++;
      st.p1_legs = 0; st.p2_legs = 0;
    }
  }
  pts.push(winnerSide(m) === 1 ? 1 : 0);
  return { pts, legStarts, legs };
}

// Shown under the stats once a match is over. The winner's 100% is the top
// edge and the other player's 100% the bottom, left to right from first dart
// to last, with a faint line where each leg began.
function winChart() {
  if (!S.preview || S.preview.unavailable || !S.visits.length) return '';
  const { pts, legStarts, legs: legRows } = probTimeline();
  const w = winnerSide(S.match) ?? 1;
  const ys = pts.map(p => (w === 1 ? p : 1 - p));
  const W = 600, H = 180, n = ys.length - 1;
  const x = i => (n ? (i / n) * W : 0);
  const y = p => (1 - p) * H;
  const line = ys.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const area = `${line} L${W},${H / 2} L0,${H / 2} Z`;
  const legs = legStarts.map((i, k) => ({ at: x(i), name: legName(legRows[k]), short: legName(legRows[k], true) }));
  return `<section class="win-chart">
    <h2>Win probability</h2>
    <div class="wc-frame" data-ys="${esc(JSON.stringify(ys.map(p => Math.round(p * 10000) / 10000)))}"
         data-legs="${esc(JSON.stringify(legStarts))}" data-leg-names="${esc(JSON.stringify(legs.map(l => l.name)))}" data-top="${esc(nameOf(w))}" data-bottom="${esc(nameOf(3 - w))}">
      <span class="wc-name top">${esc(nameOf(w))}</span>
      <div class="wc-guide" hidden></div><div class="wc-dot" hidden></div><div class="wc-tip" hidden></div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
           aria-label="Win probability through the match, ending with ${esc(nameOf(w))} winning">
        <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" class="wc-mid" vector-effect="non-scaling-stroke"/>
        ${legs.slice(1).map(l => `<line x1="${l.at}" x2="${l.at}" y1="0" y2="${H}" class="wc-leg" vector-effect="non-scaling-stroke"/>`).join('')}
        <path d="${area}" class="wc-area"/>
        <path d="${line}" class="wc-line" vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="wc-name bottom">${esc(nameOf(3 - w))}</span>
    </div>
    <div class="wc-legs">${legs.map((l, i) => {
      const next = legs[i + 1]?.at ?? W;
      return `<span style="left:${(l.at / W) * 100}%;width:${((next - l.at) / W) * 100}%">${legs.length > 12 ? l.short : esc(l.name)}</span>`;
    }).join('')}</div>
  </section>`;
}

// Hover with a mouse, or tap (and slide) on a phone, to read the split at
// any point in the chart.
function chartAt(frame, clientX) {
  const ys = JSON.parse(frame.dataset.ys);
  const legs = JSON.parse(frame.dataset.legs);
  const r = frame.getBoundingClientRect();
  const n = ys.length - 1;
  const i = Math.max(0, Math.min(n, Math.round(((clientX - r.left) / r.width) * n)));
  const p = ys[i];
  const xPct = n ? (i / n) * 100 : 0;
  const leg = legs.filter(s => s <= i).length;
  const names = JSON.parse(frame.dataset.legNames || '[]');
  const guide = frame.querySelector('.wc-guide');
  const dot = frame.querySelector('.wc-dot');
  const tip = frame.querySelector('.wc-tip');
  guide.style.left = dot.style.left = `${xPct}%`;
  dot.style.top = `${(1 - p) * 100}%`;
  // Only the final point (the match won) can read 100.0% / 0.0%.
  const [top, bottom] = pctPair(p, i === n);
  tip.innerHTML = `<b>${esc(frame.dataset.top)} ${top}%</b>
    <span>${esc(frame.dataset.bottom)} ${bottom}%</span>
    <small>${i === n ? 'Final' : esc(names[leg - 1] ?? `Leg ${leg}`)}</small>`;
  // Keep the label inside the chart: right of the line, or left near the end.
  tip.style.left = xPct > 55 ? '' : `calc(${xPct}% + 10px)`;
  tip.style.right = xPct > 55 ? `calc(${100 - xPct}% + 10px)` : '';
  guide.hidden = dot.hidden = tip.hidden = false;
}

function chartOff(frame) {
  frame.querySelectorAll('.wc-guide, .wc-dot, .wc-tip').forEach(el => { el.hidden = true; });
}

// The player boxes keep what's typed even if the page redraws.
app.addEventListener('input', e => {
  slipEvent(e, betCtx);
  const k = e.target.dataset.pick;
  if (k && S.pick) { const [side, i] = k.split('-').map(Number); S.pick[side][i] = e.target.value; }
});
app.addEventListener('change', e => {
  const k = e.target.dataset.pickadd;
  if (k && S.pick) S.pick.add[k] = e.target.checked;
});
app.addEventListener('submit', e => {
  const form = e.target.closest('[data-form="pick"]');
  if (!form) return;
  e.preventDefault();
  savePlayers(form);
});

app.addEventListener('pointermove', e => {
  const frame = e.target.closest?.('.wc-frame');
  if (frame && (e.pointerType === 'mouse' || e.buttons)) chartAt(frame, e.clientX);
});
app.addEventListener('pointerdown', e => {
  const frame = e.target.closest?.('.wc-frame');
  if (frame) chartAt(frame, e.clientX);
  else app.querySelectorAll('.wc-frame').forEach(chartOff);   // tap elsewhere to clear
});
app.addEventListener('pointerout', e => {
  const frame = e.target.closest?.('.wc-frame');
  if (frame && e.pointerType === 'mouse' && !frame.contains(e.relatedTarget)) chartOff(frame);
});

// ---------------------------------------------------------------- odds

// GuinnessBet: pretend bookmaker odds, priced in prices.js (shared with the
// place-bet edge function, so bets are struck at the price shown here).
// Token bets can be placed on a match until it starts. Not on friendlies.
const canBet = () => S.match.status === 'pending' && !isFriendly() && hasPlayers(S.match);
// Players can't bet on their own match, in any market.
const myMatch = () => {
  const me = account()?.player_id;
  return !!me && [S.match.player1_id ?? S.match.counted_p1_id, S.match.player2_id ?? S.match.counted_p2_id].includes(me);
};

function oddsBlock(pv) {
  const [a, b] = matchPrices(pv, S.match);
  S.prices = [a, b];
  const thin = isThin(pv);
  const mine = canBet() && myMatch();
  const bet = canBet() && !mine;
  const cell = (n, price) => bet
    ? `<button class="odds-pick${S.slip?.kind === 'match' && S.slip?.side === n ? ' on' : ''}${accaHas({ match_id: id, market: 'win', pick: String(n) }) ? ' in-acca' : ''}" data-bet="${n}"><span class="odds-name">${esc(nameOf(n))}</span><b>${price}</b></button>`
    : `<div><span class="odds-name">${esc(nameOf(n))}</span><b>${price}</b></div>`;
  return `<div class="odds">
    <h3>GuinnessBet${thin ? '<sup class="odds-star">*</sup>' : ''}</h3>
    <div class="odds-row">${cell(1, a)}${cell(2, b)}</div>
    ${bet ? marketsHtml() : ''}
    ${mine ? '<p class="muted small odds-note">You can\'t bet on your own match.</p>' : ''}
    ${myBetsHtml(S.myBets)}
    ${thin ? '<p class="muted small odds-note">* Little data on a player, so these odds are rough</p>' : ''}
  </div>`;
}

// Opening a slip for a side, or switching sides.
const refreshBets = async () => { S.myBets = await myBetsOn({ matchId: id }); };
const betCtx = { slip: () => S.slip, set: v => { S.slip = v; }, render: () => render(), changed: refreshBets };

// Tapping a price puts it in the betslip (or takes it out). Several from this
// match make a bet builder.
function openSlip(side) {
  if (!S.prices) return;
  const price = S.prices[side - 1];
  accaToggle({ match_id: id, market: 'win', pick: String(side), players: [S.match.player1_id, S.match.player2_id], label: nameOf(side), title: `${nameOf(1)} v ${nameOf(2)}`, price });
  loadAccount().then(render, render);
  render();
}

// The other markets (markets.js and builder.js). Worked out once per preview,
// never while the match is being scored.
function book() {
  if (S.markets === undefined) {
    S.markets = S.preview && !S.preview.unavailable && S.match.status === 'pending'
      ? matchBook(S.preview, S.match, S.figs ?? {}, [nameOf(1), nameOf(2)], matchPrices(S.preview, S.match)) : null;
  }
  return S.markets;
}
const marketList = () => book()?.markets ?? [];
setBuilderPricer({ price: (match, picks) => (match === id && canBet() ? book()?.price(picks) ?? null : null), link: () => null });

function marketsHtml() {
  const list = marketList();
  if (!list.length) {
    const ok = marketsAllowed(S.match);
    return S.preview && fewDarts(S.preview) && (ok.legs || ok.stats)
      ? '<p class="muted small odds-note">Not enough data for extra markets yet.</p>' : '';
  }
  const open = S.slip?.kind === 'sels' ? S.slip.sels[0].market : null;
  const row = (mk, at) => at.outcomes.map(o => {
    const line = at.line ?? null;
    const on = open === mk.key && S.slip.sels[0].pick === o.pick;
    const inAcca = accaHas({ match_id: id, market: mk.key, pick: o.pick, line });
    return `<button class="odds-pick small-pick mk-pick${on ? ' on' : ''}${inAcca ? ' in-acca' : ''}" data-mk="${mk.key}" data-mkpick="${esc(o.pick)}" data-mkline="${line ?? ''}">
      <span class="odds-name">${esc(o.label)}</span><b>${esc(o.price)}</b></button>`;
  }).join('');
  const one = mk => {
    const rest = (mk.lines ?? []).filter(l => l.line !== mk.line), key = `${mk.key}:lines`;
    const picked = accaPicks().some(x => x.match_id === id && x.market === mk.key && x.line !== mk.line);
    return `<details class="mk"${open === mk.key || S.mkOpen?.has(mk.key) ? ' open' : ''} data-mkd="${mk.key}">
    <summary>${esc(mk.title)}</summary>
    <div class="mk-picks${mk.multi ? ' mk-multi' : ''}">${row(mk, mk)}</div>
    ${rest.length ? `<details class="mk-lines"${picked || S.mkOpen?.has(key) ? ' open' : ''} data-mkd="${key}"><summary>Other lines</summary><div class="mk-picks">${rest.map(l => row(mk, l)).join('')}</div></details>` : ''}
  </details>`;
  };
  return `<div class="markets"><p class="muted small odds-note">Pick more than one for a bet builder.</p>
    ${marketGroups(list).map(([name, mks]) => `<h4 class="mk-head">${name}</h4>${mks.map(one).join('')}`).join('')}</div>`;
}

function openMarketSlip(key, pick, line) {
  const o = outcomeOf(marketList(), { market: key, pick, line: line === '' ? null : Number(line) }, [nameOf(1), nameOf(2)], S.prices);
  if (!o) return;
  accaToggle({ match_id: id, market: key, pick, line: o.line, players: [S.match.player1_id, S.match.player2_id], label: pickLabel(o.mk, o), title: legTitle(`${nameOf(1)} v ${nameOf(2)}`, o.mk), price: o.price });
  loadAccount().then(render, render);
  render();
}

// Which markets are open, so a redraw doesn't fold them back up.
app.addEventListener('toggle', e => {
  const d = e.target.closest?.('[data-mkd]');
  if (!d) return;
  S.mkOpen ??= new Set();
  if (d.open) S.mkOpen.add(d.dataset.mkd); else S.mkOpen.delete(d.dataset.mkd);
}, true);

const winRate = (won, played) => (played ? `${Math.round((won / played) * 100)}%` : null);

// The stats table: career figures side by side, win rates and the head to
// head. a and b are each side's career figures (or {} for no profile).
function previewTable(a, b, rate1, rate2, h2h) {
  const row = (label, x, y) => `<tr><td>${x ?? '–'}</td><th>${label}</th><td>${y ?? '–'}</td></tr>`;
  const w1 = (h2h ?? []).filter(x => x.p1_won).length;
  return `<table class="stats">
      <thead><tr><th>${esc(nameOf(1))}</th><th></th><th>${esc(nameOf(2))}</th></tr></thead>
      ${row('Average', a.avg, b.avg)}
      ${row('First 9 average', a.first9, b.first9)}
      ${row('Doubles', a.dbl_pct, b.dbl_pct)}
      ${row('Win rate', rate1, rate2)}
      ${h2h ? row('Head to head', w1, h2h.length - w1) : ''}
    </table>`;
}

function meetingsList(h2h) {
  if (!h2h) return '';
  if (!h2h.length) return '<p class="muted small center">First meeting on the site.</p>';
  return `<h3>Previous meetings</h3><ul class="meetings">${h2h.slice(0, 5).map(x => `<li>
      <span class="muted small">${esc(x.tournament)} · ${new Date(x.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
      <b>${x.p1_legs}–${x.p2_legs}</b>
      <span class="small">${esc(nameOf(x.p1_won ? 1 : 2))}</span></li>`).join('')}</ul>`;
}

// Games between typed-in names. One on one: the usual table, with '–' for
// anyone without a profile. Doubles and trebles: each player's figures, side by side.
function namesStats() {
  const np = S.names;
  if (!np?.side1 || !np?.side2 || ![...np.side1, ...np.side2].some(x => x.id)) return '';
  if (np.side1.length === 1 && np.side2.length === 1) {
    const [x, y] = [np.side1[0], np.side2[0]];
    const rate = p => (p.id ? winRate(p.won, p.played) : null);
    return previewTable(x.career ?? {}, y.career ?? {}, rate(x), rate(y), x.id && y.id ? np.h2h ?? [] : null);
  }
  const side = list => `<table class="stats team-stats">
      <thead><tr><th></th><th>Avg</th><th>F9</th><th>Dbl</th></tr></thead>
      ${list.map(p => `<tr><th>${esc(p.name)}</th>${p.id
        ? `<td>${p.career?.avg ?? '–'}</td><td>${p.career?.first9 ?? '–'}</td><td>${p.career?.dbl_pct ?? '–'}</td>`
        : '<td colspan="3" class="muted small">No profile</td>'}</tr>`).join('')}
    </table>`;
  return `<h3>${esc(S.match.tournament?.home_team ?? 'Home')}</h3>${side(np.side1)}
    <h3>${esc(S.match.tournament?.away_team ?? 'Away')}</h3>${side(np.side2)}`;
}

function previewBlock() {
  const pv = S.preview;
  if (!pv) return '';
  const odds = pv.unavailable
    ? '<div class="odds"><h3>GuinnessBet</h3><p class="muted small">Odds not available for this fixture</p></div>'
    : oddsBlock(pv);
  if (pv.unavailable || pv.team) {
    const np = S.names;
    const single = np?.side1?.length === 1 && np?.side2?.length === 1 && np.side1[0].id && np.side2[0].id;
    return `<section class="preview"><h2>Match preview</h2>
      ${namesStats()}
      ${odds}
      ${single ? meetingsList(np.h2h ?? []) : ''}
    </section>`;
  }
  const a = pv.p1 ?? {}, b = pv.p2 ?? {};
  return `<section class="preview"><h2>Match preview</h2>
    ${previewTable(a, b, winRate(pv.p1_won, pv.p1_played), winRate(pv.p2_won, pv.p2_played), pv.h2h ?? [])}
    ${odds}
    ${meetingsList(pv.h2h ?? [])}
  </section>`;
}

// ---------------------------------------------------------------- spectators

// Everyone watching any match in a tournament shares one presence channel and
// says which match they're on. The count only includes people on this match,
// and not whoever is scoring it.
// Once the match is over it shows the most who watched at once instead.
function watchersText() {
  const m = S.match;
  if (m?.status === 'complete') {
    const peak = m.peak_viewers ?? 0;
    return peak ? `Peak ${peak} watching` : '';
  }
  return S.watchers ? `${S.watchers} watching` : '';
}

// When the count goes past the match's record, the new record is saved.
// Only a higher number is ever kept, and only while the match is on.
function notePeak() {
  const m = S.match;
  if (!m || m.status === 'complete' || !S.watchers || S.watchers <= (m.peak_viewers ?? 0)) return;
  m.peak_viewers = S.watchers;
  sb.rpc('note_viewers', { p_match: id, p_count: S.watchers }).then(() => {}, () => {});
}

function watch() {
  if (S.watch || !S.match) return;
  const ch = sb.channel(`watch-${S.match.tournament_id}`, { config: { presence: { key: crypto.randomUUID() } } });
  S.watch = ch;
  ch.on('presence', { event: 'sync' }, () => {
    const state = ch.presenceState();
    S.watchers = Object.values(state)
      .filter(metas => metas.some(x => x.match === id && !x.scorer)).length;
    const el = document.getElementById('watchers');
    if (el) el.textContent = watchersText();
    notePeak();
  });
  // Also fires after a reconnect (a phone waking up), when presence has to be sent again.
  // Joining is spread over a couple of seconds so a crowd opening the same
  // match at once doesn't arrive as one burst.
  setTimeout(() => ch.subscribe(status => { if (status === 'SUBSCRIBED') { S.trackedAs = null; track(); } }),
    Math.random() * 2000);
}

// Re-sent when this viewer starts or stops scoring, so they drop out of the count.
function track() {
  if (!S.watch || !S.match) return;
  const as = isScorer() ? 'scorer' : 'viewer';
  if (S.trackedAs === as) return;
  S.trackedAs = as;
  S.watch.track({ match: id, scorer: as === 'scorer' }).catch(() => { S.trackedAs = null; });
}

// ---------------------------------------------------------------- picking players (UDUK / Franny)

const NEED = { singles: 1, doubles: 2, trebles: 3 };

// Our own teams can pick from the order of merit list. In singles a picked
// (or newly added) player is linked, so the game counts towards their stats;
// in doubles and trebles the list just saves typing.
function sideIsOurs(k) { return !!(k === 1 ? S.match.tournament?.home_ours : S.match.tournament?.away_ours); }

function startPick() {
  const m = S.match, need = NEED[m.game_type] ?? 1;
  const current = k => {
    const linked = k === 1 ? m.p1?.name : m.p2?.name;
    const typed = k === 1 ? m.p1_name : m.p2_name;
    const names = linked ? [linked] : typed ? typed.split(' & ') : [];
    return Array.from({ length: need }, (_, i) => names[i] ?? '');
  };
  S.pick = { 1: current(1), 2: current(2), add: { 1: false, 2: false } };
}

function pickForm() {
  const m = S.match, t = m.tournament, need = NEED[m.game_type] ?? 1;
  if (!S.pick) startPick();
  const side = k => {
    const team = k === 1 ? t.home_team : t.away_team;
    const ours = sideIsOurs(k);
    return `<fieldset class="pick-side">
      <legend>${esc(team)}${ours ? ' <span class="muted small">(pick from the OoM or type a name)</span>' : ''}</legend>
      ${S.pick[k].map((v, i) => `<input data-pick="${k}-${i}" maxlength="40" autocomplete="off"
          ${ours ? 'list="oom-names"' : ''} placeholder="${need > 1 ? `Player ${i + 1}` : 'Player'}" value="${esc(v)}">`).join('')}
      ${ours && need === 1 ? `<label class="check-row"><input type="checkbox" data-pickadd="${k}" ${S.pick.add[k] ? 'checked' : ''}>
        Add to the OoM if they're new</label>` : ''}
    </fieldset>`;
  };
  return `<form class="panel pick-form" data-form="pick">
    <h3>Players for ${esc(m.game_label ?? 'this game')}</h3>
    <div class="pick-sides">${side(1)}${side(2)}</div>
    <datalist id="oom-names">${(S.oomPlayers ?? []).map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
    <label>Scoring password for this match <input data-pickpw type="password" autocomplete="off" value="${esc(savedPw())}"></label>
    <div class="modal-btns">
      <button class="primary">Save players</button>
      ${hasPlayers(m) ? '<button type="button" data-act="cancel-players">Cancel</button>' : ''}
    </div>
    <p class="muted small">Leave a side blank to fill it in later.</p>
  </form>`;
}

async function savePlayers(form) {
  const m = S.match, kind = hubKind();
  const pw = form.querySelector('[data-pickpw]').value.trim();
  if (!pw) { toast('Enter the password'); return; }
  const btn = form.querySelector('button.primary');
  btn.disabled = true;
  try {
    await ensureSignedIn();
    const byName = new Map((S.oomPlayers ?? []).map(p => [p.name.toLowerCase(), p.id]));
    const side = async k => {
      const names = S.pick[k].map(v => v.trim());
      if (names.every(v => !v)) return [];
      if (names.some(v => !v)) throw new Error(`Fill in every player for ${k === 1 ? m.tournament.home_team : m.tournament.away_team}, or leave them all blank`);
      // Singles for one of our teams: link to the OoM where we can.
      if (names.length === 1 && sideIsOurs(k)) {
        let pid = byName.get(names[0].toLowerCase());
        if (!pid && S.pick.add[k]) {
          const { data, error } = await sb.rpc('add_hub_player', {
            p_kind: kind, p_password: pw, p_name: names[0], p_tournament: m.tournament_id,
          });
          if (error) throw error;
          pid = data;
        }
        if (pid) return [{ id: pid }];
      }
      return names.map(name => ({ name }));
    };
    const { error } = await sb.rpc('set_game_players', {
      p_match: id, p_password: pw, p_home: await side(1), p_away: await side(2),
    });
    if (error) throw error;
    rememberPw(pw);
    S.editPlayers = false;
    S.pick = null;
    S.oomPlayers = null;   // someone may have been added
    S.preview = undefined; // new players, new prices
    S.markets = undefined;
    S.names = undefined;
    S.slip = null;
    await load();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

function actionZone(d) {
  const m = S.match;
  const ready = hasPlayers(m);

  // The final board above already shows the score and who won.
  if (m.status === 'complete') {
    const again = isBotGame() ? `<a class="button-link primary" href="/dartbot/?again=${id}">Play again</a>` : '';
    return isScorer() || again ? `<div class="center modal-btns">${again}${isScorer() ? '<button data-act="undo">Undo last visit</button>' : ''}</div>` : '';
  }
  if (isRemote()) {
    const z = remoteZone(d);
    if (z !== null) return z;
  }
  if (hubKind() && m.status === 'pending' && !m.scorer_id && (!ready || S.editPlayers)) return pickForm();
  if (isScorer() && m.status === 'pending' && setThrower(m)) {
    const f = setThrower(m);
    return `<div class="panel center"><h3>${esc(nameOf(f))} throws first</h3>
      ${m.game_type === 'decider' ? '<p class="muted small">Both full squads throw in turn.</p>' : ''}
      <div class="modal-btns"><button data-first="${f}" class="primary big">Start</button></div>
      <button data-act="release" class="link">Cancel, I'm not scoring</button></div>`;
  }
  if (isScorer() && m.status === 'pending') {
    // There's no bull off against DartBot: you just pick who throws first.
    return `<div class="panel center"><h3>${isBotGame() ? 'Who throws first?' : 'Who won the bull?'}</h3>
      <div class="modal-btns">
        <button data-first="1" class="primary">${esc(nameOf(1))}</button>
        <button data-first="2" class="primary">${esc(nameOf(2))}</button>
      </div>
      <button data-act="release" class="link">Cancel, I'm not scoring</button>
</div>`;
  }
  if (isScorer() && m.status === 'live' && botTurn(d)) return botPad(d);
  if (isScorer() && m.status === 'live') return keypad(d);
  if (!m.scorer_id && ready) {
    if (S.askPw) {
      return `<div class="panel center pw-panel">
        <h3>Scoring password</h3>
        <p class="muted">${isFriendly() ? 'Friendlies use the friendly password.'
          : hubKind() ? 'Use this match\'s scoring password.'
          : 'Ask whoever is running the tournament.'}</p>
        <input id="pw-input" type="password" autocomplete="off" placeholder="Password" autofocus>
        <div class="modal-btns">
          <button data-act="pw-submit" class="primary">Start scoring</button>
          <button data-act="pw-cancel">Cancel</button>
        </div></div>`;
    }
    return `<div class="panel center">
      <p>${m.status === 'live' ? 'This match has lost its scorer.'
        : m.called_at && m.referee_name ? `${esc(m.referee_name)} to mark.` : 'This match needs a scorer.'}</p>
      <button data-act="claim" class="primary big">Score this match</button>
      ${m.tournament?.requires_password ? '<p class="muted small">A scoring password is needed.</p>' : ''}
      ${hubKind() && m.status === 'pending' && m.game_type !== 'decider' ? '<button data-act="edit-players" class="link">Change players</button>' : ''}
      </div>`;
  }
  if (m.scorer_id) return '<p class="muted center">Being scored live.</p>';
  return '<p class="muted center">Waiting for both players to be decided.</p>';
}

function render() {
  const m = S.match;
  const d = derive();
  const scoring = isScorer() && m.status === 'live' && myTurn(d);
  // The page is drawn in two parts with the chat between them, so the chat
  // (and anything half typed in it) survives every redraw.
  if (!app.querySelector('#m-top')) {
    app.innerHTML = '<div id="m-top"></div><div id="match-chat"></div><div id="m-bottom"></div>';
    S.chatMounted = false;
  }
  app.querySelector('#m-top').innerHTML = `
    <div class="m-head">
      <div class="m-head-top">
        ${isFriendly() ? '<a class="back-link" href="/#friendlies"><span aria-hidden="true">‹</span> Back to friendlies</a>'
          : hubKind() ? `<a class="back-link" href="/fixture/?id=${m.tournament_id}"><span aria-hidden="true">‹</span> Back to ${esc(m.tournament?.name)}</a>`
          : `<a class="back-link" href="/tournament/?id=${m.tournament_id}"><span aria-hidden="true">‹</span> Back to ${esc(m.tournament?.name)}</a>`}
        <div class="m-head-right">
          <span id="watchers" class="watchers${m.status === 'complete' ? ' peak' : ''}">${watchersText()}</span>
          <button data-act="share" class="share-btn">Share</button>
        </div>
      </div>
      <span class="m-info">${esc(matchLabel(m, S.koRounds))} · ${formatText(m)}${m.board ? ` · Board ${esc(m.board)}` : ''}${m.tournament?.dart_limit ? ` · ${m.tournament.dart_limit} dart limit` : ''}</span>
    </div>
    ${m.status === 'complete' ? finalBoard() : `<div class="scoreboard">${playerPanel(1, d)}${playerPanel(2, d)}</div>`}
    ${actionZone(d)}
    ${m.status === 'pending' ? previewBlock() : myBetsHtml(S.myBets)}`;
  // Whoever set up a friendly can delete it until it's finished. It sits
  // under the chat, out of the way of the scoring buttons.
  const canDelete = isFriendly() && m.status !== 'complete' && (isRemote() ? mySeat() === 1 : isScorer());
  app.querySelector('#m-bottom').innerHTML = `
    ${canDelete ? `<p class="center delete-friendly"><button data-act="delete-friendly" class="link danger-link">${isBotGame() ? 'Delete this game' : 'Delete this friendly'}</button>
      ${isBotGame() ? '<br><span class="muted small">Deletes itself after 10 minutes away.</span>' : ''}</p>` : ''}
    ${scoring || m.status === 'complete' ? '' : legTable(d.leg)}
    ${scoring ? '' : statsTable()}
    ${m.status === 'complete' ? advancedStats() : ''}
    ${m.status === 'complete' ? winChart() : ''}
    ${scoring ? '' : allLegs(m.status !== 'complete')}
    ${S.pendingCheckout ? checkoutModal() : S.pendingDoubles ? doublesModal() : S.pendingBull && scoring ? bullModal() : ''}
    ${m.status === 'live' ? '' : betBarHtml(canBet() ? S.slip : null)}`;
  // Stops a fast double tap on the keypad zooming the page on phones.
  document.documentElement.classList.toggle('scoring', scoring);
  track();
  if (S.askPw) app.querySelector('#pw-input')?.focus();
  if (isScorer() && m.status === 'live' && botTurn(d)) kickBot();
  if (!S.pinged) { S.pinged = true; botPing(); }
}

// ---------------------------------------------------------------- DartBot

// Which bot is up: in pairs the two take turns through each leg.
function botUp(d) {
  const n = d.legVisits.filter(v => v.player === 2).length;
  return { ...S.bots[n % S.bots.length], name: nameOf(2).split(' & ')[n % S.bots.length] ?? nameOf(2) };
}

function botPad(d) {
  const up = botUp(d);
  const t = S.botThrow;
  const darts = t?.shown ?? [];
  return `<div class="pad bot-pad">
    <div class="bot-head">
      <img src="/images/players/${esc(up.slug ?? '')}.jpg" alt="" onerror="this.remove()">
      <b>${esc(up.name)}</b>
      <span class="muted small">${t?.done ? (t.bust ? 'Bust' : t.checkout ? 'Checked out' : `${t.score} scored`) : 'throwing…'}</span>
    </div>
    <div class="bot-darts">${[0, 1, 2].map(i => `<span class="${darts[i] ? (darts[i].v ? '' : 'miss') : 'wait'}">${darts[i] ? esc(darts[i].v ? darts[i].label : 'Miss') : '·'}</span>`).join('')}</div>
    <div class="pad-actions">${S.visits.length ? '<button data-act="undo">Undo</button>' : '<button data-act="swap-first">Change throw</button>'}</div>
    <button data-act="release" class="link">Stop scoring this match</button>
  </div>`;
}

// A bust is sent as a score that busts. If the darts added up exactly to
// what was left without a double, that total would read as a checkout, so
// the nearest other score that still busts is sent instead.
function bustScore(total, rem) {
  if (total !== rem && isValidVisit(total)) return total;
  for (let s = rem - 1; s <= 180; s++) if (s !== rem && isValidVisit(s)) return s;
  // Nothing left to bust with (180 thrown without a double from 180): a
  // no score leaves them on the same total, which is all a bust does.
  return 0;
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// While the scorer has an unfinished DartBot game open, their phone checks
// in every minute. Left for 10 minutes without one, the game deletes itself.
function botPing() {
  if (isBotGame() && isScorer() && S.match.status !== 'complete') {
    sb.rpc('dartbot_ping', { p_match: id }).then(() => {}, () => {});
  }
}
setInterval(botPing, 60 * 1000);

// Starts the bot's visit if it's the bot's turn, once anything being saved
// has finished.
function kickBot() {
  if (S.botBusy) return;
  if (S.busy) { setTimeout(kickBot, 200); return; }
  if (isScorer() && S.match.status === 'live' && botTurn(derive())) botVisit();
}

// The bot throws its visit a dart at a time, then it's recorded like any
// other. Only the scorer's phone does this.
async function botVisit() {
  S.botBusy = true;
  try {
    const d = derive();
    const rem = d.rem[2];
    const visitsBefore = S.visits.length;
    const lastId = S.visits[S.visits.length - 1]?.id ?? 0;
    const up = botUp(d);
    const r = throwVisit(up.bot, rem);
    S.botThrow = { shown: [] };
    render();
    // A bot's pace: The Villain takes his time.
    for (const dart of r.darts) {
      await wait(650 * up.pace);
      if (!S.botThrow) return;
      S.botThrow.shown.push(dart);
      render();
    }
    S.botThrow = { ...S.botThrow, done: true, ...r };
    render();
    await wait(900 * up.pace);
    // Something changed while it threw (an undo, or the match was left).
    if (!S.botThrow || S.visits.length !== visitsBefore || !isScorer() || S.match.status !== 'live') return;
    const score = r.bust ? bustScore(r.score, rem) : r.score;
    S.botThrow = null;
    S.botBusy = false;
    // Only saved if nothing has been saved since, so a second tab or device
    // can't throw for the bot as well.
    const saved = await rpc('record_bot_visit', { p_match: id, p_after: lastId, p_score: score, p_darts: r.checkout ? r.used : 3, p_doubles: r.atDouble });
    // A bot with something to say posts it in the chat after its visit.
    const mine = S.visits[S.visits.length - 1];
    if (saved && up.taunt && mine?.player === 2 && mine.id !== lastId) {
      sb.rpc('dartbot_taunt', { p_match: id, p_visit: mine.id, p_bot: up.id }).then(() => {}, () => {});
    }
  } finally {
    S.botThrow = null;
    S.botBusy = false;
    setTimeout(kickBot, 0);
  }
}

// ---------------------------------------------------------------- actions

async function rpc(fn, args) {
  if (S.busy) return false;
  S.busy = true;
  try {
    const { error } = await sb.rpc(fn, args);
    if (error) throw error;
    await load();
    return true;
  } catch (e) {
    toast(e.message);
    await load();
    return false;
  } finally {
    S.busy = false;
  }
}

async function submit(score) {
  const d = derive();
  const rem = d.rem[d.turn];
  if (!isValidVisit(score)) {
    toast(`${score} isn't a possible score`);
    S.entry = '';
    render();
    return;
  }

  if (score === rem) {
    const min = minDarts(rem);
    if (!min) { toast(`${rem} can't be checked out in one visit`); return; }
    S.entry = '';
    S.pendingCheckout = { score, min, darts: null };
    render();
    return;
  }

  const bust = rem - score < 2;
  if (bust && !confirm(`${score} from ${rem} is a bust. Record it as a bust?`)) return;
  S.entry = '';

  // Ask about darts at a double whenever this visit could have had any (a
  // bust from 78 can: T18, then two at a double), offering only as many as
  // were possible. Otherwise the question just slows the scorer down.
  const max = maxDoubles(rem, score, { bust });
  if (max > 0) {
    S.pendingDoubles = { score, wasOn: rem, max };
    render();
    return;
  }
  await rpc('record_visit', { p_match: id, p_score: score, p_darts: 3, p_doubles: 0 });
}

// The password is remembered per tournament so a scorer types it once a night.
// UDUK and Franny games use their match's own scoring password, remembered per match like a tournament's.
function pwKey() { return isFriendly() && !isRemote() ? 'uosdarts:friendlypw' : `uosdarts:pw:${S.match.tournament_id}`; }
function savedPw() { try { return localStorage.getItem(pwKey()) ?? ''; } catch { return ''; } }
function rememberPw(v) { try { localStorage.setItem(pwKey(), v); } catch { /* private mode */ } }
function forgetPw() { try { localStorage.removeItem(pwKey()); } catch { /* private mode */ } }

async function claim(password = null) {
  try {
    await ensureSignedIn();
    S.uid = await currentUserId();
  } catch (e) {
    toast(`Couldn't sign in: ${e.message}`);
    return;
  }
  const ok = await rpc('claim_match', { p_match: id, p_password: password, ...(S.joinSeat ? { p_seat: S.joinSeat } : {}) });
  if (ok && password) rememberPw(password);
  if (!ok && password) {
    forgetPw();
    S.askPw = true;
    render();
  }
}

// Try a remembered password first, only ask if there isn't one.
async function startClaim() {
  if (!S.match.tournament?.requires_password) return claim(null);
  const saved = savedPw();
  if (saved) return claim(saved);
  S.askPw = true;
  render();
}

app.addEventListener('toggle', e => { if (e.target.matches?.('.m-adv')) S.advOpen = e.target.open; }, true);
app.addEventListener('mouseover', e => { const g = e.target.closest('.m-adv .pp-pt'); if (g) advTip(g); });
app.addEventListener('click', async e => {
  const advP = e.target.closest('[data-adv-p]');
  if (advP) {
    const p = Number(advP.dataset.advP);
    S.advShow = { ...S.advShow, [p]: !S.advShow[p] };
    const box = app.querySelector('[data-m-legs]');
    if (box) box.innerHTML = dartsChart(advSide(1), advSide(2));
    return;
  }
  const advG = e.target.closest('.m-adv .pp-pt');
  if (advG) { advTip(advG); return; }
  if (e.target.closest('#match-chat')) return;   // the chat handles its own clicks
  const pick = e.target.closest('[data-bet]');
  if (pick) { openSlip(Number(pick.dataset.bet)); return; }
  const mkPick = e.target.closest('[data-mk]');
  if (mkPick) { openMarketSlip(mkPick.dataset.mk, mkPick.dataset.mkpick, mkPick.dataset.mkline); return; }
  if (await slipEvent(e, betCtx)) return;
  const el = e.target.closest('button');
  if (!el) return;
  const { key, quick, act, first, codarts, codbl, missdbl, bull } = el.dataset;

  if (key) {
    if (key === 'back') S.entry = S.entry.slice(0, -1);
    else if (S.entry.length < 3) S.entry = (S.entry + key).replace(/^0+(?=\d)/, '');
    render();
  } else if (quick) {
    await submit(Number(quick));
  } else if (first) {
    await rpc('start_match', { p_match: id, p_first: Number(first) });
  } else if (codarts) {
    S.pendingCheckout = { ...S.pendingCheckout, darts: Number(codarts) };
    render();
  } else if (codbl) {
    const { score, darts } = S.pendingCheckout;
    S.pendingCheckout = null;
    S.entry = '';
    await rpc('record_visit', { p_match: id, p_score: score, p_darts: darts, p_doubles: Number(codbl) });
  } else if (missdbl !== undefined) {
    const { score } = S.pendingDoubles;
    S.pendingDoubles = null;
    S.entry = '';
    await rpc('record_visit', { p_match: id, p_score: score, p_darts: 3, p_doubles: Number(missdbl) });
  } else if (act === 'enter') {
    await submit(Number(S.entry || 0));
  } else if (act === 'noscore') {
    await submit(0);
  } else if (act === 'checkout') {
    const d = derive();
    await submit(d.rem[d.turn]);
  } else if (act === 'undo') {
    S.entry = '';
    // Against DartBot, undo goes back to your own last visit: the bot's
    // reply to it goes too, or the bot would just throw again.
    S.botThrow = null;
    const last = S.visits[S.visits.length - 1];
    if (isBotGame() && last?.player === 2 && S.visits.length > 1) {
      const { error } = await sb.rpc('undo_visit', { p_match: id });
      if (error) { toast(error.message); return; }
    }
    await rpc('undo_visit', { p_match: id });
  } else if (act === 'swap-first') {
    S.entry = '';
    S.botThrow = null;   // stops a bot visit that's being thrown
    await rpc('swap_leg_starter', { p_match: id });
  } else if (act === 'claim') {
    S.joinSeat = el.dataset.seat ? Number(el.dataset.seat) : null;
    await startClaim();
  } else if (act === 'pw-submit') {
    const input = app.querySelector('#pw-input');
    const v = input?.value.trim() ?? '';
    if (!v) { toast('Enter the scoring password'); return; }
    S.askPw = false;
    await claim(v);
  } else if (act === 'pw-cancel') {
    S.askPw = false;
    render();
  } else if (act === 'edit-players') {
    S.editPlayers = true;
    S.pick = null;
    render();
  } else if (act === 'cancel-players') {
    S.editPlayers = false;
    S.pick = null;
    render();
  } else if (act === 'share') {
    // Phones get the share sheet (WhatsApp and so on); elsewhere copy the link.
    // A finished match shares a picture of the result with the link.
    const url = location.href.split('#')[0];
    const title = `${nameOf(1)} v ${nameOf(2)}`;
    if (S.match.status === 'complete') { await shareResult(url, title); return; }
    try {
      if (navigator.share) await navigator.share({ title, text: `Watch ${title} live`, url });
      else { await navigator.clipboard.writeText(url); toast('Link copied', false); }
    } catch { /* share sheet closed */ }
  } else if (act === 'delete-friendly') {
    if (!confirm(isBotGame() ? 'Delete this DartBot game?' : 'Delete this friendly and its scores?')) return;
    try {
      const { error } = await sb.rpc('delete_friendly', { p_match: id });
      if (error) throw error;
      location.href = '/#friendlies';
    } catch (e) { toast(e.message); }
  } else if (act === 'release') {
    if (confirm(isRemote() ? 'Leave this match? You can rejoin with the password.' : 'Stop scoring? Someone else will be able to take over.')) {
      await rpc('release_match', { p_match: id });
    }
  } else if (act === 'bulloff') {
    S.pendingBull = true;
    render();
  } else if (act === 'cancel-bull') {
    S.pendingBull = false;
    render();
  } else if (bull) {
    S.pendingBull = false;
    S.entry = '';
    await rpc('bull_off', { p_match: id, p_winner: Number(bull) });
  } else if (act === 'cancel-dbl') {
    S.entry = String(S.pendingDoubles?.score ?? '');
    S.pendingDoubles = null;
    render();
  } else if (act === 'cancel-co') {
    S.pendingCheckout = null;
    render();
  } else if (act === 'back-co') {
    S.pendingCheckout = { ...S.pendingCheckout, darts: null };
    render();
  }
});

// Physical keyboard support for scorers on a laptop
document.addEventListener('keydown', async e => {
  // Typing in the chat isn't scoring.
  if (e.target.closest?.('#match-chat')) return;
  if (S.askPw) {
    if (e.key === 'Enter') {
      const v = app.querySelector('#pw-input')?.value.trim() ?? '';
      if (v) { S.askPw = false; await claim(v); }
    }
    return;
  }
  if (!S.match || !isScorer() || S.match.status !== 'live' || !myTurn(derive()) || S.pendingCheckout || S.pendingDoubles || S.pendingBull) return;
  if (/^\d$/.test(e.key) && S.entry.length < 3) {
    S.entry = (S.entry + e.key).replace(/^0+(?=\d)/, '');
    render();
  } else if (e.key === 'Backspace') {
    S.entry = S.entry.slice(0, -1);
    render();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    await submit(Number(S.entry || 0));
  }
});

load();
let subscribed = false;
sb.channel(`m-${id}`)
  .on('postgres_changes',
    { event: 'UPDATE', schema: 'public', table: 'matches', filter: `id=eq.${id}` },
    ({ new: row }) => { queue = queue.then(() => onMatchRow(row)).catch(() => reload()); })
  .subscribe(status => {
    if (status !== 'SUBSCRIBED') return;
    if (subscribed) reload();          // reconnected, so catch up on anything missed
    subscribed = true;
  });

// Backstop in case a realtime message never arrives.
setInterval(() => {
  if (document.visibilityState === 'visible' && S.match?.status === 'live' && !S.busy) load();
}, 120000);

// Phones drop websocket connections when the screen locks; catch up on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { reload(); if (S.match) botPing(); }
});

// Entry point: never leaves the page sitting on "Loading…".
async function load() {
  if (!validId(id)) { showMissing(app, 'match'); return; }
  try {
    await loadInner();
  } catch (e) {
    showLoadError(app, e);
    return;
  }
  // The chat sits between the match and the leg-by-leg, set up once.
  const host = app.querySelector('#match-chat');
  if (S.match && host && !S.chatMounted) {
    S.chatMounted = true;
    mountChat(host, id).catch(() => { host.innerHTML = ''; });
  }
}
