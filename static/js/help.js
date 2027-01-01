// Help that stays out of the way: a small ? that opens a few short lines.
//   helpBtn('team')           the button, for a heading
//   wireHelp(root, HELP)      once per page; HELP is { team: [title, [lines], { label, go }] }
// The last part is optional: one more button, and what it does.

import { esc } from './db.js';
import { holdPage } from './hold-page.js';

export const helpBtn = key => `<button type="button" class="tc-q" data-q="${key}" aria-label="Help">?</button>`;

export function wireHelp(root, help) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-q]'), h = b && help[b.dataset.q];
    if (!h) return;
    const [title, lines, more] = h, m = document.createElement('div');
    m.className = 'tt-modal tc-scope';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', title);
    m.innerHTML = `<div class="tt-help tc-helpbox"><p class="tt-modal-title">${esc(title)}</p><ul>${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="tt-actions">${more ? `<button class="tc-btn" data-more>${esc(more.label)}</button>` : ''}<button class="tc-btn gold" data-close>Got it</button></div></div>`;
    const held = holdPage(), close = () => { held(); m.remove(); b.focus({ preventScroll: true }); };
    m.addEventListener('click', x => { if (x.target === m || x.target.closest('[data-close]')) close(); else if (x.target.closest('[data-more]')) { close(); more.go(); } });
    m.addEventListener('keydown', x => { if (x.key === 'Escape') close(); });
    document.body.append(m);
    m.querySelector('[data-close]').focus({ preventScroll: true });
  });
}
