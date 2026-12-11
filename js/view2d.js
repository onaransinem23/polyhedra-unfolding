// Interactive 2D view of the net: pan (drag), zoom (wheel, about the cursor), hover to identify faces.
import { drawNet, buildPrimitives } from './netdraw.js';

export class View2D {
  constructor(canvas, onHover) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onHover = onHover;
    this.net = null;
    this.view = { s: 100, ox: 0, oy: 0 };
    this.hover = -1;
    new ResizeObserver(() => this.resize()).observe(canvas);

    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ox: this.view.ox, oy: this.view.oy }; canvas.setPointerCapture(e.pointerId); canvas.classList.add('dragging'); });
    canvas.addEventListener('pointerup', () => { drag = null; canvas.classList.remove('dragging'); });
    canvas.addEventListener('pointermove', (e) => {
      if (drag) {
        this.view.ox = drag.ox + (e.clientX - drag.x);
        this.view.oy = drag.oy + (e.clientY - drag.y);
        this.draw();
      } else this.updateHover(e);
    });
    canvas.addEventListener('pointerleave', () => { if (this.hover !== -1) { this.hover = -1; this.onHover?.(-1); this.draw(); } });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.exp(-e.deltaY * 0.0015);
      this.view.ox = mx - (mx - this.view.ox) * k;
      this.view.oy = my - (my - this.view.oy) * k;
      this.view.s *= k;
      this.draw();
    }, { passive: false });
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    if (!this.fitted) this.fit(); else this.draw();
  }

  setNet(net, refit) {
    this.net = net;
    if (refit || !this.fitted) this.fit(); else this.draw();
  }

  fit() {
    if (!this.net) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const b = buildPrimitives(this.net).bounds;
    const s = 0.92 * Math.min(w / Math.max(b.w, 1e-9), h / Math.max(b.h, 1e-9));
    this.view = { s, ox: w / 2 - (b.x0 + b.w / 2) * s, oy: h / 2 - (b.y0 + b.h / 2) * s };
    this.fitted = true;
    this.draw();
  }

  updateHover(e) {
    if (!this.net) return;
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left - this.view.ox) / this.view.s, y = (e.clientY - r.top - this.view.oy) / this.view.s;
    let found = -1;
    // topmost = last drawn
    for (let i = this.net.polys.length - 1; i >= 0; i--) if (contains(this.net.polys[i], x, y)) { found = i; break; }
    if (found !== this.hover) { this.hover = found; this.onHover?.(found); this.draw(); }
  }

  draw() {
    const { ctx, canvas } = this;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.net) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawNet(ctx, this.net, this.view.s, this.view.ox, this.view.oy, this.hover, 1);
  }
}

function contains(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
