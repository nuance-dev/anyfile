// Moving over a map: drag with a little glide, wheel and pinch to the pointer, flights between places.
import type { Eye } from './map-shapes.ts';

export interface Limits { min(): number; max: number; box: [number, number, number, number] | null }   // box null: the round world, sideways without end
const calm = matchMedia('(prefers-reduced-motion: reduce)');
export class Camera {
  x = .5; y = .5; s = 1; w = 1; h = 1; touched = false; private raf = 0; private pts = new Map<number, [number, number]>(); private trail: [number, number, number][] = []; private off = new AbortController();
  readonly host: HTMLElement; readonly lim: Limits; readonly on: (zoomed: boolean) => void; dragging = false; home: () => [number, number, number];
  constructor(host: HTMLElement, lim: Limits, home: () => [number, number, number], on: (zoomed: boolean) => void) {
    this.host = host; this.lim = lim; this.home = home; this.on = on; host.style.touchAction = 'none'; const o = { signal: this.off.signal }, at = (e: { clientX: number; clientY: number }) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
    host.addEventListener('wheel', e => { e.preventDefault(); this.stop(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)); if (e.ctrlKey || e.metaKey) this.by(...at(e), Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .012)); else if (mouse) this.fly(...this.toward(...at(e), Math.exp(-Math.sign(e.deltaY) * .55)), 200); else { this.x += e.deltaX / this.s; this.y += e.deltaY / this.s; this.set(false); } }, { ...o, passive: false });
    host.addEventListener('pointerdown', e => { if (e.button || (e.target as Element).closest('.map-card')) return; this.stop(); host.setPointerCapture(e.pointerId); this.pts.set(e.pointerId, [e.clientX, e.clientY]); this.trail = []; }, o);
    host.addEventListener('pointermove', e => {
      const p = this.pts.get(e.pointerId); if (!p) return; const other = [...this.pts].find(([i]) => i !== e.pointerId)?.[1];
      if (!other) { this.dragging = true; this.x -= (e.clientX - p[0]) / this.s; this.y -= (e.clientY - p[1]) / this.s; this.trail.push([e.timeStamp, e.clientX, e.clientY]); if (this.trail.length > 6) this.trail.shift(); this.set(false); }
      else { const a = Math.hypot(p[0] - other[0], p[1] - other[1]), b = Math.hypot(e.clientX - other[0], e.clientY - other[1]); if (a && b) this.by(...at({ clientX: (e.clientX + other[0]) / 2, clientY: (e.clientY + other[1]) / 2 }), b / a); this.trail = []; }
      this.pts.set(e.pointerId, [e.clientX, e.clientY]);
    }, o);
    const up = (e: PointerEvent) => { if (!this.pts.delete(e.pointerId) || this.pts.size) return; this.dragging = false; const [a, b] = [this.trail[0], this.trail.at(-1)]; if (!a || !b || e.timeStamp - b[0] > 60 || b[0] - a[0] < 8 || calm.matches) return; let vx = (b[1] - a[1]) / (b[0] - a[0]), vy = (b[2] - a[2]) / (b[0] - a[0]), t = performance.now(); if (Math.hypot(vx, vy) < .15) return; const glide = () => { const now = performance.now(), d = Math.min(40, now - t), f = Math.exp(-d / 260); t = now; this.x -= vx * d / this.s; this.y -= vy * d / this.s; vx *= f; vy *= f; this.set(false); if (Math.hypot(vx, vy) > .02) this.raf = requestAnimationFrame(glide); }; this.raf = requestAnimationFrame(glide); };
    host.addEventListener('pointerup', up, o); host.addEventListener('pointercancel', up, o);
    host.addEventListener('dblclick', e => { if (!(e.target as Element).closest('.map-card')) this.fly(...this.toward(...at(e), e.shiftKey || e.altKey ? .4 : 2.5), 420); }, o);
    let g = 1; host.addEventListener('gesturestart', e => { e.preventDefault(); this.stop(); g = 1; }, o); host.addEventListener('gesturechange', e => { e.preventDefault(); const q = e as unknown as { scale: number; clientX: number; clientY: number }; this.by(...at(q), q.scale / g); g = q.scale; }, o);   // trackpad pinch in Safari and the Mac app
  }
  get eye(): Eye { return { x: this.x - this.w / 2 / this.s, y: this.y - this.h / 2 / this.s, s: this.s, w: this.w, h: this.h }; }
  size(w: number, h: number) { this.w = w; this.h = h; if (!this.touched) [this.x, this.y, this.s] = this.home(); this.set(false, this.touched); }
  private clamp(s: number) { return Math.max(this.lim.min(), Math.min(this.lim.max, s)); }
  private set(zoomed: boolean, touched = true) { const b = this.lim.box; this.touched = touched; this.s = this.clamp(this.s); if (b) { const mx = this.w / this.s * .4, my = this.h / this.s * .4; this.x = Math.max(b[0] - mx, Math.min(b[2] + mx, this.x)); this.y = Math.max(b[1] - my, Math.min(b[3] + my, this.y)); } else { const half = Math.min(.5, this.h / 2 / this.s); this.y = Math.max(half, Math.min(1 - half, this.y)); } this.on(zoomed); }
  private toward(px: number, py: number, k: number): [number, number, number] { const s = this.clamp(this.s * k), dx = px - this.w / 2, dy = py - this.h / 2; return [this.x + dx / this.s - dx / s, this.y + dy / this.s - dy / s, s]; }
  by(px: number, py: number, k: number) { [this.x, this.y, this.s] = this.toward(px, py, k); this.set(true); }
  stop() { cancelAnimationFrame(this.raf); }
  /** Scale moves evenly to the eye, and the centre follows it, so a zoom keeps its fixed point. */
  fly(x: number, y: number, s: number, ms = 600, touched = true) {
    this.stop(); s = this.clamp(s); const a = { x: this.x, y: this.y, s: this.s }, t0 = performance.now(), same = Math.abs(Math.log(s / a.s)) < .02; if (calm.matches) ms = 1;
    const step = () => { const t = Math.min(1, (performance.now() - t0) / ms), e = 1 - (1 - t) ** 4; this.s = a.s * (s / a.s) ** e; const f = same ? e : (1 / a.s - 1 / this.s) / (1 / a.s - 1 / s); this.x = a.x + (x - a.x) * f; this.y = a.y + (y - a.y) * f; this.set(!same, touched || t < 1); if (t < 1) this.raf = requestAnimationFrame(step); }; step();
  }
  zoom = (by: number | 'fit' | 'actual') => by === 'fit' ? this.fly(...this.home(), 600, false) : by === 'actual' ? undefined : this.fly(...this.toward(this.w / 2, this.h / 2, by * by), 320);
  dispose() { this.off.abort(); this.stop(); }
}
