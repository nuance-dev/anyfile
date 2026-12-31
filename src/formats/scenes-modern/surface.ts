// Polygons to triangles, and cages to the smooth surfaces they stand for (Catmull-Clark), shared by USD and Alembic.
import type { Mesh } from '../../core/types.ts';

/** Values that belong to corners, points, faces or the whole mesh. Always k numbers each. */
export interface Channel { data: ArrayLike<number>; index?: ArrayLike<number>; k: number; per: 'corner' | 'point' | 'face' | 'all' }
export interface Poly { points: Float32Array; counts: ArrayLike<number>; index: ArrayLike<number>; uv?: Channel; normal?: Channel; color?: Channel; flip?: boolean; smooth?: boolean; creases?: [number, number, number][]; corners?: [number, number][] }

const check = (p: Poly) => { let n = 0; for (let i = 0; i < p.counts.length; i++) { const c = p.counts[i]; if (!(c >= 0)) throw new Error('the shape is damaged'); n += c; } if (n > p.index.length) throw new Error('the shape is damaged'); return n; };
const corner = (c: Channel, face: number, at: number, point: number) => { const i = c.per === 'corner' ? at : c.per === 'point' ? point : c.per === 'face' ? face : 0; return (c.index ? c.index[i] : i) * c.k; };

/** One round of Catmull-Clark. Pictures and colours are carried along straight. */
function round(p: Poly, face: Int32Array): { p: Poly; face: Int32Array } {
  const F = p.counts.length, V = p.points.length / 3, P = p.points, X = p.index, start = new Int32Array(F + 1); for (let f = 0; f < F; f++) start[f + 1] = start[f] + p.counts[f]; const C = start[F];
  const edges = new Map<number, number>(), ea: number[] = [], eb: number[] = [], ef: number[] = [], sum: number[] = [], eof = new Int32Array(C), faceAt = new Float64Array(F * 3), sharp: number[] = [];
  for (let f = 0; f < F; f++) { const n = p.counts[f]; for (let j = 0; j < n; j++) { const v = X[start[f] + j]; for (let k = 0; k < 3; k++) faceAt[f * 3 + k] += P[v * 3 + k] / n; } }
  const key = (a: number, b: number) => a < b ? a * V + b : b * V + a;
  for (let f = 0; f < F; f++) for (let j = 0, n = p.counts[f]; j < n; j++) { const a = X[start[f] + j], b = X[start[f] + (j + 1) % n], q = key(a, b); let e = edges.get(q); if (e === undefined) { edges.set(q, e = ea.length); ea.push(a); eb.push(b); ef.push(0); sharp.push(0); sum.push(0, 0, 0); } ef[e]++; for (let k = 0; k < 3; k++) sum[e * 3 + k] += faceAt[f * 3 + k]; eof[start[f] + j] = e; }
  for (const [a, b, s] of p.creases ?? []) { const e = edges.get(key(a, b)); if (e !== undefined) sharp[e] = Math.max(sharp[e], s); } const E = ea.length; for (let e = 0; e < E; e++) if (ef[e] !== 2) sharp[e] = 1e6;
  const out = new Float32Array((V + E + F) * 3), Q = new Float64Array(V * 3), R = new Float64Array(V * 3), H = new Float64Array(V * 3), nf = new Int32Array(V), ne = new Int32Array(V), ns = new Int32Array(V), hard = new Float64Array(V), most = new Float64Array(V); for (const [v, s] of p.corners ?? []) if (v < V) hard[v] = Math.max(hard[v], s);
  for (let f = 0; f < F; f++) for (let j = 0; j < p.counts[f]; j++) { const v = X[start[f] + j]; nf[v]++; for (let k = 0; k < 3; k++) Q[v * 3 + k] += faceAt[f * 3 + k]; }
  for (let e = 0; e < E; e++) {
    const a = ea[e], b = eb[e], s = Math.min(1, sharp[e]); ne[a]++; ne[b]++; if (s > 0) { ns[a]++; ns[b]++; most[a] = Math.max(most[a], sharp[e]); most[b] = Math.max(most[b], sharp[e]); }
    for (let k = 0; k < 3; k++) { const A = P[a * 3 + k], B = P[b * 3 + k], m = (A + B) / 2; R[a * 3 + k] += m; R[b * 3 + k] += m; if (s > 0) { H[a * 3 + k] += B; H[b * 3 + k] += A; } out[(V + e) * 3 + k] = m * s + (ef[e] === 2 ? (A + B + sum[e * 3 + k]) / 4 : m) * (1 - s); }
  }
  for (let v = 0; v < V; v++) for (let k = 0; k < 3; k++) { const o = P[v * 3 + k], n = ne[v]; let q = o; if (n && hard[v] <= 0 && !(nf[v] === 1 && ns[v] === 2)) { const soft = nf[v] ? (Q[v * 3 + k] / nf[v] + 2 * R[v * 3 + k] / n + (n - 3) * o) / n : o; if (ns[v] < 2) q = soft; else { const w = Math.min(1, most[v]); q = (ns[v] === 2 ? (o * 6 + H[v * 3 + k]) / 8 : o) * w + soft * (1 - w); } } out[v * 3 + k] = q; }
  for (let i = 0; i < F * 3; i++) out[(V + E) * 3 + i] = faceAt[i];
  const index = new Int32Array(C * 4), counts = new Int32Array(C).fill(4), parent = new Int32Array(C); for (let f = 0; f < F; f++) for (let j = 0, n = p.counts[f]; j < n; j++) { const c = start[f] + j; index[c * 4] = X[c]; index[c * 4 + 1] = V + eof[c]; index[c * 4 + 2] = V + E + f; index[c * 4 + 3] = V + eof[start[f] + (j + n - 1) % n]; parent[c] = face[f]; }
  const carry = (h?: Channel): Channel | undefined => {
    if (!h || h.per === 'all') return h; const k = h.k, d = new Float32Array(C * 4 * k); for (let f = 0; f < F; f++) { const n = p.counts[f], s = start[f], mid = new Float64Array(k), g = (j: number, q: number) => h.data[corner(h, f, s + j, X[s + j]) + q] || 0; for (let j = 0; j < n; j++) for (let q = 0; q < k; q++) mid[q] += g(j, q) / n; for (let j = 0; j < n; j++) for (let q = 0; q < k; q++) { const o = ((s + j) * 4) * k + q, a = g(j, q), b = g((j + 1) % n, q), z = g((j + n - 1) % n, q); d[o] = a; d[o + k] = (a + b) / 2; d[o + 2 * k] = mid[q]; d[o + 3 * k] = (a + z) / 2; } } return { data: d, k, per: 'corner' };
  };
  const creases: [number, number, number][] = []; for (let e = 0; e < E; e++) if (sharp[e] > 1 && ef[e] === 2) { creases.push([ea[e], V + e, sharp[e] - 1], [V + e, eb[e], sharp[e] - 1]); }
  return { p: { points: out, counts, index, uv: carry(p.uv), color: carry(p.color), flip: p.flip, creases, corners: p.corners?.filter(c => c[1] > 1).map(([v, s]) => [v, s - 1]) }, face: parent };
}

/** Triangles of one polygon as corner numbers. Hollow outlines are cut ear by ear, the rest fanned. */
function cut(P: Float32Array, X: ArrayLike<number>, s: number, n: number, out: number[]) {
  if (n < 3) return; if (n === 3) { out.push(s, s + 1, s + 2); return; }
  let nx = 0, ny = 0, nz = 0; for (let i = 0; i < n; i++) { const a = X[s + i] * 3, b = X[s + (i + 1) % n] * 3; nx += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]); ny += (P[a + 2] - P[b + 2]) * (P[a] + P[b]); nz += (P[a] - P[b]) * (P[a + 1] + P[b + 1]); }
  const u = Math.abs(nx) > Math.abs(ny) && Math.abs(nx) > Math.abs(nz) ? 1 : Math.abs(ny) > Math.abs(nz) ? 2 : 0, w = (u + 1) % 3, sign = (u === 1 ? nx : u === 2 ? ny : nz) < 0 ? -1 : 1, x = (i: number) => P[X[s + i] * 3 + u], y = (i: number) => P[X[s + i] * 3 + w], area = (a: number, b: number, c: number) => sign * ((x(b) - x(a)) * (y(c) - y(a)) - (y(b) - y(a)) * (x(c) - x(a)));
  let bent = false; for (let i = 0; i < n && !bent; i++) bent = area(i, (i + 1) % n, (i + 2) % n) < 0; if (!bent || n > 1500) { if (n === 4 && bent) { const from = area(3, 0, 1) < 0 || area(1, 2, 3) < 0 ? 0 : 1; out.push(s + from, s + from + 1, s + from + 2, s + from, s + from + 2, s + (from + 3) % 4); return; } for (let i = 2; i < n; i++) out.push(s, s + i - 1, s + i); return; }
  const l = Array.from({ length: n }, (_, i) => i); let stuck = 0;
  for (let i = 0; l.length > 3 && stuck <= l.length;) { const m = l.length, a = l[(i + m - 1) % m], b = l[i % m], c = l[(i + 1) % m], big = area(a, b, c); let ok = big > 0; for (const q of l) { if (!ok) break; if (q === a || q === b || q === c) continue; if (area(a, b, q) >= 0 && area(b, c, q) >= 0 && area(c, a, q) >= 0) ok = false; } if (ok || big === 0) { if (ok) out.push(s + a, s + b, s + c); l.splice(i % m, 1); stuck = 0; } else { i++; stuck++; } i %= l.length; }
  for (let i = 2; i < l.length; i++) out.push(s + l[0], s + l[i - 1], s + l[i]);
}

/** Meshes for the view, one per group of faces. groups[i] lists faces; faces in no group come first, under -1. */
export function build(p: Poly, groups: ArrayLike<number>[] = []): { group: number; mesh: Mesh }[] {
  check(p); let face = Int32Array.from({ length: p.counts.length }, (_, i) => i); const V = p.points.length / 3; for (let i = 0; i < p.index.length; i++) if (!(p.index[i] >= 0 && p.index[i] < V)) throw new Error('the shape is damaged');
  if (p.smooth) for (let i = 0; i < 2; i++) { let c = 0; for (let f = 0; f < p.counts.length; f++) c += p.counts[f]; if (c > (i ? 60000 : 150000)) break; const r = round(p, face as Int32Array); p = { ...r.p, smooth: true }; face = r.face as typeof face; }
  const F0 = p.counts.length, owner = new Map<number, number>(); groups.forEach((g, k) => { for (let i = 0; i < g.length; i++) owner.set(g[i], k); });
  const parts = new Map<number, { tri: number[]; of: number[] }>(); for (let f = 0, s = 0; f < F0; s += p.counts[f++]) { const g = owner.get(face[f]) ?? -1; let t = parts.get(g); if (!t) parts.set(g, t = { tri: [], of: [] }); const n = t.tri.length; cut(p.points, p.index, s, p.counts[f], t.tri); if (p.flip) for (let i = n; i < t.tri.length; i += 3) { const q = t.tri[i + 1]; t.tri[i + 1] = t.tri[i + 2]; t.tri[i + 2] = q; } for (let i = n; i < t.tri.length; i += 3) t.of.push(f); }
  // Rounded normals on a shape with hard edges were written by accident, and shade a box like a ball. Without them the edges are found again.
  if (p.normal && p.normal.per !== 'all') { let odd = 0, n = 0; const c = p.normal, P = p.points; for (let f = 0, s = 0; f < F0 && n < 6000; s += p.counts[f++]) { if (p.counts[f] < 3) continue; const [a, b, d] = [p.index[s] * 3, p.index[s + 1] * 3, p.index[s + 2] * 3], u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]], q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...q); if (!l) continue; const i = corner(c, f, s, p.index[s]), x = c.data[i], y = c.data[i + 1], z = c.data[i + 2]; n++; if (Math.abs(x * q[0] + y * q[1] + z * q[2]) < .62 * l * (Math.hypot(x, y, z) || 1)) odd++; } if (odd > n * .6) p = { ...p, normal: undefined }; }
  const loose = [p.uv, p.normal, p.color].some(c => c && c.per !== 'all' && (c.per !== 'point' || c.index));
  return [...parts].sort((a, b) => a[0] - b[0]).filter(([, t]) => t.tri.length).map(([group, { tri, of }]) => {
    if (!loose) { const all = (c: Channel | undefined) => { if (!c) return; if (c.per === 'point' && c.data.length >= V * c.k && !p.smooth) return Float32Array.from(c.data); const o = new Float32Array(p.points.length / 3 * c.k); for (let i = 0; i < o.length; i++) o[i] = c.per === 'all' ? c.data[i % c.k] : c.data[i]; return o; }; return { group, mesh: { positions: p.points, indices: Uint32Array.from(tri, c => p.index[c]), normals: all(p.normal), uvs: all(p.uv), colors: all(p.color) } }; }
    const n = tri.length, pos = new Float32Array(n * 3), take = (c: Channel | undefined) => { if (!c) return; const o = new Float32Array(n * c.k); for (let i = 0; i < n; i++) { const s = corner(c, of[i / 3 | 0], tri[i], p.index[tri[i]]); for (let q = 0; q < c.k; q++) o[i * c.k + q] = c.data[s + q] || 0; } return o; };
    for (let i = 0; i < n; i++) { const v = p.index[tri[i]] * 3; pos[i * 3] = p.points[v]; pos[i * 3 + 1] = p.points[v + 1]; pos[i * 3 + 2] = p.points[v + 2]; } return { group, mesh: { positions: pos, normals: take(p.normal), uvs: take(p.uv), colors: take(p.color) } };
  });
}

/** Curves as pairs of points. Cubic ones are walked in small steps. */
export function curves(P: ArrayLike<number>, counts: ArrayLike<number>, kind: 'linear' | 'bezier' | 'bspline' | 'catmullRom', closed = false, steps = 6): Float32Array {
  const o: number[] = []; let s = 0; const at = (i: number) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], N = P.length / 3; if (counts.length > 2e5) steps = 3;
  for (let c = 0; c < counts.length; c++) {
    const n = counts[c]; if (!(n >= 0) || s + n > N) break; if (kind === 'linear' || n < 4) { for (let i = 1; i < n; i++) o.push(...at(s + i - 1), ...at(s + i)); if (closed && n > 2) o.push(...at(s + n - 1), ...at(s)); } else {
      const hop = kind === 'bezier' ? 3 : 1, segs = closed ? Math.floor(n / hop) : Math.floor((n - 4) / hop) + 1; let last: number[] | null = null;
      for (let g = 0; g < segs; g++) { const q = [0, 1, 2, 3].map(j => at(s + (g * hop + j) % n)); for (let i = 0; i <= steps; i++) { const t = i / steps, r = 1 - t, w = kind === 'bezier' ? [r * r * r, 3 * r * r * t, 3 * r * t * t, t * t * t] : kind === 'bspline' ? [r * r * r / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, t * t * t / 6] : [(-t * t * t + 2 * t * t - t) / 2, (3 * t * t * t - 5 * t * t + 2) / 2, (-3 * t * t * t + 4 * t * t + t) / 2, (t * t * t - t * t) / 2]; const v = [0, 1, 2].map(k => w[0] * q[0][k] + w[1] * q[1][k] + w[2] * q[2][k] + w[3] * q[3][k]); if (last && i) o.push(...last, ...v); last = v; } }
    } s += n;
  } return Float32Array.from(o);
}
