// The Squad Battles tier badges, drawn as SVG so they're sharp at any size.
// Each is a medal with a dartboard face. Going up, the metal gets better and
// it gains something: a second dart, a third, flights at the sides, a cut
// stone rim, then a crown.

const TAU = Math.PI * 2;
const at = (r, a, cy = 128) => [(128 + r * Math.sin(a)).toFixed(1), (cy - r * Math.cos(a)).toFixed(1)];
const poly = pts => `M${pts.map(p => p.join(' ')).join('L')}Z`;
// A ring of points, going in and out between two radii.
const star = (n, out, inn, turn = 0) => poly(Array.from({ length: n * 2 }, (_, i) => at(i % 2 ? inn : out, turn + i * TAU / (n * 2))));

// light, mid, dark and edge of each metal; the two colours of the face; and
// the flights of its darts.
const TIERS = {
  none: { m: ['#8d8a82', '#5f5c55', '#35332e', '#1d1c19'], face: ['#24231f', '#2f2d28'], fly: '#6f6c64', darts: 1 },
  bronze: { m: ['#ffd2a6', '#c97f48', '#7a4119', '#3d1e0a'], face: ['#2a1a10', '#402717'], fly: '#e39a5f', darts: 1 },
  silver: { m: ['#ffffff', '#b4bcc7', '#67707d', '#2e343d'], face: ['#1b1f26', '#2b313b'], fly: '#dfe5ee', darts: 2 },
  gold: { m: ['#fff3b8', '#f0bf3f', '#9a6a0c', '#4a3003'], face: ['#241a06', '#3d2c0a'], fly: '#ffd75a', darts: 3 },
  platinum: { m: ['#eafffb', '#86d6cb', '#2f7f7a', '#0c3a3a'], face: ['#0a2424', '#123a39'], fly: '#a9f0e6', darts: 3, wings: 1 },
  diamond: { m: ['#f4f9ff', '#8dbcff', '#3460c9', '#10235f'], face: ['#0a1538', '#142659'], fly: '#bcd8ff', darts: 3, wings: 2, cut: true },
  champion: { m: ['#fff6cf', '#f3c64a', '#a8690a', '#4b2a02'], face: ['#3a0715', '#640f24'], fly: '#ff5d7c', darts: 3, wings: 3, crown: true },
};

// A dart standing point up at the middle, turned by deg.
const dart = (deg, t, id, k = 1) => `<g transform="translate(128 132) rotate(${deg}) scale(${k})">
  <path d="M0-66 2.2-38H-2.2Z" fill="#f2f4f7"/>
  <rect x="-5" y="-39" width="10" height="38" rx="3.5" fill="url(#${id}b)"/><path d="M-5-31H5M-5-25H5M-5-19H5M-5-13H5" stroke="#15140f" stroke-opacity=".55" stroke-width="1.8"/>
  <rect x="-2" y="-2" width="4" height="26" fill="#1a1916"/>
  <path d="M0 14 17 30V54L0 62Z" fill="${t.fly}"/><path d="M0 14-17 30V54L0 62Z" fill="${t.fly}" /><path d="M0 14-17 30V54L0 62Z" fill="#000" fill-opacity=".32"/><path d="M0 14V62" stroke="#000" stroke-opacity=".45" stroke-width="1.5"/></g>`;

// The flights that stand out from each side, like wings.
const wings = (n, id) => [1, -1].map(s => `<g transform="translate(128 134) scale(${s} 1)">${Array.from({ length: n }, (_, i) => {
  const y = 30 - i * 27, out = 110 + i * 5;
  return `<path d="M62 ${y + 14} ${out - 10} ${y - 20} ${out} ${y - 8} ${out - 8} ${y + 9} 70 ${y + 30}Z" fill="url(#${id}m)" stroke="url(#${id}e)" stroke-width="2.5" stroke-linejoin="round"/><path d="M66 ${y + 21} ${out - 4} ${y - 9}" stroke="#000" stroke-opacity=".3" stroke-width="2"/>`;
}).reverse().join('')}</g>`).join('');

const crown = id => `<g><path d="M86 44 80 8 105 27 128-2 151 27 176 8 170 44Z" fill="url(#${id}m)" stroke="url(#${id}e)" stroke-width="3" stroke-linejoin="round"/>
  <path d="M85 42Q128 32 171 42L169 54Q128 44 87 54Z" fill="url(#${id}m)" stroke="url(#${id}e)" stroke-width="2.5"/>
  ${[[80, 8, 5], [128, -2, 6.5], [176, 8, 5]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ff5d7c" stroke="url(#${id}e)" stroke-width="2"/>`).join('')}<path d="M128 14 135 24 128 34 121 24Z" fill="#ff5d7c" stroke="#4b2a02" stroke-width="1.5"/></g>`;

let made = 0;
// tier is its name ("Gold"), or anything else for someone without one.
export function tierBadge(tier, size = 64, label = '') {
  const key = String(tier || '').toLowerCase(), t = TIERS[key] || TIERS.none, id = `tb${++made}`, [hi, mid, lo, edge] = t.m;
  const face = Array.from({ length: 20 }, (_, i) => { const a = (i - 0.5) * TAU / 20, b = (i + 0.5) * TAU / 20; return `<path d="${poly([at(0, 0), at(66, a), at(66, b)])}" fill="${t.face[i % 2]}"/>`; }).join('');
  const beds = [[64, 6], [41, 5]].map(([r, w]) => Array.from({ length: 20 }, (_, i) => { const a = (i - 0.46) * TAU / 20, b = (i + 0.46) * TAU / 20; return `<path d="M${at(r, a).join(' ')}A${r} ${r} 0 0 1 ${at(r, b).join(' ')}" stroke="${i % 2 ? mid : lo}" stroke-width="${w}" stroke-opacity=".8" fill="none"/>`; }).join('')).join('');
  // A cut stone rim: triangles catching the light from the top left.
  const facets = t.cut ? Array.from({ length: 16 }, (_, i) => { const a = i * TAU / 16, b = (i + 1) * TAU / 16, c = (i + 0.5) * TAU / 16, lit = Math.cos(c + 0.8); return `<path d="${poly([at(90, a), at(90, b), at(70, c)])}" fill="${lit > 0.3 ? hi : lit > -0.4 ? mid : lo}"/><path d="${poly([at(90, a), at(70, c), at(70, c - TAU / 16)])}" fill="${Math.cos(a + 0.8) > 0.2 ? mid : lo}"/>`; }).join('') : '';
  const rim = t.cut ? star(8, 96, 93, 0) : key === 'gold' || key === 'champion' ? star(20, 95, 88) : '';
  return `<svg class="tier-badge" viewBox="8 -10 240 240" width="${size}" height="${size}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><defs>
    <linearGradient id="${id}m" x1="0" y1="0" x2=".75" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".42" stop-color="${mid}"/><stop offset=".62" stop-color="${lo}"/><stop offset=".8" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
    <linearGradient id="${id}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lo}"/><stop offset="1" stop-color="${edge}"/></linearGradient>
    <linearGradient id="${id}b"><stop offset="0" stop-color="${lo}"/><stop offset=".35" stop-color="${hi}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
    <radialGradient id="${id}s" cx=".36" cy=".25" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    ${t.wings ? wings(t.wings, id) : ''}
    ${rim ? `<path d="${rim}" fill="url(#${id}m)" stroke="url(#${id}e)" stroke-width="3" stroke-linejoin="round"/>` : `<circle cx="128" cy="128" r="91" fill="url(#${id}m)" stroke="url(#${id}e)" stroke-width="3"/>`}
    ${facets}<circle cx="128" cy="128" r="72" fill="url(#${id}e)"/>${t.cut ? '' : `<circle cx="128" cy="128" r="81" fill="none" stroke="${hi}" stroke-opacity=".55" stroke-width="1.5"/>`}
    ${face}${beds}<circle cx="128" cy="128" r="11" fill="${mid}"/><circle cx="128" cy="128" r="5" fill="${edge}"/>
    ${{ 1: [[0, 1]], 2: [[-38, 1], [38, 1]], 3: [[-46, 0.96], [46, 0.96], [0, 1.04]] }[t.darts].map(([a, k]) => dart(a, t, id, k)).join('')}
    <circle cx="128" cy="128" r="90" fill="url(#${id}s)"/>${t.crown ? crown(id) : ''}</svg>`;
}
