// The file's own features, flattened for drawing and for answering "what is under the pointer".
import type { View } from '../core/types.ts';
import { mercator, metres, polar, Shapes, type Project } from './map-shapes.ts';

export type Feature = Extract<View, { kind: 'map' }>['features'][number];
export interface Hit { f: number; i: number; t: number }   // for lines, i and t say where along it
export class Data {
  readonly features: Feature[]; readonly plain: boolean; readonly to: Project; readonly round: boolean; shapes!: Shapes; box: [number, number, number, number] = [0, 0, 1, 1];
  /** Feature f owns the parts first[f] .. first[f + 1], and its points sit in pts with their owner. ll keeps what the file said. */
  first!: Uint32Array; pts!: Float64Array; owner!: Uint32Array; ll!: Float64Array; pll!: Float64Array; count = { point: 0, line: 0, polygon: 0 }; private sums = new Map<number, Float64Array>(); private mids = new Map<number, [number, number, number] | null>();
  constructor(features: Feature[], projected: boolean) {
    this.features = features; const parts: number[][][] = [], bands = new Set<number>(), pts: number[][] = [], owner: number[] = [], first = new Uint32Array(features.length + 1); const wild = (q: number[]) => Math.abs(q[1]) > 90.001 || Math.abs(q[0]) > 540; let odd = 0, all = 0;
    for (const f of features) for (const c of f.coords ?? []) for (const q of c) { all++; if (q && wild(q)) odd++; } const plain = this.plain = projected || odd > all * .1; all = 0;   // a stray bad point is dropped; many mean the numbers are not degrees
    features.forEach((f, i) => {
      for (const c of f.coords ?? []) {
        let p = c.filter(q => Number.isFinite(q?.[0]) && Number.isFinite(q[1]) && (plain || !wild(q))); if (p.length !== c.length && !p.length) continue; all += p.length;
        if (f.type === 'point' || p.length === 1) { for (const q of p) { pts.push(q); owner.push(i); } continue; }
        if (p.length) {
          // A ring made entirely of the two signed edges of the world would unwrap to a line.
          if (f.type === 'polygon' && p.every(q => Math.abs(q[0]) === 180)) bands.add(parts.length);
          if (f.type === 'polygon' && (p[0][0] !== p[p.length - 1][0] || p[0][1] !== p[p.length - 1][1])) p = [...p, p[0]]; parts.push(p);
        }
      }
      first[i + 1] = parts.length; if (f.type in this.count) this.count[f.type]++;
    });
    let n = 0; const part = new Uint32Array(parts.length + 1); parts.forEach((p, i) => { n += p.length; part[i + 1] = n; });
    const ll = this.ll = new Float64Array(n * 2), pll = this.pll = new Float64Array(pts.length * 2); n = 0; for (const p of parts) for (const q of p) { ll[n++] = q[0]; ll[n++] = q[1]; } pts.forEach((q, i) => { pll[2 * i] = q[0]; pll[2 * i + 1] = q[1]; });
    if (!plain) unwrap(ll, part, pll, bands); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const a of [ll, pll]) for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); } if (!all) { x0 = -180; x1 = 180; y0 = -60; y1 = 75; }
    const span = Math.max(x1 - x0, y1 - y0) || 1, side = y0 > 0 ? 1 : -1, top = side > 0 ? y0 : -y1, cap = !plain && all > 0 && (top > 78 || top > 55 && (x1 - x0 > 120 || Math.max(y1, -y0) > 84)); this.round = !plain && !cap;
    this.to = plain ? (x, y) => [(x - x0) / span, (y1 - y) / span] : cap ? polar(side) : mercator;
    const put = (a: Float64Array) => { const o = new Float64Array(a.length); for (let i = 0; i < a.length; i += 2) { const w = this.to(a[i], a[i + 1]); o[i] = w[0]; o[i + 1] = w[1]; } return o; };
    this.shapes = new Shapes(put(ll), part); this.pts = put(pll); this.owner = Uint32Array.from(owner); this.first = first; const b = this.box = [Infinity, Infinity, -Infinity, -Infinity]; for (const a of [this.shapes.xy, this.pts]) for (let i = 0; i < a.length; i += 2) { b[0] = Math.min(b[0], a[i]); b[2] = Math.max(b[2], a[i]); b[1] = Math.min(b[1], a[i + 1]); b[3] = Math.max(b[3], a[i + 1]); }
    if (!all) { const [a, t] = mercator(x0, y1), [c, d] = mercator(x1, y0); this.box = [a, t, c, d]; }
  }
  boxOf(f: number): [number, number, number, number] { const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity], q = this.shapes.pbox; for (let p = this.first[f]; p < this.first[f + 1]; p++) { b[0] = Math.min(b[0], q[4 * p]); b[1] = Math.min(b[1], q[4 * p + 1]); b[2] = Math.max(b[2], q[4 * p + 2]); b[3] = Math.max(b[3], q[4 * p + 3]); } if (b[0] === Infinity) for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === f) { b[0] = Math.min(b[0], this.pts[2 * i]); b[1] = Math.min(b[1], this.pts[2 * i + 1]); b[2] = Math.max(b[2], this.pts[2 * i]); b[3] = Math.max(b[3], this.pts[2 * i + 1]); } return b; }

  /** Points win over lines, lines over areas, and among areas the smallest. px is one pixel in world units. */
  pick(x: number, y: number, px: number, dot: number): Hit | null {
    let best: Hit | null = null, far = ((dot + 5) * px) ** 2; const { pts, owner, features, first, shapes } = this;
    for (let i = 0; i < owner.length; i++) { const d = (pts[2 * i] - x) ** 2 + (pts[2 * i + 1] - y) ** 2; if (d <= far) { far = d; best = { f: owner[i], i, t: -1 }; } } if (best) return best;
    let reach = 7 * px, area = Infinity, inside: Hit | null = null;
    for (let f = 0; f < features.length; f++) { const a = first[f], b = first[f + 1]; if (a === b) continue; if (features[f].type === 'line') { const n = shapes.near(a, b, x, y, reach); if (n) { reach = n.d; best = { f, i: n.i, t: n.t }; } } else if (shapes.inside(a, b, x, y)) { const q = this.boxOf(f), s = (q[2] - q[0]) * (q[3] - q[1]); if (s <= area) { area = s; inside = { f, i: 0, t: -1 }; } } }
    return best ?? inside;
  }
  /** Metres walked at every point of a line. The jump between two parts is not walked. */
  along(f: number) { let s = this.sums.get(f); if (!s) { const { part } = this.shapes, a = part[this.first[f]], b = part[this.first[f + 1]], ll = this.ll, starts = new Set<number>(); for (let p = this.first[f]; p < this.first[f + 1]; p++) starts.add(part[p]); s = new Float64Array(b - a); for (let i = a + 1; i < b; i++) s[i - a] = s[i - a - 1] + (starts.has(i) ? 0 : metres(ll[2 * i - 2], ll[2 * i - 1], ll[2 * i], ll[2 * i + 1])); this.sums.set(f, s); } return s; }
  walked(h: Hit) { const s = this.along(h.f), i = h.i - this.shapes.part[this.first[h.f]]; return s[i] + (s[i + 1] - s[i]) * h.t; }
  /** Where an area's name goes, and how wide the area is there. */
  middle(f: number) {
    let m = this.mids.get(f); if (m !== undefined) return m; m = null; const { shapes, first } = this; let p = first[f], big = -1; for (let q = first[f]; q < first[f + 1]; q++) { const a = (shapes.pbox[4 * q + 2] - shapes.pbox[4 * q]) * (shapes.pbox[4 * q + 3] - shapes.pbox[4 * q + 1]); if (a > big) { big = a; p = q; } }
    if (big > 0) { const y0 = shapes.pbox[4 * p + 1], y1 = shapes.pbox[4 * p + 3], xy = shapes.xy; let score = 0; for (const t of [.5, .42, .58, .34, .66, .25, .75]) { const y = y0 + (y1 - y0) * t, xs: number[] = []; for (let q = first[f]; q < first[f + 1]; q++) { if (shapes.pbox[4 * q + 1] > y || shapes.pbox[4 * q + 3] < y) continue; const a = shapes.part[q], b = shapes.part[q + 1]; for (let i = a; i < b - 1; i++) { const u = xy[2 * i + 1], v = xy[2 * i + 3]; if (u > y !== v > y) xs.push(xy[2 * i] + (xy[2 * i + 2] - xy[2 * i]) * (y - u) / (v - u)); } } xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) { const w = xs[i + 1] - xs[i], s = w * (1 - Math.abs(t - .5)); if (s > score) { score = s; m = [(xs[i] + xs[i + 1]) / 2, y, w]; } } } }
    this.mids.set(f, m); return m;
  }
}

/** Lines that step over the date line go on past 180 instead of racing back, and everything moves to the side of the widest empty stretch. */
function unwrap(ll: Float64Array, part: Uint32Array, pll: Float64Array, bands: Set<number>) {
  const spans: [number, number][] = []; for (let p = 0; p < part.length - 1; p++) { const band = bands.has(p); let off = 0, lo = Infinity, hi = -Infinity; for (let i = part[p]; i < part[p + 1]; i++) { const raw = ll[2 * i]; if (i > part[p] && !band) { const d = raw + off - ll[2 * i - 2]; if (d > 180.5) off -= 360; else if (d < -180.5) off += 360; } const x = ll[2 * i] = raw + off; if (x < lo) lo = x; if (x > hi) hi = x; } if (hi > 360 || lo < -360) { const k = Math.round((lo + hi) / 720) * 360; for (let i = part[p]; i < part[p + 1]; i++) ll[2 * i] -= k; lo -= k; hi -= k; } spans.push([lo, hi]); }
  for (let i = 0; i < pll.length; i += 2) spans.push([pll[i], pll[i]]); if (!spans.length) return; let lo = Infinity, hi = -Infinity; for (const s of spans) { lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]); } if (hi - lo <= 180) return;
  const sorted = spans.sort((a, b) => a[0] - b[0]); let end = sorted[0][1], gap = 0, at = 0; for (const s of sorted) { if (s[0] - end > gap) { gap = s[0] - end; at = s[0]; } end = Math.max(end, s[1]); } if (gap <= lo + 360 - hi || gap < 40) return;
  for (let p = 0; p < part.length - 1; p++) { let m = Infinity; for (let i = part[p]; i < part[p + 1]; i++) m = Math.min(m, ll[2 * i]); if (m < at) for (let i = part[p]; i < part[p + 1]; i++) ll[2 * i] += 360; } for (let i = 0; i < pll.length; i += 2) if (pll[i] < at) pll[i] += 360;
}
