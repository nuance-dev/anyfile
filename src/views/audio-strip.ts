// A window onto a stretch of time, for sound and notes: tap to go, drag to scrub, wheel and pinch to look closer.
export interface StripOn { tap(t: number, x: number, y: number): void; drag(t: number, phase: 'start' | 'move' | 'end'): void; hover(x: number | null, y: number): void; draw(): void }
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));
export const clock = (t: number, fine = false) => { t = Math.max(0, t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t % 60), p = (n: number) => String(n).padStart(2, '0'); return `${h ? `${h}:${p(m)}` : m}:${p(s)}${fine ? '.' + String(Math.floor(t * 1000 % 1000)).padStart(3, '0') : ''}`; };

export class Strip {
  a = 0; w: number; len: number; min: number; pad: number; W = 1; H = 1; /** The person moved the view: stop following. */ free = false;
  readonly host: HTMLElement; readonly on: StripOn;
  private pts = new Map<number, [number, number]>(); private from: [number, number, number] | null = null; private going = false; private pinched = false; private anim: { t0: number; w0: number; w1: number; f0: number; f1: number; at: () => number } | null = null; private ro: ResizeObserver;
  constructor(host: HTMLElement, len: number, min: number, pad: number, on: StripOn) {
    this.host = host; this.len = this.w = Math.max(len, 1e-3); this.min = Math.min(min, this.len); this.pad = pad; this.on = on; host.style.touchAction = 'none';
    host.addEventListener('wheel', this.wheel, { passive: false }); host.addEventListener('pointerdown', this.down); host.addEventListener('pointermove', this.move); host.addEventListener('pointerup', this.up); host.addEventListener('pointercancel', this.up); host.addEventListener('pointerleave', () => on.hover(null, 0)); host.addEventListener('dblclick', e => { if (this.zoomed) this.to(this.len, () => this.t(this.X(e))); });
    let g = 1; host.addEventListener('gesturestart', e => { e.preventDefault(); g = 1; }); host.addEventListener('gesturechange', e => { e.preventDefault(); const x = e as unknown as { scale: number; clientX: number }; this.at(x.clientX - host.getBoundingClientRect().left, g / x.scale); g = x.scale; });
    const size = () => { this.W = Math.max(1, host.clientWidth); this.H = Math.max(1, host.clientHeight); }; size(); this.ro = new ResizeObserver(() => { size(); on.draw(); }); this.ro.observe(host);
  }
  get zoomed() { return this.w < this.len * .999; }
  get per() { return this.w / Math.max(1, this.W - this.pad * 2); }
  x(t: number) { return this.pad + (t - this.a) / this.per; }
  t(x: number) { return this.a + (x - this.pad) * this.per; }
  /** The true length can arrive late. */
  grow(len: number) { if (!(len > 0) || Math.abs(len - this.len) < 1e-6) return; const full = !this.zoomed; this.len = len; this.min = Math.min(this.min, len); if (full) { this.w = len; this.a = 0; } this.keep(); this.on.draw(); }
  private keep() { this.w = clamp(this.w, this.min, this.len); this.a = clamp(this.a, 0, this.len - this.w); }
  private X(e: { clientX: number }) { return e.clientX - this.host.getBoundingClientRect().left; }
  at(x: number, k: number) { this.anim = null; const t = this.t(x); this.w = clamp(this.w * k, this.min, this.len); this.a = t - (x - this.pad) * this.per; this.keep(); this.free = true; this.on.draw(); }
  /** Glide to a window of w seconds. at() is the moment to hold on to; frac is where in the window it should end up. */
  to(w: number, at: () => number, frac?: number) { const f0 = (at() - this.a) / this.w; this.anim = { t0: performance.now(), w0: this.w, w1: clamp(w, this.min, this.len), f0, f1: frac ?? f0, at }; this.on.draw(); }
  zoom(by: number | 'fit' | 'actual', at: () => number, actual: number) { const vis = at() >= this.a && at() <= this.a + this.w; this.to(by === 'fit' ? this.len : by === 'actual' ? actual : (this.anim?.w1 ?? this.w) / by, vis ? at : () => this.a + this.w / 2); }
  /** Called each frame. Returns true while something still moves. */
  step(now: number, dt: number, follow: number | null) {
    const m = this.anim; if (m) { const k = Math.min(1, (now - m.t0) / 640), e = 1 - (1 - k) ** 4; this.w = m.w0 * (m.w1 / m.w0) ** e; this.a = m.at() - (m.f0 + (m.f1 - m.f0) * e) * this.w; this.keep(); if (k >= 1) this.anim = null; return true; }
    if (follow !== null && !this.free && this.zoomed) { const want = clamp(follow - this.w * .3, 0, this.len - this.w), d = want - this.a; this.a += Math.abs(d) < this.per * .2 ? d : d * (1 - Math.exp(-dt * 7)); this.keep(); return Math.abs(d) > this.per * .2; }
    return false;
  }
  private wheel = (e: WheelEvent) => { e.preventDefault(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)); if (e.ctrlKey || e.metaKey || (mouse && !e.shiftKey)) this.at(this.X(e), Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 20 : 1))) * (mouse ? .004 : .012))); else if (this.zoomed) { this.anim = null; this.a += (e.deltaX || e.deltaY) * this.per; this.keep(); this.free = true; this.on.draw(); } };
  private down = (e: PointerEvent) => { if (e.button) return; this.host.setPointerCapture(e.pointerId); this.pts.set(e.pointerId, [e.clientX, e.clientY]); if (this.pts.size === 1) { this.from = [e.clientX, e.clientY, this.t(this.X(e))]; this.going = this.pinched = false; } else { if (this.going) { this.on.drag(this.t(this.X(e)), 'end'); this.going = false; } this.pinched = true; } };
  private move = (e: PointerEvent) => {
    const p = this.pts.get(e.pointerId), x = this.X(e); if (e.pointerType !== 'touch') this.on.hover(x, e.clientY - this.host.getBoundingClientRect().top); if (!p) return;
    if (this.pts.size > 1) { const o = [...this.pts].find(([i]) => i !== e.pointerId)![1], a = Math.abs(p[0] - o[0]), b = Math.abs(e.clientX - o[0]); if (a > 8 && b > 8) this.at((e.clientX + o[0]) / 2 - this.host.getBoundingClientRect().left, a / b); }
    else if (!this.pinched && this.from && (this.going || Math.abs(e.clientX - this.from[0]) > 3)) { this.on.drag(clamp(this.t(x), 0, this.len), this.going ? 'move' : 'start'); this.going = true; }
    this.pts.set(e.pointerId, [e.clientX, e.clientY]);
  };
  private up = (e: PointerEvent) => { if (!this.pts.delete(e.pointerId) || this.pts.size) return; const t = clamp(this.t(this.X(e)), 0, this.len); if (this.going) this.on.drag(t, 'end'); else if (!this.pinched && e.type === 'pointerup') this.on.tap(t, this.X(e), e.clientY - this.host.getBoundingClientRect().top); this.going = false; this.from = null; };
  dispose() { this.ro.disconnect(); }
}

/** One canvas over the whole host, sharp on any screen. */
export function surface(host: HTMLElement) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; host.append(c);
  return { g, fit(W: number, H: number) { const d = devicePixelRatio || 1, w = Math.round(W * d), h = Math.round(H * d), was = c.width === w && c.height === h; if (!was) { c.width = w; c.height = h; } g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.setTransform(d, 0, 0, d, 0, 0); return !was; } };
}
/** The same surface kept aside, so a moving line does not redraw everything under it. */
export function layer() { const c = document.createElement('canvas'), g = c.getContext('2d')!; return { c, g, fit(W: number, H: number) { const d = devicePixelRatio || 1; c.width = Math.round(W * d); c.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); } }; }
export const ink = (host: Element) => { const s = getComputedStyle(host); return (n: string) => s.getPropertyValue(n).trim(); };
/** What plays now, so the next file in the folder keeps playing and a theme change does not lose the place. */
export interface Live { bytes: unknown; at(): number; on(): boolean; stop(): void }
let live: Live | null = null;
export const takeOver = (me: Live) => { const was = live, r = { at: was && was.bytes === me.bytes ? was.at() : 0, on: !!was?.on() }; was?.stop(); live = me; return r; };
export const letGo = (me: Live) => { if (live === me) live = null; };
