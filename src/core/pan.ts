// Pan and zoom shared by every view that is a surface: images, boards, maps, molecules in 2D.
import type { Mounted } from './host.ts';

/** Wheel and pinch zoom to the pointer, drag to pan, double click between fit and actual size. draw() gets scale and offset in CSS pixels. */
export class Pan {
  s = 1; x = 0; y = 0; fit = 1; moved = false; private raf = 0; private pts = new Map<number, [number, number]>(); private ro: ResizeObserver; private anim = 0;
  readonly host: HTMLElement; readonly w: number; readonly h: number; readonly draw: () => void; readonly pad: number; readonly max: number;
  constructor(host: HTMLElement, w: number, h: number, draw: () => void, pad = 0, max = 64) {
    this.host = host; this.w = w; this.h = h; this.draw = draw; this.pad = pad; this.max = max; host.style.touchAction = 'none';
    host.addEventListener('wheel', this.wheel, { passive: false }); host.addEventListener('pointerdown', this.down); host.addEventListener('pointermove', this.move); host.addEventListener('pointerup', this.up); host.addEventListener('pointercancel', this.up); host.addEventListener('dblclick', this.dbl);
    let g = 1; host.addEventListener('gesturestart', e => { e.preventDefault(); g = 1; }); host.addEventListener('gesturechange', e => { e.preventDefault(); const x = e as unknown as { scale: number; clientX: number; clientY: number }; this.at(x.clientX, x.clientY, x.scale / g); g = x.scale; });   // trackpad pinch in Safari and the Mac app
    this.ro = new ResizeObserver(() => { const was = this.fit; this.fit = this.best(); if (!this.moved || !was) this.center(this.fit); else this.redraw(); }); this.ro.observe(host);
  }
  best() { const h = this.host; return Math.min((h.clientWidth - this.pad * 2) / this.w, (h.clientHeight - this.pad * 2) / this.h) || 1; }   // not the rectangle on screen: that is smaller while a new file settles in
  center(s: number) { const h = this.host; this.s = s; this.x = (h.clientWidth - this.w * s) / 2; this.y = (h.clientHeight - this.h * s) / 2; this.redraw(); }
  redraw() { this.host.dataset.pan = this.w * this.s > this.host.clientWidth + 1 ? '1' : '0'; /* can it move sideways: if not, a swipe goes to the next file */ cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.draw()); }
  at(cx: number, cy: number, k: number) { const r = this.host.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, n = Math.min(Math.max(this.s * k, Math.min(this.fit, 1) * .5), Math.max(this.max, this.fit)); this.x = px - (px - this.x) * n / this.s; this.y = py - (py - this.y) * n / this.s; this.s = n; this.moved = Math.abs(n / this.fit - 1) > .01; this.keep(r); this.redraw(); }
  /** Content smaller than the window stays centred; larger content cannot be lost. */
  private keep(r: DOMRect) { const w = this.w * this.s, h = this.h * this.s; this.x = w <= r.width ? (r.width - w) / 2 : Math.min(this.pad, Math.max(r.width - w - this.pad, this.x)); this.y = h <= r.height ? (r.height - h) / 2 : Math.min(this.pad, Math.max(r.height - h - this.pad, this.y)); }
  to(s: number, cx?: number, cy?: number) { const r = this.host.getBoundingClientRect(), a = this.s, t0 = performance.now(), X = cx ?? r.left + r.width / 2, Y = cy ?? r.top + r.height / 2; cancelAnimationFrame(this.anim); const step = () => { const t = Math.min(1, (performance.now() - t0) / 320), e = 1 - (1 - t) ** 4, want = a * (s / a) ** e; this.at(X, Y, want / this.s); if (t < 1) this.anim = requestAnimationFrame(step); }; step(); }
  zoom: NonNullable<Mounted['zoom']> = by => this.to(by === 'fit' ? this.fit : by === 'actual' ? 1 : this.s * by);
  private wheel = (e: WheelEvent) => { e.preventDefault(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)); if (e.ctrlKey || e.metaKey || mouse) this.at(e.clientX, e.clientY, Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 20 : 1))) * (mouse ? .004 : .012))); else { this.x -= e.deltaX; this.y -= e.deltaY; this.moved = true; this.keep(this.host.getBoundingClientRect()); this.redraw(); } };
  private down = (e: PointerEvent) => { if (e.button) return; this.host.setPointerCapture(e.pointerId); this.pts.set(e.pointerId, [e.clientX, e.clientY]); };
  private move = (e: PointerEvent) => {
    const p = this.pts.get(e.pointerId); if (!p) return;
    if (this.pts.size === 1) { this.x += e.clientX - p[0]; this.y += e.clientY - p[1]; this.moved = true; this.keep(this.host.getBoundingClientRect()); this.redraw(); }
    else { const o = [...this.pts].find(([i]) => i !== e.pointerId)![1], a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]); if (a) this.at((e.clientX + o[0]) / 2, (e.clientY + o[1]) / 2, b / a); }
    this.pts.set(e.pointerId, [e.clientX, e.clientY]);
  };
  private up = (e: PointerEvent) => { this.pts.delete(e.pointerId); };
  private dbl = (e: MouseEvent) => this.to(Math.abs(this.s / this.fit - 1) < .02 ? (this.fit < 1 ? 1 : this.fit * 2.5) : this.fit, e.clientX, e.clientY);
  dispose() { this.ro.disconnect(); cancelAnimationFrame(this.raf); cancelAnimationFrame(this.anim); }
}
