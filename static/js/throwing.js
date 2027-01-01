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
const EDGE = 205;          // what the whole-board view fits, from the centre
const ZOOM = 2.5;          // how far it closes in
const HOLD = 7;            // seconds before the dart goes by itself
const COL = { black: '#1b1a17', cream: '#e6d9b8', red: '#b3262e', green: '#1f7a46', wire: '#a9a393' };

// Options: ovr, feel, onThrow(hit), onState('ready' | 'aim' | 'fly').
export function throwingGame(canvas, { ovr = 75, feel = FEEL, onThrow = () => {}, onState = () => {} } = {}) {
  const g = canvas.getContext('2d');
  let f = feelOf(ovr, feel), t0 = 0, raf = 0, size = 0, dead = false, locked = false;
  let target = 'T20', aim = aimPoint(target);
  let phase = 'ready', held = 0, phaseX = 0, phaseY = 0, drag = null;
  let view = { x: 0, y: 0, z: 1 };    // what's in the middle, and how close
  let darts = [], fly = null;

  const fitted = () => size / (EDGE * 2);
  const now = () => performance.now() / 1000;

  function resize() {
    const w = canvas.clientWidth, dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!w || w === size) return;
    size = w;
    canvas.width = canvas.height = Math.round(w * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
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
    if (fly && !fly.landed && t - fly.at > 0.2) land();
    const close = phase === 'aim' || (fly && t - fly.at < 0.85);
    const to = close ? { x: phase === 'aim' ? aim[0] : fly.x, y: phase === 'aim' ? aim[1] : fly.y, z: ZOOM } : { x: 0, y: 0, z: 1 };
    const k = 1 - Math.exp(-dt * 11);
    for (const key of ['x', 'y', 'z']) view[key] += (to[key] - view[key]) * k;
    if (fly?.landed && t - fly.at > 0.85) { fly = null; phase = 'ready'; onState(phase); }
    const settled = phase === 'ready' && !fly && Math.abs(view.z - 1) < 0.003 && Math.hypot(view.x, view.y) < 0.3;
    if (settled) view = { x: 0, y: 0, z: 1 };
    draw(t);
    if (!settled) raf = requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------- drawing

  // Canvas y goes down, so angles are measured the other way up.
  const wedge = (i, r1, r2, fill) => {
    const a = -Math.PI / 2 + i * TAU / 20, w = TAU / 40;
    g.beginPath();
    g.arc(0, 0, r2, a - w, a + w);
    g.arc(0, 0, r1, a + w, a - w, true);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  const disc = (r, fill) => { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = fill; g.fill(); };

  function board() {
    disc(226, '#0c0b09');
    for (let i = 0; i < 20; i++) {
      const dark = i % 2 === 0, single = dark ? COL.black : COL.cream, hot = dark ? COL.red : COL.green;
      wedge(i, R.outer, R.tripleIn, single);
      wedge(i, R.tripleOut, R.doubleIn, single);
      wedge(i, R.tripleIn, R.tripleOut, hot);
      wedge(i, R.doubleIn, R.doubleOut, hot);
    }
    disc(R.outer, COL.green);
    disc(R.bull, COL.red);
    g.strokeStyle = COL.wire;
    g.lineWidth = 0.9;
    for (const r of [R.bull, R.outer, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
    g.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = -Math.PI / 2 + (i + 0.5) * TAU / 20;
      g.moveTo(Math.cos(a) * R.outer, Math.sin(a) * R.outer);
      g.lineTo(Math.cos(a) * R.doubleOut, Math.sin(a) * R.doubleOut);
    }
    g.stroke();
    g.fillStyle = '#e9e6df';
    g.font = '600 20px "Barlow Condensed", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    ORDER.forEach((n, i) => { const a = -Math.PI / 2 + i * TAU / 20; g.fillText(n, Math.cos(a) * 189, Math.sin(a) * 189); });
  }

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

  // A dart in the board, seen almost from behind. `far` is how much of its
  // flight is left, 1 to 0.
  function dart(x, y, far = 0) {
    g.save();
    g.translate(x, -y);
    // Drawn bigger on the whole board, so they can still be seen there.
    const big = (1 + far * 5) * (1 + 0.9 * (ZOOM - view.z) / (ZOOM - 1));
    g.scale(big, big);
    g.globalAlpha = 1 - far * 0.45;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0, 0, 0, .45)'; g.lineWidth = 3; g.beginPath(); g.moveTo(1.5, 2); g.lineTo(9, 15); g.stroke();
    g.strokeStyle = '#d7d9de'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(5, 9); g.stroke();
    g.fillStyle = '#3fc1ff';
    for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { g.save(); g.translate(6, 11); g.rotate(turn + 0.5); g.beginPath(); g.moveTo(0, 0); g.lineTo(2.6, -7); g.lineTo(-2.6, -7); g.closePath(); g.fill(); g.restore(); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 1.2, 0, TAU); g.fill();
    g.restore();
  }

  function draw(t) {
    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath(); g.rect(0, 0, size, size); g.clip();
    g.translate(size / 2, size / 2);
    g.scale(fitted() * view.z, fitted() * view.z);
    g.translate(-view.x, view.y);
    board();
    if (!locked && !fly) outline();
    darts.forEach(d => dart(d.x, d.y));
    if (fly && !fly.landed) dart(fly.x, fly.y, Math.max(0, 1 - (t - fly.at) / 0.2));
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
    fly = { x: hx + normal(Math.random) * sd, y: hy + normal(Math.random) * sd, at: now(), landed: false, timing: (ring(s) - f.tight) / Math.max(0.1, f.wide - f.tight) };
    phase = 'fly';
    onState(phase);
    wake();
  }
  function land() {
    fly.landed = true;
    darts.push({ x: fly.x, y: fly.y });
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
  return {
    setTarget,
    setCard(o, feelNow = feel) { f = feelOf(o, feelNow); },
    clear() { darts = []; wake(); },
    lock(on) { locked = on; if (on) letDown(); wake(); },
    get target() { return target; },
    destroy() { dead = true; cancelAnimationFrame(raf); watch.disconnect(); },
  };
}
