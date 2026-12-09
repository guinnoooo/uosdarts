import { sb, esc, toast, ensureSignedIn, showLoadError } from '../db.js';

// Start a friendly: two names (or two pairs), a length and a start score.
// Friendlies don't count for anything; they're there so a match can be
// scored and watched. A pair is sent as "A & B", the way team doubles are.
const app = document.getElementById('app');
const range = n => Array.from({ length: n }, (_, i) => i + 1);
const PW_KEY = 'uosdarts:friendlypw';
const savedPw = () => { try { return localStorage.getItem(PW_KEY) ?? ''; } catch { return ''; } };
const rememberPw = v => { try { localStorage.setItem(PW_KEY, v); } catch { /* private mode */ } };

async function init() {
  const [{ data: enabled, error }, players] = await Promise.all([
    sb.rpc('friendlies_enabled'),
    sb.from('players').select('name').eq('is_team', false).order('name'),
  ]);
  if (error) throw error;
  if (!enabled) {
    app.innerHTML = `<section class="panel narrow"><h1>Friendlies</h1>
      <p class="muted">Friendlies are switched off at the moment.</p>
      <a href="/match-hub/">Back to the match hub</a></section>`;
    return;
  }
  const names = (players.data ?? []).map(p => `<option value="${esc(p.name)}">`).join('');
  app.innerHTML = `<form class="panel narrow friendly-form" data-form="friendly">
    <h1>Start a friendly</h1>
    <div class="seg friendly-format" role="radiogroup" aria-label="Singles or pairs">
      <label><input type="radio" name="kind" value="singles" checked> Singles</label>
      <label><input type="radio" name="kind" value="pairs"> Pairs</label>
    </div>
    <div class="friendly-side">
      <span class="side-label pairs-only" hidden>Pair 1</span>
      <label><span class="singles-only">Player 1</span><span class="pairs-only" hidden>Player</span>
        <input name="p1" list="player-names" maxlength="40" autocomplete="off" required></label>
      <label class="pairs-only" hidden>Partner <input name="p1b" list="player-names" maxlength="40" autocomplete="off"></label>
    </div>
    <div class="friendly-side">
      <span class="side-label pairs-only" hidden>Pair 2</span>
      <label><span class="singles-only">Player 2</span><span class="pairs-only" hidden>Player</span>
        <input name="p2" list="player-names" maxlength="40" autocomplete="off" required></label>
      <label class="pairs-only" hidden>Partner <input name="p2b" list="player-names" maxlength="40" autocomplete="off"></label>
    </div>
    <datalist id="player-names">${names}</datalist>
    <p class="muted small">Pick names from the list for GuinnessBet odds. Friendlies don't count towards any stats.</p>
    <div class="seg friendly-format" role="radiogroup" aria-label="Format">
      <label><input type="radio" name="format" value="legs" checked> Legs</label>
      <label><input type="radio" name="format" value="sets"> Sets</label>
    </div>
    <div class="row friendly-opts">
      <label class="sets-only" hidden>First to
        <select name="sets">${range(10).map(n => `<option value="${n}" ${n === 2 ? 'selected' : ''}>${n} set${n > 1 ? 's' : ''}</option>`).join('')}</select>
      </label>
      <label><span class="legs-label">First to</span>
        <select name="legs">${range(10).map(n => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${n} leg${n > 1 ? 's' : ''}</option>`).join('')}</select>
      </label>
      <label>Start score
        <select name="start">${[501, 301, 701, 170, 101].map(n => `<option ${n === 501 ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </label>
    </div>
    <label class="check-row"><input type="checkbox" name="remote"> Remote: each side scores their own throws on their own phone</label>
    <div class="remote-only" hidden>
      <label>Match password <input name="rpw" type="text" autocomplete="off" minlength="4" maxlength="40" placeholder="At least 4 characters"></label>
      <p class="muted small">You score for <span class="singles-only">player 1</span><span class="pairs-only" hidden>pair 1</span>. Send the other side the match link and this password.</p>
    </div>
    <label>Friendly password <input name="pw" type="password" autocomplete="off" value="${esc(savedPw())}" required></label>
    <button class="primary big">Start scoring</button>
    <a href="/#friendlies" class="muted small">Back</a>
  </form>`;
}

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  const pairs = f.get('kind') === 'pairs';
  const side = n => [f.get(`p${n}`), pairs ? f.get(`p${n}b`) : null].map(x => String(x ?? '').trim()).filter(Boolean).join(' & ');
  try {
    await ensureSignedIn();
    const { data: matchId, error } = await sb.rpc('create_friendly', {
      p_password: String(f.get('pw')),
      p_p1: side(1),
      p_p2: side(2),
      p_legs: Number(f.get('legs')),
      p_start: Number(f.get('start')),
      p_sets: f.get('format') === 'sets' ? Number(f.get('sets')) : null,
      p_remote: f.get('remote') === 'on',
      p_remote_password: f.get('remote') === 'on' ? String(f.get('rpw') ?? '').trim() : null,
    });
    if (error) throw error;
    rememberPw(String(f.get('pw')).trim());
    location.href = `/match/?id=${matchId}`;
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
  }
});

// Sets: pick the number of sets, and the legs box becomes legs per set.
app.addEventListener('change', e => {
  if (e.target.name === 'kind') {
    const pairs = e.target.value === 'pairs';
    app.querySelectorAll('.pairs-only').forEach(el => { el.hidden = !pairs; });
    app.querySelectorAll('.singles-only').forEach(el => { el.hidden = pairs; });
    app.querySelectorAll('[name="p1b"], [name="p2b"]').forEach(el => { el.required = pairs; });
    return;
  }
  if (e.target.name === 'remote') {
    const box = app.querySelector('.remote-only');
    box.hidden = !e.target.checked;
    box.querySelector('input').required = e.target.checked;
    return;
  }
  if (e.target.name !== 'format') return;
  const sets = e.target.value === 'sets';
  app.querySelector('.sets-only').hidden = !sets;
  app.querySelector('.legs-label').textContent = sets ? 'Legs a set' : 'First to';
});

init().catch(e => showLoadError(app, e));
