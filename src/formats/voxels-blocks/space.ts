// Cubes in space: stored in 16 x 16 x 16 pieces, drawn as few large faces, without the faces nobody can see.
import type { Mesh } from '../../core/types.ts';

const OFF = 2048, SPAN = 4096;
export class Space {
  parts = new Map<number, Uint32Array>(); lo = [Infinity, Infinity, Infinity]; hi = [-Infinity, -Infinity, -Infinity]; private k = -1; private p?: Uint32Array;
  static key = (x: number, y: number, z: number) => (x + OFF) + ((y + OFF) + (z + OFF) * SPAN) * SPAN;
  set(x: number, y: number, z: number, v: number) {
    if (!v) return this.clear(x, y, z); const k = Space.key(x >> 4, y >> 4, z >> 4);
    if (k !== this.k) { this.k = k; this.p = this.parts.get(k); }
    if (!this.p) { if (this.parts.size > 40000 || Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 32000) throw new Error('This model is too large to draw.'); this.parts.set(k, this.p = new Uint32Array(4096)); }
    this.p[(x & 15) | (y & 15) << 4 | (z & 15) << 8] = v; const { lo, hi } = this;
    if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z; if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
  }
  private clear(x: number, y: number, z: number) { const p = this.parts.get(Space.key(x >> 4, y >> 4, z >> 4)); if (p) p[(x & 15) | (y & 15) << 4 | (z & 15) << 8] = 0; }
  get(x: number, y: number, z: number) { const k = Space.key(x >> 4, y >> 4, z >> 4); if (k !== this.k) { this.k = k; this.p = this.parts.get(k); } return this.p ? this.p[(x & 15) | (y & 15) << 4 | (z & 15) << 8] : 0; }
  get empty() { return this.hi[0] < this.lo[0]; }
  get size() { return this.hi.map((h, i) => h - this.lo[i] + 1); }
}

/** Triangles being gathered for one material. */
export class Pile {
  pos: Float32Array; nor: Float32Array; col: Float32Array; uv?: Float32Array; ix: Uint32Array; n = 0; i = 0;
  constructor(uv: boolean, room = 256) { this.pos = new Float32Array(room * 12); this.nor = new Float32Array(room * 12); this.col = new Float32Array(room * 12); if (uv) this.uv = new Float32Array(room * 8); this.ix = new Uint32Array(room * 6); }
  private grow() { const g = (a: Float32Array) => { const b = new Float32Array(a.length * 2); b.set(a); return b; }; this.pos = g(this.pos); this.nor = g(this.nor); this.col = g(this.col); if (this.uv) this.uv = g(this.uv); const j = new Uint32Array(this.ix.length * 2); j.set(this.ix); this.ix = j; }
  /** Four corners in order around the face; n points out. */
  quad(p: number[], n: number[], rgb: number, uv?: number[]) {
    if ((this.n + 4) * 3 > this.pos.length) this.grow(); const r = (rgb >> 16 & 255) / 255, g = (rgb >> 8 & 255) / 255, b = (rgb & 255) / 255, o = this.n;
    for (let k = 0; k < 4; k++) { const a = (o + k) * 3; this.pos[a] = p[k * 3]; this.pos[a + 1] = p[k * 3 + 1]; this.pos[a + 2] = p[k * 3 + 2]; this.nor[a] = n[0]; this.nor[a + 1] = n[1]; this.nor[a + 2] = n[2]; this.col[a] = r; this.col[a + 1] = g; this.col[a + 2] = b; if (this.uv && uv) { this.uv[(o + k) * 2] = uv[k * 2]; this.uv[(o + k) * 2 + 1] = uv[k * 2 + 1]; } }
    const x = this.ix, i = this.i; x[i] = o; x[i + 1] = o + 1; x[i + 2] = o + 2; x[i + 3] = o; x[i + 4] = o + 2; x[i + 5] = o + 3; this.n += 4; this.i += 6;
  }
  mesh(m: Partial<Mesh> = {}): Mesh { return { positions: this.pos.slice(0, this.n * 3), normals: this.nor.slice(0, this.n * 3), colors: this.col.slice(0, this.n * 3), indices: this.ix.slice(0, this.i), ...(this.uv ? { uvs: this.uv.slice(0, this.n * 2) } : {}), rough: .8, ...m }; }
}

export interface Skin { group: string; rgb: number }
export interface Paint {
  /** Hides what is behind it. */ solid(v: number): boolean;
  /** Drawn as a whole cube. Default: everything is. */ cube?(v: number): boolean;
  /** Face 0..5: -x +x -y +y -z +z. */ skin(v: number, face: number): Skin;
  uv?: boolean;
}

/** Which empty cells can be reached from outside. steps: how far light creeps in under a roof, from the top (axis "up") only. */
export function outside(s: Space, solid: (v: number) => boolean, sky?: { up: number; steps: number }): ((x: number, y: number, z: number) => boolean) | undefined {
  if (s.empty) return; const [w, h, d] = s.size.map(n => n + 2), n = w * h * d, [ox, oy, oz] = s.lo.map(v => v - 1); if (n > 1.2e8) return;
  const shut = new Uint8Array(n); for (const [k, p] of s.parts) { const px = (k % SPAN - OFF) * 16, py = (Math.floor(k / SPAN) % SPAN - OFF) * 16, pz = (Math.floor(k / SPAN / SPAN) - OFF) * 16; for (let i = 0; i < 4096; i++) if (p[i] && solid(p[i])) shut[(px + (i & 15) - ox) + ((py + (i >> 4 & 15) - oy) + (pz + (i >> 8) - oz) * h) * w] = 1; }
  let wave: number[] = []; const step = [1, w, w * h];
  if (sky) {
    // Everything under open sky first, then a little way in from there. The four sides are cuts, not openings.
    const up = step[sky.up], len = [w, h, d][sky.up], a = [0, 1, 2].filter(i => i !== sky.up), A = [w, h, d][a[0]], B = [w, h, d][a[1]];
    for (let i = 1; i < A - 1; i++) for (let j = 1; j < B - 1; j++) for (let q = i * step[a[0]] + j * step[a[1]] + (len - 1) * up, k = len; k > 0 && !shut[q]; k--, q -= up) { shut[q] = 2; }
    for (let i = 0; i < n; i++) if (shut[i] === 2) for (const e of step) { if (i + e < n && !shut[i + e] || i >= e && !shut[i - e]) { wave.push(i); break; } }
  } else { shut[0] = 2; wave = [0]; }
  for (let t = 0; wave.length && t < (sky?.steps ?? 1e9); t++) {
    const next: number[] = [];
    for (const i of wave) { const x = i % w, y = (i / w | 0) % h, z = i / (w * h) | 0; if (x > 0 && !shut[i - 1]) { shut[i - 1] = 2; next.push(i - 1); } if (x < w - 1 && !shut[i + 1]) { shut[i + 1] = 2; next.push(i + 1); } if (y > 0 && !shut[i - w]) { shut[i - w] = 2; next.push(i - w); } if (y < h - 1 && !shut[i + w]) { shut[i + w] = 2; next.push(i + w); } if (z > 0 && !shut[i - w * h]) { shut[i - w * h] = 2; next.push(i - w * h); } if (z < d - 1 && !shut[i + w * h]) { shut[i + w * h] = 2; next.push(i + w * h); } }
    wave = next;
  }
  return (x, y, z) => { const a = x - ox, b = y - oy, c = z - oz; return a < 1 || b < 1 || c < 1 || a > w - 2 || b > h - 2 || c > d - 2 || shut[a + (b + c * h) * w] === 2; };
}

/** Joins equal neighbouring faces into large ones. */
export function shell(s: Space, paint: Paint, seen?: (x: number, y: number, z: number) => boolean, piles = new Map<string, Pile>()) {
  const pad = new Uint32Array(18 * 18 * 18), mask = new Float64Array(256), D = [1, 18, 324], cube = paint.cube ?? (() => true), cache = new Map<number, Skin & { pile: Pile }>(), isCube = new Map<number, boolean>(), isSolid = new Map<number, boolean>();
  const memo = (m: Map<number, boolean>, f: (v: number) => boolean) => (v: number) => { let r = m.get(v); if (r === undefined) m.set(v, r = f(v)); return r; }, C = memo(isCube, cube), S = memo(isSolid, v => paint.solid(v));
  const at = (x: number, y: number, z: number) => (x + 1) + (y + 1) * 18 + (z + 1) * 324;
  for (const [key, p] of s.parts) {
    const kx = key % SPAN - OFF, ky = Math.floor(key / SPAN) % SPAN - OFF, kz = Math.floor(key / SPAN / SPAN) - OFF, base = [kx * 16, ky * 16, kz * 16]; let any = false; for (let i = 0; i < 4096; i++) if (p[i]) { any = true; break; } if (!any) continue;
    pad.fill(0); for (let z = 0; z < 16; z++) for (let y = 0; y < 16; y++) pad.set(p.subarray(y * 16 + z * 256, y * 16 + z * 256 + 16), at(0, y, z));
    for (let a = 0; a < 3; a++) for (const e of [-1, 1]) { const o = [kx, ky, kz]; o[a] += e; const q = s.parts.get(Space.key(o[0], o[1], o[2])); if (!q) continue; const u = (a + 1) % 3, v = (a + 2) % 3, c = [0, 0, 0]; for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { c[a] = e < 0 ? 15 : 0; c[u] = i; c[v] = j; const val = q[c[0] | c[1] << 4 | c[2] << 8]; c[a] = e < 0 ? -1 : 16; pad[at(c[0], c[1], c[2])] = val; } }
    for (let f = 0; f < 6; f++) {
      const a = f >> 1, e = f & 1 ? 1 : -1, u = (a + 1) % 3, v = (a + 2) % 3, n = [0, 0, 0], w = [0, 0, 0]; n[a] = e; const step = D[a] * e;
      for (let k = 0; k < 16; k++) {
        let some = false;
        for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
          const q = (k + 1) * D[a] + (i + 1) * D[u] + (j + 1) * D[v], c = pad[q]; let m = 0;
          if (c && C(c)) { const b = pad[q + step]; if (!(b && S(b)) && !(b === c)) { m = c; if (seen) { w[a] = base[a] + k + e; w[u] = base[u] + i; w[v] = base[v] + j; if (!seen(w[0], w[1], w[2])) m = 0; } } }
          mask[j * 16 + i] = m; if (m) some = true;
        }
        if (!some) continue;
        for (let j = 0; j < 16; j++) for (let i = 0; i < 16;) {
          const m = mask[j * 16 + i]; if (!m) { i++; continue; } let w = 1, h = 1; while (i + w < 16 && mask[j * 16 + i + w] === m) w++;
          grow: while (j + h < 16) { for (let t = 0; t < w; t++) if (mask[(j + h) * 16 + i + t] !== m) break grow; h++; }
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[(j + y) * 16 + i + x] = 0;
          const id = m * 6 + f; let sk = cache.get(id); if (!sk) { const x = paint.skin(m, f); let pile = piles.get(x.group); if (!pile) piles.set(x.group, pile = new Pile(!!paint.uv)); cache.set(id, sk = { ...x, pile }); }
          const P = base[a] + k + (e > 0 ? 1 : 0), U = base[u] + i, V = base[v] + j, pt = (du: number, dv: number) => { const o = [0, 0, 0]; o[a] = P; o[u] = U + du; o[v] = V + dv; return o; };
          const c4 = e > 0 ? [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)] : [pt(0, 0), pt(0, h), pt(w, h), pt(w, 0)];
          sk.pile.quad(c4.flat(), n, sk.rgb, paint.uv ? c4.flatMap(o => wrap(o, a)) : undefined); i += w;
        }
      }
    }
  }
  return piles;
}
/** Pictures lie upright on walls and north-up on floors. */
export const wrap = (p: number[], axis: number) => axis === 0 ? [p[2], -p[1]] : axis === 1 ? [p[0], p[2]] : [p[0], -p[1]];

export type Matter = { opacity?: number; metal?: number; rough?: number };
/** Plain coloured voxels: 0 is empty, else (1 + matter) << 24 | rgb. */
export const PLAIN = 1 << 24;
export function voxels(s: Space, matter: Matter[] = [{}], more: Partial<Mesh> = {}): Mesh[] {
  if (s.empty) return []; const mat = (v: number) => matter[(v >>> 24) - 1] ?? {}, solid = (v: number) => (mat(v).opacity ?? 1) >= .99;
  return [...shell(s, { solid, skin: v => ({ group: String((v >>> 24) - 1), rgb: v & 0xffffff }) }, outside(s, solid))].map(([g, p]) => p.mesh({ rough: .75, ...matter[+g], ...more }));
}
