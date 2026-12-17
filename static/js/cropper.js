// Crop a picture before it goes up: the picture fills a frame of the given
// shape; drag to move it, pinch, scroll or use the slider to zoom. Resolves
// to a JPEG of out[0] x out[1], or null if cancelled.

import { esc } from './db.js';

export function cropImage(file, { aspect = 1, out = [600, 600], round = false, title = 'Crop' } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(img.src); reject(new Error('Couldn\'t read that photo')); };
    img.onload = () => open(img);
    img.src = URL.createObjectURL(file);

    function open(img) {
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const fw = Math.min(window.innerWidth - 48, aspect > 1.5 ? 640 : 360);
      const fh = Math.round(fw / aspect);
      const min = Math.max(fw / iw, fh / ih);
      let s = min, x = (fw - iw * s) / 2, y = (fh - ih * s) / 2;

      const back = document.createElement('div');
      back.className = 'crop-back';
      back.innerHTML = `<div class="crop-box" role="dialog" aria-label="${esc(title)}">
          <h2>${esc(title)}</h2>
          <div class="crop-frame${round ? ' round' : ''}" style="width:${fw}px;height:${fh}px"></div>
          <input type="range" class="crop-zoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom">
          <div class="crop-btns"><button type="button" class="link" data-crop="no">Cancel</button>
            <button type="button" class="primary" data-crop="yes">Use photo</button></div>
        </div>`;
      const frame = back.querySelector('.crop-frame');
      const zoom = back.querySelector('.crop-zoom');
      img.className = 'crop-img';
      img.draggable = false;
      frame.append(img);
      document.body.append(back);

      const clamp = () => {
        x = Math.min(0, Math.max(fw - iw * s, x));
        y = Math.min(0, Math.max(fh - ih * s, y));
      };
      const draw = () => {
        clamp();
        img.style.width = `${iw * s}px`;
        img.style.transform = `translate(${x}px, ${y}px)`;
      };
      // Zoom keeping the point (cx, cy) in the frame where it is.
      const zoomTo = (ns, cx = fw / 2, cy = fh / 2) => {
        ns = Math.min(min * 4, Math.max(min, ns));
        x = cx - (cx - x) * ns / s;
        y = cy - (cy - y) * ns / s;
        s = ns;
        zoom.value = String(s / min);
        draw();
      };
      draw();

      const pts = new Map();
      let pinch = null;
      frame.addEventListener('pointerdown', e => {
        frame.setPointerCapture(e.pointerId);
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) {
          const [a, b] = [...pts.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s };
        }
      });
      frame.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2 && pinch) {
          const [a, b] = [...pts.values()];
          const r = frame.getBoundingClientRect();
          zoomTo(pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        } else if (pts.size === 1) {
          x += dx; y += dy;
          draw();
        }
      });
      const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
      frame.addEventListener('pointerup', up);
      frame.addEventListener('pointercancel', up);
      frame.addEventListener('wheel', e => {
        e.preventDefault();
        const r = frame.getBoundingClientRect();
        zoomTo(s * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      zoom.addEventListener('input', () => zoomTo(min * Number(zoom.value)));

      const done = blob => {
        back.remove();
        URL.revokeObjectURL(img.src);
        resolve(blob);
      };
      const esc_ = e => { if (e.key === 'Escape') { removeEventListener('keydown', esc_); done(null); } };
      addEventListener('keydown', esc_);
      back.addEventListener('click', e => {
        const b = e.target.closest('[data-crop]');
        if (!b) return;
        removeEventListener('keydown', esc_);
        if (b.dataset.crop === 'no') { done(null); return; }
        const c = document.createElement('canvas');
        [c.width, c.height] = out;
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, -x / s, -y / s, fw / s, fh / s, 0, 0, c.width, c.height);
        b.disabled = true;
        c.toBlob(bl => (bl ? done(bl) : reject(new Error('Couldn\'t read that photo'))), 'image/jpeg', 0.9);
      });
    }
  });
}
