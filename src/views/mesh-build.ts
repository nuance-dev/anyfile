// Turns meshes as files have them into few, clean buffers: normals where missing, parts with the same material joined, bounds that ignore stray points.
import type { Bitmap, Mesh } from '../core/types.ts';

export interface Part {
  mode: 'triangles' | 'lines' | 'points'; pos: Float32Array; index?: Uint32Array; nor?: Float32Array; uv?: Float32Array; col?: Uint8Array;   // col is rgba
  tint?: [number, number, number]; opacity: number; metal: number; rough: number; size?: number; texture?: Bitmap; matrix: number[];
}
export interface Built { parts: Part[]; lo: number[]; hi: number[]; far: number; triangles: number; points: number; segments: number; sample: Float32Array }

const ONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], ZUP = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
const mul = (a: number[], b: number[]) => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const byte = (v: number) => v >= 1 ? 255 : v > 0 ? v * 255 + .5 | 0 : 0;

/** Corners sharper than this stay sharp. */
const CREASE = Math.cos(38 * Math.PI / 180);

/** One number per distinct position, so that triangles which only touch are known to share a corner. */
function weld(p: Float32Array) {
  const n = p.length / 3, bits = 32 - Math.clz32(n * 2), mask = (1 << bits) - 1, table = new Int32Array(1 << bits).fill(-1), id = new Uint32Array(n), k = new Int32Array(p.buffer, p.byteOffset, p.length); let count = 0; const first = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; let h = Math.imul(x === 0 ? 0 : k[i * 3], 0x9e3779b1) ^ Math.imul(y === 0 ? 0 : k[i * 3 + 1], 0x85ebca6b) ^ Math.imul(z === 0 ? 0 : k[i * 3 + 2], 0xc2b2ae35); h = (h ^ h >>> 15) & mask;
    for (;;) { const t = table[h]; if (t < 0) { table[h] = count; first[count] = i; id[i] = count++; break; } const j = first[t] * 3; if (p[j] === x && p[j + 1] === y && p[j + 2] === z) { id[i] = t; break; } h = h + 1 & mask; }
  }
  return { id, count };
}

/** Smooth where the surface is smooth, sharp at its edges. Returns one normal per triangle corner. */
export function creased(p: Float32Array, ix?: Uint32Array) {
  const n = ix ? ix.length : p.length / 3, T = n / 3 | 0, { id, count } = weld(p), at = (c: number) => ix ? ix[c] : c, big = new Float32Array(T * 3), unit = new Float32Array(T * 3), start = new Uint32Array(count + 1), out = new Float32Array(T * 9);
  for (let t = 0; t < T; t++) {
    const a = at(t * 3) * 3, b = at(t * 3 + 1) * 3, c = at(t * 3 + 2) * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    big[t * 3] = x; big[t * 3 + 1] = y; big[t * 3 + 2] = z; unit[t * 3] = x / l; unit[t * 3 + 1] = y / l; unit[t * 3 + 2] = z / l; for (let k = 0; k < 3; k++) start[id[at(t * 3 + k)] + 1]++;
  }
  for (let i = 0; i < count; i++) start[i + 1] += start[i]; const fill = start.slice(), faces = new Uint32Array(T * 3); for (let c = 0; c < T * 3; c++) faces[fill[id[at(c)]]++] = c / 3 | 0;
  for (let c = 0; c < T * 3; c++) {
    const f = (c / 3 | 0) * 3, v = id[at(c)], s = start[v], e = start[v + 1], ux = unit[f], uy = unit[f + 1], uz = unit[f + 2]; let x = 0, y = 0, z = 0;
    if (e - s > 400) { x = ux; y = uy; z = uz; } else for (let i = s; i < e; i++) { const g = faces[i] * 3; if (ux * unit[g] + uy * unit[g + 1] + uz * unit[g + 2] > CREASE) { x += big[g]; y += big[g + 1]; z += big[g + 2]; } }
    const l = Math.hypot(x, y, z) || 1; out[c * 3] = x / l; out[c * 3 + 1] = y / l; out[c * 3 + 2] = z / l;
  }
  return out;
}

/** For dense scans, where every edge is soft. */
function smooth(p: Float32Array, ix: Uint32Array) {
  const o = new Float32Array(p.length);
  for (let i = 0; i + 2 < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { o[k] += x; o[k + 1] += y; o[k + 2] += z; } }
  for (let i = 0; i < o.length; i += 3) { const l = Math.hypot(o[i], o[i + 1], o[i + 2]) || 1; o[i] /= l; o[i + 1] /= l; o[i + 2] /= l; } return o;
}

const pick = (a: Float32Array, ix: Uint32Array, k: number) => { const o = new Float32Array(ix.length * k); for (let i = 0; i < ix.length; i++) for (let j = 0; j < k; j++) o[i * k + j] = a[ix[i] * k + j]; return o; };
const usable = (a: Float32Array | undefined, n: number) => a && a.length >= n ? a : undefined;

function part(m: Mesh, base: number[]): Part | null {
  const mode = m.mode ?? 'triangles', verts = m.positions.length / 3 | 0; let pos = m.positions, index = m.indices, nor = usable(m.normals, verts * 3), uv = usable(m.uvs, verts * 2), colors = usable(m.colors, verts * 3); if (!verts) return null;
  if (index) { let bad = false; const k = mode === 'triangles' ? 3 : mode === 'lines' ? 2 : 1, n = index.length - index.length % k; for (let i = 0; i < n; i++) if (index[i] >= verts) { bad = true; break; } if (bad) { const keep: number[] = []; for (let i = 0; i < n; i += k) { let ok = true; for (let j = 0; j < k; j++) ok &&= index[i + j] < verts; if (ok) for (let j = 0; j < k; j++) keep.push(index[i + j]); } index = Uint32Array.from(keep); } else if (n !== index.length) index = index.subarray(0, n); if (!index.length) return null; }
  let matrix = m.matrix?.length === 16 ? mul(base, m.matrix) : base;
  // Map coordinates are millions of metres from zero, too far for a graphics card to place finely.
  const some = [0, 1, 2].map(k => { const l: number[] = []; for (let i = 0, s = Math.max(1, verts >> 8); i < verts; i += s) if (Number.isFinite(pos[i * 3 + k])) l.push(pos[i * 3 + k]); return l.sort((a, b) => a - b); }), [x0, y0, z0] = some.map(l => l[l.length >> 1] ?? 0), wide = Math.hypot(...some.map(l => (l[l.length * .95 | 0] ?? 0) - (l[l.length * .05 | 0] ?? 0)));
  if (Math.hypot(x0, y0, z0) > 200 * wide && wide > 0) { const o = new Float32Array(pos.length); for (let i = 0; i < verts * 3; i += 3) { o[i] = pos[i] - x0; o[i + 1] = pos[i + 1] - y0; o[i + 2] = pos[i + 2] - z0; } pos = o; matrix = mul(matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x0, y0, z0, 1]); }
  if (mode === 'triangles') {
    const T = (index ? index.length : verts) / 3 | 0; if (!T) return null;
    if (!nor) { if (index && T > 400000) nor = smooth(pos, index); else if (T <= 1500000) { nor = creased(pos, index); if (index) { pos = pick(pos, index, 3); if (uv) uv = pick(uv, index, 2); if (colors) colors = pick(colors, index, 3); index = undefined; } } }
  } else if (index) { pos = pick(pos, index, 3); if (colors) colors = pick(colors, index, 3); index = undefined; }
  let col: Uint8Array | undefined; if (colors) { const n = pos.length / 3 | 0; col = new Uint8Array(n * 4); for (let i = 0, j = 0; i < n * 4; i += 4, j += 3) { col[i] = byte(colors[j]); col[i + 1] = byte(colors[j + 1]); col[i + 2] = byte(colors[j + 2]); col[i + 3] = 255; } }
  return { mode, pos, index, nor, uv, col, tint: m.color, opacity: Math.min(1, Math.max(0, m.opacity ?? 1)), metal: m.metal ?? 0, rough: m.rough ?? .55, size: m.size, texture: mode === 'triangles' && uv ? m.texture : undefined, matrix };
}

/** Thousands of small parts are slow one by one and instant as one. */
function join(parts: Part[], clay: number[]): Part[] {
  const groups = new Map<string, Part[]>(), out: Part[] = []; let total = 0; for (const p of parts) total += p.pos.length / 3; if (parts.length < 24 || total > 2e7) return parts;
  for (const p of parts) { if (p.texture || p.opacity < 1 && parts.length < 3000) { out.push(p); continue; } const k = [p.mode, p.opacity.toFixed(2), p.metal.toFixed(1), p.rough.toFixed(1), p.size ?? '', !!p.nor].join(); const g = groups.get(k); if (g) g.push(p); else groups.set(k, [p]); }
  for (const g of groups.values()) {
    if (g.length === 1) { out.push(g[0]); continue; } let nv = 0, ni = 0; const indexed = g.some(p => p.index); for (const p of g) { nv += p.pos.length / 3; ni += p.index ? p.index.length : p.pos.length / 3; }
    const pos = new Float32Array(nv * 3), nor = g[0].nor && g[0].mode === 'triangles' ? new Float32Array(nv * 3) : undefined, col = new Uint8Array(nv * 4), index = indexed ? new Uint32Array(ni) : undefined; let v = 0, i = 0;
    for (const p of g) {
      const m = p.matrix, n = p.pos.length / 3, s = p.pos, t = p.tint ?? (p.col ? [1, 1, 1] : clay), c = [byte(t[0]), byte(t[1]), byte(t[2])];
      // normals go through the cofactors, so mirrored and stretched parts stay right
      const a = m[5] * m[10] - m[6] * m[9], b = m[6] * m[8] - m[4] * m[10], d = m[4] * m[9] - m[5] * m[8], e = m[2] * m[9] - m[1] * m[10], f = m[0] * m[10] - m[2] * m[8], h = m[1] * m[8] - m[0] * m[9], q = m[1] * m[6] - m[2] * m[5], r = m[2] * m[4] - m[0] * m[6], w = m[0] * m[5] - m[1] * m[4];
      for (let k = 0; k < n; k++) {
        const o = (v + k) * 3, x = s[k * 3], y = s[k * 3 + 1], z = s[k * 3 + 2]; pos[o] = m[0] * x + m[4] * y + m[8] * z + m[12]; pos[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; pos[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        if (nor && p.nor) { const X = p.nor[k * 3], Y = p.nor[k * 3 + 1], Z = p.nor[k * 3 + 2], nx = a * X + e * Y + q * Z, ny = b * X + f * Y + r * Z, nz = d * X + h * Y + w * Z, l = Math.hypot(nx, ny, nz) || 1; nor[o] = nx / l; nor[o + 1] = ny / l; nor[o + 2] = nz / l; }
        const j = (v + k) * 4; if (p.col) { col[j] = p.col[k * 4] * c[0] / 255; col[j + 1] = p.col[k * 4 + 1] * c[1] / 255; col[j + 2] = p.col[k * 4 + 2] * c[2] / 255; } else { col[j] = c[0]; col[j + 1] = c[1]; col[j + 2] = c[2]; } col[j + 3] = 255;
      }
      if (index) { if (p.index) for (let k = 0; k < p.index.length; k++) index[i++] = p.index[k] + v; else for (let k = 0; k < n; k++) index[i++] = v + k; } v += n;
    }
    out.push({ mode: g[0].mode, pos, nor, col, index, tint: [1, 1, 1], opacity: g[0].opacity, metal: g[0].metal, rough: g[0].rough, size: g[0].size, matrix: ONE });
  }
  return out;
}

export function build(meshes: Mesh[], up: 'y' | 'z', clay: number[]): Built {
  const base = up === 'z' ? ZUP : ONE, parts = join(meshes.map(m => part(m, base)).filter(p => !!p), clay);
  let triangles = 0, points = 0, segments = 0, total = 0; for (const p of parts) { const n = p.index ? p.index.length : p.pos.length / 3; total += p.pos.length / 3; if (p.mode === 'triangles') triangles += n / 3 | 0; else if (p.mode === 'lines') segments += n >> 1; else points += n; }
  // Exact bounds for surfaces; for clouds the few points that flew off do not count.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], keep = 24000, step = Math.max(1, Math.floor(total / keep)), pts: number[] = [];
  for (const p of parts) { const m = p.matrix, s = p.pos, n = s.length / 3 | 0; for (let i = 0; i < n; i++) { const x = s[i * 3], y = s[i * 3 + 1], z = s[i * 3 + 2], X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14]; if (!Number.isFinite(X + Y + Z)) continue; if (X < lo[0]) lo[0] = X; if (Y < lo[1]) lo[1] = Y; if (Z < lo[2]) lo[2] = Z; if (X > hi[0]) hi[0] = X; if (Y > hi[1]) hi[1] = Y; if (Z > hi[2]) hi[2] = Z; if (i % step === 0) pts.push(X, Y, Z); } }
  if (!(hi[0] >= lo[0]) || !parts.length) throw new Error('nothing to draw');
  const all = [...lo, ...hi];
  if (points > 5000 && points > triangles) for (let k = 0; k < 3; k++) { const a = Float32Array.from({ length: pts.length / 3 }, (_, i) => pts[i * 3 + k]).sort(), n = a.length, q0 = a[n * .004 | 0], q1 = a[n * .996 | 0], pad = (q1 - q0) * .04; if (hi[k] - lo[k] > (q1 - q0) * 1.5) { lo[k] = Math.max(lo[k], q0 - pad); hi[k] = Math.min(hi[k], q1 + pad); } }
  let sample = pts.filter((_, i) => { const j = i - i % 3; return [0, 1, 2].every(k => pts[j + k] >= lo[k] && pts[j + k] <= hi[k]); }); if (total < 200 || !sample.length) sample = pts;
  const c = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2); let far = 0; for (let i = 0; i < 8; i++) far = Math.max(far, Math.hypot(...[0, 1, 2].map(k => all[k + (i >> k & 1) * 3] - c[k])));
  return { parts, lo, hi, far, triangles, points, segments, sample: Float32Array.from(sample) };
}
