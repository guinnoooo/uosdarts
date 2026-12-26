// The home page is static; this adds live events to the top of it. For now
// that's Chopmaster while a round is on: the Chopmaster, how many are through
// and the time left in the window (or when the next one opens).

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
    <span class="home-live-top"><span class="badge live" data-chop-badge>Live</span><b>Chopmaster</b><span class="home-live-round">Round ${cur.n}</span></span>
    <span class="home-live-line">${cm ? `Chopmaster: <b>${esc(cm.name)}</b> · ` : ''}${through} of ${cur.places} through</span>
    <span class="home-live-when" data-chop-when></span>
  </a>`;
  tick();
}

function tick() {
  if (!round) return;
  const when = slot.querySelector('[data-chop-when]'), badge = slot.querySelector('[data-chop-badge]');
  const t = Date.now() + skew, start = Date.parse(round.starts_at), end = Date.parse(round.ends_at);
  const open = t >= start && t < end;
  badge.className = `badge ${open ? 'live' : 'ready'}`;
  badge.textContent = open ? 'Live' : t < start ? 'Next window' : 'Window closed';
  when.textContent = open ? `Window open, ${left(end - t)} left` : t < start ? `Opens in ${left(start - t)}` : 'Waiting for Sam to confirm who\'s through';
}

load();
setInterval(tick, 30000);
setInterval(() => { if (!document.hidden) load(); }, 60000);
