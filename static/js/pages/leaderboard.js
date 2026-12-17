// The gambling leaderboard: everyone's betting profit or loss on GuinnessBet,
// from settled bets only. Tokens spent on cards don't count.

import { sb, esc } from '../db.js';
import { fmtTokens } from '../betting.js';

const app = document.getElementById('app');

async function render() {
  const { data, error } = await sb.rpc('leaderboard');
  if (error) { app.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const rows = data ?? [];
  const me = rows.find(r => r.me);
  app.innerHTML = `<section class="panel">
    <h2>Leaderboard</h2>
    <p class="muted small">Profit or loss from settled bets. Open bets count once they settle.</p>
    ${me ? '' : '<p class="muted small"><a href="/account/?next=/leaderboard/">Sign up</a> to join in.</p>'}
    ${rows.length ? `<table class="lb-table">
      <thead><tr><th></th><th class="l">Name</th><th>Profit</th><th>Bets</th><th>Won</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}">
        <td class="muted">${i + 1}</td>
        <td class="l"><a href="/profile/?u=${encodeURIComponent(r.name)}">${esc(r.name)}</a></td>
        <td><b class="${r.profit > 0 ? 'lb-up' : r.profit < 0 ? 'lb-down' : ''}">${r.profit > 0 ? '+' : r.profit < 0 ? '−' : ''}${fmtTokens(Math.abs(r.profit))}</b></td>
        <td>${r.placed}</td>
        <td>${r.won}</td>
      </tr>`).join('')}</tbody></table>`
      : '<p class="muted">Nobody yet.</p>'}
  </section>`;
}

render().catch(err => { app.innerHTML = `<p class="error">${esc(err.message)}</p>`; });
