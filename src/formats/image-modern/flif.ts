// FLIF 16. A port of the reference decoder (FLIF-hub/FLIF, Apache 2.0) to plain arrays.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { icc, show } from './colour.ts';
import { cap, dims, exif, film, room } from './kit.ts';

class Short extends Error {}
const clz = Math.clz32, log2 = (v: number) => v ? 31 - clz(v) : 0, median = (a: number, b: number, c: number) => a < b ? b < c ? b : a < c ? c : a : a < c ? a : b < c ? c : b;

/** Range coder: 24 bits, chances of 12. */
class Rac {
  range = 1 << 24; low = 0; b: Bytes; p: number; over = 0;
  constructor(b: Bytes, p: number) { this.b = b; this.p = p; for (let i = 0; i < 3; i++) this.low = this.low << 8 | this.next(); }
  next() { if (this.p < this.b.length) return this.b[this.p++]; if (++this.over > 64) throw new Short('short file'); return 0; }
  get(chance: number) { let r = this.range - chance, bit = 0; if (this.low >= r) { this.low -= r; r = chance; bit = 1; } while (r <= 65536) { r <<= 8; this.low = this.low << 8 | this.next(); if (r === 0) throw new Error('damaged'); } this.range = r; return bit; }
  bit() { return this.get(this.range >> 1); }
  odds(c: number) { const r = this.range; return this.get((((r & 4095) * c + 2048) >> 12) + (r >> 12) * c); }
  /** A number from min to min + len, all equally likely. */
  even(min: number, len: number) { while (len > 0) { const m = len >> 1; if (this.bit()) { min += m + 1; len -= m + 1; } else len = m; } return min; }
}

const tables = new Map<string, [Uint16Array, Uint16Array]>();
function table(cut: number, alpha: number): [Uint16Array, Uint16Array] {
  const key = `${cut} ${alpha}`, old = tables.get(key); if (old) return old; const zero = new Uint16Array(4096), one = new Uint16Array(4096), top = 4096 - cut, O = 1n << 32n, H = O >> 1n, f = BigInt(alpha); let p = H, last = 0;
  for (let i = 0; i < 2048; i++) { let q = Number(4096n * p + H >> 32n); if (q <= last) q = last + 1; if (last && last < 4096 && q <= top) one[last] = q; p += (O - p) * f + H >> 32n; last = q; }
  for (let i = 4096 - top; i <= top; i++) { if (one[i]) continue; p = (BigInt(i) * O + 2048n) / 4096n; p += (O - p) * f + H >> 32n; let q = Number(4096n * p + H >> 32n); if (q <= i) q = i + 1; if (q > top) q = top; one[i] = q; }
  for (let i = 1; i < 4096; i++) zero[i] = 4096 - one[4096 - i]; const t: [Uint16Array, Uint16Array] = [zero, one]; if (tables.size > 20) tables.clear(); tables.set(key, t); return t;
}
const N = 54, EXP = 2, MANT = 36, FRESH = new Uint16Array(N).fill(2048); FRESH[0] = 1000;   // zero, sign, 34 exponent bits, 18 mantissa bits
[1000, 1200, 1500, 1750, 2000, 2300, 2800, 2400, 2300].forEach((v, i) => { FRESH[EXP + i * 2] = FRESH[EXP + i * 2 + 1] = v; }); [1900, 1850, 1800, 1750, 1650, 1600, 1600].forEach((v, i) => { FRESH[MANT + i] = v; });

/** One signed number between min and max (min <= 0 <= max), with the chances kept at c[o...]. */
function num(rac: Rac, c: Uint16Array, o: number, t: [Uint16Array, Uint16Array], min: number, max: number): number {
  if (min === max) return min; if (min > 0 || max < 0) throw new Error('damaged');
  let p = c[o], b = rac.odds(p); c[o] = t[b][p]; if (b) return 0; let sign = min < 0 ? 0 : 1; if (min < 0 && max > 0) { p = c[o + 1]; sign = rac.odds(p); c[o + 1] = t[sign][p]; }
  const top = sign ? max : -min, em = log2(top); let e = 0; for (; e < em; e++) { const i = o + EXP + e * 2 + sign; p = c[i]; b = rac.odds(p); c[i] = t[b][p]; if (b) break; }
  let have = 1 << e; for (let pos = e; pos > 0;) { pos--; const one = have | 1 << pos; if (one > top) continue; const i = o + MANT + pos; p = c[i]; b = rac.odds(p); c[i] = t[b][p]; if (b) have = one; } return sign ? have : -have;
}
const STD = Math.floor(0xffffffff / 19);
class Coder { c = FRESH.slice(); t = table(2, STD); rac: Rac; constructor(r: Rac) { this.rac = r; } read(min: number, max: number) { return num(this.rac, this.c, 0, this.t, min, max); } int(min: number, max: number) { return min > max ? bad() : min > 0 ? this.read(0, max - min) + min : max < 0 ? this.read(min - max, 0) + max : this.read(min, max); } }
const bad = (): never => { throw new Error('damaged'); };

interface Tree { prop: number[]; count: number[]; split: number[]; kid: number[]; leaf: number[] }
const sapling = (): Tree => ({ prop: [-1], count: [0], split: [0], kid: [0], leaf: [0] });
function readTree(rac: Rac, ranges: [number, number][]): Tree {
  const t = sapling(), k = [new Coder(rac), new Coder(rac), new Coder(rac)], sub = ranges.map(r => [...r] as [number, number]);
  const grow = (at: number, deep: number) => {
    const p = t.prop[at] = k[0].int(0, sub.length) - 1; if (p < 0) return; const [lo, hi] = sub[p]; if (lo >= hi || deep > 4000 || t.prop.length > 2e6) bad(); t.count[at] = k[1].int(1, 512); const s = t.split[at] = k[2].int(lo, hi - 1), c = t.kid[at] = t.prop.length;
    for (let i = 0; i < 2; i++) { t.prop.push(-1); t.count.push(0); t.split.push(0); t.kid.push(0); t.leaf.push(0); } sub[p] = [s + 1, hi]; grow(c, deep + 1); sub[p] = [lo, s]; grow(c + 1, deep + 1); sub[p] = [lo, hi];
  };
  grow(0, 0); return t;
}
/** Chances picked by walking a tree of questions about the neighbours; leaves split once they have been used enough. */
class Pixels {
  n = 1; c: Uint16Array; prop: Int8Array; count: Int16Array; split: Int32Array; kid: Int32Array; leaf: Int32Array; rac: Rac; t: [Uint16Array, Uint16Array];
  constructor(rac: Rac, tr: Tree, t: [Uint16Array, Uint16Array]) { this.rac = rac; this.t = t; this.c = new Uint16Array(N * 16); this.c.set(FRESH); this.prop = Int8Array.from(tr.prop); this.count = Int16Array.from(tr.count); this.split = Int32Array.from(tr.split); this.kid = Int32Array.from(tr.kid); this.leaf = Int32Array.from(tr.leaf); }
  read(q: Int32Array, min: number, max: number) {
    if (min === max) return min; const { prop, count, split, kid, leaf } = this; let p = 0, at = -1;
    while (prop[p] >= 0) {
      if (count[p] < 0) p = q[prop[p]] > split[p] ? kid[p] : kid[p] + 1; else if (count[p] > 0) { count[p]--; break; }
      else { count[p]--; const old = leaf[p], nu = this.n++; if (nu * N + N > this.c.length) { const c = new Uint16Array(this.c.length * 2); c.set(this.c); this.c = c; } this.c.copyWithin(nu * N, old * N, old * N + N); leaf[kid[p]] = old; leaf[kid[p] + 1] = nu; at = q[prop[p]] > split[p] ? old : nu; break; }
    }
    return num(this.rac, this.c, (at < 0 ? leaf[p] : at) * N, this.t, min, max);
  }
}

// What values a plane may take, given the planes before it. mm() and snap() leave the limits in lo and hi.
let lo = 0, hi = 0; type PP = ArrayLike<number>;
class Ranges {
  a: number[]; z: number[]; still: boolean; constructor(a: number[], z: number[], still = false) { this.a = a; this.z = z; this.still = still; }
  get n() { return this.a.length; } min(p: number) { return this.a[p] ?? 0; } max(p: number) { return this.z[p] ?? 0; }
  mm(p: number, _q: PP) { lo = this.a[p]; hi = this.z[p]; }
  snap(p: number, q: PP, v: number) { this.mm(p, q); if (lo > hi) hi = lo; return v > hi ? hi : v < lo ? lo : v; }
}
class YCoCg extends Ranges {
  s: Ranges; par: number; constructor(s: Ranges) { const par = (Math.max(s.max(0), s.max(1), s.max(2)) >> 2) + 1, m = 4 * par - 1; super([0, -m, -m, ...s.a.slice(3)], [m, m, m, ...s.z.slice(3)]); this.s = s; this.par = par; }
  mm(p: number, q: PP) {
    const m = this.par; if (p === 0) { lo = 0; hi = 4 * m - 1; return; } if (p > 2) { this.s.mm(p, q); return; }
    const y = q[0]; let a: number, b: number; if (y < m - 1) { a = -3 - 4 * y; b = 3 + 4 * y; } else if (y >= 3 * m) { a = 4 * (1 + y - 4 * m); b = 4 * m - 4 * (1 + y - 3 * m); } else { a = -4 * m + 1; b = 4 * m - 1; } if (p === 1) { lo = a; hi = b; return; }
    const co = q[1]; if (co < a || co > b) { lo = 8 * m; hi = -8 * m; return; } const k = Math.abs(co);
    if (y < m - 1) { lo = -(2 * y + 1); hi = 1 + 2 * y - (k >> 1) * 2; } else if (y >= 3 * m) { lo = -(2 * (4 * m - 1 - y) - (1 + k >> 1) * 2); hi = 2 * (4 * m - 1 - y); } else { lo = -Math.min(2 * m - 1 + (y - m + 1) * 2, 2 * m + (3 * m - 1 - y) * 2 - (1 + k >> 1) * 2); hi = -Math.max(-4 * m + (1 + y - 2 * m) * 2, -2 * m - (y - m) * 2 - 1 + (k >> 1) * 2); }
  }
}
class Less extends Ranges { s: Ranges; o: number[]; constructor(s: Ranges, o: number[]) { super(o.map((k, p) => p && p < 3 ? s.min(k) - s.max(o[0]) : s.min(k)), o.map((k, p) => p && p < 3 ? s.max(k) - s.min(o[0]) : s.max(k))); this.s = s; this.o = o; } mm(p: number, q: PP) { if (p === 0 || p > 2) { lo = this.a[p]; hi = this.z[p]; } else { lo = this.s.min(this.o[p]) - q[0]; hi = this.s.max(this.o[p]) - q[0]; } } }
class Bounds extends Ranges {
  s: Ranges; f: number[]; g: number[]; constructor(s: Ranges, f: number[], g: number[]) { super(f.map((v, p) => Math.max(v, s.min(p))), g.map((v, p) => Math.min(v, s.max(p)))); this.s = s; this.f = f; this.g = g; }
  trim(p: number) { if (lo < this.f[p]) lo = this.f[p]; if (hi > this.g[p]) hi = this.g[p]; if (lo > hi) { lo = this.f[p]; hi = this.g[p]; } }
  mm(p: number, q: PP) { if (p === 0 || p === 3) { lo = this.f[p]; hi = this.g[p]; return; } this.s.mm(p, q); this.trim(p); }
  snap(p: number, q: PP, v: number) { if (p === 0 || p === 3) { lo = this.f[p]; hi = this.g[p]; } else { v = this.s.snap(p, q, v); this.trim(p); } return v > hi ? hi : v < lo ? lo : v; }
}
class Look extends Ranges { s: Ranges; constructor(s: Ranges, back: number) { const c = s.n > 1; super([s.min(0), c ? s.min(1) : 0, c ? s.min(2) : 0, s.n === 4 ? s.min(3) : 1, 0], [s.max(0), c ? s.max(1) : 0, c ? s.max(2) : 0, s.n === 4 ? s.max(3) : 1, back]); this.s = s; } mm(p: number, q: PP) { if (p >= 3) super.mm(p, q); else this.s.mm(p, q); } snap(p: number, q: PP, v: number) { return p >= 3 ? super.snap(p, q, v) : this.s.snap(p, q, v); } }

interface Bucket { a: number; z: number; list: number[] | null; snap?: number[] }
const none = (): Bucket => ({ a: 10000, z: -10000, list: [] });
const near = (b: Bucket, c: number) => { if (c <= b.a) return b.a; if (c >= b.z) return b.z; if (!b.list) return c; let best = 0, d = Math.abs(c - b.a); for (let i = 1; i < b.list.length; i++) { const v = b.list[i]; if (v === c) return c; const e = Math.abs(c - v); if (e < d) { best = i; d = e; } if (v > c) break; } return b.list[best]; };
const drop = (b: Bucket, c: number) => { if (b.list) { const i = b.list.indexOf(c); if (i >= 0) b.list.splice(i, 1); if (!b.list.length) { b.a = 10000; b.z = -10000; return; } if (c === b.a) b.a = b.list[0]; if (c === b.z) b.z = b.list[b.list.length - 1]; } else { if (c === b.a) b.a++; if (c === b.z) b.z--; if (c > b.z || c < b.a) return; b.list = []; for (let x = b.a; x <= b.z; x++) if (x !== c) b.list.push(x); } };
class Buckets extends Ranges {
  s: Ranges; b0: Bucket; b1: Bucket[] = []; b2: Bucket[][] = []; b3: Bucket = none(); void = none();
  constructor(s: Ranges, rac: Rac) {
    super([0, 1, 2, 3].slice(0, s.n).map(p => s.min(p)), [0, 1, 2, 3].slice(0, s.n).map(p => s.max(p))); this.s = s; if ([0, 1, 2].some(p => s.max(p) - s.min(p) > 1023)) bad(); const k = Array.from({ length: 6 }, () => new Coder(rac)), m0 = s.min(0), m1 = s.min(1), n0 = s.max(0) - m0 + 1, n1 = (s.max(1) - m1 >> 2) + 1, q = [0, 0, 0];
    const has = (p: number) => { if (p > 0 && (q[0] < m0 || q[0] > s.max(0))) return false; if (p > 1 && (q[1] < m1 || q[1] > s.max(1))) return false; return s.snap(p, q, q[p]) === q[p] && near(this.find(p, q), q[p]) === q[p]; };
    const load = (p: number, y: number, c: number): Bucket => {
      let a = 10000, z = -10000; if (p === 1 || p === 2) { q[0] = y; if (!has(0)) return none(); } if (p === 2) { let any = false; for (let i = 0; i < 4 && !any; i++) { q[1] = c + i; any = has(1); } if (!any) return none(); }
      if (p === 2) for (let i = 0; i < 4; i++) { q[0] = y; q[1] = c + i; s.mm(2, q); if (lo < a) a = lo; if (hi > z) z = hi; } else { q[0] = y; s.mm(p, q); a = lo; z = hi; }
      if (!k[0].int(0, 1)) return none(); if (a === z) return { a, z, list: null }; const b: Bucket = { a: k[1].int(a, z), z: 0, list: null }; b.z = k[2].int(b.a, z); if (b.z - b.a < 2 || !k[3].int(0, 1)) return b;
      const n = k[4].int(2, Math.min([255, 510, 5, 255][p], b.z - b.a)), l = [b.a]; for (let i = 1; i < n - 1; i++) l.push(k[5].int(l[i - 1] + 1, b.z + 1 - n + i)); l.push(b.z); b.list = l; return b;
    };
    this.b0 = load(0, 0, 0); for (let y = 0; y < n0; y++) this.b1.push(load(1, m0 + y, 0)); const two = s.min(2) < s.max(2);
    this.b2 = Array.from({ length: n0 }, (_, y) => Array.from({ length: n1 }, (_, c) => two ? load(2, m0 + y, m1 + c * 4) : none())); if (s.n > 3) this.b3 = load(3, 0, 0);
    if (two) this.b2.forEach((l, y) => l.forEach((b, c) => { if (b.a > b.z) for (let i = 0; i < 4; i++) { drop(this.b1[y], m1 + c * 4 + i); drop(this.b1[y], m1 + c * 4 + i); } }));
    for (const b of [this.b0, this.b3, ...this.b1, ...this.b2.flat()]) if (b.list) { b.snap = []; for (let c = b.a; c < b.z; c++) b.snap.push(near(b, c)); }
  }
  find(p: number, q: PP): Bucket { return p === 0 ? this.b0 : p === 1 ? this.b1[q[0] - this.s.min(0)] ?? this.void : p === 2 ? this.b2[q[0] - this.s.min(0)]?.[q[1] - this.s.min(1) >> 2] ?? this.void : this.b3; }
  mm(p: number, q: PP) { const b = this.find(p, q); if (b.a > b.z) { lo = this.a[p]; hi = this.z[p]; } else { lo = b.a; hi = b.z; } }
  snap(p: number, q: PP, v: number) { const b = this.find(p, q); if (b.a > b.z) { lo = this.a[p]; hi = this.z[p]; return lo; } lo = b.a; hi = b.z; return v <= lo ? lo : v >= hi ? hi : b.snap ? b.snap[v - lo] : v; }
}

type Plane = Int16Array | Int32Array;
interface Frame { p: Plane[]; ms: number; same: number; from: Uint32Array | null; to: Uint32Array | null }
type Undo = (f: Frame) => void;
const COL = 1, ROW = 2;

export async function flif(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false, 4), v = () => { let n = 0; for (let i = 0; i < 6; i++) { const c = r.u8(); n = n * 128 + (c & 127); if (c < 128) return n; } return bad(); }; let c = r.u8() - 32; const depth = r.u8() - 48, moves = c > 47; if (moves) c -= 32; const way = c >> 4, ch = c & 15; if ((way !== 1 && way !== 2) || ![1, 3, 4].includes(ch) || depth < 0 || depth > 2) bad();
  const w = v() + 1, h = v() + 1, count = moves ? v() + 2 : 1; room(w, h); const wide = Int16Array, extra: Record<string, Bytes> = {}; if (count > 1 && (count > 50000 || count > cap(w, h) * 2)) throw new Error('too many frames to hold');
  for (;;) { const k = r.u8(); if (k === 0) break; if (k < 32) throw new Error('a newer FLIF than any reader knows'); const name = String.fromCharCode(k) + r.str(3); extra[name] = r.bytes(v()); }
  const rac = new Rac(b, r.pos); let max = 0; for (let p = 0; p < ch; p++) max = Math.max(max, depth === 0 ? 2 ** rac.even(1, 15) - 1 : depth === 1 ? 255 : 65535); const zeroA = ch > 3 && !!rac.even(0, 1); if (count > 1) rac.even(0, 100);
  const F: Frame[] = Array.from({ length: count }, () => ({ p: [], ms: count > 1 ? rac.even(0, 60000) : 0, same: -1, from: null, to: null })); let T = table(2, STD); if (rac.even(0, 1)) { const cut = rac.even(1, 127); T = table(cut, Math.floor(0xffffffff / rac.even(2, 126))); if (rac.even(0, 1)) throw new Error('unusual start values'); }

  let R: Ranges = new Ranges(Array(ch).fill(0), Array(ch).fill(max), true), special = zeroA, last = -1, palette = false; const undo: Undo[] = [], q = [0, 0, 0], area = w * h;
  while (rac.bit()) {
    const t = rac.even(0, 13), s = R; if (t <= last) bad(); last = t; const k = new Coder(rac);
    if (t === 0) { const l = s.a.map((m, p) => { const n = k.read(0, s.max(p) - m) + 1, o: number[] = []; let at = m; for (let i = 0; i < n; i++) { o.push(at + k.read(0, s.max(p) - at - (n - 1 - i))); at = o[i] + 1; } return o; }); R = new Ranges(l.map(() => 0), l.map(x => x.length - 1), true); undo.push(f => l.forEach((x, p) => { const d = f.p[p]; for (let i = 0; i < area; i++) d[i] = x[d[i]] ?? x[0]; })); }
    else if (t === 1) { if (s.n < 3) bad(); R = new YCoCg(s); const m = [s.max(0), s.max(1), s.max(2)]; undo.push(({ p: [A, B, C] }) => { for (let i = 0; i < area; i++) { const y = A[i], o = B[i], g = C[i], G = y - (-g >> 1), L = y + (1 - g >> 1) - (o >> 1), D = o + L; A[i] = D < 0 ? 0 : D > m[0] ? m[0] : D; B[i] = G < 0 ? 0 : G > m[1] ? m[1] : G; C[i] = L < 0 ? 0 : L > m[2] ? m[2] : L; } }); }
    else if (t === 3) { if (s.n < 3) bad(); const sub = k.int(0, 1), o = s.a.map(() => k.int(0, s.n - 1)); if (new Set(o).size !== s.n) bad(); R = sub ? new Less(s, o) : new Ranges(o.map(p => s.min(p)), o.map(p => s.max(p))); undo.push(f => { const l: Plane[] = []; o.forEach((to, p) => { const d = f.p[p]; if (sub && p && p < 3) for (let i = 0, a = s.min(to), z = s.max(to), e = f.p[0]; i < area; i++) { const x = d[i] + e[i]; d[i] = x < a ? a : x > z ? z : x; } l[to] = d; }); for (let p = o.length; p < f.p.length; p++) l[p] = f.p[p]; f.p = l; }); }
    else if (t === 4) { const f: number[] = [], g: number[] = []; for (let p = 0; p < s.n; p++) { f.push(k.int(s.min(p), s.max(p))); g.push(k.int(f[p], s.max(p))); } R = s.still ? new Ranges(f, g, true) : new Bounds(s, f, g); }
    else if (t === 5 || t === 6) {
      const A = t === 5; if (s.n < (A ? 4 : 3)) bad(); const y = new Coder(rac), i1 = new Coder(rac), q1 = new Coder(rac), al = new Coder(rac), n = k.int(1, 30000), sorted = k.int(0, 1), l: number[][] = []; let aMin = s.min(3), yMin = s.min(0), prev = [-1, -1, -1, -1];
      for (let i = 0; i < n; i++) {
        let a = 0; if (A) { a = al.int(sorted ? aMin : s.min(3), s.max(3)); if (special && a === 0) { l.push([0, 0, 0, 0]); continue; } } s.mm(0, q); const Y = sorted ? y.int(A ? prev[3] === a ? prev[0] : s.min(0) : yMin, s.max(0)) : y.int(lo, hi); q[0] = Y; s.mm(1, q); const I = i1.int(sorted && !A && prev[0] === Y ? prev[1] : lo, hi); q[1] = I; s.mm(2, q); const Q = q1.int(lo, hi); prev = [Y, I, Q, a]; l.push(prev); if (sorted) { aMin = a; yMin = Y; }
      }
      R = new Ranges([0, 0, 0, ...(A ? [1] : s.a.slice(3))], [0, n - 1, 0, ...(A ? [1] : s.z.slice(3))]); if (A) special = false; else if (s.n > 3) { const z = R; z.mm = (p, x) => { if (p > 2) s.mm(p, x); else { lo = 0; hi = p === 1 ? n - 1 : 0; } }; } palette = true;
      undo.push(({ p }) => { for (let i = 0; i < area; i++) { const e = l[p[1][i]] ?? l[0]; p[0][i] = e[0]; p[1][i] = e[1]; p[2][i] = e[2]; if (A) p[3][i] = e[3]; } });
    }
    else if (t === 7) { if (s.n < 3) bad(); R = new Buckets(s, rac); }
    else if (t === 10) { if (count < 2) bad(); for (let i = 1; i < count; i++) F[i].same = k.read(-1, i - 1); }
    else if (t === 11) { const l = F.slice(1).filter(f => f.same < 0); if (!l.length) bad(); for (const f of l) { f.from = new Uint32Array(h); for (let y = 0; y < h; y++) f.from[y] = k.read(0, w); } for (const f of l) { f.to = new Uint32Array(h); for (let y = 0; y < h; y++) { f.to[y] = w - k.read(0, w - f.from![y]); if (!f.to[y]) bad(); } } }
    else if (t === 12) { if (count < 2 || s.n > 4) bad(); R = new Look(s, Math.min(k.int(1, count - 1), count - 1)); }
    else throw new Error('a step this reader does not know');
  }
  const hidden = zeroA && R.n > 3 && R.min(3) <= 0 && way === 2 ? rac.even(0, 2) : 0, np = R.n, Kind = max > 255 ? Int32Array : wide; if (np > 3 && (R.min(3) > 0 || R.max(3) === 0)) special = false; if (area * np * count * Kind.BYTES_PER_ELEMENT > 1.6e9) throw new Error('too large to hold');
  for (const f of F) for (let p = 0; p < np; p++) { const d = new Kind(area); if (R.min(p) >= R.max(p) && R.min(p)) d.fill(R.min(p)); f.p.push(d); }
  const live = (p: number) => R.min(p) < R.max(p), P = new Int32Array(16), order = [4, 3, 0, 1, 2].filter(p => p < np), back = np === 5;
  const shape = (p: number): [number, number][] => { const a = R.min(p), z = R.max(p), d: [number, number] = [a - z, z - a], o: [number, number][] = []; if (p < 3) { for (let i = 0; i < p; i++) o.push([R.min(i), R.max(i)]); if (np > 3) o.push([R.min(3), R.max(3)]); } if (way === 1) o.push([a, z], [0, 2], d, d, d, d, d); else { o.push([0, 2]); if (p === 1 || p === 2) o.push([R.min(0) - R.max(0), R.max(0) - R.min(0)]); o.push(d, d, d, d, [a, z]); if (p !== 2) o.push(d, d); } return o; };
  const trees = () => Array.from({ length: np }, (_, p) => new Pixels(rac, live(p) ? readTree(rac, shape(p)) : sapling(), T));
  let whole = true;

  if (way === 1) try {
    const K = trees();
    for (const p of order) if (live(p)) for (let y = 0, grey = R.min(p) + R.max(p) >> 1, low = R.min(p); y < h; y++) for (let fr = 0; fr < count; fr++) {
      const f = F[fr], d = f.p[p], A = f.p[3], at = y * w; if (f.same >= 0) { d.set(F[f.same].p[p].subarray(at, at + w), at); continue; } const from = fr ? f.from?.[y] ?? 0 : 0, to = fr ? f.to?.[y] ?? w : w, old = fr ? F[fr - 1].p[p] : d;
      for (let x = 0; x < w; x++) {
        const i = at + x, L = x ? d[i - 1] : y ? d[i - w] : 0;
        if (special && p < 3 && A[i] === 0) { const l = x || y ? L : grey, t = y ? d[i - w] : l, tl = x && y ? d[i - w - 1] : t; d[i] = median(l + t - tl, l, t); continue; } if (x < from || x >= to) { if (p !== 4) d[i] = old[i]; continue; } if (back && p < 4 && f.p[4][i] > 0) { d[i] = F[fr - f.p[4][i]]?.p[p][i] ?? bad(); continue; }
        let n = 0; if (p < 3) { for (let j = 0; j < p; j++) P[n++] = f.p[j][i]; if (np > 3) P[n++] = A[i]; } const l = x || y ? L : low, t = y ? d[i - w] : l, tl = x && y ? d[i - w - 1] : y ? t : l, g = l + t - tl, u = R.snap(p, P, median(g, l, t)), a = lo; let z = hi; if (p === 4 && z > fr) z = fr;
        P[n++] = u; P[n++] = u === g ? 0 : u === l ? 1 : u === t ? 2 : 0; P[n++] = x && y ? l - tl : 0; P[n++] = x && y ? tl - t : 0; P[n++] = x + 1 < w && y ? t - d[i - w + 1] : 0; P[n++] = y > 1 ? d[i - 2 * w] - t : 0; P[n++] = x > 1 ? d[i - 2] - l : 0; d[i] = K[p].read(P, a - u, z - u) + u;
      }
    }
  } catch (e) { if (!(e instanceof Short)) throw e; whole = false; }
  else {
    let zooms = 0; while (1 << (zooms + 1 >> 1) < h || 1 << (zooms >> 1) < w) zooms++; const at = Array(np).fill(zooms) as number[]; let now: [number, number, number] | null = null;
    /** Guess for a pixel that is skipped or lost: rule 0 averages, 1 follows slopes, 2 takes the middle one. */
    const guess = (d: Plane, i: number, flat: boolean, x: number, y: number, nx: number, ny: number, cs: number, rs: number, rule: number) => {
      const [u, s, more, side] = flat ? [rs, cs, y + 1 < ny, x > 0] : [cs, rs, x + 1 < nx, y > 0], a = d[i - u], z = more ? d[i + u] : a; if (rule === 0) return a + z >> 1; const l = side ? d[i - s] : a; if (rule === 2) return median(a, z, l); const al = side ? d[i - s - u] : a, zl = side && more ? d[i - s + u] : l; return median(a + z >> 1, l + a - al, l + z - zl);
    };
    const each = (z: number) => ({ rs: (1 << (z + 1 >> 1)) * w, cs: 1 << (z >> 1), ny: 1 + (h - 1 >> (z + 1 >> 1)), nx: 1 + (w - 1 >> (z >> 1)), flat: z % 2 === 0 });
    const level = (p: number, z: number, K: Pixels, rule: number) => {
      const { rs, cs, ny, nx, flat } = each(z), step = flat ? COL : ROW, st = flat ? 1 : 2, first = flat ? 0 : 1, rowPx = rs / w;
      for (let y = flat ? 1 : 0; y < ny; y += flat ? 2 : 1) {
        now = [p, z, y];
        for (let fr = 0; fr < count; fr++) {
          const f = F[fr], d = f.p[p], A = f.p[3], Y = f.p[0], row = y * rs; if (f.same >= 0) { const s = F[f.same].p[p]; for (let x = first; x < nx; x += st) d[row + x * cs] = s[row + x * cs]; continue; }
          let from = first, to = nx; if (fr) { if (f.from) { from = f.from[y * rowPx] / cs | 0; to = 1 + ((f.to![y * rowPx] - 1) / cs | 0); } if (!flat) { to |= 1; if (from > 1 && !(from & 1)) from--; if (!from) from = 1; } } const old = fr ? F[fr - 1].p[p] : d;
          for (let x = first; x < nx; x += st) {
            const i = row + x * cs; if (special && p < 3 && A[i] === 0) { d[i] = guess(d, i, flat, x, y, nx, ny, cs, rs, hidden); continue; } if (x < from || x >= to) { if (p !== 4) d[i] = old[i]; continue; } if (back && p < 4 && f.p[4][i] > 0) { d[i] = F[fr - f.p[4][i]]?.p[p][i] ?? bad(); continue; }
            let n = 0; if (p < 3) { if (p > 0) P[n++] = Y[i]; if (p > 1) P[n++] = f.p[1][i]; if (np > 3) P[n++] = A[i]; } const down = y + 1 < ny, right = x + 1 < nx; let u: number;
            if (step === COL) {
              const t = d[i - rs], l = x ? d[i - cs] : t, tl = x ? d[i - rs - cs] : t, tr = right ? d[i - rs + cs] : t, bl = down && x ? d[i + rs - cs] : l, bo = down ? d[i + rs] : l, av = t + bo >> 1, s = l + t - tl, m = median(av, s, l + bo - bl); P[n++] = m === av ? 0 : m === s ? 1 : 2; if (p === 1 || p === 2) P[n++] = Y[i] - (Y[i - rs] + Y[down ? i + rs : i - rs] >> 1);
              u = R.snap(p, P, rule === 0 ? av : rule === 1 ? m : median(t, bo, l)); const br = right && down ? d[i + rs + cs] : bo; P[n++] = t - bo; P[n++] = t - (tl + tr >> 1); P[n++] = l - (bl + tl >> 1); P[n++] = bo - (bl + br >> 1); P[n++] = u; if (p !== 2) { P[n++] = y > 1 ? d[i - 2 * rs] - t : 0; P[n++] = x > 1 ? d[i - 2 * cs] - l : 0; }
            } else {
              const l = d[i - cs], t = y ? d[i - rs] : l, tl = y ? d[i - rs - cs] : l, tr = y && right ? d[i - rs + cs] : t, bl = down ? d[i + rs - cs] : l, ri = right ? d[i + cs] : t, av = l + ri >> 1, s = l + t - tl, m = median(av, s, ri + t - tr); P[n++] = m === av ? 0 : m === s ? 1 : 2; if (p === 1 || p === 2) P[n++] = Y[i] - (Y[i - cs] + Y[right ? i + cs : i - cs] >> 1);
              u = R.snap(p, P, rule === 0 ? av : rule === 1 ? m : median(t, l, ri)); const br = right && down ? d[i + rs + cs] : ri; P[n++] = l - ri; P[n++] = l - (bl + tl >> 1); P[n++] = t - (tl + tr >> 1); P[n++] = ri - (br + tr >> 1); P[n++] = u; if (p !== 2) { P[n++] = y > 1 ? d[i - 2 * rs] - t : 0; P[n++] = x > 1 ? d[i - 2 * cs] - l : 0; }
            }
            const a = lo; let e = hi; if (back) { if (p === 4 && e > fr) e = fr; if (u > e || u < a) u = a; } d[i] = K.read(P, a - u, e - u) + u;
          }
        }
      }
      now = null;
    };
    /** Which plane comes next: brightness first, colour a little behind. */
    const plan = (from: number, to: number) => { const lag = live(0) ? [0, 2, 4, 0, 0] : [0, 0, 1, 0, 0], z = Array(np).fill(from + 1) as number[], top = np === 5 ? 4 : np === 4 ? 3 : 0, o: number[] = []; let nx = top; for (let i = np * (from - to + 1); i > 0; i--) { z[nx]--; o.push(nx); if (i === 1) break; nx = top; for (let p = 0; p < np; p++) if (z[p] > z[top] + lag[p]) nx = p; while (z[nx] <= to) nx = (nx + 1) % np; } return o; };
    const pass = (K: Pixels[], from: number, to: number) => {
      const usual = rac.even(0, 1), rule = Array.from({ length: np }, () => rac.even(-1, 3)), o = usual ? plan(from, to) : [];
      for (let i = 0, n = np * (from - to + 1); i < n; i++) { const p = usual ? o[i] : rac.even(0, np - 1), z = at[p]; if (z < 0 || (!usual && ((special && p < 3 && np > 3 && z <= at[3]) || (np > 4 && p < 4 && z <= at[4])))) bad(); if (live(p)) level(p, z, K[p], rule[p] < 0 ? rac.even(0, 2) : rule[p]); at[p]--; }
    };
    try {
      const rough = rac.even(0, zooms), K = Array.from({ length: np }, () => new Pixels(rac, sapling(), T)); for (let p = 0; p < np; p++) if (live(p)) for (const f of F) f.p[p][0] = rac.even(R.min(p), R.max(p) - R.min(p)); pass(K, zooms, rough + 1); pass(trees(), rough, 0);
    } catch (e) {
      if (!(e instanceof Short) || Math.min(...at) === zooms) throw e; whole = false;
      // A cut file still shows the whole picture, only softer.
      for (let p = 0; p < Math.min(np, 4); p++) if (live(p)) for (let z = at[p]; z >= 0; z--) { const { rs, cs, ny, nx, flat } = each(z), n = now as [number, number, number] | null, y0 = n && n[0] === p && n[1] === z ? n[2] : 0; for (let y = flat ? Math.max(1, y0) : y0; y < ny; y += flat ? 2 : 1) for (const f of F) for (let x = flat ? 0 : 1; x < nx; x += flat ? 1 : 2) { const i = y * rs + x * cs; f.p[p][i] = palette ? f.p[p][i - (flat ? rs : cs)] : guess(f.p[p], i, flat, x, y, nx, ny, cs, rs, 0); } }
    }
  }

  const unpack = async (d?: Bytes) => { if (!d) return null; for (const k of ['deflate', 'deflate-raw'] as const) try { const o = await inflate(d, k, 5e6); if (o.length) return o; } catch { /* try the other */ } return d; };
  const space = icc(await unpack(extra.iCCP)), raw = await unpack(extra.eXif), facts = exif(raw && raw[0] === 0x45 ? raw.subarray(6) : raw), k = 255 / max;
  const pics = F.map(f => { for (let i = undo.length - 1; i >= 0; i--) undo[i](f); const o = new Uint8Array(area * 4), [A, B, C, D] = f.p, grey = ch === 1; for (let i = 0, j = 0; i < area; i++, j += 4) { const a = ch === 4 ? D[i] * k : 255; if (a === 0) continue; o[j] = A[i] * k + .5; o[j + 1] = (grey ? A : B)[i] * k + .5; o[j + 2] = (grey ? A : C)[i] * k + .5; o[j + 3] = a + .5; } f.p = []; return { rgba: show(o, 255, space), ms: f.ms || 100 }; });
  return film(w, h, pics, { Depth: max > 255 ? `${log2(max + 1)} bit` : undefined, Dimensions: dims(w, h), State: whole ? undefined : 'cut short, the rest is guessed', ...facts });
}
