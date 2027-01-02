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

const TAU = Math.PI * 2;

// How each thing feels with a 50 card and a 100 card; others are in between.
// These are only for before the saved ones have loaded (card_settings
// 'throwing'), which the lab, battles and the tutorial all play with.
//   tight, wide: the ring at its smallest and biggest (radius, mm)
//   sway: how far the hand wanders (mm); beat: seconds for the ring to close and open
//   mid: what an 85 card feels like, to help the good cards without touching the best
export const FEEL = { tight: [30, 8.5], wide: [80, 48], sway: [16, 5], beat: [0.85, 2], mid: 85 };

// Pints, as they feel in the hand. Every pint tightens the ring a little
// (the nerves go), 3% each up to ten. From the sixth, the hand sways more
// too: 12% more for each one past five. Returns multipliers for a feel.
export function pintFeel(pints = 0) {
  const k = Math.max(0, Math.min(10, pints));
  return { tight: 0.97 ** k, sway: 1 + Math.max(0, k - 5) * 0.12 };
}
export function withPints(feel, pints = 0) {
  if (!pints) return feel;
  const p = pintFeel(pints), by = m => v => v * m;
  return { ...feel, tight: feel.tight.map(by(p.tight)), wide: feel.wide.map(by(p.tight)), sway: feel.sway.map(by(p.sway)) };
}

export function feelOf(ovr, feel = FEEL) {
  const { mid = 85, ...ends } = feel, o = Math.max(50, Math.min(100, ovr));
  const k = ((o < 85 ? 50 + (o - 50) * (mid - 50) / 35 : mid + (o - 85) * (100 - mid) / 15) - 50) / 50;
  return Object.fromEntries(Object.entries(ends).map(([key, [a, b]]) => [key, a + (b - a) * k]));
}

// How often a decent thrower hits the double and the treble they're after,
// with each rating from 50 to 100. The other side finishes this well in a
// battle, so it's worked out again whenever the feel is changed.
// LATE is how far off the beat they let go (s, one spread), LOOSE how much of
// the sway they don't steady, and SHAKE what's left over (mm), fitted to real
// battles: good cards don't steady a thumb as much as you'd think.
const LATE = 0.1, LOOSE = 0.15, SHAKE = 6;
export function oddsOf(feel) {
  const erf = x => { const t = 1 / (1 + 0.3275911 * x); return 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); };
  const within = (mm, sd) => erf(mm / sd / Math.SQRT2), d = [], t = [];
  for (let o = 50; o <= 100; o++) {
    const f = feelOf(o, feel);
    let dbl = 0, trb = 0, all = 0;
    for (let z = -2.5; z <= 2.5; z += 0.25) {
      const g = Math.exp(-z * z / 2), r = f.tight + (f.wide - f.tight) * (0.5 - 0.5 * Math.cos(TAU * z * LATE / f.beat)), sd = Math.hypot(r / 2, f.sway * LOOSE, SHAKE);
      dbl += g * within(4, sd) * within(26, sd); trb += g * within(4, sd) * within(16, sd); all += g;
    }
    d.push(Number((dbl / all).toFixed(3))); t.push(Number((trb / all).toFixed(3)));
  }
  return { d, t };
}

const EDGE = 215;          // what the whole-board view fits, from the centre
const ZOOM = 2;            // how far it closes in
const BACK = 1.55;         // and how far it eases back to, to watch the dart in
const LEAN = 0.8;          // how far across it moves towards what's being aimed at
const REST = 0.2;          // and how far it sits that way before and between throws
const PACE = 9;            // how quickly the view moves (higher is quicker)
const FLIGHT = 0.46;       // seconds from hand to board
const STRIP = 0.13;        // how much of the bottom of the board is for cancelling
const FAV_STEADY = 0.85;   // your favourite double: this much tighter
const HOLD = 7;            // seconds before the dart goes by itself
const COL = { black: '#171611', cream: '#e2d2a6', red: '#b4212b', green: '#14683b' };

// ------------------------------------------------------------ the board

// Drawn once, big enough for the close view, then copied every frame.
const BOARD = 236;         // how far the picture of it goes, from the centre
function paintBoard(pxPerMm) {
  const c = document.createElement('canvas'), side = Math.min(1500, Math.ceil(BOARD * 2 * pxPerMm)), k = side / (BOARD * 2);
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
  // The wires are drawn over this every frame (drawWires), so they stay sharp
  // however close the camera gets.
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

// The wires, in mm, drawn straight onto the view each frame. `px` is how many
// pixels a mm is right now, so they never go thinner than a hairline. Boards:
// 'std' (the default), 'pro' with razor-thin wires, and 'old', a cheap
// stapled board with thick round wire and staples at the joins. Drawing only;
// where a dart scores never changes.
const WIRES = { std: { w: 0.42, core: '#8d8a82', hi: '#dcd9d0' }, pro: { w: 0.26, core: '#a5a29a', hi: '#eceae4' }, old: { w: 1.5, core: '#77746c', hi: '#c4c1b8' } };
const RINGS = [R.bull, R.outer, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut];
function drawWires(g, px, kind = 'std') {
  const k = WIRES[kind] || WIRES.std, hair = 0.6 / px, w = Math.max(k.w, hair);
  const path = () => {
    g.beginPath();
    for (const r of RINGS) { g.moveTo(r, 0); g.arc(0, 0, r, 0, TAU); }
    for (let i = 0; i < 20; i++) { const m = -Math.PI / 2 + (i + 0.5) * TAU / 20; g.moveTo(Math.cos(m) * R.outer, Math.sin(m) * R.outer); g.lineTo(Math.cos(m) * 174, Math.sin(m) * 174); }
  };
  path();
  g.save(); g.translate(w * 0.9, w * 1.1); g.strokeStyle = 'rgba(0, 0, 0, .5)'; g.lineWidth = w * 1.15; g.stroke(); g.restore();
  g.strokeStyle = k.core; g.lineWidth = w; g.stroke();
  g.save(); g.translate(-w * 0.22, -w * 0.3); g.strokeStyle = k.hi; g.lineWidth = Math.max(hair * 0.5, w * 0.35); path(); g.stroke(); g.restore();
  if (kind !== 'old') return;
  // Staples where the spider wires meet the rings.
  g.fillStyle = '#5d5a53';
  for (let i = 0; i < 20; i++) {
    const m = -Math.PI / 2 + (i + 0.5) * TAU / 20, c = Math.cos(m), sn = Math.sin(m);
    for (const r of [R.outer, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) {
      g.save(); g.translate(c * r, sn * r); g.rotate(m); g.fillRect(-2.4, -1.2, 4.8, 2.4); g.fillStyle = '#a19d93'; g.fillRect(-2.4, -1.2, 4.8, 0.7); g.fillStyle = '#5d5a53'; g.restore();
    }
  }
}

// ------------------------------------------------------------ the darts

// A dart is drawn in three dimensions, seen from where the player stands:
// x right, y up, z out of the board. Each part runs from one distance along it
// to another (mm from the point), with its thickness at both ends.
const PARTS = [
  [0, 27, 0.7, 1.1, ['#4d4f54', '#c9ccd2', '#6b6e75']],                 // steel point
  [27, 33, 2.3, 3.2, ['#3f4146', '#d5d8dd', '#55585f']],                  // nose of the barrel
  [33, 72, 3.3, 3.3, ['#45484e', '#dfe2e7', '#7c8088']],                  // tungsten barrel
  [72, 77, 3.2, 2.5, ['#3f4146', '#d5d8dd', '#55585f']],
  [77, 80, 2.9, 2.9, ['#7d5c16', '#ffe08a', '#a87c22']],                  // gold collar
  [80, 116, 2.1, 1.9, ['#0b0b0d', '#5c5e66', '#17181b']],                 // stem
];
const RED = ['#3a0508', '#ec5660', '#9c1522'];
// Prints on a flight: shapes in (along, out) mm on each wing, clipped to it.
const PATTERNS = {
  stripes: [[[118, 6], [121, 24], [131, 24], [128, 6]], [[133, 6], [136, 24], [140, 24], [137, 6]]],
  plain: [],
  dots: [[[119, 9], [123, 9], [123, 13], [119, 13]], [[129, 15], [133, 15], [133, 19], [129, 19]], [[139, 9], [143, 9], [143, 13], [139, 13]]],
  chevron: [[[112, 4], [130, 22], [136, 22], [118, 4]], [[128, 4], [146, 22], [150, 18], [134, 4]]],
  half: [[[100, 14], [160, 14], [160, 30], [100, 30]]],
};                            // the other side's stems

// How your darts look: barrel finish, stem colour, flight colour and shape.
// The other side's darts are always red.
export const LOOKS = {
  barrel: { silver: ['#45484e', '#dfe2e7', '#7c8088'], copper: ['#5a2d14', '#f0b48a', '#a45d33'], green: ['#123d28', '#8fe0b0', '#2a7a50'], purple: ['#2e1650', '#c6a6f0', '#5e3596'], black: ['#141417', '#6a6d74', '#2a2b30'], gold: ['#6e5214', '#ffe39a', '#b48a2c'], blue: ['#15305c', '#8fb4f0', '#2c5699'], rose: ['#6b3b33', '#f6c8b8', '#a8695c'] },
  stem: { black: ['#0b0b0d', '#5c5e66', '#17181b'], green: ['#0c3a22', '#6fe0a0', '#1c7a48'], purple: ['#2a1450', '#b896f0', '#563094'], clear: ['#5d6066', '#e8eaee', '#a4a8b0'], white: ['#8d8f94', '#ffffff', '#cfd1d6'], gold: ['#7d5c16', '#ffe08a', '#a87c22'], blue: ['#0d2450', '#6f9be6', '#1f4690'] },
  flight: { black: [[34, 35, 41], [246, 200, 82]], white: [[232, 232, 228], [30, 30, 34]], blue: [[28, 84, 190], [245, 245, 245]], green: [[24, 122, 66], [245, 245, 245]], yellow: [[236, 196, 38], [24, 24, 28]], purple: [[104, 44, 160], [245, 245, 245]], pink: [[226, 82, 150], [245, 245, 245]], orange: [[236, 120, 30], [24, 24, 28]], teal: [[20, 140, 150], [245, 245, 245]], lime: [[150, 210, 40], [24, 24, 28]], navy: [[22, 34, 80], [236, 196, 38]] },
  // Flight shapes, half of each (along the dart from where it meets the stem
  // at 106 to its back edge at 150, and out from the middle), traced from the
  // real ones.
  shape: {
    standard: [[106, 0], [122, 20], [142, 20], [147, 18], [150, 13], [150, 0]],
    slim: [[106, 0], [112, 9], [145, 9], [149, 7], [150, 4], [150, 0]],
    pear: [[106, 0], [114, 8], [122, 14], [130, 18], [137, 20], [143, 19], [147, 16], [150, 10], [151, 0]],
    kite: [[106, 0], [110, 4], [136, 20], [142, 20], [146, 18], [149, 13], [151, 6], [152, 0]],
    vortex: [[106, 0], [112, 6], [124, 14], [136, 18], [143, 18], [149, 14], [152, 9], [150, 5], [146, 0]],
    fantail: [[106, 0], [109, 4], [138, 17], [144, 18], [148, 16], [150, 11], [151, 5], [151, 0]],
  },

  // What's printed on the flight.
  pattern: { stripes: 1, plain: 1, dots: 1, chevron: 1, half: 1 },
  // The barrel's grip, and the point.
  grip: { rings: [37, 40, 43, 46, 52, 55, 58, 61, 67], smooth: [], shark: [36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68] },
  point: { silver: ['#4d4f54', '#c9ccd2', '#6b6e75'], black: ['#141417', '#62656c', '#27282d'], gold: ['#6e5214', '#ffe39a', '#b48a2c'] },
};
const GRIP = [37, 40, 43, 46, 52, 55, 58, 61, 67];                        // rings cut in the barrel
const FIN = [[106, 0], [115, 20], [139, 21], [149, 13], [150, 0]];      // one wing of the flight: along, out
const EYE = 760;           // how far back the player's eye is, for perspective
const LIGHT = [0.3, -0.38];  // how far a shadow falls for each mm out from the board

const BELOW = 75;          // and how far under the target it is, so you see along the dart

// How a dart sits once it's in: dx and dy are how far it leans for each mm out
// from the board (none, on average), roll is how its flight is turned.
const seat = () => ({ dx: normal(Math.random) * 0.035, dy: normal(Math.random) * 0.035, roll: Math.random() * QUARTER });
const QUARTER = Math.PI / 2;

// The throw. The dart leaves the hand low and to the right, climbs, tops out
// above the target about three quarters of the way there and drops in. u is
// how much of the way is left, 1 to 0; across, up and out are mm from where it
// lands, and it always points along its path.
const HAND = { out: 620, right: 42, rise: 215, drop: 415 };
const path = u => ({ across: HAND.right * u, up: HAND.rise * u - HAND.drop * u * u, out: HAND.out * u,
  dx: HAND.right / HAND.out, dy: (HAND.rise - 2 * HAND.drop * u) / HAND.out });

// Makes room between darts that are close together. Real ones knock each other
// aside, so any two that would be inside one another at the nose, along the
// barrel or at the flight lean away from each other until they aren't, and
// turn so their wings sit between each other's. Where the points are never
// changes. Returns each dart's new seat.
const GAPS = [[34, 5.6], [54, 7.2], [72, 7], [128, 35]];   // mm out from the board, and the room needed there
function makeRoom(darts) {
  const now = darts.map(d => ({ x: d.x, y: d.y, dx: d.to.dx, dy: d.to.dy, roll: d.to.roll }));
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < now.length; i++) for (let j = i + 1; j < now.length; j++) for (const [z, room] of GAPS) {
      const a = now[i], b = now[j];
      let gx = b.x + b.dx * z - a.x - a.dx * z, gy = b.y + b.dy * z - a.y - a.dy * z, gap = Math.hypot(gx, gy);
      if (gap >= room - 0.05) continue;
      if (gap < 0.3) { gx = b.x - a.x || 1; gy = b.y - a.y || 0.3; gap = Math.hypot(gx, gy); }
      const push = (room - Math.min(room, Math.hypot(b.x + b.dx * z - a.x - a.dx * z, b.y + b.dy * z - a.y - a.dy * z))) / 2 / z / gap;
      a.dx -= gx * push; a.dy -= gy * push; b.dx += gx * push; b.dy += gy * push;
      moved = true;
    }
    if (!moved) break;
  }
  // Then each turns to whichever way keeps its wings furthest from the
  // others', turning as little as it can.
  const at = a => [a.x + a.dx * 128, a.y + a.dy * 128];
  const wings = (a, roll) => [0, 1, 2, 3].map(i => { const [x, y] = at(a), t = roll + i * QUARTER; return [x, y, x + Math.cos(t) * 21, y + Math.sin(t) * 21]; });
  const apart = (p, q) => {
    const side = (x, y, [a, b, c, d]) => (c - a) * (y - b) - (d - b) * (x - a), off = (x, y, [a, b, c, d]) => { const k = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / 441)); return Math.hypot(x - a - (c - a) * k, y - b - (d - b) * k); };
    if (side(p[0], p[1], q) * side(p[2], p[3], q) < 0 && side(q[0], q[1], p) * side(q[2], q[3], p) < 0) return -6;
    return Math.min(off(p[2], p[3], q), off(q[2], q[3], p));
  };
  for (let pass = 0; pass < 3; pass++) for (const a of now) {
    const others = now.filter(b => b !== a && Math.hypot(at(b)[0] - at(a)[0], at(b)[1] - at(a)[1]) < 46).flatMap(b => wings(b, b.roll));
    if (!others.length) continue;
    let best = -Infinity, turn = 0;
    for (let k = -7; k <= 7; k++) {
      const by = k * QUARTER / 15, room = Math.min(5, ...wings(a, a.roll + by).flatMap(w => others.map(o => apart(w, o)))) - Math.abs(k) * 0.08;
      if (room > best) { best = room; turn = by; }
    }
    a.roll += turn;
  }
  return now.map(({ dx, dy, roll }) => ({ dx, dy, roll }));
}

// A dart with its point at (x, y), `out` mm off the board, ready to draw: its
// shadow, and its parts each with how far out they are. All the darts' parts
// are drawn together from the board outwards, so one passes in front of or
// behind another properly. `cam` is the spot the eye is level with. The other
// side's darts (d.red) have red stems and flights.
function modelDart(g, d, cam, out = 0, look = {}) {
  // Darts thrown for someone else can carry their own look (d.look); without
  // one, the other side's are red.
  const L = d.look || (red ? null : look), red = d.red && !d.look, FINS = (L && LOOKS.shape[L.shape]) || FIN;
  const len = Math.hypot(d.dx, d.dy, 1), ax = [d.dx / len, d.dy / len, 1 / len];
  // Two directions square to the dart, for its wings.
  const un = Math.hypot(ax[2], ax[0]), u = [ax[2] / un, 0, -ax[0] / un];
  const v = [ax[1] * u[2], ax[2] * u[0] - ax[0] * u[2], -ax[1] * u[0]];
  const point = (along, h = 0, c = 0, n = 0) => [0, 1, 2].map(i => (i === 0 ? d.x : i === 1 ? d.y : out) + ax[i] * along + (u[i] * c + v[i] * n) * h);
  const eye = p => { const f = EYE / Math.max(70, EYE - p[2]); return [cam.x + (p[0] - cam.x) * f, -(cam.y + (p[1] - cam.y) * f), f]; };
  const fins = [0, 1, 2, 3].map(i => { const t = d.roll + i * QUARTER; return { c: Math.cos(t), n: Math.sin(t) }; });
  const parts = [], add = (z, draw) => parts.push({ z: out + z, draw });

  // Its shadow on the board, softened by going over it a few times.
  const shade = p => [p[0] + LIGHT[0] * p[2], -(p[1] + LIGHT[1] * p[2])];
  const shadow = () => {
    if (out > 300) return;
    const near = 1 - out / 300;
    g.lineCap = 'round';
    for (const [w, al] of [[9, 0.05], [7, 0.06], [5, 0.08], [3.2, 0.1], [2, 0.12]]) {
      const [p0, p1] = [shade(point(0)), shade(point(112))];
      g.strokeStyle = `rgba(0, 0, 0, ${al * near})`; g.lineWidth = w; g.beginPath(); g.moveTo(...p0); g.lineTo(...p1); g.stroke();
      g.fillStyle = `rgba(0, 0, 0, ${al * 0.75 * near})`;
      for (const f of fins) { g.beginPath(); FINS.forEach(([s, h], i) => g[i ? 'lineTo' : 'moveTo'](...shade(point(s, h + w / 3, f.c, f.n)))); g.closePath(); g.fill(); }
    }
    // The hole it's in.
    if (!out) { g.fillStyle = 'rgba(0, 0, 0, .7)'; g.beginPath(); g.arc(d.x, -d.y, 1.5, 0, TAU); g.fill(); }
  };

  // Round parts, each shaded across its width.
  const tube = (s1, s2, r1, r2, [edge, hi, mid]) => {
    const a = eye(point(s1)), b = eye(point(s2)), L = Math.hypot(b[0] - a[0], b[1] - a[1]), ra = r1 * a[2], rb = r2 * b[2], w = Math.max(ra, rb);
    // Seen end on there's no width to shade across, so the light comes from
    // up and to the left.
    const nx = L > 0.4 ? -(b[1] - a[1]) / L : 0.6, ny = L > 0.4 ? (b[0] - a[0]) / L : 0.8, side = nx * -0.6 + ny * -0.8 > 0 ? 1 : -1;
    const grad = g.createLinearGradient(b[0] + nx * w * side, b[1] + ny * w * side, b[0] - nx * w * side, b[1] - ny * w * side);
    grad.addColorStop(0, mid); grad.addColorStop(0.28, hi); grad.addColorStop(0.6, mid); grad.addColorStop(1, edge);
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(a[0] + nx * ra, a[1] + ny * ra); g.lineTo(b[0] + nx * rb, b[1] + ny * rb); g.lineTo(b[0] - nx * rb, b[1] - ny * rb); g.lineTo(a[0] - nx * ra, a[1] - ny * ra); g.closePath(); g.fill();
    g.beginPath(); g.arc(b[0], b[1], rb, 0, TAU); g.fill();
  };
  PARTS.forEach((part, i) => add((part[0] + part[1]) / 2, () => {
    tube(...part.slice(0, 4), i === 0 && L && LOOKS.point[L.point] ? LOOKS.point[look.point] : i === 5 && red ? RED : i === 5 && L && LOOKS.stem[L.stem] ? LOOKS.stem[look.stem] : i === 2 && L && LOOKS.barrel[L.barrel] ? LOOKS.barrel[look.barrel] : part[4]);
    if (i !== 2) return;
    // The grip: rings cut round the barrel. Only the half towards the point
    // shows, the barrel itself hides the rest.
    const q1 = eye(point(33)), q2 = eye(point(72)), way = Math.atan2(q1[1] - q2[1], q1[0] - q2[0]);
    for (const s of (L && LOOKS.grip[L.grip]) || GRIP) { const q = eye(point(s)); g.strokeStyle = 'rgba(28, 29, 34, .8)'; g.lineWidth = (L?.grip === 'shark' ? 0.8 : 0.55) * q[2]; g.beginPath(); g.arc(q[0], q[1], 3.15 * q[2], way - 1.45, way + 1.45); g.stroke(); }
    const e = eye(point(72)); g.fillStyle = '#8f939b'; g.beginPath(); g.arc(e[0], e[1], 3.3 * e[2], 0, TAU); g.fill();
  }));
  add(117, () => tube(116, 149, 1.7, 1.2, red ? RED : ['#0b0b0d', '#4a4c53', '#17181b']));

  // The flight: four wings. Each catches the light by how far it faces up and
  // left.
  for (const f of fins) add(point(130, 12, f.c, f.n)[2] - out, () => {
    const pts = FINS.map(([s, h]) => eye(point(s, h, f.c, f.n))), lit = 0.5 + 0.5 * Math.abs(u[0] * -f.n * -0.6 + v[1] * f.c * 0.8);
    const tone = (r, gg, b2) => `rgb(${Math.round(r * lit)}, ${Math.round(gg * lit)}, ${Math.round(b2 * lit)})`;
    const shape = list => { g.beginPath(); list.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.closePath(); };
    const [base, stripe] = LOOKS.flight[L?.flight] || LOOKS.flight.black;
    const band = (list) => { shape(list.map(([s, h]) => eye(point(s, h, f.c, f.n)))); g.fillStyle = red ? tone(250, 236, 228) : tone(...stripe); g.fill(); };
    g.lineJoin = 'round';
    // End on, a wing is only as wide as it's thick.
    shape(pts); g.strokeStyle = red ? tone(236, 70, 82) : tone(...base.map(c => Math.min(255, c + 30))); g.lineWidth = 1.1; g.stroke(); g.fillStyle = red ? tone(190, 24, 38) : tone(...base); g.fill();
    // The stripes, kept inside the wing whatever its shape.
    g.save(); shape(pts); g.clip();
    for (const b of red ? PATTERNS.stripes : PATTERNS[L?.pattern] || PATTERNS.stripes) band(b);
    g.restore();
  });
  add(151, () => { const e = eye(point(150)); g.fillStyle = '#c9ccd2'; g.beginPath(); g.arc(e[0], e[1], 1.3 * e[2], 0, TAU); g.fill(); });
  return { shadow, parts };
}

// A dart side on, for picking how yours look: point on the left, flight on
// the right, filling the canvas.
// A set of darts for someone, picked from their name so they always throw the
// same ones.
export function lookFor(name = '') {
  let h = 2166136261;
  for (const ch of String(name)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const pick = key => { const ks = Object.keys(LOOKS[key]); h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0; return ks[h % ks.length]; };
  return { barrel: pick('barrel'), grip: pick('grip'), point: pick('point'), stem: pick('stem'), flight: pick('flight'), shape: pick('shape'), pattern: pick('pattern') };
}

export function drawDartPreview(canvas, look = {}) {
  const dpr = Math.min(3, window.devicePixelRatio || 1), w = canvas.clientWidth || 300, h = canvas.clientHeight || 80;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const k = Math.min((w - 16) / 154, (h - 8) / 52), x0 = 8, y = h / 2, X = a => x0 + a * k;
  const fins = LOOKS.shape[look.shape] || FIN, [base, stripe] = LOOKS.flight[look.flight] || LOOKS.flight.black;
  const rgb = c => `rgb(${c.join(',')})`;
  // The flight: one wing up, one down, and the two end-on ones as a line.
  const wing = dir => { g.beginPath(); fins.forEach(([a, r], i) => g[i ? 'lineTo' : 'moveTo'](X(a), y - dir * r * k)); g.closePath(); };
  for (const dir of [1, -1]) {
    wing(dir); g.fillStyle = rgb(base); g.fill();
    g.save(); wing(dir); g.clip(); g.fillStyle = rgb(stripe);
    for (const b of PATTERNS[look.pattern] || PATTERNS.stripes) { g.beginPath(); b.forEach(([a, r], i) => g[i ? 'lineTo' : 'moveTo'](X(a), y - dir * r * k)); g.closePath(); g.fill(); }
    g.restore();
    wing(dir); g.strokeStyle = rgb(base.map(c => Math.min(255, c + 40))); g.lineWidth = 1; g.stroke();
  }
  g.fillStyle = rgb(base.map(c => Math.max(0, c - 20))); g.fillRect(X(106), y - 1.2 * k, X(150) - X(106), 2.4 * k);
  // The dart itself, each part shaded top to bottom.
  const parts = PARTS.map((p, i) => [...p.slice(0, 4), i === 0 && LOOKS.point[look.point] ? LOOKS.point[look.point] : i === 2 && LOOKS.barrel[look.barrel] ? LOOKS.barrel[look.barrel] : i === 5 && LOOKS.stem[look.stem] ? LOOKS.stem[look.stem] : p[4]]);
  for (const [a1, a2, r1, r2, [edge, hi, mid]] of parts) {
    const gr = g.createLinearGradient(0, y - r1 * k, 0, y + r1 * k);
    gr.addColorStop(0, mid); gr.addColorStop(0.3, hi); gr.addColorStop(0.65, mid); gr.addColorStop(1, edge);
    g.fillStyle = gr; g.beginPath(); g.moveTo(X(a1), y - r1 * k); g.lineTo(X(a2), y - r2 * k); g.lineTo(X(a2), y + r2 * k); g.lineTo(X(a1), y + r1 * k); g.closePath(); g.fill();
  }
  g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(3), y - 0.7 * k); g.lineTo(X(3), y + 0.7 * k); g.closePath(); g.fillStyle = '#c9ccd2'; g.fill();
  g.strokeStyle = 'rgba(20, 20, 24, .75)'; g.lineWidth = look.grip === 'shark' ? 1.4 : 1;
  for (const a of LOOKS.grip[look.grip] || GRIP) { g.beginPath(); g.moveTo(X(a), y - 3.2 * k); g.lineTo(X(a), y + 3.2 * k); g.stroke(); }
}

// A point can't sit on a wire: it slides off to the side it was on. CLEAR is
// how far from the middle of a wire it ends up. What it scores never changes.
const CLEAR = 1.6;
function offWires(x, y) {
  let r = Math.hypot(x, y), a = Math.atan2(y, x);
  for (const w of [R.bull, R.outer, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) if (Math.abs(r - w) < CLEAR) r = w + (r > w ? CLEAR : -CLEAR);
  if (r > R.outer && r < R.doubleOut + 6) {
    const step = TAU / 20, wire = (Math.round((a - step / 2) / step) + 0.5) * step, off = a - wire, least = Math.asin(Math.min(1, CLEAR / r));
    if (Math.abs(off) < least) a = wire + (off > 0 ? least : -least);
  }
  const to = [r * Math.cos(a), r * Math.sin(a)];
  return scoreAt(...to).label === scoreAt(x, y).label ? to : [x, y];
}

// Options: ovr, feel, onThrow(hit), onState('ready' | 'aim' | 'fly'), and
// bounce(): true when a dart should bounce out (career mode only).
export function throwingGame(canvas, { ovr = 75, feel = FEEL, onThrow = () => {}, onState = () => {}, bounce = null, board = 'std', look = {}, fav = null } = {}) {
  let g = canvas.getContext('2d'), ghost = null;
  let f = feelOf(ovr, feel), t0 = 0, raf = 0, size = 0, dead = false, locked = false;
  let target = 'Bull', aim = aimPoint(target);
  let phase = 'ready', held = 0, waves = [], drag = null, letGo = false;
  let view = { x: 0, y: 0, z: 1 };    // what's in the middle, and how close
  let drift = { x: 0, y: 0, z: 0 };   // and how fast each of those is changing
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
  // Each way it sways is a slow wave with a quicker, smaller one on top, at
  // speeds that change every throw, so it can't be learnt.
  const swing = ([a, b], s) => f.sway * (0.85 * Math.sin(TAU * a.hz * s + a.at) + 0.22 * Math.sin(TAU * b.hz * s + b.at));
  const hand = s => [aim[0] + swing(waves[0], s), aim[1] + swing(waves[1], s)];
  const ring = s => f.tight + (f.wide - f.tight) * (0.5 + 0.5 * Math.cos(TAU * s / f.beat));

  // Nothing moves between throws, so it only draws while something does.
  function wake() { if (!raf && !dead) { t0 = now(); raf = requestAnimationFrame(frame); } }
  function frame() {
    raf = 0;
    if (dead) return;
    const t = now(), dt = Math.min(0.05, t - t0);
    t0 = t;
    if (phase === 'aim' && t - held > HOLD) { if (letGo) letDown(); else release(); }
    if (fly && !fly.landed && t - fly.at > FLIGHT) land();
    const close = phase === 'aim' || (fly && t - fly.at < FLIGHT + 0.75);
    // The view eases off and eases to a stop, and only ever goes in once and
    // out once a dart. It leans towards the doubles rather than centring on
    // them, so it has less far to swing.
    // Someone else's dart: follow it, not wherever you last aimed.
    const at = fly?.red ? [fly.x, fly.y] : aim;
    const to = close ? { x: at[0] * LEAN, y: at[1] * LEAN, z: fly ? BACK : ZOOM } : { x: aim[0] * REST, y: aim[1] * REST, z: 1 };
    const fade = Math.exp(-PACE * dt);
    for (const key of ['x', 'y', 'z']) {
      const off = view[key] - to[key], push = (drift[key] + PACE * off) * dt;
      drift[key] = (drift[key] - PACE * push) * fade;
      view[key] = to[key] + (off + push) * fade;
    }
    if (fly?.landed && t - fly.at > FLIGHT + 0.75) { fly = null; phase = 'ready'; onState(phase); }
    const settled = phase === 'ready' && !fly && Math.abs(view.z - 1) < 0.003 && Math.hypot(view.x - to.x, view.y - to.y) < 0.3 && Math.hypot(drift.x, drift.y) < 2;
    if (settled) { view = to; drift = { x: 0, y: 0, z: 0 }; }
    draw(t);
    if (!settled) raf = requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------- drawing

  const paintParts = models => models.flatMap(m => m.parts).sort((a, b) => a.z - b.z).forEach(p => p.draw());

  // How a dart is sitting right now. It goes in nose first, along its path,
  // then its tail swings back to where it settles; one that's been knocked
  // moves over to its new place.
  function sway(d, t) {
    const s = t - d.at, kick = s < 0.6 ? Math.exp(-s * 13) * Math.cos(s * 27) : 0, k = Math.min(1, Math.max(0, (t - d.knocked) / 0.09)), ease = k * k * (3 - 2 * k);
    const mix = key => d.from[key] + (d.to[key] - d.from[key]) * ease, end = path(0);
    return { x: d.x, y: d.y, dx: mix('dx') + (end.dx - mix('dx')) * kick, dy: mix('dy') + (end.dy - mix('dy')) * kick, roll: mix('roll'), red: d.red, look: d.look };
  }

  function draw(t) {
    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath(); g.rect(0, 0, size, size); g.clip();
    g.translate(size / 2, size / 2);
    g.scale(fitted() * view.z, fitted() * view.z);
    g.translate(-view.x, view.y);
    if (picture) g.drawImage(picture, -BOARD, -BOARD, BOARD * 2, BOARD * 2);
    drawWires(g, fitted() * view.z, board);
    const cam = { x: view.x, y: view.y - BELOW }, left = fly && !fly.landed ? Math.max(0, 1 - (t - fly.at) / FLIGHT) : 0;
    const all = darts.map(d => modelDart(g, sway(d, t), cam, 0, look));
    if (fly && !fly.landed) { const p = path(left); all.push(modelDart(g, { x: fly.x + p.across, y: fly.y + p.up, dx: p.dx, dy: p.dy, roll: fly.roll + left * 1.6, red: fly.red, look: fly.look }, cam, p.out, look)); }
    all.forEach(m => m.shadow());
    // Darts already in are see-through while aiming, so they don't hide the
    // bed. Drawn on their own first, so they fade as one.
    if (phase === 'aim' && all.length) {
      ghost ??= document.createElement('canvas');
      if (ghost.width !== canvas.width) ghost.width = ghost.height = canvas.width;
      const live = g, m = live.getTransform();
      g = ghost.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, ghost.width, ghost.height); g.setTransform(m);
      paintParts(darts.map(d => modelDart(g, sway(d, t), cam, 0, look)));
      g = live;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 0.5; g.drawImage(ghost, 0, 0); g.restore();
    } else paintParts(all);
    if (phase === 'aim') {
      const s = t - held, [hx, hy] = hand(s), r = ring(s), open = (r - f.tight) / Math.max(0.1, f.wide - f.tight);
      g.beginPath(); g.arc(hx, -hy, r, 0, TAU);
      g.fillStyle = 'rgba(255, 255, 255, .08)'; g.fill();
      g.strokeStyle = letGo ? 'rgba(255, 255, 255, .25)' : open < 0.12 ? '#7dff9b' : open < 0.45 ? '#ffd76a' : '#ff8d7a';
      g.lineWidth = 1.8; g.stroke();
      g.beginPath(); g.arc(hx, -hy, 1.6, 0, TAU); g.fillStyle = '#fff'; g.fill();
    } else if (!locked && !fly) {
      const a = aim; g.strokeStyle = '#fff'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(a[0] - 7, -a[1]); g.lineTo(a[0] + 7, -a[1]); g.moveTo(a[0], -a[1] - 7); g.lineTo(a[0], -a[1] + 7); g.stroke();
    }
    g.restore();
    if (phase === 'aim' && drag) strip();
  }

  // Shown while holding a dart: drag down onto it and let go to cancel.
  function strip() {
    const h = size * STRIP, y = size - h;
    g.fillStyle = letGo ? 'rgba(190, 44, 44, .94)' : 'rgba(12, 11, 9, .74)';
    g.fillRect(0, y, size, h);
    g.fillStyle = letGo ? '#ff9b8a' : 'rgba(255, 255, 255, .25)';
    g.fillRect(0, y, size, 1);
    g.fillStyle = letGo ? '#fff' : '#d9d5ca';
    g.font = `600 ${Math.max(14, Math.min(19, h * 0.38))}px "Barlow Condensed", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letGo ? 'LET GO TO CANCEL' : 'DRAG DOWN HERE TO CANCEL', size / 2, y + h / 2 + 1);
  }

  // ---------------------------------------------------------- throwing

  function press() {
    if (locked || phase !== 'ready' || dead) return false;
    phase = 'aim';
    held = now();
    const wave = (hz, by) => ({ hz: hz + (Math.random() * 2 - 1) * by, at: Math.random() * TAU });
    waves = [[wave(0.45, 0.1), wave(1, 0.2)], [wave(0.58, 0.12), wave(1.15, 0.2)]];
    onState(phase);
    wake();
    return true;
  }
  function release() {
    if (phase !== 'aim') return;
    // Most of the ring's darts land inside it: its edge is two spreads out.
    let s = now() - held, [hx, hy] = hand(s), sd = ring(s) / 2;
    const [tx, ty] = aimPoint(target);
    // Dragged well away from what was tapped: they meant wherever it is now.
    if (Math.hypot(hx - tx, hy - ty) > 25) target = bedAt(hx, hy) || target;
    aim = aimPoint(target);
    // Your favourite double (career mode): a steadier hand going at it.
    if (fav && target === fav) { hx = aim[0] + (hx - aim[0]) * FAV_STEADY; hy = aim[1] + (hy - aim[1]) * FAV_STEADY; sd *= FAV_STEADY; }
    send(hx + normal(Math.random) * sd, hy + normal(Math.random) * sd, (ring(s) - f.tight) / Math.max(0.1, f.wide - f.tight));
  }
  // Puts a dart in the air. Without a timing it's someone else's, which just
  // lands.
  function send(x, y, timing = null, out = false, mine = false, dlook = null) {
    const [lx, ly] = offWires(x, y);
    fly = { to: seat(), x: lx, y: ly, at: now(), landed: false, roll: 0, timing, red: timing === null && !mine, look: dlook, out: out || (timing !== null && !!bounce?.()) };
    // Where it and any it lands beside will end up. The others are knocked as
    // its nose reaches their flights, just before it's in.
    const seats = makeRoom([...darts, fly]), hit = now() + FLIGHT * 0.74;
    fly.to = seats.pop();
    fly.roll = fly.to.roll;
    darts.forEach((d, i) => { const at = sway({ ...d, at: -9 }, now()); d.from = { dx: at.dx, dy: at.dy, roll: at.roll }; d.to = seats[i]; d.knocked = hit; });
    phase = 'fly';
    onState(phase);
    wake();
  }
  function land() {
    fly.landed = true;
    // A bounce-out hits the board and drops to the floor: it doesn't stay.
    if (!fly.out) darts.push({ x: fly.x, y: fly.y, to: fly.to, from: fly.to, knocked: 0, at: now(), red: fly.red, look: fly.look });
    if (fly.timing === null) return;
    navigator.vibrate?.(fly.out ? [12, 40, 12] : 12);
    onThrow(fly.out ? { v: 0, label: 'Bounce out', dbl: false, bounce: true, x: fly.x, y: fly.y, target, timing: fly.timing } : { ...scoreAt(fly.x, fly.y), x: fly.x, y: fly.y, target, timing: fly.timing });
  }
  // Puts the dart down without throwing it. It doesn't count.
  function letDown() { if (phase === 'aim') { phase = 'ready'; letGo = false; aim = aimPoint(target); onState(phase); wake(); } }

  const at = e => { const b = canvas.getBoundingClientRect(), k = fitted() * view.z; return [(e.clientX - b.left - size / 2) / k + view.x, view.y - (e.clientY - b.top - size / 2) / k]; };
  // The doubles, trebles and bull are a few pixels wide on a phone, so a tap
  // near one counts as on it.
  const tapped = (x, y) => {
    const r = Math.hypot(x, y), to = r < 9 ? 0 : r > 92 && r < 114 ? 103 : r > 153 && r < 205 ? 166 : r, k = r ? to / r : 0;
    return bedAt(x * k, y * k);
  };
  const bedAt = (x, y) => { const h = scoreAt(x, y); return h.label === 'Miss' ? null : h.label; };

  // A quick tap picks what to aim at; holding throws.
  canvas.addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary || locked || phase !== 'ready') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: at(e), top: e.clientY, left: e.clientY <= canvas.getBoundingClientRect().top + size * (1 - STRIP), timer: setTimeout(() => { if (drag) { drag.timer = 0; press(); } }, 160) };
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    // Over the strip at the bottom, or past it, letting go cancels. A hold
    // that started down there has to leave it first, and it takes a proper
    // drag, not a nudge.
    const low = e.clientY > canvas.getBoundingClientRect().top + size * (1 - STRIP);
    if (!low) drag.left = true;
    letGo = phase === 'aim' && low && drag.left && e.clientY - drag.top > 50;
    if (phase === 'aim' && !letGo) { const k = 0.8 / (fitted() * ZOOM); aim = [aim[0] + dx * k, aim[1] - dy * k]; }
  });
  canvas.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.timer) { clearTimeout(d.timer); const bed = tapped(...d.from); if (bed) setTarget(bed); return; }
    if (letGo) letDown(); else release();
  });
  canvas.addEventListener('pointercancel', () => { if (drag?.timer) clearTimeout(drag.timer); drag = null; letDown(); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  // Holding a finger down is also how phones pick out text, and they'll take
  // the nearest they can find if the board has none. Stopping the touch itself
  // stops that; the pointer events above still come.
  canvas.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  // With a keyboard: hold space, steady with the arrows.
  const STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  canvas.addEventListener('keydown', e => {
    if (e.key === ' ') { e.preventDefault(); if (!e.repeat) press(); return; }
    if (e.key === 'Escape') { letDown(); return; }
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
    // A dart thrown for someone (the other side's, in red, or one of yours
    // that's been simmed, with `mine`).
    theirs(x, y, out = false, mine = false, dlook = null) { if (phase === 'ready') send(x, y, null, out, mine, dlook); },
    // Drops whatever's in hand or in the air, for when the card or the game
    // changes: that dart never counts.
    reset() { letGo = false; if (drag?.timer) clearTimeout(drag.timer); drag = null; fly = null; darts = []; if (phase !== 'ready') { phase = 'ready'; onState(phase); } wake(); },
    lock(on) { locked = on; if (on) letDown(); wake(); },
    get target() { return target; },
    destroy() { dead = true; cancelAnimationFrame(raf); watch.disconnect(); },
  };
}
