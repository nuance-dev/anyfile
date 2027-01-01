// What charts and signals share: one axis you can pull and pinch, honest ticks, and the smallest and largest value of any stretch in no time.
export type Nums = Float32Array | Float64Array;

/** Fast min and max over any range. Blocks of 16, then of 64, 256 and so on, made once. Missing values are skipped. */
export class Peaks {
  private lo: Nums[] = []; private hi: Nums[] = []; readonly d: Nums; min = Infinity; max = -Infinity;
  constructor(d: Nums) {
    this.d = d; const make = (n: number): Nums => d instanceof Float64Array ? new Float64Array(n) : new Float32Array(n); let n = Math.ceil(d.length / 16), lo = make(n), hi = make(n);
    for (let b = 0, i = 0; b < n; b++) { let a = Infinity, z = -Infinity; for (const e = Math.min(i + 16, d.length); i < e; i++) { const v = d[i]; if (v < a && v !== -Infinity) a = v; if (v > z && v !== Infinity) z = v; } lo[b] = a; hi[b] = z; if (a < this.min) this.min = a; if (z > this.max) this.max = z; }
    this.lo.push(lo); this.hi.push(hi);
    while (n > 4) { const m = Math.ceil(n / 4), l = make(m).fill(Infinity), h = make(m).fill(-Infinity); for (let i = 0; i < n; i++) { const p = i >> 2; if (lo[i] < l[p]) l[p] = lo[i]; if (hi[i] > h[p]) h[p] = hi[i]; } this.lo.push(lo = l); this.hi.push(hi = h); n = m; }
  }
  private a = 0; private z = 0;
  private raw(i: number, e: number) { const d = this.d; for (; i < e; i++) { const v = d[i]; if (v < this.a && v !== -Infinity) this.a = v; if (v > this.z && v !== Infinity) this.z = v; } }
  /** Min and max of samples i..e-1, written into out. */
  range(i: number, e: number, out: [number, number]) {
    this.a = Infinity; this.z = -Infinity; i = Math.max(0, i); e = Math.min(this.d.length, e);
    if (e - i < 48) this.raw(i, e);
    else {
      let l = 0, b = Math.ceil(i / 16), f = Math.floor(e / 16); this.raw(i, b * 16); this.raw(f * 16, e);
      while (b < f) { const lo = this.lo[l], hi = this.hi[l], up = l + 1 < this.lo.length; while (b < f && (!up || b & 3)) { if (lo[b] < this.a) this.a = lo[b]; if (hi[b] > this.z) this.z = hi[b]; b++; } while (b < f && f & 3) { f--; if (lo[f] < this.a) this.a = lo[f]; if (hi[f] > this.z) this.z = hi[f]; } b /= 4; f /= 4; l++; }
    }
    out[0] = this.a; out[1] = this.z; return out;
  }
}

/** First index whose value is not below v, in rising numbers. */
export function lower(d: Nums, v: number, a = 0, b = d.length) { while (a < b) { const m = a + b >> 1; if (d[m] < v) a = m + 1; else b = m; } return a; }

/** Round steps: 1, 2, 5. */
export const nice = (span: number, count: number) => { const r = span / Math.max(1, count), p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
export function ticks(a: number, b: number, step: number) { const out: number[] = []; if (!(step > 0) || !((b - a) / step < 400)) return out; for (let i = Math.ceil(a / step - 1e-9), e = Math.floor(b / step + 1e-9); i <= e; i++) out.push(i * step); return out; }

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', sup = (n: number) => (n < 0 ? '⁻' : '') + [...String(Math.abs(n))].map(c => SUP[+c]).join('');
const minus = (s: string) => s.replace('-', '−'), group = (s: string) => { const [w, f] = s.split('.'); return (w.replace('-', '').length > 4 ? w.replace(/\B(?=(\d{3})+$)/g, '\u202f') : w) + (f ? '.' + f : ''); };
/** A tick, with just the digits its step needs. big is the largest number on the axis, so that all ticks are written one way. */
export function tick(v: number, step: number, big: number) {
  if (Math.abs(v) < step * 1e-6) return '0';
  if (big >= 1e6 || big < 1e-3) { const e = Math.floor(Math.log10(big) + 1e-9), k = 10 ** e, d = Math.max(0, Math.min(6, -Math.floor(Math.log10(step / k) + 1e-9))), m = (v / k).toFixed(d); return minus(m === '1' ? `10${sup(e)}` : `${m}×10${sup(e)}`); }
  return minus(group(v.toFixed(Math.max(0, Math.min(12, -Math.floor(Math.log10(step) + 1e-9))))));
}
/** One value to read: enough digits, never noise. */
export function value(v: number, digits = 5) {
  if (!Number.isFinite(v)) return ''; if (!v) return '0'; const a = Math.abs(v);
  if (a >= 1e7 || a < 1e-4) { const e = Math.floor(Math.log10(a)); return minus(`${+(v / 10 ** e).toPrecision(4)}×10${sup(e)}`); }
  return minus(group(String(Number.isInteger(v) ? v : +v.toPrecision(Math.max(digits, Math.ceil(Math.log10(a)))))));
}

/** One line of a window onto an axis from lo to hi: wheel, pinch, drag with a little weight, double click. */
export class Span {
  a: number; b: number; left = 0; right = 0; flip = false; private pts = new Map<number, number>(); private anim = 0; private v = 0; private last = 0; private y = 0; dragging = false;
  readonly host: HTMLElement; readonly lo: number; readonly hi: number; readonly least: number; readonly draw: () => void;
  /** Vertical movement, when the view has something to scroll. Returns true when used. */
  up?: (dy: number) => boolean;
  private off = new AbortController();
  constructor(host: HTMLElement, lo: number, hi: number, least: number, draw: () => void) {
    this.host = host; this.lo = this.a = lo; this.hi = this.b = hi; this.least = Math.min(least, hi - lo); this.draw = draw; host.style.touchAction = 'none';
    const o = { signal: this.off.signal, passive: false }, on = <T extends Event>(t: string, f: (e: T) => void) => host.addEventListener(t, f as (e: Event) => void, o);
    on<WheelEvent>('wheel', e => {
      e.preventDefault(); this.stop(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)), dy = e.deltaY * (e.deltaMode === 1 ? 20 : 1);
      if (e.ctrlKey || e.metaKey) return this.at(e.clientX, Math.exp(-clamp(dy, -60, 60) * (mouse ? .004 : .012)));
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return this.by(e.deltaX); if (e.shiftKey) return this.by(dy); if (this.up?.(dy)) return this.draw(); this.at(e.clientX, Math.exp(-clamp(dy, -60, 60) * .005));
    });
    on<PointerEvent>('pointerdown', e => { if (e.button) return; this.stop(); this.v = 0; this.y = e.clientY; this.last = performance.now(); this.pts.set(e.pointerId, e.clientX); try { host.setPointerCapture(e.pointerId); } catch { /* gone already */ } });
    on<PointerEvent>('pointermove', e => {
      const was = this.pts.get(e.pointerId); if (was === undefined) return; const d = e.clientX - was; this.pts.set(e.pointerId, e.clientX);
      if (this.pts.size > 1) { const o = [...this.pts].find(([i]) => i !== e.pointerId)![1], p = Math.abs(was - o), q = Math.abs(e.clientX - o); if (p > 8 && q > 8) this.at((o + e.clientX) / 2, q / p); return this.by(-d / 2); }
      const now = performance.now(), dt = Math.max(1, now - this.last); this.last = now; this.v = this.v * .6 + d / dt * .4; if (d) this.dragging = true; this.up?.(this.y - e.clientY); this.y = e.clientY; this.by(-d);
    });
    const end = (e: PointerEvent) => { if (!this.pts.delete(e.pointerId)) return; this.dragging = false; if (this.pts.size || performance.now() - this.last > 60 || Math.abs(this.v) < .15) return this.draw(); let t = performance.now(); const go = () => { const n = performance.now(), dt = n - t; t = n; this.by(-this.v * dt); this.v *= Math.exp(-dt / 260); if (Math.abs(this.v) > .02) this.anim = requestAnimationFrame(go); }; this.anim = requestAnimationFrame(go); };
    on('pointerup', end); on('pointercancel', end); on<MouseEvent>('dblclick', e => this.whole ? this.at(e.clientX, 5, true) : this.to(lo, hi));
    let g = 1; on<Event>('gesturestart', e => { e.preventDefault(); g = 1; }); on<Event>('gesturechange', e => { e.preventDefault(); const x = e as unknown as { scale: number; clientX: number }; this.at(x.clientX, x.scale / g); g = x.scale; });
  }
  get whole() { return this.b - this.a >= (this.hi - this.lo) * .999; }
  get px() { return Math.max(1, this.right - this.left); }
  /** Value to pixel and back, inside the host. */
  x(v: number) { const t = (v - this.a) / (this.b - this.a); return this.flip ? this.right - t * this.px : this.left + t * this.px; }
  inv(x: number) { const t = this.flip ? (this.right - x) / this.px : (x - this.left) / this.px; return this.a + t * (this.b - this.a); }
  set(a: number, b: number) { const w = clamp(b - a, this.least, this.hi - this.lo); if (b - a !== w) { const m = (a + b) / 2; a = m - w / 2; } a = clamp(a, this.lo, this.hi - w); this.a = a; this.b = a + w; this.draw(); }
  private by(px: number) { const d = px / this.px * (this.b - this.a) * (this.flip ? -1 : 1); this.set(this.a + d, this.b + d); }
  private at(cx: number, k: number, smooth = false) { const v = clamp(this.inv(cx - this.host.getBoundingClientRect().left), this.a, this.b), w = clamp((this.b - this.a) / k, this.least, this.hi - this.lo), t = (v - this.a) / (this.b - this.a), a = clamp(v - t * w, this.lo, this.hi - w); smooth ? this.to(a, a + w) : this.set(a, a + w); }
  to(a: number, b: number) { this.stop(); const A = this.a, B = this.b, t0 = performance.now(), go = () => { const t = Math.min(1, (performance.now() - t0) / 340), e = 1 - (1 - t) ** 4; this.set(A + (a - A) * e, B + (b - B) * e); if (t < 1) this.anim = requestAnimationFrame(go); }; go(); }
  zoom = (by: number | 'fit' | 'actual') => { if (by === 'fit') return this.to(this.lo, this.hi); const k = by === 'actual' ? 1 : by, m = (this.a + this.b) / 2, w = clamp((this.b - this.a) / k, this.least, this.hi - this.lo), a = clamp(m - w / 2, this.lo, this.hi - w); this.to(a, a + w); };
  /** Arrow keys walk only when there is somewhere to go; otherwise they stay with the folder. */
  key(e: KeyboardEvent) { if (this.whole || !/^Arrow(Left|Right)$/.test(e.key)) return false; const w = this.b - this.a, d = (e.key === 'ArrowRight') !== this.flip ? 1 : -1, a = clamp(this.a + d * w * .6, this.lo, this.hi - w); this.to(a, a + w); return true; }
  stop() { cancelAnimationFrame(this.anim); }
  dispose() { this.stop(); this.off.abort(); }
}
export const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));

/** A canvas that fills its host and is drawn at most once a frame. paint returns true to be called again. */
export class Sheet {
  readonly c = document.createElement('canvas'); readonly g = this.c.getContext('2d')!; w = 0; h = 0; private raf = 0; private ro: ResizeObserver; readonly font: string; readonly ink: string; readonly soft: string; readonly faint: string; readonly line: string; readonly bg: string; readonly accent: string;
  private paint: (dt: number) => boolean | void; private was = 0;
  constructor(host: HTMLElement, paint: (dt: number) => boolean | void) {
    this.paint = paint; const s = getComputedStyle(host), v = (n: string) => s.getPropertyValue(n).trim(); this.font = s.fontFamily; this.ink = v('--ink'); this.soft = v('--soft'); this.faint = v('--faint'); this.line = v('--line'); this.bg = v('--bg'); this.accent = v('--accent');
    this.c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; host.append(this.c); this.ro = new ResizeObserver(() => { cancelAnimationFrame(this.raf); this.raf = 0; this.go(); }); this.ro.observe(this.c);
  }
  draw = () => { if (!this.raf) this.raf = requestAnimationFrame(this.go); };
  private go = () => {
    this.raf = 0; const d = devicePixelRatio || 1; this.w = this.c.clientWidth; this.h = this.c.clientHeight; if (!this.w || !this.h) return; const W = Math.round(this.w * d), H = Math.round(this.h * d); if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; }
    this.g.setTransform(d, 0, 0, d, 0, 0); this.g.clearRect(0, 0, this.w, this.h); const n = performance.now(), dt = Math.min(50, n - this.was || 16); this.was = n; if (this.paint(dt)) this.draw(); else this.was = 0;
  };
  /** Text with a quiet edge of the background around it, readable on top of lines. */
  halo(t: string, x: number, y: number, color: string) { const g = this.g; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = this.bg; g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y); }
  type(px: number, weight = 400) { this.g.font = `${weight} ${px}px ${this.font}`; }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); }
}
