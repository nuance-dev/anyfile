// What every reader here shares: polygons in, meshes out.
import type { Bitmap, Bytes, Input, Mesh } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';

export type RGB = [number, number, number];
export interface Mat { name?: string; color?: RGB; opacity?: number; metal?: number; rough?: number; texture?: Bitmap; file?: string }
type Nums = ArrayLike<number>;
/** Polygons as programs keep them: points, corners, and where each face starts among the corners (one more than there are faces). */
export interface Poly { p: Nums; v: Nums; at: Nums; uv?: Nums; nor?: Nums; col?: Nums; mat?: Nums; smooth?: Nums | boolean; crease?: number; groups?: Nums }
export const MAX = 30e6;

/* Matrices are column-major, as in Mesh.matrix. */
export const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const mul = (a: number[], b: number[]) => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export const move = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale = (x: number, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
/** Turn around an axis, radians. */
export const turn = (x: number, y: number, z: number, a: number) => { const l = Math.hypot(x, y, z) || 1, c = Math.cos(a), s = Math.sin(a), t = 1 - c; x /= l; y /= l; z /= l; return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]; };
/** Euler turns: "XYZ" turns around X first. */
export const euler = (x: number, y: number, z: number, order = 'XYZ') => { let m = ID; for (const c of order) m = mul(c === 'X' ? turn(1, 0, 0, x) : c === 'Y' ? turn(0, 1, 0, y) : turn(0, 0, 1, z), m); return m; };
export const quat = (x: number, y: number, z: number, w: number) => { const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l; return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]; };
export const inverse = (m: number[]) => {
  const [a, b, c, d, e, f, g, h, i, j, k, l, n, o, p, q] = m, A = a * f - b * e, B = a * g - c * e, C = a * h - d * e, D = b * g - c * f, E = b * h - d * f, F = c * h - d * g, G = i * o - j * n, H = i * p - k * n, I = i * q - l * n, J = j * p - k * o, K = j * q - l * o, L = k * q - l * p, t = A * L - B * K + C * J + D * I - E * H + F * G; if (!t || !isFinite(t)) return ID; const s = 1 / t;
  return [(f * L - g * K + h * J) * s, (c * K - b * L - d * J) * s, (o * F - p * E + q * D) * s, (k * E - j * F - l * D) * s, (g * I - e * L - h * H) * s, (a * L - c * I + d * H) * s, (p * C - n * F - q * B) * s, (i * F - k * C + l * B) * s, (e * K - f * I + h * G) * s, (b * I - a * K - d * G) * s, (n * E - o * C + q * A) * s, (j * C - i * E - l * A) * s, (f * H - e * J - g * G) * s, (a * J - b * H + c * G) * s, (o * B - n * D - p * A) * s, (i * D - j * B + k * A) * s];
};
export const apply = (m: number[], x: number, y: number, z: number): RGB => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
export const rad = Math.PI / 180;
export const srgb = (v: number) => v <= 0 ? 0 : v >= 1 ? 1 : v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
export const flipV = (uv: Float32Array) => { for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i]; return uv; };

/** Splits one polygon into triangles by cutting ears; out gets corner numbers. */
function ears(p: Nums, v: Nums, s: number, n: number, out: number[]) {
  let nx = 0, ny = 0, nz = 0; for (let i = 0; i < n; i++) { const a = v[s + i] * 3, b = v[s + (i + 1) % n] * 3; nx += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2]); ny += (p[a + 2] - p[b + 2]) * (p[a] + p[b]); nz += (p[a] - p[b]) * (p[a + 1] + p[b + 1]); }
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), k = ax > ay && ax > az ? 0 : ay > az ? 1 : 2, i0 = (k + 1) % 3, i1 = (k + 2) % 3, flip = [nx, ny, nz][k] < 0 ? -1 : 1;
  const X = new Float64Array(n), Y = new Float64Array(n); for (let i = 0; i < n; i++) { X[i] = p[v[s + i] * 3 + i0]; Y[i] = p[v[s + i] * 3 + i1] * flip; }
  const area = (a: number, b: number, c: number) => (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
  if (n === 4) { const bad = area(0, 1, 2) <= 0 || area(0, 2, 3) <= 0; if (bad && area(1, 2, 3) > 0 && area(1, 3, 0) > 0) out.push(s + 1, s + 2, s + 3, s + 1, s + 3, s); else out.push(s, s + 1, s + 2, s, s + 2, s + 3); return; }
  let round = true; for (let i = 0; i < n && round; i++) if (area(i, (i + 1) % n, (i + 2) % n) < 0) round = false;
  if (round || n > 3000) { for (let i = 1; i < n - 1; i++) out.push(s, s + i, s + i + 1); return; }
  const l = Array.from({ length: n }, (_, i) => i); let miss = 0, i = 0;
  while (l.length > 3 && miss <= l.length) {
    const m = l.length, a = l[(i + m - 1) % m], b = l[i % m], c = l[(i + 1) % m]; let ok = area(a, b, c) > 0;
    if (ok) for (const q of l) if (q !== a && q !== b && q !== c && !(X[q] === X[a] && Y[q] === Y[a]) && !(X[q] === X[b] && Y[q] === Y[b]) && !(X[q] === X[c] && Y[q] === Y[c]) && area(a, b, q) >= 0 && area(b, c, q) >= 0 && area(c, a, q) >= 0) { ok = false; break; }
    if (ok || area(a, b, c) === 0 && miss > m / 2) { if (ok) out.push(s + a, s + b, s + c); l.splice(i % m, 1); i = Math.max(0, i % m - 1); miss = 0; } else { i++; miss++; }
  }
  for (let j = 1; j < l.length - 1; j++) out.push(s + l[0], s + l[j], s + l[j + 1]);
}

/** Normals per corner from smooth flags: flat faces keep edges, smooth ones share. crease: angle in radians above which an edge stays sharp. */
function normals(g: Poly, faces: number, corners: number) {
  const { p, v, at } = g, fn = new Float32Array(faces * 3), out = new Float32Array(corners * 3), sm = g.smooth, vn = new Float32Array(p.length);
  for (let f = 0; f < faces; f++) { let x = 0, y = 0, z = 0; const s = at[f], n = at[f + 1] - s; for (let i = 0; i < n; i++) { const a = v[s + i] * 3, b = v[s + (i + 1) % n] * 3; x += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2]); y += (p[a + 2] - p[b + 2]) * (p[a] + p[b]); z += (p[a] - p[b]) * (p[a + 1] + p[b + 1]); } for (let i = 0; i < n; i++) { const a = v[s + i] * 3; vn[a] += x; vn[a + 1] += y; vn[a + 2] += z; } const l = Math.hypot(x, y, z) || 1; fn[f * 3] = x / l; fn[f * 3 + 1] = y / l; fn[f * 3 + 2] = z / l; }
  const cut = g.crease !== undefined && g.crease < 3.1 ? Math.cos(g.crease) : null; let near: number[][] | null = null;
  if (cut !== null || g.groups) { near = Array.from({ length: p.length / 3 }, () => []); for (let f = 0; f < faces; f++) for (let i = at[f]; i < at[f + 1]; i++) near[v[i]]?.push(f); }
  for (let f = 0; f < faces; f++) for (let i = at[f]; i < at[f + 1]; i++) {
    let x = fn[f * 3], y = fn[f * 3 + 1], z = fn[f * 3 + 2]; if (g.groups || sm === true || sm && sm[f]) { if (near) { const a = x, b = y, c = z; x = y = z = 0; for (const q of near[v[i]]) { const d = fn[q * 3], e = fn[q * 3 + 1], h = fn[q * 3 + 2]; if (g.groups ? q === f || g.groups[q] & g.groups[f] : a * d + b * e + c * h >= cut!) { x += d; y += e; z += h; } } } else { x = vn[v[i] * 3]; y = vn[v[i] * 3 + 1]; z = vn[v[i] * 3 + 2]; } }
    const l = Math.hypot(x, y, z) || 1; out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
  }
  return out;
}

/** One mesh per material. Faces that point outside the list of points are left out. */
export function build(g: Poly, mats: (Mat | undefined)[] = [], matrix?: number[], name?: string): Mesh[] {
  const faces = Math.max(0, g.at.length - 1), P = g.p.length / 3 | 0, corners = faces ? g.at[faces] : 0; if (corners > MAX || P > MAX) throw new Error('too large'); if (!faces || !P) return [];
  const own = !g.nor; if ((g.smooth !== undefined || g.groups) && !g.nor) { let bad = false; for (let i = 0; i < corners; i++) if (!(g.v[i] >= 0 && g.v[i] < P)) { bad = true; break; } if (!bad) g = { ...g, nor: normals(g, faces, corners) }; }
  const by = new Map<number, number[]>();
  for (let f = 0; f < faces; f++) { const s = g.at[f], n = g.at[f + 1] - s; if (n < 3) continue; let ok = s >= 0 && s + n <= g.v.length; for (let i = 0; i < n && ok; i++) if (!(g.v[s + i] >= 0 && g.v[s + i] < P)) ok = false; if (!ok) continue; const m = g.mat?.[f] ?? 0; let l = by.get(m); if (!l) by.set(m, l = []); if (n === 3) l.push(s, s + 1, s + 2); else ears(g.p, g.v, s, n, l); }
  // Many programs wind their faces the other way round, which shows as black rims. A closed shape tells by the sign of its volume.
  if (own) { let vol = 0, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; const c = [0, 1, 2].map(k => g.p[g.v[0] * 3 + k]); for (const l of by.values()) for (let i = 0; i < l.length; i += 3) { const [a, b, d] = [0, 1, 2].map(j => [0, 1, 2].map(k => { const x = g.p[g.v[l[i + j]] * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; return x - c[k]; })); vol += a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0]); }
    if (vol / 6 < -.02 * (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])) { for (const l of by.values()) for (let i = 0; i < l.length; i += 3) { const t = l[i]; l[i] = l[i + 1]; l[i + 1] = t; } if (g.nor) { const n = g.nor as Float32Array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; } } }
  const loose = g.uv || g.nor || g.col, out: Mesh[] = [];
  for (const [m, l] of by) {
    const mat = mats[m] ?? mats[0] ?? {}, n = l.length, k: Mesh = { positions: new Float32Array(0), name: name || mat.name, matrix };
    if (loose) {
      k.positions = new Float32Array(n * 3); if (g.nor) k.normals = new Float32Array(n * 3); if (g.uv) k.uvs = new Float32Array(n * 2); if (g.col) k.colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const c = l[i], q = g.v[c] * 3; for (let j = 0; j < 3; j++) { k.positions[i * 3 + j] = g.p[q + j]; if (g.nor) k.normals![i * 3 + j] = g.nor[c * 3 + j]; if (g.col) k.colors![i * 3 + j] = g.col[c * 3 + j]; } if (g.uv) { k.uvs![i * 2] = g.uv[c * 2]; k.uvs![i * 2 + 1] = g.uv[c * 2 + 1]; } }
    } else { const map = new Int32Array(P).fill(-1), ix = new Uint32Array(n), pos: number[] = []; let c = 0; for (let i = 0; i < n; i++) { const q = g.v[l[i]]; if (map[q] < 0) { map[q] = c++; pos.push(g.p[q * 3], g.p[q * 3 + 1], g.p[q * 3 + 2]); } ix[i] = map[q]; } k.positions = Float32Array.from(pos); k.indices = ix; }
    for (let i = 0; i < k.positions.length; i++) if (!isFinite(k.positions[i])) k.positions[i] = 0;
    out.push(paint(k, mat, !!g.uv));
  }
  return out;
}
export function paint(k: Mesh, m: Mat, uv = !!k.uvs) { if (m.color && !k.colors) k.color = m.color; if (m.opacity !== undefined && m.opacity < 1) k.opacity = Math.max(.08, m.opacity); if (m.metal !== undefined) k.metal = m.metal; if (m.rough !== undefined) k.rough = m.rough; if (m.texture && uv) { k.texture = m.texture; k.color = undefined; } return k; }
/** Lists of point numbers, one per face. */
export const faces = (l: Nums[]): { v: Uint32Array; at: Uint32Array } => { const at = new Uint32Array(l.length + 1); l.forEach((f, i) => at[i + 1] = at[i] + f.length); const v = new Uint32Array(at[l.length]); l.forEach((f, i) => { for (let j = 0; j < f.length; j++) v[at[i] + j] = f[j]; }); return { v, at }; };
/** A ball around the origin. */
export const sphere = (r: number, V: number): Poly => { const p: number[] = [], l: number[][] = [], U = V * 2; for (let j = 0; j <= V; j++) for (let i = 0; i < U; i++) { const a = i / U * 2 * Math.PI, e = j / V * Math.PI; p.push(Math.cos(a) * Math.sin(e) * r, Math.cos(e) * r, Math.sin(a) * Math.sin(e) * r); } for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) { const a = j * U + i, c = j * U + (i + 1) % U; l.push(j === 0 ? [a, c + U, a + U] : j === V - 1 ? [a, c, a + U] : [a, c, c + U, a + U]); } return { p, ...faces(l), smooth: true }; };
export const triangles = (n: number) => Uint32Array.from({ length: n + 1 }, (_, i) => i * 3);
export const lines = (seg: Nums, matrix?: number[], color?: RGB, name?: string): Mesh => ({ positions: Float32Array.from(seg), mode: 'lines', size: 1.5, matrix, color, name });
export function done(meshes: Mesh[], what = 'Nothing to draw in this file.') { const l = meshes.filter(m => m.positions.length >= 3); if (!l.length) throw new Error(what); return l; }
export const count = (l: Mesh[]) => { let t = 0; for (const m of l) if ((m.mode ?? 'triangles') === 'triangles') t += (m.indices?.length ?? m.positions.length / 3) / 3; return Math.round(t).toLocaleString('en'); };

/** One step of Catmull-Clark smoothing, with open edges kept. Corner values (uv, colour) are cut in half without smoothing. */
export function subdivide(g: Poly): Poly {
  const { p, v, at } = g, F = at.length - 1, P = p.length / 3, C = at[F], fp = new Float64Array(F * 3), edge = new Map<number, number>(), eo = new Uint32Array(C), ea: number[] = [], eb: number[] = [], ef: number[][] = [];
  for (let f = 0; f < F; f++) { const s = at[f], n = at[f + 1] - s; for (let i = 0; i < n; i++) { const a = v[s + i], b = v[s + (i + 1) % n], k = a < b ? a * P + b : b * P + a; for (let j = 0; j < 3; j++) fp[f * 3 + j] += p[a * 3 + j] / n; let e = edge.get(k); if (e === undefined) { edge.set(k, e = ea.length); ea.push(a); eb.push(b); ef.push([]); } ef[e].push(f); eo[s + i] = e; } }
  const E = ea.length, np = new Float64Array((P + E + F) * 3), fs = new Float64Array(P * 3), es = new Float64Array(P * 3), fc = new Uint32Array(P), ec = new Uint32Array(P), rim = new Uint8Array(P), rs = new Float64Array(P * 3);
  for (let f = 0; f < F; f++) for (let i = at[f]; i < at[f + 1]; i++) { fc[v[i]]++; for (let j = 0; j < 3; j++) fs[v[i] * 3 + j] += fp[f * 3 + j]; }
  for (let e = 0; e < E; e++) { const a = ea[e], b = eb[e], open = ef[e].length !== 2; ec[a]++; ec[b]++; if (open) { rim[a]++; rim[b]++; } for (let j = 0; j < 3; j++) { const m = (p[a * 3 + j] + p[b * 3 + j]) / 2; np[(P + e) * 3 + j] = open ? m : (m * 2 + fp[ef[e][0] * 3 + j] + fp[ef[e][1] * 3 + j]) / 4; es[a * 3 + j] += m; es[b * 3 + j] += m; if (open) { rs[a * 3 + j] += m; rs[b * 3 + j] += m; } } }
  for (let i = 0; i < P; i++) for (let j = 0; j < 3; j++) { const o = p[i * 3 + j], n = ec[i]; np[i * 3 + j] = !fc[i] ? o : rim[i] ? rim[i] === 2 ? (rs[i * 3 + j] + o * 2) / 4 : o : (fs[i * 3 + j] / fc[i] + 2 * es[i * 3 + j] / n + (n - 3) * o) / n; }
  for (let i = 0; i < F * 3; i++) np[(P + E) * 3 + i] = fp[i];
  const nv = new Uint32Array(C * 4), nat = Uint32Array.from({ length: C + 1 }, (_, i) => i * 4), mat = g.mat && new Uint32Array(C), sm = g.smooth !== undefined && g.smooth !== true && g.smooth !== false ? new Uint8Array(C) : undefined;
  const cut = (s: Nums | undefined, w: number) => { if (!s) return; const o = new Float32Array(C * 4 * w); for (let f = 0; f < F; f++) { const a = at[f], n = at[f + 1] - a; for (let j = 0; j < w; j++) { let m = 0; for (let i = 0; i < n; i++) m += s[(a + i) * w + j] / n; for (let i = 0; i < n; i++) { const q = (a + i) * 4 * w + j, x = s[(a + i) * w + j]; o[q] = x; o[q + w] = (x + s[(a + (i + 1) % n) * w + j]) / 2; o[q + 2 * w] = m; o[q + 3 * w] = (x + s[(a + (i + n - 1) % n) * w + j]) / 2; } } } return o; };
  for (let f = 0; f < F; f++) { const s = at[f], n = at[f + 1] - s; for (let i = 0; i < n; i++) { const q = (s + i) * 4; nv[q] = v[s + i]; nv[q + 1] = P + eo[s + i]; nv[q + 2] = P + E + f; nv[q + 3] = P + eo[s + (i + n - 1) % n]; if (mat) mat[s + i] = g.mat![f]; if (sm) sm[s + i] = (g.smooth as Nums)[f]; } }
  return { p: np, v: nv, at: nat, uv: cut(g.uv, 2), col: cut(g.col, 3), mat, smooth: sm ?? g.smooth, crease: g.crease };
}
/** Smooths while the result stays drawable. */
export const smoothed = (g: Poly, steps: number) => { for (let i = 0; i < Math.min(steps, 3) && g.at[g.at.length - 1] < 400e3; i++) g = subdivide(g); return g; };

/* Pictures next to or inside the file */
export function picture(b: Bytes | null | undefined): Bitmap | undefined {
  if (!b || b.length < 24) return; const r = new Reader(b, false);
  try {
    if (r.u32() === 0x89504e47) return { w: r.seek(16).u32(), h: r.u32(), blob: { type: 'image/png', data: b } };
    if (b[0] === 0xff && b[1] === 0xd8) { r.seek(2); while (r.left > 9) { if (r.u8() !== 0xff) continue; let m = r.u8(); while (m === 0xff) m = r.u8(); if (!m || m === 1 || m >= 0xd0 && m <= 0xd9) continue; const n = r.u16(); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); const h = r.u16(); return { w: r.u16(), h, blob: { type: 'image/jpeg', data: b } }; } r.skip(n - 2); } return; }
    r.le = true; if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { w: r.seek(6).u16(), h: r.u16(), blob: { type: 'image/gif', data: b } };
    if (b[0] === 0x42 && b[1] === 0x4d && r.seek(14).u32() === 40) return { w: r.i32(), h: Math.abs(r.i32()), blob: { type: 'image/bmp', data: b } };
    return tga(b);
  } catch { return; }
}
function tga(b: Bytes): Bitmap | undefined {
  const t = b[2], bits = b[16], w = b[12] | b[13] << 8, h = b[14] | b[15] << 8, k = bits >> 3; if (![1, 2, 3, 9, 10, 11].includes(t) || ![8, 16, 24, 32].includes(bits) || !w || !h || w * h > 1 << 26 || b[1] > 1) return;
  const pl = b[5] | b[6] << 8, pk = b[7] + 7 >> 3; let p = 18 + b[0]; const pal = b.subarray(p, p + (b[1] ? pl * pk : 0)); p += pal.length; const out = new Uint8Array(w * h * 4), up = !(b[17] & 32); let i = 0;
  const put = (s: Bytes, q: number, n: number) => { const y = i / w | 0, o = ((up ? h - 1 - y : y) * w + i % w) * 4; i++; if (n === 1) { if (b[1]) { const e = s[q] - (b[3] | b[4] << 8); dot(pal, e * pk, pk, o); } else { out[o] = out[o + 1] = out[o + 2] = s[q]; out[o + 3] = 255; } } else dot(s, q, n, o); };
  const dot = (s: Bytes, q: number, n: number, o: number) => { if (n === 2) { const v = s[q] | s[q + 1] << 8; out[o] = (v >> 10 & 31) * 8.226; out[o + 1] = (v >> 5 & 31) * 8.226; out[o + 2] = (v & 31) * 8.226; out[o + 3] = 255; } else { out[o] = s[q + 2]; out[o + 1] = s[q + 1]; out[o + 2] = s[q]; out[o + 3] = n === 4 ? s[q + 3] : 255; } };
  if (t < 9) { if (p + w * h * k > b.length + k) return; while (i < w * h) { put(b, p, k); p += k; } } else while (i < w * h && p < b.length) { const c = b[p++], n = (c & 127) + 1; for (let j = 0; j < n && i < w * h; j++) { put(b, p, k); if (!(c & 128)) p += k; } if (c & 128) p += k; }
  return { w, h, rgba: out };
}
/** Loads the pictures that materials name, by the last part of their path. */
export async function pictures(mats: (Mat | undefined)[], input: Input) {
  const got = new Map<string, Promise<Bitmap | undefined>>(); let missing = 0;
  for (const m of mats) { if (!m?.file || m.texture) continue; const n = m.file.replace(/\0.*/, '').split(/[\\/:]/).pop()!.trim(); if (!n) continue; let p = got.get(n); if (!p) got.set(n, p = input.sibling(n).then(async b => picture(b ?? await input.sibling(n.toLowerCase()))).catch(() => undefined)); m.texture = await p; if (!m.texture) missing++; }
  return missing;
}

/** Words, numbers and quoted strings of a text file, one at a time. */
export class Words {
  i = 0; readonly s: string; readonly single: string; readonly note?: string;
  /** single: marks that are words by themselves. note: what starts a comment. */
  constructor(s: string, single = '{}', note?: string) { this.s = s; this.single = single; this.note = note; }
  quoted = false;
  next(): string | undefined {
    const { s, single, note } = this, n = s.length; let i = this.i; this.quoted = false;
    for (;;) { while (i < n && s.charCodeAt(i) <= 32) i++; if (note && s.startsWith(note, i)) { const e = s.indexOf('\n', i); i = e < 0 ? n : e; } else break; }
    if (i >= n) { this.i = i; return; }
    if (s[i] === '"') { const e = s.indexOf('"', i + 1), z = e < 0 ? n : e; this.i = z + 1; this.quoted = true; return s.slice(i + 1, z); }
    if (single.includes(s[i])) { this.i = i + 1; return s[i]; }
    let e = i; while (e < n && s.charCodeAt(e) > 32 && !single.includes(s[e]) && s[e] !== '"') e++; this.i = e; return s.slice(i, e);
  }
  num() { return parseFloat(this.next() ?? '') || 0; }
  peek() { const i = this.i, w = this.next(); this.i = i; return w; }
  line() { let e = this.s.indexOf('\n', this.i); if (e < 0) e = this.s.length; const l = this.s.slice(this.i, e).trim(); this.i = e + 1; return l; }
  get end() { return this.i >= this.s.length; }
  /** Leaves the block that was just entered. */
  leave(open = '{', close = '}') { let d = 1, w; while (d && (w = this.next()) !== undefined) if (!this.quoted) { if (w === open) d++; else if (w === close) d--; } }
}
/** Chunks of an IFF file. pad: chunks start on even places. */
export function* chunks(r: Reader, end: number, o: { le?: boolean; short?: boolean; pad?: boolean } = {}) { let n = 0; while (r.pos + (o.short ? 6 : 8) <= end && n++ < 5e6) { const id = r.str(4), size = o.short ? r.u16() : r.u32(o.le), at = r.pos, to = Math.min(end, at + size); yield { id, at, end: to, size }; r.seek(at + size + (o.pad === false ? 0 : size & 1)); } }
