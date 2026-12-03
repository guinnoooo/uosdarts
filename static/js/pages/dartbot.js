import { sb, esc, toast, qs, ensureSignedIn, showLoadError } from '../db.js';
import { botLevel } from '../dartbot.js';

// Start a DartBot game: a friendly against a bot that throws like a real
// UoS player. You pick who you are the same way as a friendly, then pick
// your opponent: six suggested players with their photos, or anyone from
// the list. Pairs is you and a partner against two bots.
// ?again=<match id> comes from "Play again" and starts from that game's setup.
const app = document.getElementById('app');
const range = n => Array.from({ length: n }, (_, i) => i + 1);
const PW_KEY = 'uosdarts:friendlypw';
const savedPw = () => { try { return localStorage.getItem(PW_KEY) ?? ''; } catch { return ''; } };
const rememberPw = v => { try { localStorage.setItem(PW_KEY, v); } catch { /* private mode */ } };

const SUGGESTED = ['Oli Graham', 'Matt Watts', 'Mikey Guinness', 'Luke Egan', 'Dan Wells', 'Max Halder'];

const S = { players: [], byId: new Map(), pairs: false, bots: [], again: null };

const photo = p => `<img src="/images/players/${esc(p.slug)}.jpg" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'db-ph'}))">`;
const avgText = p => `${p.level.avg.toFixed(1)} avg`;
const dblText = p => `${Math.round(p.level.dbl * 100)}% doubles`;

async function init() {
  const again = qs('again');
  const [{ data: enabled, error }, list, names, prev] = await Promise.all([
    sb.rpc('friendlies_enabled'),
    sb.rpc('dartbot_players'),
    sb.from('players').select('name').order('name'),
    again ? sb.from('matches').select('p1_name, legs_to_win, sets_to_win, start_score, tournament:tournaments(bot_ids)').eq('id', again).maybeSingle() : null,
  ]);
  if (error) throw error;
  if (list.error) throw list.error;
  if (!enabled) {
    app.innerHTML = `<section class="panel narrow"><h1>DartBot</h1>
      <p class="muted">Friendlies and DartBot are switched off at the moment.</p>
      <a href="/">Back to the match hub</a></section>`;
    return;
  }
  S.players = (list.data ?? []).map(p => ({ ...p, level: botLevel(p.career, p.provisional_avg) }));
  S.byId = new Map(S.players.map(p => [p.id, p]));
  S.names = (names.data ?? []).map(p => p.name);
  S.again = prev?.data?.tournament?.bot_ids?.length ? prev.data : null;
  if (S.again) {
    S.bots = S.again.tournament.bot_ids.filter(b => S.byId.has(b));
    S.pairs = S.bots.length === 2;
  }
  draw();
}

function pickerHtml() {
  const suggested = SUGGESTED.map(n => S.players.find(p => p.name === n)).filter(Boolean);
  const want = S.pairs ? 2 : 1;
  const chosen = S.bots.map(b => S.byId.get(b)).filter(Boolean);
  return `<h2>${S.pairs ? 'Select two opponents' : 'Select opponent'}</h2>
    <div class="db-grid">${suggested.map(p => {
      const on = S.bots.indexOf(p.id);
      return `<button type="button" class="db-card${on >= 0 ? ' on' : ''}" data-bot="${p.id}">
        ${photo(p)}<b>${esc(p.name)}</b><small>${avgText(p)}</small>
        ${on >= 0 && S.pairs ? `<i class="db-no">${on + 1}</i>` : ''}
      </button>`;
    }).join('')}</div>
    <label class="db-any">Or play anyone
      <select id="db-any">
        <option value="">Choose a player…</option>
        ${S.players.map(p => `<option value="${p.id}">${esc(p.name)} (${p.level.avg.toFixed(1)})</option>`).join('')}
      </select>
    </label>
    <div class="db-chosen">${chosen.length
      ? chosen.map(p => `<div class="db-pick">${photo(p)}<div><b>${esc(p.name)} Bot</b>
          <small>${avgText(p)} · ${dblText(p)}</small></div>
          <button type="button" class="link" data-unbot="${p.id}" aria-label="Remove">✕</button></div>`).join('')
      : `<p class="muted small">Pick ${want === 2 ? 'two players' : 'a player'} to play against.</p>`}</div>`;
}

function draw() {
  const a = S.again;
  const [me, partner] = String(a?.p1_name ?? '').split(' & ');
  const legs = a?.legs_to_win ?? 3;
  const sets = a?.sets_to_win ?? null;
  const start = a?.start_score ?? 501;
  app.innerHTML = `<form class="panel narrow friendly-form dartbot-form" data-form="dartbot">
    <h1>${a ? 'Play again' : 'Play DartBot'}</h1>
    <p class="muted small">Each bot throws like the real player, using their average and how often they hit their doubles on the site. DartBot games are friendlies, so they don't count for anything.</p>
    <div class="seg friendly-format" role="radiogroup" aria-label="Singles or pairs">
      <label><input type="radio" name="kind" value="singles" ${S.pairs ? '' : 'checked'}> Singles</label>
      <label><input type="radio" name="kind" value="pairs" ${S.pairs ? 'checked' : ''}> Pairs</label>
    </div>
    <div id="db-picker">${pickerHtml()}</div>
    <div class="friendly-side">
      <label>${S.pairs ? 'You' : 'Your name'}
        <input name="p1" list="player-names" maxlength="40" autocomplete="off" required value="${esc(me ?? '')}"></label>
      <label class="pairs-only" ${S.pairs ? '' : 'hidden'}>Partner
        <input name="p1b" list="player-names" maxlength="40" autocomplete="off" ${S.pairs ? 'required' : ''} value="${esc(partner ?? '')}"></label>
    </div>
    <datalist id="player-names">${S.names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="seg friendly-format" role="radiogroup" aria-label="Format">
      <label><input type="radio" name="format" value="legs" ${sets ? '' : 'checked'}> Legs</label>
      <label><input type="radio" name="format" value="sets" ${sets ? 'checked' : ''}> Sets</label>
    </div>
    <div class="row friendly-opts">
      <label class="sets-only" ${sets ? '' : 'hidden'}>First to
        <select name="sets">${range(10).map(n => `<option value="${n}" ${n === (sets ?? 2) ? 'selected' : ''}>${n} set${n > 1 ? 's' : ''}</option>`).join('')}</select>
      </label>
      <label><span class="legs-label">${sets ? 'Legs a set' : 'First to'}</span>
        <select name="legs">${range(10).map(n => `<option value="${n}" ${n === legs ? 'selected' : ''}>${n} leg${n > 1 ? 's' : ''}</option>`).join('')}</select>
      </label>
      <label>Start score
        <select name="start">${[501, 301, 701, 170, 101].map(n => `<option ${n === start ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </label>
    </div>
    <label>Friendly password <input name="pw" type="password" autocomplete="off" value="${esc(savedPw())}" required></label>
    <button class="primary big">Start</button>
    <a href="/#friendlies" class="muted small">Back</a>
  </form>`;
}

function redrawPicker() {
  app.querySelector('#db-picker').innerHTML = pickerHtml();
}

// Tapping a player adds them (or takes them off). In singles a new pick
// replaces the old one; in pairs the oldest of two makes way.
function toggle(botId) {
  if (S.bots.includes(botId)) S.bots = S.bots.filter(b => b !== botId);
  else S.bots = [...S.bots, botId].slice(S.pairs ? -2 : -1);
  redrawPicker();
}

app.addEventListener('click', e => {
  const card = e.target.closest('[data-bot]');
  if (card) { toggle(card.dataset.bot); return; }
  const un = e.target.closest('[data-unbot]');
  if (un) { S.bots = S.bots.filter(b => b !== un.dataset.unbot); redrawPicker(); }
});

app.addEventListener('change', e => {
  if (e.target.id === 'db-any') {
    if (e.target.value && !S.bots.includes(e.target.value)) toggle(e.target.value);
    return;
  }
  if (e.target.name === 'kind') {
    S.pairs = e.target.value === 'pairs';
    S.bots = S.bots.slice(0, S.pairs ? 2 : 1);
    app.querySelectorAll('.pairs-only').forEach(el => { el.hidden = !S.pairs; });
    app.querySelector('[name="p1b"]').required = S.pairs;
    app.querySelector('[name="p1"]').closest('label').firstChild.textContent = S.pairs ? 'You' : 'Your name';
    redrawPicker();
    return;
  }
  if (e.target.name !== 'format') return;
  const sets = e.target.value === 'sets';
  app.querySelector('.sets-only').hidden = !sets;
  app.querySelector('.legs-label').textContent = sets ? 'Legs a set' : 'First to';
});

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (S.bots.length !== (S.pairs ? 2 : 1)) {
    toast(S.pairs ? 'Pick two opponents' : 'Pick an opponent');
    app.querySelector('#db-picker').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const btn = e.target.querySelector('button.primary');
  btn.disabled = true;
  const p1 = [f.get('p1'), S.pairs ? f.get('p1b') : null].map(x => String(x ?? '').trim()).filter(Boolean).join(' & ');
  try {
    await ensureSignedIn();
    const { data: matchId, error } = await sb.rpc('create_dartbot', {
      p_password: String(f.get('pw')),
      p_p1: p1,
      p_bots: S.bots,
      p_legs: Number(f.get('legs')),
      p_start: Number(f.get('start')),
      p_sets: f.get('format') === 'sets' ? Number(f.get('sets')) : null,
    });
    if (error) throw error;
    rememberPw(String(f.get('pw')).trim());
    location.href = `/match/?id=${matchId}`;
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
  }
});

init().catch(e => showLoadError(app, e));
