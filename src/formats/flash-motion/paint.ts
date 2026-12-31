// A small painter that runs anywhere: filled and stroked curves, gradients, pictures, layers, blends, blurs. Pixels are premultiplied.
export type Mat = [number, number, number, number, number, number];   // x' = a x + c y + e, y' = b x + d y + f
export const ONE: Mat = [1, 0, 0, 1, 0, 0];
/** First b, then a. */
export const mul = (a: Mat, b: Mat): Mat => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const invert = (m: Mat): Mat | null => { const d = m[0] * m[3] - m[1] * m[2]; if (!d || !Number.isFinite(1 / d)) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const scaleOf = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
/** Flat list: 0 x y moves, 1 x y draws a line, 2 cx cy x y a curve, 3 with two handles. */
export type Path = number[];
export type Rgba = [number, number, number, number];   // 0..255
/** Multiply, then add; the last four are 0..255. */
export type Tint = [number, number, number, number, number, number, number, number];
export const tinted = (c: Rgba, t: Tint | null): Rgba => t ? [0, 1, 2, 3].map(i => Math.max(0, Math.min(255, c[i] * t[i] + t[i + 4]))) as Rgba : c;
export const tint2 = (a: Tint | null, b: Tint | null): Tint | null => !a ? b : !b ? a : [a[0] * b[0], a[1] * b[1], a[2] * b[2], a[3] * b[3], a[4] + a[0] * b[4], a[5] + a[1] * b[5], a[6] + a[2] * b[6], a[7] + a[3] * b[7]];
export interface Pic { w: number; h: number; rgba: Uint8Array | Uint8ClampedArray }   // not premultiplied
export type Paint =
  | { kind: 'flat'; color: Rgba }
  | { kind: 'linear' | 'radial' | 'cone'; stops: [number, Rgba][]; m: Mat; focal?: number; spread?: 0 | 1 | 2; linearRgb?: boolean }   // the unit: linear runs 0..1 along x, radial has radius 1. spread: pad, mirror, repeat
  | { kind: 'pic'; pic: Pic; m: Mat; repeat: boolean; smooth: boolean };
export interface Line { width: number; cap?: 0 | 1 | 2; endCap?: 0 | 1 | 2; join?: 0 | 1 | 2; miter?: number; hair?: boolean; fixed?: 0 | 1 | 2 | 3; close?: boolean }   // cap: round none square, join: round bevel miter

const toLinear = (v: number) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, fromLinear = (v: number) => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
const luts = new WeakMap<object, Float32Array>();
function lut(stops: [number, Rgba][], t: Tint | null, linearRgb?: boolean): Float32Array {
  if (!t) { const l = luts.get(stops); if (l) return l; } const o = new Float32Array(257 * 4), s = stops.length ? stops : [[0, [0, 0, 0, 0]] as [number, Rgba]]; let k = 0;
  for (let i = 0; i <= 256; i++) { const at = i / 256; while (k < s.length - 1 && s[k + 1][0] <= at) k++; const a = s[k], b = s[Math.min(k + 1, s.length - 1)], f = at <= a[0] || b[0] <= a[0] ? 0 : Math.min(1, (at - a[0]) / (b[0] - a[0])); const mix = (j: number) => linearRgb && j < 3 ? fromLinear(toLinear(a[1][j]) * (1 - f) + toLinear(b[1][j]) * f) : a[1][j] * (1 - f) + b[1][j] * f, c = tinted([mix(0), mix(1), mix(2), mix(3)], t), al = c[3] / 255; o[i * 4] = c[0] * al; o[i * 4 + 1] = c[1] * al; o[i * 4 + 2] = c[2] * al; o[i * 4 + 3] = c[3]; }
  if (!t) luts.set(stops, o); return o;
}
type Row = (y: number, x0: number, x1: number, out: Float32Array) => void;

/** Turns a paint into something that fills one row of premultiplied colour, from device x0 to x1. */
function rower(p: Paint, m: Mat, t: Tint | null): { flat?: Float32Array; row?: Row } | null {
  if (p.kind === 'flat') { const c = tinted(p.color, t), a = c[3] / 255; return a <= 0 ? null : { flat: new Float32Array([c[0] * a, c[1] * a, c[2] * a, c[3]]) }; }
  const v = invert(mul(m, p.m)); if (!v) return null;
  if (p.kind === 'pic') {
    const { w, h, rgba: s } = p.pic, rep = p.repeat, smooth = p.smooth, sc = Math.sqrt(Math.abs(v[0] * v[3] - v[1] * v[2])), n = sc > 1.6 ? Math.min(8, Math.ceil(sc)) : 0; if (!w || !h) return null;
    const wrap = (i: number, k: number) => rep ? ((i % k) + k) % k : i < 0 ? 0 : i >= k ? k - 1 : i;
    return { row: (y, x0, x1, out) => {
      for (let x = x0, q = 0; x < x1; x++, q += 4) {
        const u = v[0] * (x + .5) + v[2] * (y + .5) + v[4], w2 = v[1] * (x + .5) + v[3] * (y + .5) + v[5]; let r = 0, g = 0, b = 0, a = 0;
        if (n && smooth) { const nn = n * n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const dx = (i + .5) / n - .5, dy = (j + .5) / n - .5, k = (wrap(Math.floor(w2 + v[1] * dx + v[3] * dy), h) * w + wrap(Math.floor(u + v[0] * dx + v[2] * dy), w)) * 4, al = s[k + 3] / nn; r += s[k] * al; g += s[k + 1] * al; b += s[k + 2] * al; a += al; } r /= 255; g /= 255; b /= 255; }
        else if (smooth) { const fx = u - .5, fy = w2 - .5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, X0 = wrap(ix, w), X1 = wrap(ix + 1, w), Y0 = wrap(iy, h) * w, Y1 = wrap(iy + 1, h) * w; for (let c = 0; c < 4; c++) { const k = ((c & 2 ? Y1 : Y0) + (c & 1 ? X1 : X0)) * 4, al = s[k + 3] * (c & 1 ? tx : 1 - tx) * (c & 2 ? ty : 1 - ty); r += s[k] * al; g += s[k + 1] * al; b += s[k + 2] * al; a += al; } r /= 255; g /= 255; b /= 255; }
        else { const k = (wrap(Math.floor(w2), h) * w + wrap(Math.floor(u), w)) * 4; a = s[k + 3]; r = s[k] * a / 255; g = s[k + 1] * a / 255; b = s[k + 2] * a / 255; }
        if (t && a > 0) { const k = 255 / a, na = Math.max(0, Math.min(255, a * t[3] + t[7])), f = na / 255; r = Math.max(0, Math.min(255, r * k * t[0] + t[4])) * f; g = Math.max(0, Math.min(255, g * k * t[1] + t[5])) * f; b = Math.max(0, Math.min(255, b * k * t[2] + t[6])) * f; a = na; }
        out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a;
      }
    } };
  }
  const L = lut(p.stops, t, p.linearRgb), spread = p.spread ?? 0, fo = Math.max(-.98, Math.min(.98, p.focal ?? 0)), kind = p.kind;
  return { row: (y, x0, x1, out) => {
    let u = v[0] * (x0 + .5) + v[2] * (y + .5) + v[4], w = v[1] * (x0 + .5) + v[3] * (y + .5) + v[5];
    for (let x = x0, q = 0; x < x1; x++, q += 4, u += v[0], w += v[1]) {
      let g: number; if (kind === 'linear') g = u; else if (kind === 'cone') { g = Math.atan2(w, u) / (2 * Math.PI); if (g < 0) g++; } else if (!fo) g = Math.sqrt(u * u + w * w); else { const dx = u - fo, dd = dx * dx + w * w, b = fo * dx, k = b * b + dd * (1 - fo * fo); g = dd === 0 ? 0 : dd / (-b + Math.sqrt(Math.max(0, k))); }
      if (spread === 0) g = g < 0 ? 0 : g > 1 ? 1 : g; else if (spread === 2) g -= Math.floor(g); else { g = Math.abs(g) % 2; if (g > 1) g = 2 - g; }
      const k = (g * 256 + .5 | 0) * 4; out[q] = L[k]; out[q + 1] = L[k + 1]; out[q + 2] = L[k + 2]; out[q + 3] = L[k + 3];
    }
  } };
}

export type Blend = 'normal' | 'multiply' | 'screen' | 'lighten' | 'darken' | 'difference' | 'add' | 'subtract' | 'invert' | 'alpha' | 'erase' | 'overlay' | 'hardlight' | 'layer' | 'softlight' | 'dodge' | 'burn' | 'exclusion';
let acc = new Float32Array(1 << 20), rowbuf = new Float32Array(1 << 14), sum = new Float32Array(1 << 20);

export class Canvas {
  readonly w: number; readonly h: number; d: Uint8ClampedArray; x0: number; y0: number; x1 = 0; y1 = 0; hair = 1; unit = 1;   // the part that has been touched
  private seams: { x0: number; y0: number; x1: number; y1: number } | null = null;
  constructor(w: number, h: number) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); this.x0 = w; this.y0 = h; }
  clear(c?: Rgba) { if (c) { const [r, g, b, a] = c, k = a / 255, v = new Uint32Array(this.d.buffer), q = new Uint8ClampedArray([r * k, g * k, b * k, a]); v.fill(new Uint32Array(q.buffer)[0]); this.x0 = this.y0 = 0; this.x1 = this.w; this.y1 = this.h; } else { for (let y = this.y0; y < this.y1; y++) this.d.fill(0, (y * this.w + this.x0) * 4, (y * this.w + this.x1) * 4); this.x0 = this.w; this.y0 = this.h; this.x1 = this.y1 = 0; } return this; }
  touch(x0: number, y0: number, x1: number, y1: number) { if (x0 < this.x0) this.x0 = Math.max(0, x0); if (y0 < this.y0) this.y0 = Math.max(0, y0); if (x1 > this.x1) this.x1 = Math.min(this.w, x1); if (y1 > this.y1) this.y1 = Math.min(this.h, y1); }

  /** Shapes that share edges: between join() and done() their coverage adds up, so no light shines through the seams. */
  join() { if (sum.length < this.w * this.h * 4) sum = new Float32Array(this.w * this.h * 4); this.seams = { x0: this.w, y0: this.h, x1: 0, y1: 0 }; }
  done() {
    const s = this.seams; this.seams = null; if (!s || s.x1 <= s.x0) return; const d = this.d;
    for (let y = s.y0; y < s.y1; y++) for (let k = (y * this.w + s.x0) * 4, e = (y * this.w + s.x1) * 4; k < e; k += 4) { const a = sum[k + 3]; if (a <= 0) continue; const o = a > 255 ? 255 / a : 1, q = 1 - Math.min(1, a / 255); d[k] = sum[k] * o + d[k] * q; d[k + 1] = sum[k + 1] * o + d[k + 1] * q; d[k + 2] = sum[k + 2] * o + d[k + 2] * q; d[k + 3] = a * o + d[k + 3] * q; sum[k] = sum[k + 1] = sum[k + 2] = sum[k + 3] = 0; }
    this.touch(s.x0, s.y0, s.x1, s.y1);
  }

  /** even: overlaps make holes. loose: the edges are given one by one and close among themselves. */
  fill(path: Path, m: Mat, paint: Paint, o: { even?: boolean; loose?: boolean; tint?: Tint | null } = {}) { const r = rower(paint, m, o.tint ?? null); if (!r) return; const pts = flatten(path, m, !o.loose); this.scan(pts, r, !!o.even); }
  stroke(path: Path, m: Mat, line: Line, paint: Paint, tint: Tint | null = null) {
    const r = rower(paint, m, tint); if (!r) return; const s = scaleOf(m); let w = line.width; if (line.fixed) { const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]); const u = this.unit; if (line.fixed === 3) w = w * u / (s || 1); else if (line.fixed === 1) w = w * sy / (s || 1); else w = w * sx / (s || 1); }
    const least = line.hair === false ? 1 : Math.max(1, this.hair); if (w * s < least) { if (line.hair === false) { if (w * s < .02) return; const f = w * s, d = r; if (d.flat) d.flat = d.flat.map(v => v * f); } w = least / (s || 1); } this.scan(outline(path, m, w / 2, line), r, false);
  }
  private scan(p: { v: number[]; x0: number; y0: number; x1: number; y1: number }, r: { flat?: Float32Array; row?: Row }, even: boolean) {
    const W = this.w, H = this.h, bx = Math.max(0, Math.floor(p.x0)), by = Math.max(0, Math.floor(p.y0)), ex = Math.min(W, Math.ceil(p.x1) + 1), ey = Math.min(H, Math.ceil(p.y1) + 1), bw = ex - bx, bh = ey - by; if (!(bw > 0 && bh > 0)) return;
    const st = bw + 2, need = st * bh; if (acc.length < need) acc = new Float32Array(need); if (rowbuf.length < W * 4) rowbuf = new Float32Array(W * 4); const A = acc, v = p.v;
    for (let i = 0; i < v.length; i += 4) {
      let xa = v[i] - bx, ya = v[i + 1] - by, xb = v[i + 2] - bx, yb = v[i + 3] - by; if (ya === yb) continue; let dir = 1; if (ya > yb) { dir = -1; let q = xa; xa = xb; xb = q; q = ya; ya = yb; yb = q; } if (yb <= 0 || ya >= bh) continue;
      const k = (xb - xa) / (yb - ya); let x = xa; if (ya < 0) { x -= ya * k; ya = 0; } if (yb > bh) yb = bh;
      for (let y = Math.floor(ya); y < yb; y++) {
        const at = y * st, dy = Math.min(y + 1, yb) - Math.max(y, ya); if (dy <= 0) continue; const xn = x + k * dy, d = dy * dir; let l = x, h = xn; if (l > h) { l = xn; h = x; } x = xn;
        if (h <= 0) { A[at] += d; continue; } if (l >= bw) continue; if (l < 0) l = 0; if (h > bw) h = bw; const li = Math.floor(l), hc = Math.ceil(h);
        if (hc <= li + 1) { const xm = .5 * (l + h) - li; A[at + li] += d * (1 - xm); A[at + li + 1] += d * xm; }
        else { const s = 1 / (h - l), x0f = l - li, a0 = .5 * s * (1 - x0f) * (1 - x0f), x1f = h - hc + 1, am = .5 * s * x1f * x1f; A[at + li] += d * a0; if (hc === li + 2) A[at + li + 1] += d * (1 - a0 - am); else { const a1 = s * (1.5 - x0f); A[at + li + 1] += d * (a1 - a0); for (let xi = li + 2; xi < hc - 1; xi++) A[at + xi] += d * s; const a2 = a1 + (hc - li - 3) * s; A[at + hc - 1] += d * (1 - a2 - am); } A[at + hc] += d * am; }
      }
    }
    const s = this.seams, D = this.d, flat = r.flat; if (s) { if (bx < s.x0) s.x0 = bx; if (by < s.y0) s.y0 = by; if (ex > s.x1) s.x1 = ex; if (ey > s.y1) s.y1 = ey; } else this.touch(bx, by, ex, ey);
    for (let y = 0; y < bh; y++) {
      const at = y * st; let c = 0, first = -1, last = -1; for (let x = 0; x < bw; x++) { c += A[at + x]; let q = c < 0 ? -c : c; if (even) { q %= 2; if (q > 1) q = 2 - q; } else if (q > 1) q = 1; if (q > .002) { if (first < 0) first = x; last = x; A[at + x] = q; } else A[at + x] = 0; } A[at + bw] = A[at + bw + 1] = 0; if (first < 0) continue;
      if (r.row) r.row(y + by, bx + first, bx + last + 1, rowbuf); let k = ((y + by) * W + bx + first) * 4;
      for (let x = first, q = 0; x <= last; x++, k += 4, q += 4) {
        const f = A[at + x]; A[at + x] = 0; if (!f) continue; let R: number, G: number, B: number, a: number; if (flat) { R = flat[0] * f; G = flat[1] * f; B = flat[2] * f; a = flat[3] * f; } else { R = rowbuf[q] * f; G = rowbuf[q + 1] * f; B = rowbuf[q + 2] * f; a = rowbuf[q + 3] * f; }
        if (s) { sum[k] += R; sum[k + 1] += G; sum[k + 2] += B; sum[k + 3] += a; } else if (a >= 254.9) { D[k] = R; D[k + 1] = G; D[k + 2] = B; D[k + 3] = 255; } else { const u = 1 - a / 255; D[k] = R + D[k] * u; D[k + 1] = G + D[k + 1] * u; D[k + 2] = B + D[k + 2] * u; D[k + 3] = a + D[k + 3] * u; }
      }
    }
  }
  /** Lay another canvas of the same size on this one. mask keeps only what it covers. */
  lay(o: Canvas, blend: Blend = 'normal', alpha = 1, mask: Canvas | null = null, inverse = false) {
    let { x0, y0, x1, y1 } = o; if (mask && !inverse) { x0 = Math.max(x0, mask.x0); y0 = Math.max(y0, mask.y0); x1 = Math.min(x1, mask.x1); y1 = Math.min(y1, mask.y1); } if (x1 <= x0 || y1 <= y0) return; const D = this.d, S = o.d, M = mask?.d, f = MIX[blend];
    for (let y = y0; y < y1; y++) for (let k = (y * this.w + x0) * 4, e = (y * this.w + x1) * 4; k < e; k += 4) {
      let q = alpha; if (M) q *= inverse ? 1 - M[k + 3] / 255 : M[k + 3] / 255; const sa = S[k + 3] * q; if (sa <= 0) continue; const da = D[k + 3];
      if (blend === 'erase') { const u = 1 - sa / 255; D[k] *= u; D[k + 1] *= u; D[k + 2] *= u; D[k + 3] *= u; continue; } if (blend === 'alpha') { const u = sa / 255; D[k] *= u; D[k + 1] *= u; D[k + 2] *= u; D[k + 3] *= u; continue; }
      const u = 1 - sa / 255; if (!f) { D[k] = S[k] * q + D[k] * u; D[k + 1] = S[k + 1] * q + D[k + 1] * u; D[k + 2] = S[k + 2] * q + D[k + 2] * u; }
      else for (let j = 0; j < 3; j++) { const cs = S[k + j] / S[k + 3], cb = da ? Math.min(1, D[k + j] / da) : 0; D[k + j] = D[k + j] * u + S[k + j] * q * (1 - da / 255) + f(cb, cs) * sa * da / 255; } D[k + 3] = sa + da * u;
    }
    this.touch(x0, y0, x1, y1);
  }
  /** Straight colours again, for the window. */
  plain(): Uint8Array { const d = this.d, o = new Uint8Array(d.length); for (let k = 0; k < d.length; k += 4) { const a = d[k + 3]; if (a === 255) { o[k] = d[k]; o[k + 1] = d[k + 1]; o[k + 2] = d[k + 2]; o[k + 3] = 255; } else if (a) { const f = 255 / a; o[k] = Math.min(255, d[k] * f + .5); o[k + 1] = Math.min(255, d[k + 1] * f + .5); o[k + 2] = Math.min(255, d[k + 2] * f + .5); o[k + 3] = a; } } return o; }
  /** Three box blurs, close to a bell curve. Sizes are full widths in pixels. edge: what lies on the border goes on beyond it. */
  blur(bx: number, by: number, passes = 3, edge = false) { if (!(bx > 1) && !(by > 1) || this.x1 <= this.x0) return this; const gx = Math.ceil(bx * passes / 2) + 1, gy = Math.ceil(by * passes / 2) + 1; this.touch(this.x0 - gx, this.y0 - gy, this.x1 + gx, this.y1 + gy); for (let i = 0; i < passes; i++) { if (bx > 1) this.box(Math.min(bx, 255), true, edge); if (by > 1) this.box(Math.min(by, 255), false, edge); } return this; }
  private box(size: number, across: boolean, edge: boolean) {
    const { x0, y0, x1, y1, w, d } = this, n = across ? x1 - x0 : y1 - y0, lines = across ? y1 - y0 : x1 - x0, step = across ? 4 : w * 4, r = Math.max(0, (size - 1) / 2), ri = Math.floor(r), fr = r - ri, div = 1 / (2 * r + 1), t = new Float32Array(n * 4);
    for (let l = 0; l < lines; l++) { const s = across ? ((y0 + l) * w + x0) * 4 : (y0 * w + x0 + l) * 4; for (let c = 0; c < 4; c++) { for (let i = 0, k = s + c; i < n; i++, k += step) t[i] = d[k]; const A = edge && (across ? x0 === 0 : y0 === 0) ? t[0] : 0, Z = edge && (across ? x1 === w : y1 === this.h) ? t[n - 1] : 0; let q = A * ri; for (let i = 0; i <= ri; i++) q += i < n ? t[i] : Z; for (let i = 0, k = s + c; i < n; i++, k += step) { const a = i + ri + 1, b = i - ri - 1; const v = a < n ? t[a] : Z; d[k] = (q + fr * (v + (b >= 0 ? t[b] : A))) * div; q += v - (i - ri >= 0 ? t[i - ri] : A); } } }
  }
  shift(dx: number, dy: number) { const o = new Canvas(this.w, this.h), x = Math.round(dx), y = Math.round(dy); for (let r = this.y0; r < this.y1; r++) { const t = r + y; if (t < 0 || t >= this.h) continue; const a = Math.max(this.x0, -x), b = Math.min(this.x1, this.w - x); if (b > a) o.d.set(this.d.subarray((r * this.w + a) * 4, (r * this.w + b) * 4), (t * this.w + a + x) * 4); } o.touch(this.x0 + x, this.y0 + y, this.x1 + x, this.y1 + y); return o; }
  /** Its silhouette in one colour. */
  silhouette(c: Rgba, strength: number, inverse = false) { const o = new Canvas(this.w, this.h), a0 = c[3] / 255, X0 = inverse ? 0 : this.x0, Y0 = inverse ? 0 : this.y0, X1 = inverse ? this.w : this.x1, Y1 = inverse ? this.h : this.y1; for (let y = Y0; y < Y1; y++) for (let k = (y * this.w + X0) * 4, e = (y * this.w + X1) * 4; k < e; k += 4) { const v = inverse ? 255 - this.d[k + 3] : this.d[k + 3], a = Math.min(255, v * strength) * a0; if (!a) continue; const f = a / 255; o.d[k] = c[0] * f; o.d[k + 1] = c[1] * f; o.d[k + 2] = c[2] * f; o.d[k + 3] = a; } o.touch(X0, Y0, X1, Y1); return o; }
  copy() { const o = new Canvas(this.w, this.h); o.d.set(this.d); o.x0 = this.x0; o.y0 = this.y0; o.x1 = this.x1; o.y1 = this.y1; return o; }
}
const hard = (b: number, s: number) => s <= .5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
const MIX: Partial<Record<Blend, (b: number, s: number) => number>> = { multiply: (b, s) => b * s, screen: (b, s) => b + s - b * s, lighten: Math.max, darken: Math.min, difference: (b, s) => Math.abs(b - s), add: (b, s) => Math.min(1, b + s), subtract: (b, s) => Math.max(0, b - s), invert: b => 1 - b, overlay: (b, s) => hard(s, b), hardlight: hard, exclusion: (b, s) => b + s - 2 * b * s, dodge: (b, s) => s >= 1 ? 1 : Math.min(1, b / (1 - s)), burn: (b, s) => s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s), softlight: (b, s) => s <= .5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= .25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b) };

const LIMIT = 4e6;
function curve(p: Path, i: number, x: number, y: number, m: Mat, to: (x: number, y: number) => void) {
  const X = (a: number, b: number) => m[0] * a + m[2] * b + m[4], Y = (a: number, b: number) => m[1] * a + m[3] * b + m[5];
  if (p[i] === 2) { const cx = X(p[i + 1], p[i + 2]), cy = Y(p[i + 1], p[i + 2]), ex = X(p[i + 3], p[i + 4]), ey = Y(p[i + 3], p[i + 4]), d = Math.hypot(x - 2 * cx + ex, y - 2 * cy + ey), n = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(d) * 1.1))); for (let k = 1; k < n; k++) { const t = k / n, u = 1 - t; to(u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey); } to(ex, ey); }
  else { const ax = X(p[i + 1], p[i + 2]), ay = Y(p[i + 1], p[i + 2]), bx = X(p[i + 3], p[i + 4]), by = Y(p[i + 3], p[i + 4]), ex = X(p[i + 5], p[i + 6]), ey = Y(p[i + 5], p[i + 6]), d = Math.max(Math.hypot(x - 2 * ax + bx, y - 2 * ay + by), Math.hypot(ax - 2 * bx + ex, ay - 2 * by + ey)), n = Math.min(96, Math.max(1, Math.ceil(Math.sqrt(d * 2.2)))); for (let k = 1; k < n; k++) { const t = k / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t; to(a * x + b * ax + c * bx + e * ex, a * y + b * ay + c * by + e * ey); } to(ex, ey); }
}
const SIZE = [3, 3, 5, 7];
function flatten(p: Path, m: Mat, close: boolean) {
  const v: number[] = []; let x = 0, y = 0, sx = 0, sy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const see = (a: number, b: number) => { if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }, to = (a: number, b: number) => { v.push(x, y, a, b); see(a, b); x = a; y = b; };
  for (let i = 0; i < p.length; i += SIZE[p[i]]) { const k = p[i]; if (k < 2) { const a = m[0] * p[i + 1] + m[2] * p[i + 2] + m[4], b = m[1] * p[i + 1] + m[3] * p[i + 2] + m[5]; if (k) to(a, b); else { if (close && (x !== sx || y !== sy)) to(sx, sy); x = sx = a; y = sy = b; see(a, b); } } else curve(p, i, x, y, m, to); if (v.length > LIMIT) throw new Error('too much detail'); }
  if (close && (x !== sx || y !== sy)) to(sx, sy); return { v, x0, y0, x1, y1 };
}
/** A line as many small pieces, all turning the same way so that they add up instead of cancelling. */
function outline(p: Path, m: Mat, r: number, line: Line) {
  const v: number[] = []; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const s = scaleOf(m) || 1, near: Mat = [s, 0, 0, s, 0, 0], X = (a: number, b: number) => (m[0] * a + m[2] * b) / s + m[4], Y = (a: number, b: number) => (m[1] * a + m[3] * b) / s + m[5], R = r * s;
  const poly = (q: number[]) => { let area = 0; const n = q.length, t = new Array<number>(n); for (let i = 0; i < n; i += 2) { const a = X(q[i], q[i + 1]), b = Y(q[i], q[i + 1]); t[i] = a; t[i + 1] = b; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; } for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; area += t[i] * t[j + 1] - t[j] * t[i + 1]; } if (area > 0) for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; v.push(t[i], t[i + 1], t[j], t[j + 1]); } else for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; v.push(t[j], t[j + 1], t[i], t[i + 1]); } if (v.length > LIMIT) throw new Error('too much detail'); };
  const arc = (x: number, y: number, from: number, sweep: number) => { const n = Math.max(2, Math.ceil(Math.abs(sweep) * Math.sqrt(R + 1) * .9)), q = [x, y]; for (let i = 0; i <= n; i++) { const a = from + sweep * i / n; q.push(x + Math.cos(a) * R, y + Math.sin(a) * R); } poly(q); };
  const cap = (x: number, y: number, dx: number, dy: number, k: number) => { if (k === 1) return; if (k === 0) arc(x, y, Math.atan2(dx, -dy), -Math.PI); else poly([x - dy * R, y + dx * R, x + dx * R - dy * R, y + dy * R + dx * R, x + dx * R + dy * R, y + dy * R - dx * R, x + dy * R, y - dx * R]); };
  const corner = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
    const cr = ax * by - ay * bx, dt = ax * bx + ay * by; if (Math.abs(cr) < 1e-6 && dt > 0) return; const o = cr > 0 ? -1 : 1, px = x - ay * R * o, py = y + ax * R * o, qx = x - by * R * o, qy = y + bx * R * o, j = line.join ?? 0;
    if (j === 0 && (dt < .95 || R > 12)) { const a = Math.atan2(ax * o, -ay * o); let sw = Math.atan2(bx * o, -by * o) - a; if (sw > Math.PI) sw -= 2 * Math.PI; if (sw < -Math.PI) sw += 2 * Math.PI; arc(x, y, a, sw); }
    else if (j === 2) { const half = Math.sqrt(Math.max(0, (1 + dt) / 2)); if (half > 1e-3 && 1 / half <= (line.miter ?? 3)) { const mx = (px + qx) / 2 - x, my = (py + qy) / 2 - y, l = Math.hypot(mx, my) || 1, k = R / half / l; poly([x, y, px, py, x + mx * k, y + my * k, qx, qy]); } else poly([x, y, px, py, qx, qy]); }
    else poly([x, y, px, py, qx, qy]);
  };
  let pts: number[] = []; const flush = () => {
    const n = pts.length / 2; if (!n) return; if (n === 1) { if ((line.cap ?? 0) !== 1) cap(pts[0], pts[1], 1, 0, line.cap ?? 0), cap(pts[0], pts[1], -1, 0, line.cap ?? 0); pts = []; return; }
    const closed = line.close !== false && n > 2 && Math.abs(pts[0] - pts[n * 2 - 2]) < 1e-3 && Math.abs(pts[1] - pts[n * 2 - 1]) < 1e-3; let lx = 0, ly = 0, fx = 0, fy = 0, any = false;
    for (let i = 0; i + 3 < pts.length; i += 2) { const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3], l = Math.hypot(bx - ax, by - ay); if (l < 1e-9) continue; const dx = (bx - ax) / l, dy = (by - ay) / l, nx = -dy * R, ny = dx * R; poly([ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny]); if (any) corner(ax, ay, lx, ly, dx, dy); else { fx = dx; fy = dy; any = true; if (!closed) cap(ax, ay, -dx, -dy, line.cap ?? 0); } lx = dx; ly = dy; }
    const e = pts.length; if (!any) cap(pts[0], pts[1], 1, 0, line.cap ?? 0), cap(pts[0], pts[1], -1, 0, line.cap ?? 0); else if (closed) corner(pts[e - 2], pts[e - 1], lx, ly, fx, fy); else cap(pts[e - 2], pts[e - 1], lx, ly, line.endCap ?? line.cap ?? 0); pts = [];
  };
  let x = 0, y = 0; const to = (a: number, b: number) => { pts.push(a, b); x = a; y = b; };
  for (let i = 0; i < p.length; i += SIZE[p[i]]) { const k = p[i]; if (k === 0) { const a = p[i + 1] * s, b = p[i + 2] * s; if (pts.length && Math.abs(a - x) < 1e-6 && Math.abs(b - y) < 1e-6) continue; flush(); to(a, b); } else if (k === 1) to(p[i + 1] * s, p[i + 2] * s); else curve(p, i, x, y, near, to); }
  flush(); return { v, x0, y0, x1, y1 };
}
/** Where a path lies, handles included. */
export function extent(p: Path, m: Mat = ONE, into = [Infinity, Infinity, -Infinity, -Infinity], pad = 0) { for (let i = 0; i < p.length; i += SIZE[p[i]]) for (let j = i + 1; j < i + SIZE[p[i]]; j += 2) { const x = m[0] * p[j] + m[2] * p[j + 1] + m[4], y = m[1] * p[j] + m[3] * p[j + 1] + m[5]; if (x - pad < into[0]) into[0] = x - pad; if (y - pad < into[1]) into[1] = y - pad; if (x + pad > into[2]) into[2] = x + pad; if (y + pad > into[3]) into[3] = y + pad; } return into; }
