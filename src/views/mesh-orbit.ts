// Turning a thing in the hand: it follows closely, glides when let go, and can be caught again at any moment.
import * as THREE from 'three';

interface Pose { az: number; el: number; d: number; x: number; y: number; z: number }
const KEYS = ['az', 'el', 'd', 'x', 'y', 'z'] as const, HALF = Math.PI / 2;

export class Orbit {
  readonly cam = new THREE.PerspectiveCamera(28, 1, .1, 10); now: Pose; to: Pose; moved = false; seen: [number, number] = [1, 1]; private k = 5; private pts = new Map<number, [number, number]>(); private v = [0, 0]; private last = 0; private pan = false;
  readonly home: { az: number; el: number; x: number; y: number; z: number; d: number }; readonly host: HTMLElement; readonly wake: () => void; readonly sample: Float32Array; readonly far: number; readonly mid: THREE.Vector3; readonly size: number;
  constructor(host: HTMLElement, lo: number[], hi: number[], sample: Float32Array, far: number, wake: () => void, focus: (x: number, y: number) => void) {
    this.host = host; this.wake = wake; this.sample = sample; this.far = far; this.mid = new THREE.Vector3(...[0, 1, 2].map(k => (lo[k] + hi[k]) / 2)); const s = [0, 1, 2].map(k => hi[k] - lo[k]); this.size = Math.hypot(...s) || 1;
    // Three quarters from the front, turned to show the longer side; flat things from higher up, walls almost straight on.
    const wide = Math.max(s[0], s[2]) || 1, long = (s[0] - s[2]) / (s[0] + s[2] || 1), flat = s[1] / wide, az = Math.min(1.25, Math.max(.3, .62 - long * .5)), el = flat < .02 ? 1.05 : flat < .25 ? .62 : flat < .6 ? .42 : .26;
    this.home = { az: s[2] < s[0] * .01 && flat > .1 ? 0.0001 : az, el: s[2] < s[0] * .01 && flat > .1 ? .0001 : el, x: 0, y: 0, z: 0, d: 1 }; this.fitHome(); this.to = { ...this.home }; this.now = { ...this.home };
    host.style.touchAction = 'none'; host.addEventListener('pointerdown', this.down); host.addEventListener('pointermove', this.move); host.addEventListener('pointerup', this.up); host.addEventListener('pointercancel', this.up); host.addEventListener('wheel', this.wheel, { passive: false }); host.addEventListener('contextmenu', e => e.preventDefault());
    host.addEventListener('dblclick', e => focus(e.clientX, e.clientY));
    let g = 1; host.addEventListener('gesturestart', e => { e.preventDefault(); g = 1; }); host.addEventListener('gesturechange', e => { e.preventDefault(); const x = e as unknown as { scale: number; clientX: number; clientY: number }; this.zoomAt(x.clientX, x.clientY, x.scale / g, 22); g = x.scale; });
  }
  enter() { this.now = { ...this.to, az: this.to.az - .95, el: this.to.el + .1, d: this.to.d * 1.07 }; this.k = 5; this.wake(); }
  private axes(p: Pose) { const ca = Math.cos(p.az), sa = Math.sin(p.az), ce = Math.cos(p.el), se = Math.sin(p.el); return { r: [ca, 0, -sa], u: [-sa * se, ce, -ca * se], b: [sa * ce, se, ca * ce] }; }
  /** The closest the camera can stand with everything in view, centred on what is seen and not on the box around it. */
  fitHome() {
    const r = this.host.getBoundingClientRect(), h = this.home, { r: R, u: U, b: B } = this.axes({ ...h }), aspect = (r.width || 1) / (r.height || 1); this.cam.aspect = aspect; const ty = Math.tan(this.cam.fov * Math.PI / 360) * .84, tx = Math.tan(this.cam.fov * Math.PI / 360) * aspect * .86, s = this.sample, m = this.mid;
    let a = -Infinity, b = -Infinity, c = -Infinity, e = -Infinity, front = -Infinity; for (let i = 0; i < s.length; i += 3) { const x = s[i] - m.x, y = s[i + 1] - m.y, z = s[i + 2] - m.z, X = x * R[0] + z * R[2], Y = x * U[0] + y * U[1] + z * U[2], Z = x * B[0] + y * B[1] + z * B[2]; a = Math.max(a, X / tx + Z); b = Math.max(b, -X / tx + Z); c = Math.max(c, Y / ty + Z); e = Math.max(e, -Y / ty + Z); front = Math.max(front, Z); }
    const X = (a - b) / 2 * tx, Y = (c - e) / 2 * ty; this.seen = [(a + b) * tx || 1, (c + e) * ty || 1]; h.d = Math.max((a + b) / 2, (c + e) / 2, front + this.size * .02, this.size * .05); h.x = m.x + X * R[0] + Y * U[0]; h.y = m.y + Y * U[1]; h.z = m.z + X * R[2] + Y * U[2];
  }
  resize() { this.fitHome(); if (!this.moved) { this.to.x = this.home.x; this.to.y = this.home.y; this.to.z = this.home.z; this.to.d = this.home.d; const { x, y, z, d } = this.to; Object.assign(this.now, { x, y, z, d }); } this.wake(); }
  fit() { this.moved = false; const turns = Math.round((this.to.az - this.home.az) / (2 * Math.PI)) * 2 * Math.PI; this.to = { ...this.home, az: this.home.az + turns }; this.k = 6; this.wake(); }
  look(p: THREE.Vector3) { this.moved = true; this.to = { ...this.to, x: p.x, y: p.y, z: p.z, d: Math.max(this.size * .01, Math.min(this.to.d * .45, this.home.d * .5)) }; this.k = 6; this.wake(); }
  private clamp() { const t = this.to, m = this.mid, l = this.size * .75, h = this.home; t.el = Math.max(-HALF + .001, Math.min(HALF - .001, t.el)); t.d = Math.max(this.size * .0015, Math.min(h.d * 4, t.d)); t.x = Math.max(m.x - l, Math.min(m.x + l, t.x)); t.y = Math.max(m.y - l, Math.min(m.y + l, t.y)); t.z = Math.max(m.z - l, Math.min(m.z + l, t.z)); }
  private slide(dx: number, dy: number) { const { r, u } = this.axes(this.to), s = 2 * this.to.d * Math.tan(this.cam.fov * Math.PI / 360) / (this.host.clientHeight || 1); this.to.x -= (dx * r[0] - dy * u[0]) * s; this.to.y += dy * u[1] * s; this.to.z -= (dx * r[2] - dy * u[2]) * s; }
  zoomAt(cx: number, cy: number, by: number, k = 14) { const b = this.host.getBoundingClientRect(), was = this.to.d; this.to.d = was / by; this.clamp(); const f = 1 - this.to.d / was, d = this.to.d; this.to.d = was; this.slide(-(cx - b.left - b.width / 2) * f, -(cy - b.top - b.height / 2) * f); this.to.d = d; this.clamp(); this.k = k; this.moved = true; this.wake(); }
  private turn(dx: number, dy: number) { const s = 2.6 / Math.max(320, Math.min(this.host.clientWidth, this.host.clientHeight)) * 1.25; this.to.az -= dx * s; this.to.el += dy * s; this.clamp(); this.moved = true; }
  private wheel = (e: WheelEvent) => { e.preventDefault(); const mouse = e.deltaMode === 1 || (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)); if (e.ctrlKey || e.metaKey || mouse) return this.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 20 : 1))) * (mouse ? .005 : .012)), mouse ? 11 : 24); if (e.shiftKey) { this.slide(-e.deltaX, -e.deltaY); this.clamp(); this.moved = true; } else this.turn(-e.deltaX, -e.deltaY); this.k = 24; this.wake(); };
  private down = (e: PointerEvent) => { this.host.setPointerCapture(e.pointerId); this.pts.set(e.pointerId, [e.clientX, e.clientY]); this.pan = e.button > 0 || e.shiftKey; this.v = [0, 0]; this.last = e.timeStamp; this.to = { ...this.now }; };
  private move = (e: PointerEvent) => {
    const p = this.pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (!dx && !dy) return;
    if (this.pts.size === 1) { if (this.pan) { this.slide(dx, dy); this.clamp(); this.moved = true; } else this.turn(dx, dy); const dt = Math.max(1, e.timeStamp - this.last), w = Math.min(1, dt / 40); this.v[0] += (dx / dt - this.v[0]) * w; this.v[1] += (dy / dt - this.v[1]) * w; this.last = e.timeStamp; }
    else { const o = [...this.pts].find(([i]) => i !== e.pointerId)![1], a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]); this.slide(dx / 2, dy / 2); if (a) this.zoomAt((e.clientX + o[0]) / 2, (e.clientY + o[1]) / 2, b / a); this.v = [0, 0]; }
    this.k = 38; this.pts.set(e.pointerId, [e.clientX, e.clientY]); this.wake();
  };
  private up = (e: PointerEvent) => { if (!this.pts.delete(e.pointerId) || this.pts.size) return; if (e.timeStamp - this.last > 60) return; const [x, y] = this.v; if (Math.hypot(x, y) < .08) return; this.k = 4.6; const g = 1000 / this.k; if (this.pan) { this.slide(x * g, y * g); this.clamp(); } else this.turn(x * g, y * g * .7); this.wake(); };
  /** Moves the camera towards where it should be. True while it is still on its way. */
  step(dt: number) {
    const f = 1 - Math.exp(-Math.min(dt, .5) * this.k), n = this.now, t = this.to; let left = 0; const span = n.d;
    for (const k of KEYS) { const gap = k === 'd' ? Math.log(t.d / n.d) : t[k] - n[k]; left = Math.max(left, k === 'az' || k === 'el' || k === 'd' ? Math.abs(gap) : Math.abs(gap) / span * 2); if (k === 'd') n.d *= Math.exp(gap * f); else n[k] += gap * f; }
    const on = left > .0007; if (!on) this.now = { ...t }; this.place(); return on || this.pts.size > 0 && left > 0;
  }
  place() { const n = this.now, { b, u } = this.axes(n), c = this.cam; c.position.set(n.x + b[0] * n.d, n.y + b[1] * n.d, n.z + b[2] * n.d); c.up.set(u[0], u[1], u[2]); c.lookAt(n.x, n.y, n.z); const a = c.position.distanceTo(this.mid), R = Math.min(this.far * 1.05, this.size * 20); c.far = a + R + this.size * 1.5; c.near = Math.max(a - R - this.size * .02, n.d * .02); c.updateProjectionMatrix(); c.updateMatrixWorld(true); }
}
