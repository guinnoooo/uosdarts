// The home page is static; this adds live events to the top of it. For now
// that's Chopmaster, from start to finish (between windows too): the
// Chopmaster, how many are through and the time left in the window (or when
// the next one opens).

import { sb, esc } from '../db.js';

const slot = document.getElementById('home-live');
let round = null;
let skew = 0;

function left(ms) {
  const t = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(t / 60), m = t % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

async function load() {
  const { data, error } = await sb.rpc('chop_state');
  if (error || !data) return;
  skew = Date.parse(data.now) - Date.now();
  const cur = data.rounds.find(r => !r.closed_at);
  if (!cur) { slot.innerHTML = ''; round = null; return; }
  const cm = data.people.find(p => p.id === cur.chopmaster);
  const through = data.replies.filter(x => x.round === cur.n).length;
  round = cur;
  slot.innerHTML = `<a class="home-live" href="/chopmaster/">
    <span class="home-live-top"><span class="badge live" data-chop-badge>Live</span><b>Chopmaster</b><span class="home-live-round">${cur.final ? 'The final' : `Round ${cur.n}`}</span></span>
    <span class="home-live-line">${cur.final ? data.people.filter(p => p.out == null || p.out === cur.n).map(p => `<b>${esc(p.name)}</b>`).join(' v ')
      : `${cm ? `Chopmaster: <b>${esc(cm.name)}</b> · ` : ''}${through} of ${cur.places} through`}</span>
    <span class="home-live-when" data-chop-when></span>
  </a>`;
  tick();
}

function tick() {
  if (!round) return;
  const when = slot.querySelector('[data-chop-when]'), badge = slot.querySelector('[data-chop-badge]');
  const t = Date.now() + skew, start = Date.parse(round.starts_at), end = Date.parse(round.ends_at);
  // Chopmaster is live the whole time it's running, between windows too; the
  // line underneath says where the window is.
  const open = t >= start && t < end;
  badge.className = 'badge live';
  badge.textContent = 'Live';
  when.textContent = open ? `Window open, ${left(end - t)} left` : t < start ? `Next window opens in ${left(start - t)}` : 'Window closed, waiting for Sam to confirm who\'s through';
}

load();
setInterval(tick, 30000);
setInterval(() => { if (!document.hidden) load(); }, 60000);
