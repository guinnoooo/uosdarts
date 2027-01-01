// The throwing game: one dart at a time at a real board, on a canvas.
//
// Hold anywhere and the view closes in on what you're aiming at. A ring opens
// and closes in time while your hand sways; drag to steady it and let go when
// the ring is tight. The dart lands somewhere in the ring. A better card has a
// tighter ring, a steadier hand and a slower beat.
//
// It knows nothing about scores or turns: it tells whoever is using it where
// each dart landed. The board and its scoring are DartBot's (dartbot.js), in
// millimetres from the centre with y going up.

import { R, ORDER, aimPoint, scoreAt, normal } from './dartbot.js';

// How each thing feels with a 50 card and a 100 card; others are in between.
//   tight, wide: the ring at its smallest and biggest (radius, mm)
//   sway: how far the hand wanders (mm); beat: seconds for the ring to close and open
export const FEEL = { tight: [20, 7], wide: [60, 44], sway: [10, 4], beat: [1.1, 1.6] };

export function feelOf(ovr, feel = FEEL) {
  const k = Math.max(0, Math.min(1, (ovr - 50) / 50));
  return Object.fromEntries(Object.entries(feel).map(([key, [a, b]]) => [key, a + (b - a) * k]));
}

const TAU = Math.PI * 2;
const EDGE = 215;          // what the whole-board view fits, from the centre
const ZOOM = 2.5;          // how far it closes in
const FLIGHT = 0.24;       // seconds from hand to board
const HOLD = 7;            // seconds before the dart goes by itself
const COL = { black: '#171611', cream: '#e2d2a6', red: '#b4212b', green: '#14683b' };

// ------------------------------------------------------------ the board

// Drawn once, big enough for the close view, then copied every frame.
const BOARD = 236;         // how far the picture of it goes, from the centre
function paintBoard(pxPerMm) {
  const c = document.createElement('canvas'), side = Math.min(2048, Math.ceil(BOARD * 2 * pxPerMm)), k = side / (BOARD * 2);
  c.width = c.height = side;
  const g = c.getContext('2d');
  g.scale(k, k);
  g.translate(BOARD, BOARD);
  const circle = (r, fill) => { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = fill; g.fill(); };
  // Canvas y goes down, so angles are measured the other way up.
  const wedge = (i, r1, r2, fill) => {
    const m = -Math.PI / 2 + i * TAU / 20, w = TAU / 40;
    g.beginPath(); g.arc(0, 0, r2, m - w, m + w); g.arc(0, 0, r1, m + w, m - w, true); g.closePath(); g.fillStyle = fill; g.fill();
  };
  // The black outer ring, a little lighter where the light catches its edge.
  const rim = g.createRadialGradient(-60, -80, 120, 0, 0, 228);
  rim.addColorStop(0, '#24231f'); rim.addColorStop(0.86, '#121110'); rim.addColorStop(0.97, '#1d1c19'); rim.addColorStop(1, '#060606');
  circle(227, rim);
  for (let i = 0; i < 20; i++) {
    const dark = i % 2 === 0;
    wedge(i, 0, R.doubleOut, dark ? COL.black : COL.cream);
    for (const [r1, r2] of [[R.tripleIn, R.tripleOut], [R.doubleIn, R.doubleOut]]) wedge(i, r1, r2, dark ? COL.red : COL.green);
  }
  circle(R.outer, COL.green);
  circle(R.bull, COL.red);
  // Sisal: a fine speckle over the beds, then the pinholes of a used board,
  // most of them round the treble 20 and 19.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 160;
  const tg = tile.getContext('2d'), px = tg.createImageData(160, 160);
  for (let i = 0; i < px.data.length; i += 4) { const v = Math.random() < 0.5 ? 0 : 255; px.data[i] = px.data[i + 1] = px.data[i + 2] = v; px.data[i + 3] = Math.random() * 30; }
  tg.putImageData(px, 0, 0);
  g.save();
  g.beginPath(); g.arc(0, 0, R.doubleOut, 0, TAU); g.clip();
  g.scale(1 / k, 1 / k);
  g.fillStyle = g.createPattern(tile, 'repeat');
  g.fillRect(-side / 2, -side / 2, side, side);
  g.restore();
  g.fillStyle = 'rgba(0, 0, 0, .4)';
  for (let i = 0; i < 520; i++) {
    const [ax, ay] = aimPoint(i % 3 ? (i % 2 ? 'T20' : 'T19') : `D${1 + (i % 20)}`), wide = i % 3 ? 15 : 9;
    g.beginPath(); g.arc(ax + normal(Math.random) * wide, -ay + normal(Math.random) * wide, 0.35, 0, TAU); g.fill();
  }
  // The wires: a shadow on the board under each, and the light along the top.
  const wires = () => {
    g.beginPath();
    for (const r of [R.bull, R.outer, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) { g.moveTo(r, 0); g.arc(0, 0, r, 0, TAU); }
    for (let i = 0; i < 20; i++) { const m = -Math.PI / 2 + (i + 0.5) * TAU / 20; g.moveTo(Math.cos(m) * R.outer, Math.sin(m) * R.outer); g.lineTo(Math.cos(m) * 174, Math.sin(m) * 174); }
    g.stroke();
  };
  g.save(); g.translate(0.7, 0.9); g.strokeStyle = 'rgba(0, 0, 0, .55)'; g.lineWidth = 1.2; wires(); g.restore();
  g.strokeStyle = '#8d8a82'; g.lineWidth = 1.1; wires();
  g.save(); g.translate(-0.2, -0.25); g.strokeStyle = '#dcd9d0'; g.lineWidth = 0.4; wires(); g.restore();
  // The number ring: bent wire, lit the same way.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 25px "Barlow Condensed", sans-serif';
  const ringOfNumbers = (dx, dy, fill) => { g.fillStyle = fill; ORDER.forEach((n, i) => { const m = -Math.PI / 2 + i * TAU / 20; g.fillText(n, Math.cos(m) * 197 + dx, Math.sin(m) * 197 + dy + 1); }); };
  ringOfNumbers(1.2, 1.6, 'rgba(0, 0, 0, .8)');
  ringOfNumbers(0, 0, '#d9d7d0');
  // The light: brightest up and to the left, falling away to the far edge.
  const light = g.createRadialGradient(-70, -90, 20, -20, -30, 260);
  light.addColorStop(0, 'rgba(255, 244, 214, .13)'); light.addColorStop(0.5, 'rgba(255, 244, 214, 0)'); light.addColorStop(1, 'rgba(0, 0, 0, .42)');
  circle(227, light);
  return c;
}

// ------------------------------------------------------------ the darts

// A dart is drawn in three dimensions, seen from where the player stands:
// x right, y up, z out of the board. Each part runs from one distance along it
// to another (mm from the point), with its thickness at both ends.
const PARTS = [
  [-3, 27, 0.55, 1.1, ['#4d4f54', '#c9ccd2', '#6b6e75']],                 // steel point
  [27, 33, 2.3, 3.2, ['#3f4146', '#d5d8dd', '#55585f']],                  // nose of the barrel
  [33, 72, 3.3, 3.3, ['#45484e', '#dfe2e7', '#7c8088']],                  // tungsten barrel
  [72, 77, 3.2, 2.5, ['#3f4146', '#d5d8dd', '#55585f']],
  [77, 80, 2.9, 2.9, ['#7d5c16', '#ffe08a', '#a87c22']],                  // gold collar
  [80, 116, 2.1, 1.9, ['#0b0b0d', '#5c5e66', '#17181b']],                 // stem
];
const GRIP = [37, 40, 43, 46, 52, 55, 58, 61, 67];                        // rings cut in the barrel
const FIN = [[106, 0], [115, 20], [139, 21], [149, 13], [150, 0]];      // one wing of the flight: along, out
const EYE = 760;           // how far back the player's eye is, for perspective
const LIGHT = [0.3, -0.38];  // how far a shadow falls for each mm out from the board

// A dart's own lean and turn: no two go in quite the same.
const lean = () => ({ dx: 0.17 + (Math.random() - 0.5) * 0.16, dy: 0.25 + (Math.random() - 0.5) * 0.14, roll: Math.random() * Math.PI / 2 });

// Draws one with its point at (x, y), `out` mm off the board. `cam` is where
// the eye is level with. `shake` swings the tail as it lands.
function paintDart(g, d, cam, out = 0, shake = 0) {
  const len = Math.hypot(d.dx + shake, d.dy + shake * 1.4, 1), ax = [(d.dx + shake) / len, (d.dy + shake * 1.4) / len, 1 / len];
  // Two directions square to the dart, for its wings.
  const un = Math.hypot(ax[2], ax[0]), u = [ax[2] / un, 0, -ax[0] / un];
  const v = [ax[1] * u[2], ax[2] * u[0] - ax[0] * u[2], -ax[1] * u[0]];
  const point = (along, h = 0, c = 0, n = 0) => [0, 1, 2].map(i => (i === 0 ? d.x : i === 1 ? d.y : out) + ax[i] * along + (u[i] * c + v[i] * n) * h);
  const eye = p => { const f = EYE / Math.max(60, EYE - p[2]); return [cam.x + (p[0] - cam.x) * f, -(cam.y + (p[1] - cam.y) * f), f]; };
  const fins = [0, 1, 2, 3].map(i => { const t = d.roll + i * Math.PI / 2; return { c: Math.cos(t), n: Math.sin(t), i }; });

  // Its shadow on the board, softened by going over it a few times.
  const shade = p => [p[0] + LIGHT[0] * p[2], -(p[1] + LIGHT[1] * p[2])];
  if (out < 260) {
    const near = 1 - out / 260;
    g.lineCap = 'round';
    for (const [w, al] of [[9, 0.05], [7, 0.06], [5, 0.08], [3.2, 0.1], [2, 0.12]]) {
      const [p0, p1] = [shade(point(0)), shade(point(112))];
      g.strokeStyle = `rgba(0, 0, 0, ${al * near})`; g.lineWidth = w; g.beginPath(); g.moveTo(...p0); g.lineTo(...p1); g.stroke();
      g.fillStyle = `rgba(0, 0, 0, ${al * 0.75 * near})`;
      for (const f of fins) { g.beginPath(); FIN.forEach(([s, h], i) => g[i ? 'lineTo' : 'moveTo'](...shade(point(s, h + w / 3, f.c, f.n)))); g.closePath(); g.fill(); }
    }
  }

  // The hole it's in.
  if (!out) { g.fillStyle = 'rgba(0, 0, 0, .7)'; g.beginPath(); g.arc(d.x, -d.y, 1.5, 0, TAU); g.fill(); }

  // Round parts, from the board outwards, each shaded across its width.
  const tube = (s1, s2, r1, r2, [edge, hi, mid]) => {
    const a = eye(point(s1)), b = eye(point(s2)), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, ra = r1 * a[2], rb = r2 * b[2];
    const side = nx * -0.6 + ny * -0.8 > 0 ? 1 : -1, w = Math.max(ra, rb);
    const grad = g.createLinearGradient(b[0] + nx * w * side, b[1] + ny * w * side, b[0] - nx * w * side, b[1] - ny * w * side);
    grad.addColorStop(0, mid); grad.addColorStop(0.28, hi); grad.addColorStop(0.6, mid); grad.addColorStop(1, edge);
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(a[0] + nx * ra, a[1] + ny * ra); g.lineTo(b[0] + nx * rb, b[1] + ny * rb); g.lineTo(b[0] - nx * rb, b[1] - ny * rb); g.lineTo(a[0] - nx * ra, a[1] - ny * ra); g.closePath(); g.fill();
    g.beginPath(); g.arc(b[0], b[1], rb, 0, TAU); g.fill();
  };
  PARTS.forEach((part, i) => {
    tube(...part);
    if (i !== 2) return;
    // The grip: rings cut round the barrel. Only the half towards the point
    // shows, the barrel itself hides the rest.
    const q1 = eye(point(33)), q2 = eye(point(72)), way = Math.atan2(q1[1] - q2[1], q1[0] - q2[0]);
    for (const s of GRIP) { const q = eye(point(s)); g.strokeStyle = 'rgba(28, 29, 34, .8)'; g.lineWidth = 0.55 * q[2]; g.beginPath(); g.arc(q[0], q[1], 3.15 * q[2], way - 1.45, way + 1.45); g.stroke(); }
    const e = eye(point(72)); g.fillStyle = '#8f939b'; g.beginPath(); g.arc(e[0], e[1], 3.3 * e[2], 0, TAU); g.fill();
  });

  tube(116, 149, 1.7, 1.2, ['#0b0b0d', '#4a4c53', '#17181b']);

  // The flight: four wings, the ones further off first. Each catches the
  // light by how far it faces up and left.
  fins.map(f => ({ ...f, z: point(130, 12, f.c, f.n)[2] })).sort((a, b) => a.z - b.z).forEach(f => {
    const pts = FIN.map(([s, h]) => eye(point(s, h, f.c, f.n))), lit = 0.5 + 0.5 * Math.abs(u[0] * -f.n * -0.6 + v[1] * f.c * 0.8);
    const tone = (r, gg, b2) => `rgb(${Math.round(r * lit)}, ${Math.round(gg * lit)}, ${Math.round(b2 * lit)})`;
    const shape = list => { g.beginPath(); list.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.closePath(); };
    g.lineJoin = 'round';
    shape(pts); g.fillStyle = tone(30, 31, 36); g.fill();
    shape([[118, 6], [121, 18], [131, 18.6], [128, 6]].map(([s, h]) => eye(point(s, h, f.c, f.n)))); g.fillStyle = tone(246, 200, 82); g.fill();
    shape([[133, 6], [136, 19], [140, 18.5], [137, 6]].map(([s, h]) => eye(point(s, h, f.c, f.n)))); g.fillStyle = tone(246, 200, 82); g.fill();
    shape(pts); g.strokeStyle = 'rgba(255, 255, 255, .28)'; g.lineWidth = 0.5; g.stroke();
  });
  const end = eye(point(150)); g.fillStyle = '#c9ccd2'; g.beginPath(); g.arc(end[0], end[1], 1.1 * end[2], 0, TAU); g.fill();
}

// Options: ovr, feel, onThrow(hit), onState('ready' | 'aim' | 'fly').
export function throwingGame(canvas, { ovr = 75, feel = FEEL, onThrow = () => {}, onState = () => {} } = {}) {
  const g = canvas.getContext('2d');
  let f = feelOf(ovr, feel), t0 = 0, raf = 0, size = 0, dead = false, locked = false;
  let target = 'T20', aim = aimPoint(target);
  let phase = 'ready', held = 0, phaseX = 0, phaseY = 0, drag = null;
  let view = { x: 0, y: 0, z: 1 };    // what's in the middle, and how close
  let darts = [], fly = null, picture = null;

  const fitted = () => size / (EDGE * 2);
  const now = () => performance.now() / 1000;

  function resize() {
    const w = canvas.clientWidth, dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!w || w === size) return;
    size = w;
    canvas.width = canvas.height = Math.round(w * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    picture = paintBoard(fitted() * ZOOM * dpr);
    wake();
  }
  const watch = new ResizeObserver(resize);
  watch.observe(canvas);

  // Where the hand is, and how wide the ring is, `s` seconds into a hold.
  // The ring starts wide, so letting go straight away is a poor throw.
  const hand = s => [aim[0] + f.sway * Math.sin(TAU * 0.43 * s + phaseX), aim[1] + f.sway * Math.sin(TAU * 0.61 * s + phaseY)];
  const ring = s => f.tight + (f.wide - f.tight) * (0.5 + 0.5 * Math.cos(TAU * s / f.beat));

  // Nothing moves between throws, so it only draws while something does.
  function wake() { if (!raf && !dead) { t0 = now(); raf = requestAnimationFrame(frame); } }
  function frame() {
    raf = 0;
    if (dead) return;
    const t = now(), dt = Math.min(0.05, t - t0);
    t0 = t;
    if (phase === 'aim' && t - held > HOLD) release();
    if (fly && !fly.landed && t - fly.at > FLIGHT) land();
    const close = phase === 'aim' || (fly && t - fly.at < 0.95);
    const to = close ? { x: phase === 'aim' ? aim[0] : fly.x, y: phase === 'aim' ? aim[1] : fly.y, z: ZOOM } : { x: 0, y: 0, z: 1 };
    const k = 1 - Math.exp(-dt * 11);
    for (const key of ['x', 'y', 'z']) view[key] += (to[key] - view[key]) * k;
    if (fly?.landed && t - fly.at > 0.95) { fly = null; phase = 'ready'; onState(phase); }
    const settled = phase === 'ready' && !fly && Math.abs(view.z - 1) < 0.003 && Math.hypot(view.x, view.y) < 0.3;
    if (settled) view = { x: 0, y: 0, z: 1 };
    draw(t);
    if (!settled) raf = requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------- drawing

  // The bed being aimed at, outlined.
  function outline() {
    g.strokeStyle = '#ffd76a';
    g.lineWidth = 2;
    g.beginPath();
    if (target === 'Bull' || target === '25') g.arc(0, 0, target === 'Bull' ? R.bull : R.outer, 0, TAU);
    else {
      const ringOf = target[0], n = Number(/\d+/.exec(target)[0]), i = ORDER.indexOf(n), a = -Math.PI / 2 + i * TAU / 20, w = TAU / 40;
      const [r1, r2] = ringOf === 'T' ? [R.tripleIn, R.tripleOut] : ringOf === 'D' ? [R.doubleIn, R.doubleOut] : [R.tripleOut, R.doubleIn];
      g.arc(0, 0, r2, a - w, a + w);
      g.arc(0, 0, r1, a + w, a - w, true);
      g.closePath();
    }
    g.stroke();
  }

  function draw(t) {
    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath(); g.rect(0, 0, size, size); g.clip();
    g.translate(size / 2, size / 2);
    g.scale(fitted() * view.z, fitted() * view.z);
    g.translate(-view.x, view.y);
    if (picture) g.drawImage(picture, -BOARD, -BOARD, BOARD * 2, BOARD * 2);
    if (!locked && !fly) outline();
    // Darts already in are see-through while aiming, so they don't hide the bed.
    g.globalAlpha = phase === 'aim' ? 0.55 : 1;
    darts.forEach(d => { const s = t - d.at; paintDart(g, d, view, 0, s < 0.45 ? Math.sin(s * 62) * 0.07 * (1 - s / 0.45) ** 2 : 0); });
    g.globalAlpha = 1;
    if (fly && !fly.landed) { const left = Math.max(0, 1 - (t - fly.at) / FLIGHT); paintDart(g, { ...fly, y: fly.y - 34 * left * (1 - left) * 4 * 0.5 }, view, left * 560); }
    if (phase === 'aim') {
      const s = t - held, [hx, hy] = hand(s), r = ring(s), open = (r - f.tight) / Math.max(0.1, f.wide - f.tight);
      g.beginPath(); g.arc(hx, -hy, r, 0, TAU);
      g.fillStyle = 'rgba(255, 255, 255, .08)'; g.fill();
      g.strokeStyle = open < 0.12 ? '#7dff9b' : open < 0.45 ? '#ffd76a' : '#ff8d7a';
      g.lineWidth = 1.8; g.stroke();
      g.beginPath(); g.arc(hx, -hy, 1.6, 0, TAU); g.fillStyle = '#fff'; g.fill();
    } else if (!locked && !fly) {
      const a = aim; g.strokeStyle = '#fff'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(a[0] - 7, -a[1]); g.lineTo(a[0] + 7, -a[1]); g.moveTo(a[0], -a[1] - 7); g.lineTo(a[0], -a[1] + 7); g.stroke();
    }
    g.restore();
  }

  // ---------------------------------------------------------- throwing

  function press() {
    if (locked || phase !== 'ready' || dead) return false;
    phase = 'aim';
    held = now();
    phaseX = Math.random() * TAU;
    phaseY = Math.random() * TAU;
    onState(phase);
    wake();
    return true;
  }
  function release() {
    if (phase !== 'aim') return;
    // Most of the ring's darts land inside it: its edge is two spreads out.
    const s = now() - held, [hx, hy] = hand(s), sd = ring(s) / 2;
    fly = { ...lean(), x: hx + normal(Math.random) * sd, y: hy + normal(Math.random) * sd, at: now(), landed: false, timing: (ring(s) - f.tight) / Math.max(0.1, f.wide - f.tight) };
    phase = 'fly';
    onState(phase);
    wake();
  }
  function land() {
    fly.landed = true;
    darts.push({ dx: fly.dx, dy: fly.dy, roll: fly.roll, x: fly.x, y: fly.y, at: now() });
    navigator.vibrate?.(12);
    onThrow({ ...scoreAt(fly.x, fly.y), x: fly.x, y: fly.y, target, timing: fly.timing });
  }
  function letDown() { if (phase === 'aim') { phase = 'ready'; onState(phase); wake(); } }

  const at = e => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left - size / 2) / fitted(), -(e.clientY - b.top - size / 2) / fitted()]; };
  const bedAt = (x, y) => { const h = scoreAt(x, y); return h.label === 'Miss' ? null : h.label; };

  // A quick tap picks what to aim at; holding throws.
  canvas.addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary || locked || phase !== 'ready') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: at(e), moved: 0, timer: setTimeout(() => { if (drag) { drag.timer = 0; press(); } }, 160) };
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (phase === 'aim') { const k = 0.8 / (fitted() * ZOOM); aim = [aim[0] + dx * k, aim[1] - dy * k]; }
  });
  canvas.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.timer) { clearTimeout(d.timer); const bed = bedAt(...d.from); if (bed) setTarget(bed); return; }
    release();
  });
  canvas.addEventListener('pointercancel', () => { if (drag?.timer) clearTimeout(drag.timer); drag = null; letDown(); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  // With a keyboard: hold space, steady with the arrows.
  const STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  canvas.addEventListener('keydown', e => {
    if (e.key === ' ') { e.preventDefault(); if (!e.repeat) press(); return; }
    const s = STEP[e.key];
    if (!s || locked) return;
    e.preventDefault();
    const n = phase === 'aim' ? 1.5 : 5;
    aim = [aim[0] + s[0] * n, aim[1] + s[1] * n];
    wake();
  });
  canvas.addEventListener('keyup', e => { if (e.key === ' ') { e.preventDefault(); release(); } });
  canvas.addEventListener('blur', letDown);

  function setTarget(t) { target = t; aim = aimPoint(t); wake(); }

  resize();
  // The numbers are drawn again once their font has arrived.
  document.fonts?.load('600 25px "Barlow Condensed"').then(() => { if (!dead && size) { picture = paintBoard(fitted() * ZOOM * Math.min(3, window.devicePixelRatio || 1)); wake(); } }).catch(() => {});
  return {
    setTarget,
    setCard(o, feelNow = feel) { f = feelOf(o, feelNow); },
    clear() { darts = []; wake(); },
    // Drops whatever's in hand or in the air, for when the card or the game
    // changes: that dart never counts.
    reset() { if (drag?.timer) clearTimeout(drag.timer); drag = null; fly = null; darts = []; if (phase !== 'ready') { phase = 'ready'; onState(phase); } wake(); },
    lock(on) { locked = on; if (on) letDown(); wake(); },
    get target() { return target; },
    destroy() { dead = true; cancelAnimationFrame(raf); watch.disconnect(); },
  };
}
