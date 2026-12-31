// A mesh as simulation programs keep it: points, cells made of points, numbers on either. Cell types are numbered as in VTK.
import type { Bytes } from '../../core/types.ts';

export type Nums = ArrayLike<number>;
/** n numbers per point or cell. pick: the file says to look at this one. cat: a kind, not an amount. names: what each kind is called. */
export interface Field { name: string; n: number; a: Nums; cat?: boolean; names?: Map<number, string>; rgb?: boolean; pick?: boolean }

const latin = new TextDecoder('latin1');
export const fail = (s: string): never => { throw new Error(s); };

/** A list of numbers that grows. */
export class Grow<T extends Float64Array | Int32Array | Uint8Array | Float32Array> {
  n = 0; a: T; constructor(a: T) { this.a = a; }
  push(v: number) { if (this.n === this.a.length) this.room(1); this.a[this.n++] = v; }
  room(k: number) { if (this.n + k <= this.a.length) return; const b = new (this.a.constructor as new (n: number) => T)(Math.max(this.a.length * 2, this.n + k, 64)); b.set(this.a); this.a = b; }
  get done(): T { return this.a.subarray(0, this.n) as T; }
}
export const ints = () => new Grow(new Int32Array(256)), reals = () => new Grow(new Float64Array(256));

/** Numbers that files give to things, to places in a list. */
export class Ids {
  private p = new Map<number, Int32Array>(); size = 0; private lk = -1; private lp: Int32Array | undefined;
  private page(k: number) { if (k !== this.lk) { this.lk = k; this.lp = this.p.get(k); } return this.lp; }
  set(id: number, v: number) { const k = Math.floor(id / 1024); let a = this.page(k); if (!a) { a = new Int32Array(1024).fill(-1); this.p.set(k, a); this.lp = a; } if (a[id - k * 1024] < 0) this.size++; a[id - k * 1024] = v; }
  get(id: number) { const k = Math.floor(id / 1024); return this.page(k)?.[id - k * 1024] ?? -1; }
}

// corners, edges (a middle point, when there is one, follows the corners in this order), faces by corner
interface Shape { dim: number; c: number; e: number[][]; f: number[][] }
const tri: Shape = { dim: 2, c: 3, e: [[0, 1], [1, 2], [2, 0]], f: [[0, 1, 2]] }, quad: Shape = { dim: 2, c: 4, e: [[0, 1], [1, 2], [2, 3], [3, 0]], f: [[0, 1, 2, 3]] };
const tet: Shape = { dim: 3, c: 4, e: [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]], f: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]] };
const hex: Shape = { dim: 3, c: 8, e: [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]], f: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] };
const wedge: Shape = { dim: 3, c: 6, e: [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3], [0, 3], [1, 4], [2, 5]], f: [[0, 2, 1], [3, 4, 5], [0, 1, 4, 3], [1, 2, 5, 4], [2, 0, 3, 5]] };
const pyr: Shape = { dim: 3, c: 5, e: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 4], [2, 4], [3, 4]], f: [[0, 3, 2, 1], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]] };
const ring = (k: number): Shape => { const r = Array.from({ length: k }, (_, i) => i); return { dim: 3, c: 2 * k, e: [], f: [[...r].reverse(), r.map(i => i + k), ...r.map(i => [i, (i + 1) % k, (i + 1) % k + k, i + k])] }; };
const SHAPE: Record<number, Shape> = { 5: tri, 22: tri, 34: tri, 69: tri, 9: quad, 23: quad, 28: quad, 70: quad, 10: tet, 24: tet, 71: tet, 12: hex, 25: hex, 29: hex, 33: hex, 72: hex, 13: wedge, 26: wedge, 32: wedge, 73: wedge, 14: pyr, 27: pyr, 37: pyr, 74: pyr, 15: ring(5), 16: ring(6), 76: tri, 77: quad, 78: tet, 79: hex, 80: wedge, 81: pyr };
const MIDS = new Set([22, 34, 23, 28, 24, 25, 29, 33, 26, 32, 27, 37]);
export const LINE = 3, POLYLINE = 4, POLYGON = 7, VERTEX = 1, TRI = 5, QUAD = 9, TET = 10, HEX = 12, WEDGE = 13, PYR = 14, POLYHEDRON = 42;
/** The type for a solid or a plate with this many points, the way most programs count them. */
export const solid = (n: number) => ({ 4: 10, 5: 14, 6: 13, 8: 12, 10: 24, 13: 27, 15: 26, 18: 32, 20: 25, 27: 29 })[n] ?? 0;
export const plate = (n: number) => ({ 3: 5, 4: 9, 6: 22, 7: 34, 8: 23, 9: 28 })[n] ?? 0;
const WORD: Record<number, string> = { 0: 'points', 1: 'lines', 2: 'flat pieces' };

export class Grid {
  pts: Float64Array | Float32Array = new Float64Array(0); name?: string;
  type = new Grow(new Uint8Array(256)); at = ints(); conn = ints();
  pd: Field[] = []; cd: Field[] = [];
  /** When only the outside was kept: what the whole was made of. */
  whole?: [string, number];
  /** Pairs of points to draw as edges, when the edges of the faces are not those of the cells. */
  wires?: number[];
  constructor(name?: string) { this.name = name; }
  get points() { return this.pts.length / 3; } get cells() { return this.type.n; }
  /** Ids are places in pts. Pixels and voxels are put in the usual order. */
  add(type: number, ids: ArrayLike<number>, from = 0, n = ids.length) {
    if (type === 8 || type === 11) { const o = type === 8 ? [0, 1, 3, 2] : [0, 1, 3, 2, 4, 5, 7, 6]; ids = o.map(i => ids[from + i]); from = 0; n = o.length; type = type === 8 ? 9 : 12; }
    this.type.push(type); this.at.push(this.conn.n); this.conn.room(n); const a = this.conn.a, p = this.conn.n; for (let i = 0; i < n; i++) a[p + i] = ids[from + i]; this.conn.n = p + n; return this.type.n - 1;
  }
  end(c: number) { return c + 1 < this.at.n ? this.at.a[c + 1] : this.conn.n; }
  dim(t: number) { return t === POLYHEDRON ? 3 : SHAPE[t]?.dim ?? (t === 6 || t === POLYGON ? 2 : t === 1 || t === 2 ? 0 : 1); }
  /** What it is made of, in words. */
  made() { if (this.whole) return new Map([this.whole]); const n = new Map<string, number>(); for (let i = 0; i < this.type.n; i++) { const t = this.type.a[i], s = SHAPE[t], w = s === tet ? 'tetrahedra' : s === hex ? 'bricks' : s === wedge ? 'wedges' : s === pyr ? 'pyramids' : s === tri || t === 6 ? 'triangles' : s === quad ? 'quads' : this.dim(t) === 3 ? 'solid cells' : t === POLYGON ? 'polygons' : WORD[this.dim(t)]; n.set(w, (n.get(w) ?? 0) + 1); } return n; }
}

export interface Skin {
  /** Corners of all faces one after another, places in pts; face i runs from start[i] to start[i + 1]. mid: every second one is the middle of an edge. */
  corner: Int32Array; start: Int32Array; cell: Int32Array; mid: Uint8Array;
  lines: Int32Array; lineCell: Int32Array; dots: Int32Array; dotCell: Int32Array;
}

/** The faces that belong to one solid only, every plate, and what is thinner than that. */
export function skin(g: Grid): Skin {
  const N = g.points, T = g.type.a, A = g.at.a, C = g.conn.a, corner = ints(), start = ints(), cell = ints(), mid = new Grow(new Uint8Array(256)), lines = ints(), lineCell = ints(), dots = ints(), dotCell = ints();
  const buf = new Int32Array(4096); let k = 0;
  // Faces waiting for a neighbour live in a hash table, matched ones leave it, so memory follows the outside and not the inside.
  let bits = 16, head = new Int32Array(1 << bits).fill(-1); const next = ints(), who = ints(), which = ints(); let free = -1, live = 0;
  const load = (c: number, f: number, o: Int32Array) => {   // corners of face f; for a polyhedron f is its place in conn
    const p = A[c], t = T[c]; if (t === POLYHEDRON) { const n = Math.min(C[f], o.length); for (let i = 0; i < n; i++) o[i] = C[f + 1 + i]; return n; }
    const s = SHAPE[t].f[f]; for (let i = 0; i < s.length; i++) o[i] = C[p + s[i]]; return s.length;
  };
  const hash = (o: Int32Array, n: number) => { let s = 0, x = 0; for (let i = 0; i < n; i++) { s = s + Math.imul(o[i], 0x9e3779b1) | 0; x ^= Math.imul(o[i] + 7, 0x85ebca6b); } s ^= x; s ^= s >>> 15; return (s ^ s >>> 7) & (1 << bits) - 1; };
  const other = new Int32Array(4096), same = (n: number, r: number) => { const m = load(who.a[r], which.a[r], other); if (m !== n) return false; for (let i = 0; i < n; i++) { let ok = false; for (let j = 0; j < n; j++) if (other[j] === buf[i]) { ok = true; break; } if (!ok) return false; } return true; };
  const match = (n: number, drop: boolean) => { const h = hash(buf, n); let r = head[h], prev = -1; while (r >= 0) { if (same(n, r)) { if (drop) { if (prev < 0) head[h] = next.a[r]; else next.a[prev] = next.a[r]; next.a[r] = free; who.a[r] = -1; free = r; live--; } return true; } prev = r; r = next.a[r]; } return false; };
  const tmp = new Int32Array(4096), grow = () => { bits += 2; head = new Int32Array(1 << bits).fill(-1); for (let r = 0; r < who.n; r++) if (who.a[r] >= 0) { const n = load(who.a[r], which.a[r], tmp), h = hash(tmp, n); next.a[r] = head[h]; head[h] = r; } };
  const face = (c: number, f: number) => {
    k = load(c, f, buf); if (k < 3) return; for (let i = 0; i < k; i++) if (buf[i] < 0 || buf[i] >= N) return;
    if (k === 4 && (buf[0] === buf[1] || buf[1] === buf[2] || buf[2] === buf[3] || buf[3] === buf[0])) { let d = 0; for (let i = 0; i < 4; i++) if (buf[i] !== buf[(i + 3) % 4]) d++; if (d < 3) return; }
    if (match(k, true)) return; if (live > 1 << bits + 1 && bits < 26) grow(); const h = hash(buf, k); let r = free; if (r >= 0) free = next.a[r]; else { r = who.n; who.push(0); which.push(0); next.push(0); } who.a[r] = c; which.a[r] = f; next.a[r] = head[h]; head[h] = r; live++;
  };
  let solids = 0; for (let c = 0; c < g.cells; c++) { const t = T[c]; if (t === POLYHEDRON) { solids++; const e = g.end(c); for (let p = A[c] + 1; p < e && C[p] > 0; p += C[p] + 1) if (p + C[p] < e + 0 || p + C[p] + 1 === e) face(c, p); } else { const s = SHAPE[t]; if (s?.dim === 3 && g.end(c) - A[c] >= s.c) { solids++; for (let f = 0; f < s.f.length; f++) face(c, f); } } }
  const edgeOf = new Map<Shape, Int8Array>(), mids = (s: Shape) => { let m = edgeOf.get(s); if (!m) { m = new Int8Array(s.c * s.c).fill(-1); s.e.forEach(([a, b], i) => { m![a * s.c + b] = m![b * s.c + a] = s.c + i; }); edgeOf.set(s, m); } return m; };
  const out = (c: number, f: number[]) => {   // a face with its middle points, when all are there
    const t = T[c], p = A[c], s = SHAPE[t], n = g.end(c) - p; start.push(corner.n); cell.push(c); if (MIDS.has(t) && n >= s.c + s.e.length) { const m = mids(s); let ok = true; for (let i = 0; i < f.length; i++) { const x = C[p + m[f[i] * s.c + f[(i + 1) % f.length]]]; if (!(x >= 0 && x < N)) ok = false; } if (ok) { for (let i = 0; i < f.length; i++) { corner.push(C[p + f[i]]); corner.push(C[p + m[f[i] * s.c + f[(i + 1) % f.length]]]); } mid.push(1); return; } }
    let last = -1; const first = C[p + f[0]]; for (let i = 0; i < f.length; i++) { const x = C[p + f[i]]; if (x !== last && !(i === f.length - 1 && x === first)) corner.push(x); last = x; } mid.push(0);
  };
  for (let r = 0; r < who.n; r++) { const c = who.a[r]; if (c < 0) continue; if (T[c] === POLYHEDRON) { const f = which.a[r]; start.push(corner.n); cell.push(c); mid.push(0); for (let i = 0; i < C[f]; i++) corner.push(C[f + 1 + i]); } else out(c, SHAPE[T[c]].f[which.a[r]]); }
  const good = (p: number, e: number) => { for (let i = p; i < e; i++) if (C[i] < 0 || C[i] >= N) return false; return true; };
  for (let c = 0; c < g.cells; c++) {
    const t = T[c], p = A[c], e = g.end(c), n = e - p, s = SHAPE[t]; if (t === POLYHEDRON || s?.dim === 3) continue;
    if (s) { if (n < s.c || !good(p, p + s.c)) continue; if (solids) { k = s.c; for (let i = 0; i < k; i++) buf[i] = C[p + i]; if (k === 4 && buf[3] === buf[2]) k = 3; if (match(k, false)) continue; } out(c, s.f[0]); continue; }
    if (!good(p, e)) continue;
    if (t === POLYGON) { if (n >= 3) { start.push(corner.n); cell.push(c); mid.push(0); for (let i = p; i < e; i++) corner.push(C[i]); } }
    else if (t === 6) for (let i = 0; i + 2 < n; i++) { start.push(corner.n); cell.push(c); mid.push(0); corner.push(C[p + i]); corner.push(C[p + i + 1 + (i & 1)]); corner.push(C[p + i + 2 - (i & 1)]); }
    else if (t === 1 || t === 2) for (let i = p; i < e; i++) { dots.push(C[i]); dotCell.push(c); }
    else if (t === 21 && n >= 3) { lines.push(C[p]); lines.push(C[p + 2]); lines.push(C[p + 2]); lines.push(C[p + 1]); lineCell.push(c); lineCell.push(c); }
    else if (t === 4) for (let i = p; i + 1 < e; i++) { lines.push(C[i]); lines.push(C[i + 1]); lineCell.push(c); }
    else if (n >= 2) { lines.push(C[p]); lines.push(C[p + 1]); lineCell.push(c); }
  }
  start.push(corner.n); return { corner: corner.done, start: start.done, cell: cell.done, mid: mid.done, lines: lines.done, lineCell: lineCell.done, dots: dots.done, dotCell: dotCell.done };
}

const sp = (c: number) => c <= 32 || c === 44;
/** Walks through text made of words and numbers. Spaces and commas part them. */
export class Scan {
  b: Bytes; p: number; e: number; constructor(b: Bytes, p = 0, e = b.length) { this.b = b; this.p = p; this.e = e; }
  skip() { const b = this.b; while (this.p < this.e && sp(b[this.p])) this.p++; return this.p < this.e; }
  get end() { return !this.skip(); }
  word() { if (!this.skip()) throw new Error('The file ends too early.'); const s = this.p, b = this.b; while (this.p < this.e && !sp(b[this.p])) this.p++; return latin.decode(b.subarray(s, this.p)); }
  peek() { const p = this.p, w = this.skip() ? this.word() : ''; this.p = p; return w; }
  line() { const s = this.p, b = this.b; let e = b.indexOf(10, s); if (e < 0 || e > this.e) e = this.e; this.p = Math.min(this.e, e + 1); if (e > s && b[e - 1] === 13) e--; return latin.decode(b.subarray(s, e)); }
  /** The next line that says something. */
  text(comment = '#') { while (this.p < this.e) { const l = this.line().trim(); if (l && !(comment && l.startsWith(comment))) return l; } throw new Error('The file ends too early.'); }
  num(): number {
    const b = this.b; if (!this.skip()) throw new Error('The file ends too early.'); const s = this.p; let p = s, neg = false, m = 0, d = 0, x = 0, c = b[p]; if (c === 45) { neg = true; c = b[++p]; } else if (c === 43) c = b[++p];
    while (c >= 48 && c <= 57) { if (d < 16) { m = m * 10 + c - 48; if (m) d++; } else x++; c = b[++p]; } if (c === 46) { c = b[++p]; while (c >= 48 && c <= 57) { if (d < 16) { m = m * 10 + c - 48; if (m) d++; x--; } c = b[++p]; } }
    if (c === 69 || c === 101 || c === 68 || c === 100) { c = b[++p]; let en = false, ev = 0; if (c === 45) { en = true; c = b[++p]; } else if (c === 43) c = b[++p]; while (c >= 48 && c <= 57) { ev = Math.min(9999, ev * 10 + c - 48); c = b[++p]; } x += en ? -ev : ev; }
    if (p < this.e && !sp(c) || p === s) { const w = this.word(); if (/^[-+]?nan/i.test(w)) return NaN; if (/^[-+]?inf/i.test(w)) return w[0] === '-' ? -Infinity : Infinity; const v = /^[-+]?[\d.]+[-+]\d+$/.test(w) ? Number(w.replace(/(\d|\.)([-+])/, '$1e$2')) : NaN; if (Number.isNaN(v)) throw new Error('Part of this file is damaged.'); return v; }
    this.p = p; const v = x === 0 ? m : x < 0 && x >= -22 ? m / 10 ** -x : m * 10 ** x; return neg ? -v : v;
  }
  int() { const v = this.num(); return Number.isInteger(v) ? v : fail('Part of this file is damaged.'); }
  /** A count that the rest of the file could really hold. */
  count(per = 1) { const v = this.int(); if (v < 0 || v * per > this.e - this.p) throw new Error('Part of this file is damaged.'); return v; }
  nums(n: number) { if (n < 0 || n > this.e - this.p) throw new Error('Part of this file is damaged.'); const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = this.num(); return o; }
  /** After the next place where a line starts with this. */
  find(s: string, from = this.p) { const w = [...s].map(c => c.charCodeAt(0)), b = this.b; for (let p = b.indexOf(w[0], from); p >= 0 && p < this.e; p = b.indexOf(w[0], p + 1)) { if (p > 0 && b[p - 1] !== 10 && b[p - 1] !== 13) continue; let i = 1; while (i < w.length && b[p + i] === w[i]) i++; if (i === w.length) { this.p = p + i; return true; } } return false; }
}

/** xy pairs or xyz triplets to xyz. */
export function xyz(a: Nums, n = 3) { if (n === 3) return a instanceof Float64Array || a instanceof Float32Array ? a : Float64Array.from(a); const k = Math.floor(a.length / n), o = new Float64Array(k * 3); for (let i = 0; i < k; i++) for (let j = 0; j < Math.min(3, n); j++) o[i * 3 + j] = a[i * n + j]; return o; }
export const lengths = (f: Field) => { if (f.n === 1) return f.a; const k = Math.floor(f.a.length / f.n), o = new Float64Array(k); for (let i = 0; i < k; i++) { let s = 0; for (let j = 0; j < f.n; j++) s += f.a[i * f.n + j] ** 2; o[i] = Math.sqrt(s); } return o; };
