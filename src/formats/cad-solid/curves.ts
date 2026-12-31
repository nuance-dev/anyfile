// Points on exact curves and surfaces, for the few shapes that have to be rebuilt from them.
import { add, cross, dot, sub, unit, len, across, type Curve, type Net, type Spline, type Surface, type V3 } from './model.ts';

function basis(deg: number, k: number[], t: number, n: number) {
  let s = deg; while (s < n - 1 && t >= k[s + 1]) s++; const b = [1], l: number[] = [], r: number[] = [];
  for (let j = 1; j <= deg; j++) { l[j] = t - k[s + 1 - j]; r[j] = k[s + j] - t; let q = 0; for (let i = 0; i < j; i++) { const w = r[i + 1] + l[j - i], x = w ? b[i] / w : 0; b[i] = q + r[i + 1] * x; q = l[j - i] * x; } b[j] = q; } return { s: s - deg, b };
}
export function onSpline(c: Spline, t: number): V3 { const { s, b } = basis(c.deg, c.knots, t, c.poles.length), o = [0, 0, 0, 0]; b.forEach((v, i) => { const p = c.poles[s + i], w = v * (c.w?.[s + i] ?? 1); for (let k = 0; k < 3; k++) o[k] += p[k] * w; o[3] += w; }); return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; }
export function onNet(c: Net, u: number, v: number): V3 { const a = basis(c.du, c.ku, u, c.nu), b = basis(c.dv, c.kv, v, c.nv), o = [0, 0, 0, 0]; a.b.forEach((x, i) => b.b.forEach((y, j) => { const n = (a.s + i) * c.nv + b.s + j, p = c.poles[n], w = x * y * (c.w?.[n] ?? 1); for (let k = 0; k < 3; k++) o[k] += p[k] * w; o[3] += w; })); return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; }
const spin = (at: { o: V3; z: V3; x: V3 }, r: number, u: number, h = 0): V3 => { const y = cross(at.z, at.x); return add(add(add(at.o, at.x, r * Math.cos(u)), y, r * Math.sin(u)), at.z, h); };
export function onCurve(c: Curve, t: number): V3 { if (c.t === 'line') return add(c.o, c.d, t); if (c.t === 'circle') return spin(c.at, c.r, t); if (c.t === 'ellipse') { const y = cross(c.at.z, c.at.x); return add(add(c.at.o, c.at.x, c.a * Math.cos(t)), y, c.b * Math.sin(t)); } return onSpline(c, t); }
/** Null where the way a surface is measured is not known. */
export function onSurface(s: Surface, u: number, v: number): V3 | null {
  switch (s.t) {
    case 'plane': return add(add(s.at.o, s.at.x, u), cross(s.at.z, s.at.x), v); case 'cylinder': return spin(s.at, s.r, u, v); case 'cone': return spin(s.at, s.r + v * Math.tan(s.angle), u, v);
    case 'sphere': return spin(s.at, s.r * Math.cos(v), u, s.r * Math.sin(v)); case 'torus': return spin(s.at, s.R + s.r * Math.cos(v), u, s.r * Math.sin(v)); case 'net': return onNet(s, u, v);
  }
  return null;
}
export const span = (c: Spline): [number, number] => [c.knots[c.deg], c.knots[c.poles.length]];
export function trace(c: Curve, n = 48): V3[] { const [a, b] = c.t === 'spline' ? span(c) : [0, c.t === 'line' ? 1 : 2 * Math.PI]; const m = c.t === 'spline' ? Math.min(400, Math.max(n, c.poles.length * 2)) : n; return Array.from({ length: m + 1 }, (_, i) => onCurve(c, a + (b - a) * i / m)); }

/** Slopes for a smooth run through rows of numbers, measured along t. */
const slopes = (t: number[], p: number[][]) => p.map((_, i) => { const n = p.length - 1, a = Math.max(0, i - 1), b = Math.min(n, i + 1); if (a === i || b === i) { const j = a === i ? b : a, d = t[j] - t[i], one = p[i].map((v, k) => (p[j][k] - v) / d); const j2 = a === i ? i + 2 : i - 2; if (j2 < 0 || j2 > n) return one; const d2 = t[j2] - t[j], two = p[i].map((_, k) => (p[j2][k] - p[j][k]) / d2); return one.map((v, k) => v + (v - two[k]) * d / (d + d2)); } const h = t[i] - t[a], g = t[b] - t[i]; return p[i].map((v, k) => ((v - p[a][k]) / h * g + (p[b][k] - v) / g * h) / (h + g)); });
/** Cubic pieces with one tangent at each point: rows of poles and the knots that go with them. */
export function smooth(t: number[], rows: number[][]) {
  const m = slopes(t, rows), n = rows.length, poles = [rows[0]], k = [t[0], t[0], t[0], t[0]];
  for (let i = 0; i < n - 1; i++) { const h = (t[i + 1] - t[i]) / 3; poles.push(rows[i].map((v, c) => v + m[i][c] * h), rows[i + 1].map((v, c) => v - m[i + 1][c] * h)); if (i < n - 2) k.push(t[i + 1], t[i + 1]); } poles.push(rows[n - 1]); k.push(t[n - 1], t[n - 1], t[n - 1], t[n - 1]); return { poles, knots: k };
}
export function apart(p: V3[], tol = 1e-9) { const o: V3[] = []; for (const q of p) if (!o.length || len(sub(q, o[o.length - 1])) > tol) o.push(q); return o; }
const chord = (p: V3[]) => { const t = [0]; for (let i = 1; i < p.length; i++) t.push(t[i - 1] + len(sub(p[i], p[i - 1]))); return t; };
export function through(points: V3[]): Curve | null { const p = apart(points); if (p.length < 2) return null; if (p.length === 2) return { t: 'spline', deg: 1, poles: p, knots: [0, 0, 1, 1] }; const s = smooth(chord(p), p); return { t: 'spline', deg: 3, poles: s.poles as V3[], knots: s.knots }; }

/** The tube a ball of radius r leaves when it rolls along a path. near: points on the part that is wanted; the seam goes to the other side. */
export function tube(path: V3[], r: number, near: V3[]): Surface | null {
  let p = apart(path, r * 1e-4); if (p.length < 2) return null; if (p.length > 160) { const s = p.length / 160; p = Array.from({ length: 161 }, (_, i) => p[Math.min(p.length - 1, Math.round(i * s))]); p = apart(p, r * 1e-4); }
  const n = p.length, round = len(sub(p[0], p[n - 1])) < r * 1e-3; if (!round) { p = [add(p[0], unit(sub(p[0], p[1])), r * .3), ...p, add(p[n - 1], unit(sub(p[n - 1], p[n - 2])), r * .3)]; }
  const t = chord(p), d = slopes(t, p).map(v => unit(v as V3)), x: V3[] = [across(d[0])]; for (let i = 1; i < p.length; i++) { const a = x[i - 1]; x.push(unit(add(a, d[i], -dot(a, d[i])))); }
  let cx = 0, sy = 0; for (const q of near) { let j = 0, best = Infinity; for (let i = 0; i < p.length; i++) { const e = len(sub(q, p[i])); if (e < best) { best = e; j = i; } } const v = sub(q, p[j]); const a = Math.atan2(dot(v, cross(d[j], x[j])), dot(v, x[j])); cx += Math.cos(a); sy += Math.sin(a); }
  const seam = Math.atan2(sy, cx) + Math.PI, h = Math.SQRT1_2, ring = Array.from({ length: 9 }, (_, k) => ({ a: seam + k * Math.PI / 4, w: k & 1 ? h : 1 })), nv = 9;
  const rows = p.map((c, i) => { const y = cross(d[i], x[i]); return ring.flatMap(({ a, w }) => add(add(c, x[i], r / w * Math.cos(a)), y, r / w * Math.sin(a))); }), s = smooth(t, rows), poles: V3[] = []; for (const row of s.poles) for (let k = 0; k < nv; k++) poles.push([row[k * 3], row[k * 3 + 1], row[k * 3 + 2]]);
  return { t: 'net', du: 3, dv: 2, nu: s.poles.length, nv, poles, w: s.poles.flatMap(() => ring.map(g => g.w)), ku: s.knots, kv: [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4] };
}
