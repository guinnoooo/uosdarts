// How Squad Battles works, in five pictures. It opens by itself the first
// time, and from the ? on the Battle tab after that. The middle one is the
// real throwing game, to have a go with.

import { esc } from '../db.js';
import { throwingGame } from '../throwing.js';
import { tierBadge } from '../squad-badges.js';
import { holdPage } from '../hold-page.js';

const SEEN = 'squad-tour';
export const seenTour = () => { try { return !!localStorage.getItem(SEEN); } catch { return true; } };

// The bull, close up, with your dart nearer than theirs.
const bull = `<svg class="sq-tbull" viewBox="-100 -72 200 144" role="img" aria-label="Your dart is nearer the bull than theirs">
  <circle r="140" fill="#171611"/>${Array.from({ length: 20 }, (_, i) => { const a = (i * 18 - 9) * Math.PI / 180, b = (i * 18 + 9) * Math.PI / 180; return i % 2 ? `<path d="M0 0L${(140 * Math.sin(a)).toFixed(1)} ${(-140 * Math.cos(a)).toFixed(1)}L${(140 * Math.sin(b)).toFixed(1)} ${(-140 * Math.cos(b)).toFixed(1)}Z" fill="#e2d2a6"/>` : ''; }).join('')}
  <circle r="36" fill="#14683b" stroke="#c9ccd2" stroke-width="1.5"/><circle r="15" fill="#b4212b" stroke="#c9ccd2" stroke-width="1.5"/>
  <g class="me"><path d="M9-5L52-5" stroke="#f0c75e" stroke-width="1.5"/><circle cx="6" cy="-5" r="6" fill="#f0c75e" stroke="#17130a" stroke-width="2"/><text x="56" y="0">You</text></g>
  <g class="them"><path d="M-31 27L-54 27" stroke="#ff6b70" stroke-width="1.5"/><circle cx="-26" cy="27" r="6" fill="#e5484d" stroke="#17130a" stroke-width="2"/><text x="-58" y="32" text-anchor="end">Them</text></g></svg>`;

// Who won each of a battle's eleven matches, to fill in one by one.
const WON = [1, 0, 1, 1, 0, 1, 0, 1, 1];
const matches = `<div class="sq-tmatches">${[['Trebles', 2], ['Doubles', 3], ['Singles', 6]].map(([name, n], g) => { const from = [0, 2, 5][g]; return `<div><span>${name}</span><p>${Array.from({ length: n }, (_, i) => { const k = from + i; return `<i class="${k < WON.length ? (WON[k] ? 'won' : 'lost') : ''}" style="--d: ${k * 0.22}s"></i>`; }).join('')}</p></div>`; }).join('')}<strong style="--d: ${WON.length * 0.22}s">6–3</strong></div>`;

export function openTour({ slots, fit, feel }) {
  const STEPS = [
    ['Six of your cards', 'Your best six play until you change them.', `<div class="sq-tsix">${slots.map(c => `<div>${c ? `<span class="tc-still">${fit(c, 74)}</span><b>${c.ovr}</b>` : '<span class="sq-blank">+</span>'}</div>`).join('')}</div>`],
    ['Win the bull', 'Nearest throws first.', bull],
    ['Throw the finishes', 'The rest is played for you. Have a go.', `<ol class="sq-thow"><li data-do="tap">Tap a target</li><li data-do="hold">Hold</li><li data-do="go">Let go on green</li></ol>
      <canvas class="sq-board" tabindex="0" role="img" aria-label="Practice dartboard. Hold space and let go to throw."></canvas><p class="sq-say" data-tsay aria-live="polite"></p>`],
    ['First to six matches', 'Each one is the best of three legs.', matches],
    ['Climb the tiers', 'Better tiers win better rewards each season.', `<div class="sq-ttiers">${['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'top'].map((t, i) => `<div style="--d: ${i * 0.12}s">${tierBadge(t, 66)}<span>${t === 'top' ? 'Rank 1' : t}</span></div>`).join('')}</div>`],
  ];
  const m = document.createElement('div');
  m.className = 'tt-modal tc-scope';
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  m.setAttribute('aria-label', 'How Squad Battles works');
  const held = holdPage();
  let at = 0, game = null;
  const close = () => { game?.destroy(); held(); m.remove(); try { localStorage.setItem(SEEN, '1'); } catch { /* shows again next time */ } };

  function practice() {
    const say = m.querySelector('[data-tsay]'), did = k => m.querySelector(`[data-do="${k}"]`).classList.add('done'), board = m.querySelector('canvas'), first = [];
    game = throwingGame(board, { ovr: slots[0]?.ovr || 80, feel, onState: s => { if (s !== 'aim') return; if (first.length === 3) { first.length = 0; game.clear(); } did('hold'); },
      onThrow: h => { first.push(h); const green = h.timing < 0.12; if (green) did('go'); say.textContent = `${h.label === 'Miss' ? 'Missed' : h.label}. ${green ? 'Great timing.' : 'Wait for green.'}`; say.className = `sq-say ${green ? 'good' : ''}`; } });
    const was = game.target;
    board.addEventListener('pointerup', () => setTimeout(() => { if (game && game.target !== was) did('tap'); }, 0));
  }
  function draw() {
    game?.destroy();
    game = null;
    const [title, text, pic] = STEPS[at], end = at === STEPS.length - 1;
    m.innerHTML = `<div class="sq-tour"><div class="sq-tdots" aria-label="${at + 1} of ${STEPS.length}">${STEPS.map((_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</div>
      <div class="sq-tpic">${pic}</div><h2>${esc(title)}</h2><p>${esc(text)}</p>
      <div class="sq-tbtns">${at ? '<button class="tc-btn" data-back>Back</button>' : '<button class="tc-btn" data-skip>Skip</button>'}<button class="tc-btn gold" data-next>${end ? 'Play' : 'Next'}</button></div></div>`;
    m.querySelector('[data-back]')?.addEventListener('click', () => { at--; draw(); });
    m.querySelector('[data-skip]')?.addEventListener('click', close);
    m.querySelector('[data-next]').addEventListener('click', () => { if (end) close(); else { at++; draw(); } });
    if (m.querySelector('canvas')) practice();
    m.querySelector('[data-next]').focus({ preventScroll: true });
  }
  m.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(m);
  draw();
}
