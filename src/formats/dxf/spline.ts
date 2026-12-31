import { type Path } from './draw.ts';
/** A NURBS curve as smooth pieces. dim is how many numbers a point has; the result is [point, slope] pairs along the curve. */
export function nurbs(deg: number, knots: number[], pts: number[][], weights?: number[]): { p: number[]; t: number[] }[][] {
  const n = pts.length; if (n < 2 || deg < 1 || n > 100000) return []; deg = Math.min(deg, n - 1); if (knots.length < n + deg + 1 || knots.some(k => !Number.isFinite(k))) { knots = []; for (let i = 0; i <= n + deg; i++) knots.push(Math.max(0, Math.min(n - deg, i - deg))); }
  const D = pts[0].length, w = weights?.length === n && weights.every(x => x > 0) ? weights : null, H = pts.map((p, i) => { const k = w ? w[i] : 1; return [...p.map(v => v * k), k]; });
  const at = (u: number, s: number, derive: boolean): number[] => { const d = Array.from({ length: deg + 1 }, (_, j) => H[Math.max(0, Math.min(n - 1, j + s - deg))].slice()); for (let r = 1; r <= deg; r++) { if (derive && r === deg) break; for (let j = deg; j >= r; j--) { const a = knots[j + s - deg], b = knots[j + 1 + s - r], f = b > a ? (u - a) / (b - a) : 0; for (let k = 0; k <= D; k++) d[j][k] = (1 - f) * d[j - 1][k] + f * d[j][k]; } } if (derive) { const l = knots[s + 1] - knots[s] || 1; return d[deg].map((v, k) => (v - d[deg - 1][k]) * deg / l); } return d[deg]; };
  const out: { p: number[]; t: number[] }[][] = []; let run: { p: number[]; t: number[] }[] = [];
  for (let s = deg; s < n; s++) { const a = knots[s], b = knots[s + 1]; if (!(b > a)) continue; const parts = deg === 1 ? 1 : n > 5000 ? 1 : w || deg > 3 ? 4 : 2; run = []; for (let i = 0; i <= parts; i++) { const u = a + (b - a) * i / parts, h = at(u, s, false), g = at(u, s, true), k = h[D] || 1, p = h.slice(0, D).map(v => v / k); run.push({ p, t: p.map((v, j) => (g[j] - v * g[D]) / k * (b - a) / parts) }); } out.push(run); }
  return out;
}
export function curve(runs: { p: number[]; t: number[] }[][], put: (p: number[]) => [number, number], out: Path = [], go = false): Path {
  for (const r of runs) for (let i = 0; i < r.length; i++) { const [x, y] = put(r[i].p); if (!i) { if (!out.length && !go) out.push(0, x, y); else if (go && !out.length) out.push(1, x, y); continue; } const a = r[i - 1], b = r[i]; out.push(2, ...put(a.p.map((v, k) => v + a.t[k] / 3)), ...put(b.p.map((v, k) => v - b.t[k] / 3)), x, y); }
  return out;
}
/** A smooth line through points, bending no more than it must. */
export function through(p: number[][], put: (p: number[]) => [number, number], closed = false): Path {
  const n = p.length, out: Path = []; if (n < 2) return out; const l = (i: number) => Math.sqrt(Math.hypot(...p[(i + 1) % n].map((v, k) => v - p[i % n][k]))) || 1e-9, slope = (i: number) => p[i].map((v, k) => { if (!closed && (i === 0 || i === n - 1)) { const j = i ? n - 2 : 1; return i ? v - p[j][k] : p[j][k] - v; } const a = p[(i + n - 1) % n], b = p[(i + 1) % n], la = l((i + n - 1) % n), lb = l(i); return ((v - a[k]) / la * lb + (b[k] - v) / lb * la) / (la + lb); }), T = p.map((_, i) => slope(i));
  out.push(0, ...put(p[0])); const m = closed ? n : n - 1; for (let i = 0; i < m; i++) { const a = p[i], b = p[(i + 1) % n], s = l(i), k = (j: number) => !closed && (j === 0 || j === n - 1) ? 1 : s; out.push(2, ...put(a.map((v, q) => v + T[i][q] * k(i) / 3)), ...put(b.map((v, q) => v - T[(i + 1) % n][q] * k((i + 1) % n) / 3)), ...put(b)); } return out;
}
