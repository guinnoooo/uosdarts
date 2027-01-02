// Squad Building Challenges. Each one runs for a set time and has tiers:
// hand in cards that fit a tier's slots and get its reward back. Tier 1 opens
// tier 2 and so on. The database checks everything again when you hand in
// (card_sbc_submit); this page only helps you pick.

import { sb, esc, toast } from '../db.js';
import { updateBalance } from '../cards-nav.js';
import { KINDS, KIND_LABEL, prestigeName, cardHTML, cardFace } from '../cards.js';

const tokens = n => Number(n).toLocaleString('en-GB');
const S = { view: 'list', sbc: null, tier: null, mine: [], slots: [], at: 0, kind: '', choice: [] };

function small(c, ctx, w) {
  const land = cardFace(c, ctx).land;
  return cardHTML(c, ctx, land ? w / 420 : w / 300);
}
const what = c => `${esc(KIND_LABEL[c.kind] || c.kind)}${c.prestige ? ` · ${prestigeName(c.prestige)}` : ''}${c.serial && c.print_run > 1 ? ` · #${c.serial}` : ''}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// A reward with more choices than this (the Pro card, any player) is picked
// from a list, and only a few of its cards are drawn, so the page stays light.
const MANY = 12;

// The same test as _card_sbc_fits in the database.
function fits(slot, c) {
  const has = (list, v) => !list || !list.length || list.includes(v);
  const p = c.prestige || 0;
  return has(slot.kinds, c.kind) && has(slot.players, c.player_slug) && has(slot.cards, c.id)
    && p >= (slot.min_prestige ?? 0) && p <= (slot.max_prestige ?? 2) && (slot.prestige == null || p === Number(slot.prestige))
    && (slot.season == null || Number(c.info?.season || 1) === Number(slot.season))
    && (!slot.numbered || c.serial != null);
}

// What a slot asks for, in words, when it has no label of its own.
function slotText(slot) {
  if (slot.label) return slot.label;
  const n = slot.count || 1;
  const kinds = (slot.kinds || []).map(k => KIND_LABEL[k] || k).join(' or ');
  const bits = [`${n} ${kinds || 'card'}${kinds ? (n === 1 ? ' card' : ' cards') : (n === 1 ? '' : 's')}`];
  if (slot.prestige != null) bits.push(slot.prestige ? prestigeName(slot.prestige) : 'not prestiged');
  else if (slot.min_prestige) bits.push(`${prestigeName(slot.min_prestige)} or better`);
  if (slot.season) bits.push(`Season ${slot.season}`);
  if (slot.numbered) bits.push('numbered');
  if (slot.different_players) bits.push('all different players');
  return bits.join(', ');
}

function rewardText(t) {
  const r = t.reward || {};
  if (r.label) return esc(r.label);
  const bits = [];
  for (const c of t.reward_cards || []) bits.push(`${esc(c.name)} (${what(c)})`);
  const pick = t.choice_cards || [];
  if (pick.length) { const n = Math.min(r.choose?.count || 1, pick.length); bits.push(`your choice of ${n} from ${pick.length} cards`); }
  for (const x of r.random || []) bits.push(`${x.count > 1 ? `${x.count} random` : 'A random'} ${(x.kinds || []).map(k => esc(KIND_LABEL[k] || k)).join(' or ') || 'card'}${x.count > 1 ? 's' : ''}${x.prestige ? ` (${prestigeName(x.prestige)})` : ''}`);
  if (r.tokens) bits.push(`${tokens(r.tokens)} tokens`);
  return bits.join(' + ') || 'To be announced';
}

function timeLeft(at) {
  const ms = Date.parse(at) - Date.now();
  if (ms <= 0) return 'Ended';
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  return `${d ? `${d}d ` : ''}${d || h ? `${h}h ` : ''}${m}m left`;
}
const when = at => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });

export async function drawSbc(panel, ctx, isSuper) {
  if (isSuper !== undefined) S.sup = isSuper;
  isSuper = !!S.sup;
  if (S.view === 'build') { drawBuild(panel, ctx); return; }
  if (S.view === 'edit') { drawEdit(panel, ctx, isSuper); return; }
  panel.innerHTML = '<p class="muted">Loading the challenges…</p>';
  const { data, error } = await sb.rpc('card_sbc_list');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  const list = data || [];
  const w = window.innerWidth < 640 ? 64 : 80;

  const tierRow = (s, t) => {
    const open = (t.requirements || []).length > 0;
    const state = t.done ? '<span class="sbc-state done">Done</span>'
      : t.locked ? `<span class="sbc-state">Finish tier ${t.tier - 1} first</span>`
      : !open ? '<span class="sbc-state">Coming soon</span>'
      : !s.live ? '<span class="sbc-state">Not running</span>'
      : `<button class="tc-btn gold small" data-start="${esc(s.id)}|${t.tier}">Start</button>`;
    return `<li class="sbc-tier${t.done ? ' is-done' : ''}${t.locked ? ' is-locked' : ''}">
      <div class="sbc-tier-head"><b>Tier ${t.tier}${t.title && t.title !== `Tier ${t.tier}` ? `: ${esc(t.title)}` : ''}</b>${state}</div>
      ${t.blurb ? `<p class="small muted">${esc(t.blurb)}</p>` : ''}
      ${open ? `<p class="small"><span class="muted">Hand in:</span> ${t.requirements.map(r => esc(slotText(r))).join('; ')}</p>` : ''}
      <p class="small"><span class="muted">Reward:</span> ${rewardText(t)}</p>
      ${(t.reward_cards || []).length ? `<div class="sbc-rewards tc-still">${t.reward_cards.map(c => small(c, ctx, w)).join('')}</div>` : ''}
      ${(t.choice_cards || []).length > MANY ? `<p class="small muted">Pick any of ${t.choice_cards.length} players. A few of them:</p><div class="sbc-rewards tc-still">${t.choice_cards.filter((c, i, a) => i % Math.ceil(a.length / 3) === 0).slice(0, 3).map(c => small(c, ctx, w)).join('')}</div>`
        : (t.choice_cards || []).length ? `<p class="small muted">Pick ${Math.min(t.reward.choose?.count || 1, t.choice_cards.length)} of these:</p><div class="sbc-rewards tc-still">${t.choice_cards.map(c => small(c, ctx, w)).join('')}</div>` : ''}
    </li>`;
  };

  panel.innerHTML = `<div class="sbc">
    ${isSuper ? '<div class="sbc-admin"><button class="tc-btn small" data-new>New SBC</button></div>' : ''}
    ${list.length ? list.map(s => `<section class="sbc-card">
      <div class="sbc-head">
        <div><h2>${esc(s.title)}</h2>${s.blurb ? `<p class="muted small">${esc(s.blurb)}</p>` : ''}</div>
        <div class="sbc-time"><b data-left="${esc(s.ends_at)}">${s.live ? timeLeft(s.ends_at) : Date.parse(s.starts_at) > Date.now() ? `Starts ${when(s.starts_at)}` : 'Ended'}</b><span class="small muted">Ends ${when(s.ends_at)}</span></div>
      </div>
      <ol class="sbc-tiers">${s.tiers.map(t => tierRow(s, t)).join('')}</ol>
      ${isSuper ? `<button class="tc-btn small" data-edit="${esc(s.id)}">Edit</button>` : ''}
    </section>`).join('') : '<p class="muted">No challenges are running right now. Check back soon.</p>'}
  </div>`;

  panel.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', () => {
    const [id, tier] = b.dataset.start.split('|');
    S.sbc = list.find(s => s.id === id);
    S.tier = S.sbc.tiers.find(t => t.tier === Number(tier));
    S.view = 'build';
    S.slots = S.tier.requirements.map(() => []);
    S.at = 0;
    S.kind = '';
    S.choice = [];
    drawSbc(panel, ctx, isSuper);
  }));
  panel.querySelector('[data-new]')?.addEventListener('click', () => { S.view = 'edit'; S.sbc = null; drawSbc(panel, ctx, isSuper); });
  panel.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    S.view = 'edit';
    S.sbc = list.find(s => s.id === b.dataset.edit);
    drawSbc(panel, ctx, isSuper);
  }));
  clearInterval(tick);
  tick = setInterval(() => {
    if (!panel.isConnected) { clearInterval(tick); return; }
    panel.querySelectorAll('[data-left]').forEach(el => { if (!el.textContent.startsWith('Starts')) el.textContent = timeLeft(el.dataset.left); });
  }, 30000);
}
let tick = null;

// ------------------------------------------------------------ handing in

async function drawBuild(panel, ctx) {
  panel.innerHTML = '<p class="muted">Loading your cards…</p>';
  const { data, error } = await sb.rpc('card_trade_cards');
  if (error) { panel.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  S.mine = data || [];
  const phone = window.innerWidth < 640;
  const w = phone ? 92 : 110;
  const reqs = S.tier.requirements;

  const used = () => new Set(S.slots.flat());
  const byPull = new Map(S.mine.map(c => [c.pull, c]));

  // Fill the empty places with the cards you'd miss least: no prestige
  // first, then cards you have the most spare copies of.
  const autofill = () => {
    const copies = {};
    for (const c of S.mine) copies[c.id] = (copies[c.id] || 0) + 1;
    const taken = used();
    reqs.forEach((r, i) => {
      const need = (r.count || 1) - S.slots[i].length;
      if (need <= 0) return;
      const players = new Set(S.slots[i].map(p => byPull.get(p).player_slug));
      const pool = S.mine.filter(c => !taken.has(c.pull) && fits(r, c))
        .sort((a, b) => (a.prestige || 0) - (b.prestige || 0) || (b.print_run || 1e9) - (a.print_run || 1e9) || copies[b.id] - copies[a.id] || (a.serial || 0) - (b.serial || 0));
      for (const c of pool) {
        if (S.slots[i].length >= (r.count || 1)) break;
        if (r.different_players && players.has(c.player_slug)) continue;
        S.slots[i].push(c.pull);
        taken.add(c.pull);
        players.add(c.player_slug);
      }
    });
  };

  const render = () => {
    const r = reqs[S.at];
    const taken = used();
    const fitting = S.mine.filter(c => fits(r, c));
    const kinds = KINDS.slice().reverse().filter(k => fitting.some(c => c.kind === k));
    const k = kinds.includes(S.kind) ? S.kind : '';
    const shown = fitting.filter(c => !k || c.kind === k);
    const options = S.tier.choice_cards || [];
    const need = options.length ? Math.min(S.tier.reward.choose?.count || 1, options.length) : 0;
    const full = reqs.every((x, i) => S.slots[i].length === (x.count || 1)) && S.choice.length === need;
    const total = reqs.reduce((t, x) => t + (x.count || 1), 0);

    panel.innerHTML = `<div class="sbc sbc-build">
      <div class="tc-tbuild-head"><h3>${esc(S.sbc.title)}: Tier ${S.tier.tier}</h3><button class="tc-btn small" data-back>Back</button></div>
      <p class="small"><span class="muted">Reward:</span> ${rewardText(S.tier)}</p>
      <div class="sbc-slots" role="tablist">${reqs.map((x, i) => `<button role="tab" class="sbc-slot${i === S.at ? ' on' : ''}${S.slots[i].length === (x.count || 1) ? ' full' : ''}" aria-selected="${i === S.at}" data-slot="${i}">
        <b>${esc(slotText(x))}</b><span>${S.slots[i].length}/${x.count || 1}</span>
      </button>`).join('')}</div>
      ${S.slots[S.at].length ? `<div class="sbc-picked">${S.slots[S.at].map(p => {
        const c = byPull.get(p);
        return `<button class="sbc-chip" data-drop="${p}" aria-label="Take out ${esc(c.name)}">${esc(c.name)} <span class="muted">${what(c)}</span> ✕</button>`;
      }).join('')}</div>` : ''}
      <div class="sbc-tools">
        <button class="tc-btn small" data-auto>Fill for me</button>
        ${taken.size ? '<button class="tc-btn small" data-clear>Clear all</button>' : ''}
      </div>
      ${kinds.length > 1 ? `<div class="tc-filters">
        <button class="tc-filter${k ? '' : ' on'}" data-kind="">All<span>${fitting.length}</span></button>
        ${kinds.map(x => `<button class="tc-filter${k === x ? ' on' : ''}" data-kind="${x}">${esc(KIND_LABEL[x])}</button>`).join('')}
      </div>` : ''}
      ${shown.length ? `<div class="tc-tgrid tc-still">${shown.map(c => {
        const here = S.slots[S.at].includes(c.pull), elsewhere = !here && taken.has(c.pull);
        return `<div class="tc-slot${elsewhere ? ' sbc-used' : ''}">
          <button class="tc-reset tc-tpick${here ? ' on' : ''}" data-pick="${c.pull}" aria-pressed="${here}"${elsewhere ? ' disabled' : ''} aria-label="${esc(c.name)}, ${what(c)}">
            ${small(c, ctx, w)}${here ? '<span class="tc-count">✓</span>' : ''}
          </button>
          <div class="tc-meta"><b>${esc(c.name)}</b><span>${what(c)}</span></div>
        </div>`;
      }).join('')}</div>` : '<p class="muted">You have no cards that fit this slot. Free copies and cards on the market can\'t be handed in.</p>'}
      ${need ? `<h4 class="sbc-sub">Pick your reward${need > 1 ? `: ${need} cards` : ''} <span class="muted small">${S.choice.length}/${need}</span></h4>
      ${options.length > MANY ? `<label class="sbc-choose">Player <select data-choose-list><option value="">Choose a player</option>${options.map(c => `<option value="${c.option}"${S.choice.includes(c.option) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      ${S.choice.length ? `<div class="sbc-rewards">${small(options.find(c => c.option === S.choice[0]), ctx, w * 1.6)}</div>` : ''}` : `<div class="tc-tgrid tc-still">${options.map(c => {
        const on = S.choice.includes(c.option);
        return `<div class="tc-slot">
          <button class="tc-reset tc-tpick${on ? ' on' : ''}" data-choose="${c.option}" aria-pressed="${on}" aria-label="${esc(c.name)}, ${what(c)}">
            ${small(c, ctx, w)}${on ? '<span class="tc-count">✓</span>' : ''}
          </button>
          <div class="tc-meta"><b>${esc(c.name)}</b><span>${what(c)}</span></div>
        </div>`;
      }).join('')}</div>`}` : ''}
      <div class="tc-tsend">
        <p class="small">Cards you hand in are gone for good.</p>
        <button class="tc-btn gold" data-go${full ? '' : ' disabled'}>Hand in ${plural(total, 'card')}</button>
      </div>
    </div>`;

    const keep = fn => () => { const y = window.scrollY; fn(); render(); window.scrollTo(0, y); };
    panel.querySelector('[data-back]').addEventListener('click', () => { S.view = 'list'; drawSbc(panel, ctx); });
    panel.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('click', keep(() => { S.at = Number(b.dataset.slot); S.kind = ''; })));
    panel.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', keep(() => { S.kind = b.dataset.kind; })));
    panel.querySelectorAll('[data-drop]').forEach(b => b.addEventListener('click', keep(() => {
      S.slots[S.at] = S.slots[S.at].filter(p => p !== Number(b.dataset.drop));
    })));
    panel.querySelector('[data-auto]').addEventListener('click', keep(() => {
      autofill();
      if (!reqs.every((x, i) => S.slots[i].length === (x.count || 1))) toast('You don\'t have enough cards to fill every slot');
    }));
    panel.querySelector('[data-clear]')?.addEventListener('click', keep(() => { S.slots = reqs.map(() => []); }));
    panel.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', keep(() => {
      const p = Number(b.dataset.pick), c = byPull.get(p), slot = S.slots[S.at];
      if (slot.includes(p)) { S.slots[S.at] = slot.filter(x => x !== p); return; }
      if (r.different_players && slot.some(x => byPull.get(x).player_slug === c.player_slug)) { toast('This slot needs different players'); return; }
      if (slot.length >= (r.count || 1)) slot.shift();
      slot.push(p);
      // Move on to the next slot that still needs cards.
      if (slot.length === (r.count || 1)) {
        const next = reqs.findIndex((x, i) => S.slots[i].length < (x.count || 1));
        if (next >= 0) { S.at = next; S.kind = ''; }
      }
    })));
    panel.querySelector('[data-choose-list]')?.addEventListener('change', keep(() => {
      const v = panel.querySelector('[data-choose-list]').value;
      S.choice = v === '' ? [] : [Number(v)];
    }));
    panel.querySelectorAll('[data-choose]').forEach(b => b.addEventListener('click', keep(() => {
      const o = Number(b.dataset.choose);
      if (S.choice.includes(o)) S.choice = S.choice.filter(x => x !== o);
      else { if (S.choice.length >= need) S.choice.shift(); S.choice.push(o); }
    })));
    panel.querySelector('[data-go]').addEventListener('click', e => confirmHandIn(panel, ctx, e.currentTarget, total));
  };
  render();
}

function confirmHandIn(panel, ctx, btn, total) {
  const box = document.createElement('div');
  box.className = 'sbc-confirm';
  const chosen = (S.tier.choice_cards || []).filter(c => S.choice.includes(c.option)).map(c => `${esc(c.name)} (${what(c)})`);
  box.innerHTML = `<p>Hand in ${plural(total, 'card')} for <b>${rewardText(S.tier)}</b>?${chosen.length ? ` You picked ${chosen.join(', ')}.` : ''} You won't get them back.</p>
    <div><button class="tc-btn gold small" data-yes>Hand in</button> <button class="tc-btn small" data-no>Cancel</button></div>`;
  btn.replaceWith(box);
  box.querySelector('[data-no]').addEventListener('click', () => box.replaceWith(btn));
  box.querySelector('[data-yes]').addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    const { data: r, error } = await sb.rpc('card_sbc_submit', { p_sbc: S.sbc.id, p_tier: S.tier.tier, p_slots: S.slots, p_choice: S.choice });
    if (error) { toast(error.message); box.replaceWith(btn); return; }
    updateBalance();
    showReward(panel, ctx, r);
  });
}

function showReward(panel, ctx, r) {
  const w = window.innerWidth < 640 ? 150 : 200;
  panel.innerHTML = `<div class="sbc sbc-done">
    <h3>Tier ${S.tier.tier} done</h3>
    ${(r.cards || []).length ? `<div class="sbc-rewards big">${r.cards.map(c => `<div>${small(c, ctx, w)}<p class="small"><b>${esc(c.name)}</b><br>${what(c)}</p></div>`).join('')}</div>` : ''}
    ${r.tokens ? `<p>+${tokens(r.tokens)} tokens</p>` : ''}
    <button class="tc-btn gold" data-back>Back to challenges</button>
  </div>`;
  panel.querySelector('[data-back]').addEventListener('click', () => { S.view = 'list'; drawSbc(panel, ctx); });
}

// ------------------------------------------------------------ super admin

// Requirements and rewards are edited as JSON: every option is listed in the
// help text, and it keeps the form short.
function drawEdit(panel, ctx, isSuper) {
  if (!isSuper) { S.view = 'list'; drawSbc(panel, ctx, isSuper); return; }
  const s = S.sbc || { title: '', blurb: '', starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 3 * 86400000).toISOString(), tiers: [{ tier: 1, title: 'Tier 1', blurb: '', requirements: [], reward: {} }] };
  const local = at => { const d = new Date(at); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  const tierBox = t => `<fieldset class="sbc-edit-tier" data-tier="${t.tier}">
    <legend>Tier ${t.tier}</legend>
    <label>Title <input data-f="title" value="${esc(t.title || '')}"></label>
    <label>Blurb <input data-f="blurb" value="${esc(t.blurb || '')}"></label>
    <label>Hand in (JSON list of slots) <textarea data-f="requirements" rows="5" spellcheck="false">${esc(JSON.stringify(t.requirements || [], null, 1))}</textarea></label>
    <label>Reward (JSON) <textarea data-f="reward" rows="3" spellcheck="false">${esc(JSON.stringify(t.reward || {}, null, 1))}</textarea></label>
  </fieldset>`;
  panel.innerHTML = `<div class="sbc sbc-edit">
    <div class="tc-tbuild-head"><h3>${S.sbc ? 'Edit SBC' : 'New SBC'}</h3><button class="tc-btn small" data-back>Back</button></div>
    <label>Title <input data-title value="${esc(s.title)}"></label>
    <label>Blurb <input data-blurb value="${esc(s.blurb || '')}"></label>
    <div class="sbc-edit-dates">
      <label>Starts <input type="datetime-local" data-starts value="${local(s.starts_at)}"></label>
      <label>Ends <input type="datetime-local" data-ends value="${local(s.ends_at)}"></label>
    </div>
    <div data-tiers>${s.tiers.map(tierBox).join('')}</div>
    <div class="sbc-tools"><button class="tc-btn small" data-add>Add a tier</button><button class="tc-btn small" data-remove>Remove the last tier</button></div>
    <details class="small"><summary>What can go in a slot or a reward?</summary>
      <p>A slot: <code>{"label": "3 Holo cards", "count": 3, "kinds": ["holo"], "prestige": 1, "min_prestige": 1, "max_prestige": 2, "players": ["slug"], "cards": ["card id"], "season": 2, "numbered": true, "different_players": true}</code>. Leave out anything you don't need. Prestige: 0 normal, 1 Prestige I, 2 Prestige II.</p>
      <p>A reward: <code>{"label": "...", "tokens": 500, "cards": ["card id", {"card": "card id", "prestige": 2}], "choose": {"count": 1, "from": ["card id", {"card": "card id", "prestige": 1}]}, "random": [{"kinds": ["legend"], "count": 1, "prestige": 0}]}</code>. A reward card can be inactive, so it only comes from the SBC.</p>
      <p>Kinds: ${KINDS.map(k => `<code>${k}</code>`).join(' ')}</p>
    </details>
    <div class="sbc-tools">
      <button class="tc-btn gold" data-save>Save</button>
      ${S.sbc ? '<button class="tc-btn small" data-del>Delete this SBC</button>' : ''}
    </div>
  </div>`;
  const tiersEl = panel.querySelector('[data-tiers]');
  panel.querySelector('[data-back]').addEventListener('click', () => { S.view = 'list'; drawSbc(panel, ctx, isSuper); });
  panel.querySelector('[data-add]').addEventListener('click', () => {
    const n = tiersEl.children.length + 1;
    tiersEl.insertAdjacentHTML('beforeend', tierBox({ tier: n, title: `Tier ${n}`, requirements: [], reward: {} }));
  });
  panel.querySelector('[data-remove]').addEventListener('click', () => { if (tiersEl.children.length > 1) tiersEl.lastElementChild.remove(); });
  panel.querySelector('[data-save]').addEventListener('click', async e => {
    let tiers;
    try {
      tiers = [...tiersEl.children].map(f => ({
        tier: Number(f.dataset.tier),
        title: f.querySelector('[data-f="title"]').value,
        blurb: f.querySelector('[data-f="blurb"]').value,
        requirements: JSON.parse(f.querySelector('[data-f="requirements"]').value || '[]'),
        reward: JSON.parse(f.querySelector('[data-f="reward"]').value || '{}'),
      }));
    } catch (err) { toast(`That JSON isn't right: ${err.message}`); return; }
    const b = e.currentTarget;
    b.disabled = true;
    const v = sel => panel.querySelector(sel).value;
    const { error } = await sb.rpc('super_sbc_save', {
      p_id: S.sbc?.id || null, p_title: v('[data-title]'), p_blurb: v('[data-blurb]'),
      p_starts: new Date(v('[data-starts]')).toISOString(), p_ends: new Date(v('[data-ends]')).toISOString(), p_tiers: tiers,
    });
    b.disabled = false;
    if (error) { toast(error.message); return; }
    toast('Saved', false);
    S.view = 'list';
    drawSbc(panel, ctx, isSuper);
  });
  panel.querySelector('[data-del]')?.addEventListener('click', e => {
    const b = e.currentTarget;
    if (b.dataset.sure) {
      sb.rpc('super_sbc_delete', { p_id: S.sbc.id }).then(({ error }) => {
        if (error) { toast(error.message); return; }
        S.view = 'list';
        drawSbc(panel, ctx, isSuper);
      });
      return;
    }
    b.dataset.sure = '1';
    b.textContent = 'Tap again to delete it for good';
  });
}
