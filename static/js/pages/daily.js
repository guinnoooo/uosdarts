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

// A day's reward as shown: "500" or "GOLD" for a pack. Copes with the old
// list of plain numbers too.
const rewardOf = r => (typeof r === 'number' ? { tokens: r, pack: null } : r);
const rewardShort = r => { const x = rewardOf(r); return x.pack ? 'GOLD' : tokens(x.tokens); };
const rewardLong = r => { const x = rewardOf(r); return x.pack ? `a free ${PACK_NAME[x.pack] || 'pack'}` : `${tokens(x.tokens)} tokens`; };

function drawLogin() {
  const box = app.querySelector('[data-login]');
  const L = D.login, day = L.day;
  box.innerHTML = `<h2>Daily bonus</h2>
    <p class="muted small">Claim once a day. Come back every day for bigger rewards, up to day 28. Miss a day and you start again from day 1.</p>
    <ol class="dg-days">${L.rewards.map((t, i) => {
      const n = i + 1;
      const done = n < day || (L.claimed && n === day);
      const today = n === day;
      return `<li class="${done ? 'done' : ''}${today ? ' today' : ''}${n % 7 === 0 ? ' big' : ''}${rewardOf(t).pack ? ' pack' : ''}"><span>Day ${n}</span><b>${rewardShort(t)}</b></li>`;
    }).join('')}</ol>
    ${L.claimed
      ? `<p class="dg-note">Day ${day} claimed. Come back tomorrow for day ${day >= 28 ? 1 : day + 1}.</p>${D.replay ? `<button class="tc-btn small dg-again" data-claim>Claim day ${day >= 28 ? 1 : day + 1} now (testing)</button>` : ''}`
      : `<button class="tc-btn gold" data-claim>Claim day ${day} · ${rewardLong(L.rewards[day - 1])}</button>`}`;
  box.querySelector('[data-claim]')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    const { data, error } = await sb.rpc('card_daily_claim');
    if (error) { toast(error.message); e.currentTarget.disabled = false; return; }
    toast(data.pack ? `Day ${data.day}: a free ${PACK_NAME[data.pack] || 'pack'}! Open it on the cards page` : `Day ${data.day}: +${tokens(data.tokens)} tokens`, false);
    D.login.claimed = true;
    D.login.day = data.day;
    setBalance(data.balance);
    drawLogin();
  });
}

// ------------------------------------------------------------ wheel

const R = 150;
const PACK_SHORT = { standard: 'STANDARD', premium: 'PREMIUM', mythical: 'GOLD' };
const PACK_NAME = { standard: 'Standard pack', premium: 'Premium pack', mythical: 'Gold pack' };

// Each slice's share of the wheel is its chance of coming up.
function spans(slices) {
  const total = slices.reduce((t, s) => t + Number(s.weight), 0) || 1;
  let at = 0;
  return slices.map(s => {
    const size = Number(s.weight) / total * 360;
    const out = { from: at, size };
    at += size;
    return out;
  });
}

const sliceText = s => (s.pack ? PACK_SHORT[s.pack] || s.label : String(s.tokens));

function wheelSVG(slices) {
  const sp = spans(slices);
  const pt = deg => { const r = (deg - 90) * Math.PI / 180; return `${(R + R * Math.cos(r)).toFixed(2)} ${(R + R * Math.sin(r)).toFixed(2)}`; };
  // Black for the small prizes, gold for the better ones, holo for the best.
  const fill = (s, i) => (s.tier === 'top' ? 'url(#dg-holo)' : s.tier === 'mid' ? 'url(#dg-gold)' : i % 2 ? '#24211b' : '#16140f');
  const ink = s => (s.tier === 'mid' ? '#1a1205' : s.tier === 'top' ? '#fff' : '#d9c48e');
  return `<svg viewBox="0 0 ${R * 2} ${R * 2}" aria-hidden="true">
    <defs>
      <linearGradient id="dg-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d98b"/><stop offset=".5" stop-color="#c9a961"/><stop offset="1" stop-color="#9c7a34"/></linearGradient>
      <linearGradient id="dg-holo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7b5cff"/><stop offset=".35" stop-color="#c58cff"/><stop offset=".6" stop-color="#5fd3ff"/><stop offset="1" stop-color="#a24bff"/></linearGradient>
    </defs>
    ${slices.map((s, i) => {
      const { from, size } = sp[i];
      if (size <= 0) return '';
      const mid = from + size / 2, large = size > 180 ? 1 : 0;
      // Words run out from the middle, so even a thin slice can carry one.
      const fs = Math.max(7, Math.min(s.pack ? 15 : 22, size * 0.9));
      const ty = R - R * 0.6;
      return `<path d="M ${R} ${R} L ${pt(from)} A ${R} ${R} 0 ${large} 1 ${pt(from + size)} Z" fill="${fill(s, i)}" stroke="#0b0b0b" stroke-width="1.5"/>
        <g transform="rotate(${mid.toFixed(2)} ${R} ${R})"><text x="${R}" y="${ty}" transform="rotate(-90 ${R} ${ty})" text-anchor="middle" dominant-baseline="central"
          fill="${ink(s)}" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="${fs.toFixed(1)}" letter-spacing=".5">${esc(sliceText(s))}</text></g>`;
    }).join('')}
    <circle cx="${R}" cy="${R}" r="26" fill="#0b0b0b" stroke="#c9a961" stroke-width="3"/>
    <text x="${R}" y="${R + 6}" text-anchor="middle" fill="#c9a961" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="16">SPIN</text>
  </svg>`;
}

// The angle that leaves a point in slice i (frac of the way across) under the
// pointer at the top.
const restAngle = (slices, i, frac = 0.5) => { const sp = spans(slices)[i]; return -(sp.from + sp.size * frac); };

const prizeText = r => (r.pack ? `a free ${PACK_NAME[r.pack] || 'pack'}` : `${tokens(r.tokens)} tokens`);

function drawWheel() {
  const box = app.querySelector('[data-wheel]');
  const W = D.wheel;
  const total = W.slices.reduce((t, s) => t + Number(s.weight), 0) || 1;
  // One row per prize, with duplicate slices added together.
  const odds = [];
  for (const s of W.slices) {
    const name = s.pack ? PACK_NAME[s.pack] : `${tokens(s.tokens)} tokens`;
    const row = odds.find(o => o.name === name);
    if (row) row.w += Number(s.weight); else odds.push({ name, w: Number(s.weight), tier: s.tier });
  }
  const pct = w => { const v = w / total * 100; return `${v < 1 ? v.toFixed(1) : Math.round(v)}%`; };
  box.innerHTML = `<h2>Wheel spin</h2>
    <p class="muted small">One free spin a day. The bigger the slice, the more likely it is. Packs you win are free to open on the cards page.</p>
    <div class="dg-wheel">
      <div class="dg-pointer" aria-hidden="true"></div>
      <div class="dg-spinner" data-spinner style="transform: rotate(${W.spun ? restAngle(W.slices, W.slice) : 0}deg)">${wheelSVG(W.slices)}</div>
    </div>
    <div class="dg-wheelfoot" data-wheelfoot></div>
    <ul class="dg-odds">${odds.map(o => `<li class="${o.tier}"><span>${esc(o.name)}</span><b>${pct(o.w)}</b></li>`).join('')}</ul>`;
  const foot = box.querySelector('[data-wheelfoot]');
  const el = box.querySelector('[data-spinner]');
  let turned = W.spun ? restAngle(W.slices, W.slice) : 0;
  const footer = won => {
    const again = D.replay ? '<button class="tc-btn small" data-spin>Spin again (testing)</button>' : '';
    if (!won) { foot.innerHTML = '<button class="tc-btn gold" data-spin>Spin</button>'; }
    else {
      foot.innerHTML = `<p class="dg-note${won.fresh ? ' dg-win' : ''}">${won.fresh ? 'You won' : 'Today you won'} <b>${prizeText(won)}</b>${won.pack ? '. <a href="/cards/">Open it on the cards page</a>' : ''}.${D.replay ? '' : ' Spin again tomorrow.'}</p>${again}`;
    }
    foot.querySelector('[data-spin]')?.addEventListener('click', go);
  };
  const go = async () => {
    const b = foot.querySelector('[data-spin]');
    if (!b || b.disabled) return;
    b.disabled = true;
    const { data, error } = await sb.rpc('card_wheel_spin');
    if (error) { toast(error.message); b.disabled = false; return; }
    // Five more full turns, then stop somewhere inside the winning slice.
    const target = restAngle(W.slices, data.slice, 0.15 + Math.random() * 0.7);
    const base = Math.ceil((turned - target) / 360) * 360;
    turned = target + base + 360 * 5;
    el.style.transition = 'transform 4.8s cubic-bezier(0.12, 0.7, 0.12, 1)';
    el.style.transform = `rotate(${turned}deg)`;
    setTimeout(() => {
      D.wheel = { ...D.wheel, spun: true, slice: data.slice, tokens: data.tokens, pack: data.pack };
      setBalance(data.balance);
      footer({ ...data, fresh: true });
    }, 4900);
  };
  footer(W.spun ? { tokens: W.tokens, pack: W.pack } : null);
  el.addEventListener('click', go);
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
    ${status}
    ${g.done && D.replay ? '<button class="tc-btn small dg-again" data-hlstart>Play again (testing)</button>' : ''}`;
  box.querySelector('[data-hlstart]')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    const { data, error } = await sb.rpc('card_hl_start');
    if (error) { toast(error.message); e.currentTarget.disabled = false; return; }
    D.hl = data;
    drawHL();
  });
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
