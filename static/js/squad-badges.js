// The Squad Battles tier badges, drawn as SVG so they're sharp at any size.
// Each is a crest of cut metal blades, like the flights of a dart, round a
// stone. Going up, it gains blades and the metal gets better. Whoever is top
// of the ranking has one of their own, in black and gold with a 1 in it.

// From the brightest face to the darkest, then the stone in the same order.
const METAL = {
  none: [['#8b8f96', '#6b6f76', '#4b4e54', '#33353a', '#212327'], ['#5b5e65', '#45484e', '#33353a', '#25272b']],
  bronze: [['#ffc79a', '#dc8a52', '#a95a2b', '#713616', '#431d0a'], ['#ffe0c2', '#e39a63', '#8f431a', '#4c1f0a']],
  silver: [['#ffffff', '#cfd6e0', '#98a2b1', '#616b7b', '#39414e'], ['#ffffff', '#b9c9de', '#6c7f9b', '#3a485e']],
  gold: [['#fff4bd', '#ffd255', '#d99a1c', '#94600b', '#553303'], ['#fffbe0', '#ffe07a', '#d98e12', '#8a4b04']],
  platinum: [['#f2fffd', '#aeeae2', '#5fb9b3', '#2b7a7c', '#124649'], ['#eafffb', '#5ff0dc', '#14a79b', '#075a59']],
  diamond: [['#ffffff', '#c6dcff', '#7ea6ff', '#4564dd', '#232f8c'], ['#ffffff', '#a8e6ff', '#3f9bff', '#1b3fc4']],
  champion: [['#ffe9c4', '#ffb457', '#e0601f', '#9c1f1c', '#560a1b'], ['#fff0e6', '#ff7a6b', '#d4143c', '#73052a']],
  top: [['#fffbe6', '#ffd766', '#8a5c10', '#26262c', '#0d0d10'], ['#fffbe6', '#ffdf7c', '#d99a1c', '#7a4a05']],
};
// Each pair of blades: how far it leans out, how long it is, how wide, and
// where up the middle it starts.
const BLADES = {
  none: [[50, 60, 26, 22]],
  bronze: [[50, 68, 28, 22]],
  silver: [[40, 88, 28, 10], [66, 72, 26, 30]],
  gold: [[33, 102, 28, 4], [53, 92, 27, 20], [74, 76, 25, 36]],
  platinum: [[28, 112, 28, 0], [45, 107, 27, 13], [63, 94, 26, 27], [82, 76, 24, 41]],
  diamond: [[24, 120, 28, -2], [39, 118, 27, 8], [54, 109, 26, 20], [70, 95, 25, 33], [87, 76, 23, 46]],
  champion: [[22, 126, 29, -4], [36, 128, 28, 5], [50, 122, 27, 16], [64, 110, 26, 28], [79, 94, 25, 40], [95, 74, 23, 52]],
  top: [[22, 126, 29, -4], [36, 128, 28, 5], [50, 122, 27, 16], [64, 110, 26, 28], [79, 94, 25, 40], [95, 74, 23, 52]],
};
// A blade standing straight up behind the stone, on the best two.
const SPIKE = [0, 122, 26, -6];

const pt = p => p.map(n => n.toFixed(1)).join(' ');
const shape = (pts, fill, more = '') => `<path d="M${pts.map(pt).join('L')}Z" fill="${fill}"${more}/>`;

// One blade on the right, cut down the middle: the upper face catches the
// light and the lower one is in shade, with a bright edge along the top.
function blade([lean, len, wide, up], m, deep, two) {
  const a = lean * Math.PI / 180, on = (d, off) => [d * Math.sin(a) + off * Math.cos(a), up - d * Math.cos(a) + off * Math.sin(a)];
  const root = on(10, 0), tip = on(len, 0), high = on(len * 0.72, -wide * 0.42), low = on(len * 0.5, wide * 0.5), ridge = on(len * 0.66, wide * 0.06), notch = on(len * 0.82, wide * 0.34);
  const face = lean < 58 ? 0 : 1;
  // Gold over black for the leader; for everyone else the faces get darker.
  const [up1, under, edge] = two ? [m[1], m[3], m[2]] : [m[face], m[face + 2], m[face + 1]];
  return `${shape([root, high, tip, notch, low], deep, ` stroke="${deep}" stroke-width="5" stroke-linejoin="round"`)}
    ${shape([root, high, tip, ridge], up1)}${shape([root, ridge, tip, notch, low], under)}${shape([ridge, tip, notch], edge)}
    <path d="M${pt(root)}L${pt(high)}L${pt(tip)}" fill="none" stroke="${m[0]}" stroke-width="1.3" stroke-opacity=".9" stroke-linejoin="round"/>`;
}

// The same blade facing us, so each side of it is one face.
function spike(m, deep, two) {
  const [, len, wide, up] = SPIKE, top = up - len, w = wide * 0.5, y = up - len * 0.7;
  return shape([[0, top], [w, y], [0, up], [-w, y]], deep, ` stroke="${deep}" stroke-width="5" stroke-linejoin="round"`) + shape([[0, top], [-w, y], [0, up]], m[two ? 1 : 0]) + shape([[0, top], [w, y], [0, up]], m[two ? 3 : 2]);
}

// The stone in the middle: a tall cut kite in a metal setting.
function stone(k, m, g, deep, one) {
  const X = 30 * k, T = -52 * k, B = 62 * k, S = -12 * k, x = 21 * k, t = -37 * k, b = 45 * k, s = -9 * k, i = 9 * k, it = -18 * k, ib = 17 * k;
  const set = shape([[0, T], [X, S], [0, B], [-X, S]], deep, ` stroke="${deep}" stroke-width="6" stroke-linejoin="round"`) + shape([[0, T], [-X, S], [-x, s], [0, t]], m[0]) + shape([[0, T], [X, S], [x, s], [0, t]], m[1]) + shape([[-X, S], [0, B], [0, b], [-x, s]], m[one ? 1 : 2]) + shape([[X, S], [0, B], [0, b], [x, s]], m[one ? 1 : 3]);
  if (one) {
    return set + shape([[0, t], [x, s], [0, b], [-x, s]], '#0d0d10') + shape([[0, t], [-x, s], [0, b]], '#1b1b20')
      + `<path d="M-4.5-25H4.5V9H10.5V16H-10.5V9H-4.5V-13.5L-11.5-9.5V-17Z" transform="scale(${(k * 0.84).toFixed(3)})" fill="${g[1]}" stroke="${g[3]}" stroke-width="1"/>`;
  }
  return set + shape([[0, t], [-x, s], [-i, s + 2], [0, it]], g[1]) + shape([[0, t], [x, s], [i, s + 2], [0, it]], g[2]) + shape([[-x, s], [0, b], [0, ib], [-i, s + 2]], g[2]) + shape([[x, s], [0, b], [0, ib], [i, s + 2]], g[3]) + shape([[0, it], [i, s + 2], [0, ib], [-i, s + 2]], g[1]) + shape([[0, it], [-i, s + 2], [0, ib]], g[0]);
}

// tier is its name ("Gold"), 'top' for the leader, or anything else for
// someone without one.
export function tierBadge(tier, size = 64, label = '') {
  const key = String(tier || '').toLowerCase(), k = METAL[key] ? key : 'none', [m, g] = METAL[k], deep = k === 'top' ? '#0a0a0c' : m[4], one = k === 'top';
  const blades = [...BLADES[k]].reverse().map(b => blade(b, m, deep, one)).join(''), n = BLADES[k].length;
  const scale = { 1: 1.25, 2: 1.12, 3: 1.02, 4: 0.95, 5: 0.9, 6: 0.86 }[n];
  return `<svg class="tier-badge" viewBox="-108 -108 216 216" width="${size}" height="${size}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><g transform="translate(0 ${[0, 0, 16, 20, 22, 22, 24][n]}) scale(${scale})">
    <g>${blades}</g><g transform="scale(-1 1)">${blades}</g>${n === 6 ? spike(m, deep, one) : ''}${stone(one ? 1.5 : 1.02 + n * 0.035, m, g, deep, one)}</g></svg>`;
}
