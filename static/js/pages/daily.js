// Daily games: the login bonus, the wheel spin and Higher or Lower. Each can
// be played once a day (midnight to midnight UK time). Everything is decided
// and paid by the database; this page only shows it.

import { sb, esc, toast, showLoadError } from '../db.js';
import { loadCardImages, cardImage } from '../card-images.js';
import { initials } from '../cards.js';

const app = document.getElementById('app');
const tokens = n => Number(n).toLocaleString('en-GB');
let D = null;       // the day's state from card_daily
let skew = 0;       // server clock minus this phone's clock
let tick = null;

async function load() {
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session || session.user.is_anonymous) { location.replace('/account/?next=/daily/'); return; }
    await loadCardImages();
    await refresh();
  } catch (e) {
    showLoadError(app, e);
  }
}

async function refresh() {
  const { data, error } = await sb.rpc('card_daily');
  if (error) {
    app.innerHTML = `<div class="tc-page dg"><div class="tc-head"><h1>Daily games</h1><a class="tc-btn small" href="/cards/">Back to cards</a></div><p class="muted">${esc(error.message)}. Check back soon.</p></div>`;
    return;
  }
  D = data;
  skew = Date.parse(D.now) - Date.now();
  draw();
}

function clock(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function setBalance(n) {
  D.tokens = n;
  const b = app.querySelector('[data-balance]');
  if (b) b.textContent = tokens(n);
}

function draw() {
  app.innerHTML = `<div class="tc-page dg">
    <div class="tc-head"><h1>Daily games</h1><a class="tc-btn small" href="/cards/">Back to cards</a></div>
    <p class="tc-balance">You have <b data-balance>${tokens(D.tokens)}</b> tokens · <span class="muted">New games in <span data-reset></span></span></p>
    <section class="dg-card" data-login></section>
    <section class="dg-card" data-wheel></section>
    <section class="dg-card" data-hl></section>
  </div>`;
  drawLogin();
  drawWheel();
  drawHL();
  clearInterval(tick);
  const reset = app.querySelector('[data-reset]');
  const end = Date.parse(D.resets_at) - skew;
  const step = () => {
    const left = end - Date.now();
    reset.textContent = clock(left);
    // A new day: load the new day's games.
    if (left <= 0) { clearInterval(tick); setTimeout(refresh, 1500); }
  };
  step();
  tick = setInterval(step, 1000);
}

// ------------------------------------------------------------ login bonus

function drawLogin() {
  const box = app.querySelector('[data-login]');
  const L = D.login, day = L.day;
  box.innerHTML = `<h2>Daily bonus</h2>
    <p class="muted small">Claim once a day. Come back every day for bigger rewards, up to day 28. Miss a day and you start again from day 1.</p>
    <ol class="dg-days">${L.rewards.map((t, i) => {
      const n = i + 1;
      const done = n < day || (L.claimed && n === day);
      const today = n === day;
      return `<li class="${done ? 'done' : ''}${today ? ' today' : ''}${n % 7 === 0 ? ' big' : ''}"><span>Day ${n}</span><b>${tokens(t)}</b></li>`;
    }).join('')}</ol>
    ${L.claimed
      ? `<p class="dg-note">Day ${day} claimed. Come back tomorrow for day ${day >= 28 ? 1 : day + 1}.</p>`
      : `<button class="tc-btn gold" data-claim>Claim day ${day} · ${tokens(L.rewards[day - 1])} tokens</button>`}`;
  box.querySelector('[data-claim]')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    const { data, error } = await sb.rpc('card_daily_claim');
    if (error) { toast(error.message); e.currentTarget.disabled = false; return; }
    toast(`Day ${data.day}: +${tokens(data.tokens)} tokens`, false);
    D.login.claimed = true;
    D.login.day = data.day;
    setBalance(data.balance);
    drawLogin();
  });
}

// ------------------------------------------------------------ wheel

const WHEEL_COLOURS = ['#1d1b16', '#c9a961', '#2a2620', '#a8853f', '#1d1b16', '#d9bd7a', '#2a2620', '#ff7a3d'];
const R = 150;

function wheelSVG(slices) {
  const n = slices.length, a = 360 / n;
  const pt = deg => { const r = (deg - 90) * Math.PI / 180; return `${(R + R * Math.cos(r)).toFixed(2)} ${(R + R * Math.sin(r)).toFixed(2)}`; };
  return `<svg viewBox="0 0 ${R * 2} ${R * 2}" aria-hidden="true">
    ${slices.map((s, i) => {
      const from = i * a, to = from + a, mid = from + a / 2;
      const dark = i % 2 === 0 && i !== n - 1;
      return `<path d="M ${R} ${R} L ${pt(from)} A ${R} ${R} 0 0 1 ${pt(to)} Z" fill="${WHEEL_COLOURS[i % WHEEL_COLOURS.length]}" stroke="#0b0b0b" stroke-width="2"/>
        <text x="${R}" y="34" transform="rotate(${mid} ${R} ${R})" text-anchor="middle" fill="${dark ? '#e8d6a6' : '#1a1205'}"
          font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="${s.tokens >= 100 ? 26 : 28}">${s.tokens}</text>`;
    }).join('')}
    <circle cx="${R}" cy="${R}" r="28" fill="#0b0b0b" stroke="#c9a961" stroke-width="3"/>
    <text x="${R}" y="${R + 6}" text-anchor="middle" fill="#c9a961" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="16">SPIN</text>
  </svg>`;
}

// The angle that leaves slice i under the pointer at the top.
const restAngle = (i, n) => -(i * 360 / n + 180 / n);

function drawWheel() {
  const box = app.querySelector('[data-wheel]');
  const W = D.wheel, n = W.slices.length;
  box.innerHTML = `<h2>Wheel spin</h2>
    <p class="muted small">One free spin a day. Land on the orange slice for the ${tokens(W.slices[n - 1]?.tokens || 0)} token jackpot.</p>
    <div class="dg-wheel">
      <div class="dg-pointer" aria-hidden="true"></div>
      <div class="dg-spinner" data-spinner style="transform: rotate(${W.spun ? restAngle(W.slice, n) : 0}deg)">${wheelSVG(W.slices)}</div>
    </div>
    <div class="dg-wheelfoot" data-wheelfoot>${W.spun
      ? `<p class="dg-note">You won <b>${tokens(W.tokens)}</b> tokens today. Spin again tomorrow.</p>`
      : '<button class="tc-btn gold" data-spin>Spin</button>'}</div>`;
  const spin = box.querySelector('[data-spin]');
  if (!spin) return;
  const go = async () => {
    spin.disabled = true;
    const { data, error } = await sb.rpc('card_wheel_spin');
    if (error) { toast(error.message); spin.disabled = false; return; }
    const el = box.querySelector('[data-spinner]');
    // Five full turns, then stop on the slice, a little off its middle so it
    // doesn't look mechanical.
    const wobble = (Math.random() - 0.5) * (360 / n) * 0.6;
    el.style.transition = 'transform 4.6s cubic-bezier(0.12, 0.7, 0.12, 1)';
    el.style.transform = `rotate(${360 * 5 + restAngle(data.slice, n) + wobble}deg)`;
    setTimeout(() => {
      D.wheel = { ...D.wheel, spun: true, slice: data.slice, tokens: data.tokens };
      setBalance(data.balance);
      box.querySelector('[data-wheelfoot]').innerHTML = `<p class="dg-note dg-win">+${tokens(data.tokens)} tokens${data.slice === n - 1 ? '. Jackpot!' : ''}</p>`;
    }, 4700);
  };
  spin.addEventListener('click', go);
  box.querySelector('[data-spinner]').addEventListener('click', () => { if (!spin.disabled) go(); });
}

// ------------------------------------------------------------ higher or lower

function face(p, value) {
  const img = cardImage(p.slug, 'base');
  return `<div class="dg-player">
    <div class="dg-photo">${img ? `<img src="${esc(img)}" alt="" loading="eager">` : `<span>${esc(initials(p.name))}</span>`}</div>
    <b>${esc(p.name)}</b>
    <span class="dg-value${value == null ? ' hidden' : ''}" data-value>${value == null ? '?' : esc(fmt(value))}</span>
  </div>`;
}

const fmt = v => (D.hl && D.hl.stat === 'Highest checkout' ? String(Math.round(v)) : Number(v).toFixed(2));

function ladder(score, done) {
  return `<ol class="dg-ladder">${D.hl_pays.map((t, i) => `<li class="${i < score ? 'won' : ''}${!done && i === score ? ' now' : ''}"><span>${i + 1}</span><b>${tokens(t)}</b></li>`).join('')}</ol>`;
}

function drawHL(reveal = null) {
  const box = app.querySelector('[data-hl]');
  const g = D.hl;
  const intro = '<p class="muted small">Two players, one stat. Is the next player\'s higher or lower? Get up to 5 right in a row. You keep the tokens for every correct guess, even if you get one wrong.</p>';
  if (!g) {
    box.innerHTML = `<h2>Higher or Lower</h2>${intro}${ladder(0, false)}<button class="tc-btn gold" data-hlstart>Play today's game</button>`;
    box.querySelector('[data-hlstart]').addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      const { data, error } = await sb.rpc('card_hl_start');
      if (error) { toast(error.message); e.currentTarget.disabled = false; return; }
      D.hl = data;
      drawHL();
    });
    return;
  }
  const cur = g.shown[g.shown.length - 1];
  // After a wrong guess, show the pair that ended it.
  const left = g.done && g.last ? cur : g.done ? g.shown[g.shown.length - 2] || cur : cur;
  const right = g.done ? (g.last || cur) : g.next;
  const status = g.done
    ? (g.score >= 5 ? `<p class="dg-note dg-win">Perfect! 5 out of 5 and ${tokens(g.earned)} tokens.</p>`
      : `<p class="dg-note">${esc(right.name)} was ${esc(fmt(right.value))}. You got ${g.score} right${g.earned ? ` and won ${tokens(g.earned)} tokens` : ''}. Play again tomorrow.</p>`)
    : `<p class="muted small">Next correct guess pays ${tokens(g.next_pays)} tokens.</p>`;
  box.innerHTML = `<h2>Higher or Lower</h2>
    <p class="dg-stat">${esc(g.stat)}</p>
    ${ladder(g.score, g.done)}
    <div class="dg-vs">${face(left, left.value)}<span class="dg-vsmark">vs</span>${face(right, g.done ? right.value : null)}</div>
    ${g.done ? '' : `<p class="dg-q">Is ${esc(right.name)}'s ${esc(g.stat.toLowerCase())} higher or lower than ${esc(fmt(left.value))}?</p>
      <div class="dg-hlbtns"><button class="tc-btn gold" data-guess="1">Higher</button><button class="tc-btn gold" data-guess="0">Lower</button></div>`}
    ${status}`;
  if (reveal) box.querySelector('.dg-vs').classList.add(reveal);
  box.querySelectorAll('[data-guess]').forEach(b => b.addEventListener('click', async () => {
    box.querySelectorAll('[data-guess]').forEach(x => { x.disabled = true; });
    const { data, error } = await sb.rpc('card_hl_guess', { p_higher: b.dataset.guess === '1' });
    if (error) { toast(error.message); box.querySelectorAll('[data-guess]').forEach(x => { x.disabled = false; }); return; }
    // Show the answer on the right-hand player for a moment, then move on.
    const shownNext = data.correct ? data.shown[data.shown.length - 1] : data.last;
    const v = box.querySelector('.dg-player:last-child [data-value]');
    v.textContent = fmt(shownNext.value);
    v.classList.remove('hidden');
    box.querySelector('.dg-vs').classList.add(data.correct ? 'right' : 'wrong');
    setBalance(data.balance);
    if (data.paid) toast(`Correct! +${tokens(data.paid)} tokens`, false);
    setTimeout(() => { D.hl = data; drawHL(); }, 1300);
  }));
}

load();
