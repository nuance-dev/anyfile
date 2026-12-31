// The hand on the canvas. Nothing is ever locked in place: you can push the drawing anywhere as long as a corner of it stays in sight.
export interface Box { x: number; y: number; w: number; h: number }
export interface Shot { s: number; x: number; y: number }   // screen = world * s + offset, in CSS pixels
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Camera {
  s = 1; x = 0; y = 0; vw = 0; vh = 0; home = true; flying = false; box: Box = { x: 0, y: 0, w: 1, h: 1 }; pads: [number, number] = [32, 32];
  private raf = 0; private anim = 0; private pts = new Map<number, [number, number]>(); private speed: [number, number, number] = [0, 0, 0]; private ro: ResizeObserver; private off = new AbortController();
  readonly host: HTMLElement; private readonly draw: () => void; private readonly dbl: (x: number, y: number) => void;
  constructor(host: HTMLElement, draw: () => void, dbl: (x: number, y: number) => void) {
    this.host = host; this.draw = draw; this.dbl = dbl; host.style.touchAction = 'none'; this.size();
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void) => host.addEventListener(t, f as EventListener, { passive: false, signal: this.off.signal });
    on('wheel', this.wheel); on('pointerdown', this.down); on('pointermove', this.move); on('pointerup', this.up); on('pointercancel', this.up); on('dblclick', e => this.dbl(...this.spot(e)));
    // A trackpad pinch in Safari and the Mac app
    let g = 1; for (const t of ['gesturestart', 'gesturechange', 'gestureend']) host.addEventListener(t, e => { e.preventDefault(); const p = e as unknown as { scale: number; clientX: number; clientY: number }; if (t === 'gesturestart') { this.stop(); g = 1; } else if (t === 'gesturechange') { this.at(...this.spot(p), p.scale / g); g = p.scale; } }, { passive: false, signal: this.off.signal });
    this.ro = new ResizeObserver(() => { const w = this.vw, h = this.vh; this.size(); if (this.vw === w && this.vh === h) return; if (this.home) this.set(this.fit()); else { this.x += (this.vw - w) / 2; this.y += (this.vh - h) / 2; this.keep(); this.ask(); } }); this.ro.observe(host);
  }
  private size() { this.vw = this.host.clientWidth; this.vh = this.host.clientHeight; }
  spot(e: { clientX: number; clientY: number }): [number, number] { const r = this.host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  /** Where the camera has to stand to see the whole of a box. */
  fit(b = this.box, pad = this.pads, most = Infinity): Shot { const small = this.vw < 600 ? .5 : 1, px = pad[0] * small, py = pad[1] * small, s = Math.min(Math.max(1, this.vw - 2 * px) / b.w, Math.max(1, this.vh - 2 * py) / b.h, most) || 1; return { s, x: (this.vw - b.w * s) / 2 - b.x * s, y: (this.vh - b.h * s) / 2 - b.y * s }; }
  get least() { return this.fit().s * .25; }
  /** Far enough in for the finest line, not so far that numbers lose their precision. */
  get most() { const f = this.fit().s; return Math.max(f * 16, Math.min(Math.max(64, f * 256), 8e6 / Math.max(this.box.w, this.box.h))); }
  ask() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.draw()); }
  set(c: Shot) { this.s = c.s; this.x = c.x; this.y = c.y; this.check(); this.ask(); }
  private check() { const f = this.fit(); this.home = Math.abs(this.s / f.s - 1) < .002 && Math.abs(this.x - f.x) < 1.5 && Math.abs(this.y - f.y) < 1.5; }
  private keep() { const b = this.box, m = Math.min(96, this.vw / 4), n = Math.min(96, this.vh / 4); this.x = clamp(this.x, m - (b.x + b.w) * this.s, this.vw - m - b.x * this.s); this.y = clamp(this.y, n - (b.y + b.h) * this.s, this.vh - n - b.y * this.s); this.check(); }
  at(px: number, py: number, k: number) { const n = clamp(this.s * k, this.least, this.most), r = n / this.s; this.x = px - (px - this.x) * r; this.y = py - (py - this.y) * r; this.s = n; this.keep(); this.ask(); }
  by(dx: number, dy: number) { this.x += dx; this.y += dy; this.keep(); this.ask(); }
  stop() { cancelAnimationFrame(this.anim); this.flying = false; }
  /** One straight move: the point that is still at both ends stays still all the way. */
  fly(c: Shot, ms = 460) {
    this.stop(); if (calm.matches) return this.set(c); const a = { s: this.s, x: this.x, y: this.y }, t0 = performance.now(), zoom = Math.abs(c.s / a.s - 1) > 1e-4; this.flying = true;
    const step = (now: number) => { const t = clamp((now - t0) / ms, 0, 1), e = 1 - (1 - t) ** 4, s = zoom ? a.s * (c.s / a.s) ** e : a.s, q = zoom ? (s - a.s) / (c.s - a.s) : e; this.s = s; this.x = a.x + (c.x - a.x) * q; this.y = a.y + (c.y - a.y) * q; if (t >= 1) { this.flying = false; this.set(c); } else this.anim = requestAnimationFrame(step); this.check(); this.draw(); };
    this.anim = requestAnimationFrame(step);
  }
  to(s: number, px = this.vw / 2, py = this.vh / 2) { const n = clamp(s, this.least, this.most), r = n / this.s; this.fly({ s: n, x: px - (px - this.x) * r, y: py - (py - this.y) * r }, 320); }
  private wheel = (e: WheelEvent) => {
    e.preventDefault(); this.stop(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)), d = e.deltaY * (e.deltaMode === 1 ? 20 : 1);
    if (e.ctrlKey || e.metaKey || (mouse && !e.shiftKey)) this.at(...this.spot(e), Math.exp(-clamp(d, -60, 60) * (mouse ? .004 : .012))); else if (e.shiftKey && !e.deltaX) this.by(-d, 0); else this.by(-e.deltaX, -e.deltaY);
  };
  private down = (e: PointerEvent) => { if (e.button > 1) return; this.stop(); try { this.host.setPointerCapture(e.pointerId); } catch { /* already gone */ } this.pts.set(e.pointerId, this.spot(e)); this.speed = [0, 0, e.timeStamp]; };
  private move = (e: PointerEvent) => {
    const p = this.pts.get(e.pointerId); if (!p) return; const n = this.spot(e), dx = n[0] - p[0], dy = n[1] - p[1]; if (!dx && !dy) return;
    if (this.pts.size === 1) { this.by(dx, dy); const dt = Math.max(1, e.timeStamp - this.speed[2]), k = Math.min(1, dt / 40); this.speed = [this.speed[0] * (1 - k) + dx / dt * k, this.speed[1] * (1 - k) + dy / dt * k, e.timeStamp]; this.host.style.cursor = 'grabbing'; }
    else { const o = [...this.pts].find(([i]) => i !== e.pointerId)![1], a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(n[0] - o[0], n[1] - o[1]); this.x += dx / 2; this.y += dy / 2; if (a) this.at((n[0] + o[0]) / 2, (n[1] + o[1]) / 2, b / a); this.speed = [0, 0, e.timeStamp]; }
    this.pts.set(e.pointerId, n);
  };
  private up = (e: PointerEvent) => {
    if (!this.pts.delete(e.pointerId)) return; this.host.style.cursor = ''; let [vx, vy, t] = this.speed; if (this.pts.size || e.pointerType !== 'touch' || calm.matches || e.timeStamp - t > 60 || Math.hypot(vx, vy) < .15) return;
    t = performance.now(); const glide = (now: number) => { const dt = Math.min(40, now - t), k = Math.exp(-dt / 325); t = now; this.by(vx * dt, vy * dt); vx *= k; vy *= k; if (Math.hypot(vx, vy) > .02) this.anim = requestAnimationFrame(glide); }; this.anim = requestAnimationFrame(glide);
  };
  dispose() { this.off.abort(); this.ro.disconnect(); this.stop(); cancelAnimationFrame(this.raf); }
}
