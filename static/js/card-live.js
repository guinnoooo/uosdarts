// Live cards: cards whose faces keep moving wherever they're shown, in a
// pack, the collection grid, the market or the card viewer.
//
// A card face marks a moving part with data-live="<effect>". Whenever such a
// part appears on a page it's started by its effect below, and it's paused
// while it's off screen so a full collection stays light. Effects run in
// script (the Web Animations API, or a video's own play()), so the rules
// that freeze CSS animations in grids of still cards don't stop them.
//
// To add one (a video card, say), add an effect: it gets the element and
// returns { play(), pause() }.

const EFFECTS = {
  // Falling snow (a Snow Globe, the Christmas tree's window). Each flake is
  // a child with data-fall="<seconds>,<delay>[,<from>,<to>]" and falls from
  // <from>px to <to>px below its spot (-60 to 260 if not given), over and
  // over.
  snow(el) {
    const anims = [...el.querySelectorAll('[data-fall]')].map(f => {
      const [dur, delay, from = -60, to = 260] = f.dataset.fall.split(',').map(Number);
      const a = f.animate(
        [{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
        { duration: dur * 1000, iterations: Infinity, easing: 'linear' });
      a.currentTime = Math.abs(delay || 0) * 1000;
      return a;
    });
    return {
      play: () => anims.forEach(a => a.play()),
      pause: () => anims.forEach(a => a.pause()),
    };
  },

  // A looping, silent video on a card face: <video data-live="video" muted
  // loop playsinline preload="metadata" src="…">.
  video(el) {
    el.muted = true;
    el.loop = true;
    el.playsInline = true;
    return {
      play: () => { el.play().catch(() => {}); },
      pause: () => el.pause(),
    };
  },
};

const running = new WeakMap();

const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  for (const e of entries) {
    const fx = running.get(e.target);
    if (fx) e.isIntersecting ? fx.play() : fx.pause();
  }
}, { rootMargin: '100px' });

function start(el) {
  if (running.has(el)) return;
  const make = EFFECTS[el.dataset.live];
  if (!make) return;
  const fx = make(el);
  running.set(el, fx);
  if (seen) { fx.pause(); seen.observe(el); } else fx.play();
}

function scan(root) {
  if (root.matches?.('[data-live]')) start(root);
  root.querySelectorAll?.('[data-live]').forEach(start);
}

if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const watch = () => {
    scan(document.body);
    new MutationObserver(list => {
      for (const m of list) {
        m.addedNodes.forEach(n => { if (n.nodeType === 1) scan(n); });
        // A card taken off the page stops being watched.
        if (seen) m.removedNodes.forEach(n => {
          if (n.nodeType !== 1) return;
          [...(n.matches('[data-live]') ? [n] : []), ...n.querySelectorAll('[data-live]')].forEach(x => { if (!x.isConnected) seen.unobserve(x); });
        });
      }
    }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
}
