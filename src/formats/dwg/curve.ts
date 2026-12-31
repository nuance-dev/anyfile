import type { P2, P3 } from './bits.ts';

/** Three axes and a place, by column: what stands in a block goes through one of these. */
export type M = number[];
export const ONE: M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
export const mul = (a: M, b: M): M => { const o: number[] = []; for (let c = 0; c < 4; c++) { const x = b[c * 3], y = b[c * 3 + 1], z = b[c * 3 + 2]; for (let r = 0; r < 3; r++) o.push(a[r] * x + a[3 + r] * y + a[6 + r] * z + (c === 3 ? a[9 + r] : 0)); } return o; };
export const on = (m: M, p: number[]): P3 => { const z = p[2] ?? 0; return [m[0] * p[0] + m[3] * p[1] + m[6] * z + m[9], m[1] * p[0] + m[4] * p[1] + m[7] * z + m[10], m[2] * p[0] + m[5] * p[1] + m[8] * z + m[11]]; };
export const along = (m: M, p: number[]): P3 => { const z = p[2] ?? 0; return [m[0] * p[0] + m[3] * p[1] + m[6] * z, m[1] * p[0] + m[4] * p[1] + m[7] * z, m[2] * p[0] + m[5] * p[1] + m[8] * z]; };
export const cross = (a: number[], b: number[]): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: number[]): P3 => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-300 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1]; };
/** The plane a flat thing was drawn in, from its normal alone (the format's own rule). */
export function plane(n?: number[]): M { if (!n || n[0] === 0 && n[1] === 0 && n[2] >= 0) return ONE; const z = unit(n), x = unit(Math.abs(z[0]) < 1 / 64 && Math.abs(z[1]) < 1 / 64 ? cross([0, 1, 0], z) : cross([0, 0, 1], z)), y = unit(cross(z, x)); return [...x, ...y, ...z, 0, 0, 0]; }
export const move = (x: number, y: number, z = 0): M => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
export const turn = (a: number): M => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, -s, c, 0, 0, 0, 1, 0, 0, 0]; };
export const size = (x: number, y = x, z = x): M => [x, 0, 0, 0, y, 0, 0, 0, z, 0, 0, 0];
/** World to page, for an eye that looks from `dir`. */
export function look(dir: number[], twist = 0): M { const z = unit(dir), x = Math.abs(z[0]) < 1e-9 && Math.abs(z[1]) < 1e-9 ? [z[2] < 0 ? -1 : 1, 0, 0] : unit(cross([0, 0, 1], z)), y = cross(z, x), m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2], 0, 0, 0]; return twist ? mul(turn(twist), m) : m; }

/** A path: where it starts, then points to go to, or arcs: middle, two axes, from, to. */
export interface Arc { c: number[]; u: number[]; v: number[]; a: number; b: number }
export type Step = number[] | Arc;
export interface Way { at: number[]; go: Step[]; shut?: boolean }
export const isArc = (s: Step): s is Arc => !Array.isArray(s);
export const spot = (s: Arc, t: number) => { const c = Math.cos(t), n = Math.sin(t); return s.c.map((v, i) => v + s.u[i] * c + s.v[i] * n); };
export const through = (m: M, w: Way): Way => ({ at: on(m, w.at), go: w.go.map(s => isArc(s) ? { c: on(m, s.c), u: along(m, s.u), v: along(m, s.v), a: s.a, b: swept(s.a, s.b) } : on(m, s)), shut: w.shut });
/** Where a sweep ends, never more than once around. */
export const swept = (a: number, b: number) => { const d = b - a; return !Number.isFinite(d) ? a : Math.abs(d) > 2 * Math.PI + 1e-9 ? a + (d % (2 * Math.PI) || 2 * Math.PI) : b; };

export function arc(c: number[], r: number, a: number, b: number): Way { const s: Arc = { c: [c[0], c[1], c[2] ?? 0], u: [r, 0, 0], v: [0, r, 0], a, b }; return { at: spot(s, a), go: [s] }; }
/** Points joined by lines and arcs, a bulge being the tangent of a quarter of the arc. */
export function bulged(p: P2[], bulges: number[] | undefined, z: number, shut: boolean): Way {
  const go: Step[] = [], n = p.length, k = shut ? n : n - 1; for (let i = 0; i < k; i++) { const a = p[i], b = p[(i + 1) % n], g = bulges?.[i] ?? 0; if (Math.abs(g) < 1e-9 || !Number.isFinite(g)) { go.push([b[0], b[1], z]); continue; } const h = (1 - g * g) / (4 * g), dx = b[0] - a[0], dy = b[1] - a[1], cx = (a[0] + b[0]) / 2 - dy * h, cy = (a[1] + b[1]) / 2 + dx * h, r = Math.hypot(a[0] - cx, a[1] - cy); if (!(r > 0) || r > 1e9 * Math.hypot(dx, dy)) { go.push([b[0], b[1], z]); continue; } const s = Math.atan2(a[1] - cy, a[0] - cx); go.push({ c: [cx, cy, z], u: [r, 0, 0], v: [0, r, 0], a: s, b: s + 4 * Math.atan(g) }); }
  return { at: [p[0][0], p[0][1], z], go, shut };
}
/** The same path as short straight pieces. */
export function straight(w: Way, fine = 48): number[][] { const o = [w.at]; for (const s of w.go) if (isArc(s)) { const d = s.b - s.a, n = Math.max(2, Math.min(720, Math.ceil(Math.abs(d) / Math.PI * fine))); for (let i = 1; i <= n; i++) o.push(spot(s, s.a + d * i / n)); } else o.push(s); return o; }

export interface Spline { degree: number; knots: number[]; ctrl: number[][]; weights?: number[]; fit?: number[][]; t0?: number[]; t1?: number[]; closed?: number }
export function spline(s: Spline): number[][] {
  if (!s.ctrl?.length) return s.fit?.length ? fitted(s.fit, s.t0, s.t1) : []; const p = s.degree, n = s.ctrl.length, k = s.knots; if (n < p + 1 || k.length < n + p + 1) return s.ctrl; const dim = s.ctrl[0].length, out: number[][] = [], per = n > 4000 ? 2 : n > 600 ? 5 : p === 1 ? 1 : 14;
  const at = (t: number, i: number) => { const d: number[][] = []; for (let j = 0; j <= p; j++) { const q = s.ctrl[i - p + j], w = s.weights?.[i - p + j] ?? 1; d.push([...q.map(v => v * w), w]); } for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) { const a = i - p + j, den = k[a + p - r + 1] - k[a], f = den ? (t - k[a]) / den : 0; for (let c = 0; c <= dim; c++) d[j][c] = d[j - 1][c] * (1 - f) + d[j][c] * f; } const w = d[p][dim] || 1; return d[p].slice(0, dim).map(v => v / w); };
  for (let i = p; i < n; i++) { const a = k[i], b = k[i + 1]; if (!(b > a)) continue; for (let j = out.length ? 1 : 0; j <= per; j++) out.push(at(a + (b - a) * j / per, i)); } return out.length > 1 ? out : s.ctrl;
}
/** A smooth curve through points, with the end directions when they are known. */
export function fitted(p: number[][], t0?: number[], t1?: number[]): number[][] {
  const q = p.filter((a, i) => !i || Math.hypot(...a.map((v, k) => v - p[i - 1][k])) > 0), n = q.length - 1; if (n < 2 && !(t0 && Math.hypot(...t0))) return q; if (n < 1) return q; const t = [0]; for (let i = 1; i <= n; i++) t.push(t[i - 1] + Math.hypot(...q[i].map((v, k) => v - q[i - 1][k]))); const dim = q[0].length, m: number[][] = q.map(() => Array(dim).fill(0)), d0 = t0 && Math.hypot(...t0) > 1e-9 ? unit(t0) : null, d1 = t1 && Math.hypot(...t1) > 1e-9 ? unit(t1) : null;
  for (let c = 0; c < dim; c++) { const a = Array(n + 1).fill(0), b = Array(n + 1).fill(1), e = Array(n + 1).fill(0), r = Array(n + 1).fill(0); if (d0) r[0] = d0[c]; else { b[0] = 2; e[0] = 1; r[0] = 3 * (q[1][c] - q[0][c]) / (t[1] - t[0]); } if (d1) r[n] = d1[c]; else { b[n] = 2; a[n] = 1; r[n] = 3 * (q[n][c] - q[n - 1][c]) / (t[n] - t[n - 1]); }
    for (let i = 1; i < n; i++) { const h0 = t[i] - t[i - 1], h1 = t[i + 1] - t[i]; a[i] = h1; b[i] = 2 * (h0 + h1); e[i] = h0; r[i] = 3 * (h1 * (q[i][c] - q[i - 1][c]) / h0 + h0 * (q[i + 1][c] - q[i][c]) / h1); }
    for (let i = 1; i <= n; i++) { const f = a[i] / b[i - 1]; b[i] -= f * e[i - 1]; r[i] -= f * r[i - 1]; } m[n][c] = r[n] / b[n]; for (let i = n - 1; i >= 0; i--) m[i][c] = (r[i] - e[i] * m[i + 1][c]) / b[i]; }
  const out = [q[0]]; for (let i = 0; i < n; i++) { const h = t[i + 1] - t[i], per = n > 2000 ? 3 : 12; for (let j = 1; j <= per; j++) { const u = j / per, u2 = u * u, u3 = u2 * u; out.push(q[i].map((v, c) => v * (2 * u3 - 3 * u2 + 1) + m[i][c] * h * (u3 - 2 * u2 + u) + q[i + 1][c] * (3 * u2 - 2 * u3) + m[i + 1][c] * h * (u3 - u2))); } } return out;
}

/** Cuts a run of points into the dashes of a line type; text marks in it are handed back with their place and direction. */
export function dashed(p: number[][], d: number[], mark?: (i: number, x: number, y: number, a: number) => void): number[][][] | null {
  let total = 0; const len = [0]; for (let i = 1; i < p.length; i++) len.push(total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); const period = d.reduce((a, v) => a + Math.abs(v), 0); if (!(period > 0) || total / period > 3000) return null; const first = Math.max(0, d[0]), turns = Math.floor((total - first * .5) / period); if (turns < 1) return null;
  const out: number[][][] = []; let seg = 1; const at = (s: number) => { const i = seg, l = len[i] - len[i - 1], f = l > 0 ? (s - len[i - 1]) / l : 0; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f]; }, go = (s: number) => { while (seg < p.length - 1 && len[seg] < s) seg++; };
  const stretch = (a: number, b: number) => { go(a); const q = [at(a)]; while (seg < p.length - 1 && len[seg] < b) { q.push([p[seg][0], p[seg][1]]); seg++; } q.push(at(Math.min(b, total))); out.push(q); };
  let s = (total - turns * period + first) / 2; if (s > 0) stretch(0, s); for (let k = 0; k < turns; k++) for (let j = 1; j <= d.length; j++) { if (j === d.length) { stretch(s, k === turns - 1 ? total : s + first); s += first; break; } const v = d[j]; if (mark) { go(s); const i = seg, q = at(s); mark(j, q[0], q[1], Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0])); } if (v >= 0) stretch(s, s + v); s += Math.abs(v); } return out;
}

/** Where the lines of a pattern cross an area, by the even-odd rule. */
export function shaded(loops: number[][][], l: { a: number; p: number[]; d: number[]; dashes: number[] }, budget: { n: number }): number[][][] | null {
  const c = Math.cos(l.a), s = Math.sin(l.a), off = -l.d[0] * s + l.d[1] * c, shift = l.d[0] * c + l.d[1] * s; if (!(Math.abs(off) > 1e-12)) return []; const rot = loops.map(q => q.map(([x, y]) => [(x - l.p[0]) * c + (y - l.p[1]) * s, -(x - l.p[0]) * s + (y - l.p[1]) * c])); let lo = Infinity, hi = -Infinity; for (const q of rot) for (const v of q) { if (v[1] < lo) lo = v[1]; if (v[1] > hi) hi = v[1]; }
  const k0 = Math.ceil(Math.min(lo / off, hi / off)), k1 = Math.floor(Math.max(lo / off, hi / off)), count = k1 - k0 + 1; if (!(count >= 0) || count > 4000 || (budget.n -= count) < 0) return count > 0 ? null : []; const rows: number[][] = Array.from({ length: count }, () => []);
  for (const q of rot) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if (a[1] === b[1]) continue; const f = Math.min(a[1] / off, b[1] / off), g = Math.max(a[1] / off, b[1] / off); for (let k = Math.max(k0, Math.ceil(f)); k <= k1 && k < g; k++) rows[k - k0].push(a[0] + (b[0] - a[0]) * (k * off - a[1]) / (b[1] - a[1])); }
  const out: number[][][] = [], back = (x: number, y: number) => [x * c - y * s + l.p[0], x * s + y * c + l.p[1]], period = l.dashes.reduce((a, v) => a + Math.abs(v), 0);
  for (let r = 0; r < count; r++) { const xs = rows[r].sort((a, b) => a - b), y = (r + k0) * off, x0 = (r + k0) * shift; for (let i = 0; i + 1 < xs.length; i += 2) { const a = xs[i], b = xs[i + 1]; if (!(b > a)) continue; if (!(period > 0)) { out.push([back(a, y), back(b, y)]); continue; } if ((budget.n -= (b - a) / period * l.dashes.length) < 0) return null; for (let t = x0 + Math.floor((a - x0) / period) * period; t < b;) for (const d of l.dashes) { const e = t + Math.abs(d); if (d >= 0 && e >= a && t <= b) { const f = Math.max(a, t), g = Math.min(b, e); if (g >= f) out.push([back(f, y), back(g, y)]); } t = e; } } }
  return out;
}
