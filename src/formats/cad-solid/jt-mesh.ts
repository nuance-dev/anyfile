// Triangles of a JT shape. Later versions store no triangles but how to regrow the net of faces from one corner, face by face.
import type { Reader } from '../../core/bytes.ts';
import { ints } from './jt-code.ts';

export interface Net { positions: Float32Array; normals?: Float32Array; indices: Uint32Array }
type Has = { coords: boolean; normals: boolean };

export function net(r: Reader, major: number, strips: boolean): Net | undefined {
  const version = () => major >= 10 ? r.u8() : r.i16();
  if (major < 9) { if (major > 7) version(); r.skip(8); if (strips) version(); return early(r, major); }
  if (!strips) return undefined; version(); version(); const has = binding(r); if (major >= 10) { r.skip(4 + 16 + 1 + 4 + 1 + 4 + 1); } else { version(); r.skip(4); version(); } return late(r, major, has);
}
function binding(r: Reader): Has { const b = r.bytes(8), low = r.le ? b[0] : b[7]; return { coords: (low & 7) !== 0, normals: (low & 8) !== 0 }; }

/** Versions up to 8: strips of triangles. */
function early(r: Reader, major: number): Net | undefined {
  r.skip(2); const normal = r.u8(); r.skip(2); const bits = r.u8(); r.skip(3); const ends = ints(r, major, 'stride'); if (ends.length < 2) return undefined;
  let positions: Float32Array, normals: Float32Array | undefined, slots: Int32Array | undefined;
  if (!bits) return { lossless: true, ends, normal } as never;
  positions = coords(r, major, true); if (normal) normals = directions(r, major, true); slots = ints(r, major, 'strip'); return { positions, normals: normals?.length === positions.length ? normals : undefined, indices: strip(ends, slots) };
}
export async function loose(r: Reader, x: { ends: Int32Array; normal: number }, unzip: (b: Uint8Array) => Promise<Uint8Array>, make: (b: Uint8Array) => Reader): Promise<Net> {
  r.skip(4); const packed = r.i32(), s = packed > 0 ? make(await unzip(r.bytes(packed))) : r, n = x.ends[x.ends.length - 1], own = x.normal === 1; if (n < 0 || n * 12 > s.left) throw new RangeError('past the end');
  const positions = new Float32Array(n * 3), normals = own ? new Float32Array(n * 3) : undefined; for (let i = 0; i < n * 3; i += 3) { if (normals) for (let k = 0; k < 3; k++) normals[i + k] = s.f32(); for (let k = 0; k < 3; k++) positions[i + k] = s.f32(); } return { positions, normals, indices: strip(x.ends) };
}
function strip(ends: Int32Array, slots?: Int32Array) { const o: number[] = []; for (let i = 0; i + 1 < ends.length; i++) for (let a = ends[i], odd = 0; a < ends[i + 1] - 2; a++, odd ^= 1) { const t = odd ? [a, a + 2, a + 1] : [a, a + 1, a + 2]; if (a < 0 || slots && a + 2 >= slots.length) return Uint32Array.from(o); for (const x of t) o.push(slots ? slots[x] : x); } return Uint32Array.from(o); }

function coords(r: Reader, major: number, old = false): Float32Array {
  let n = 0, comps = 3; if (!old) { n = r.i32(); comps = r.u8(); } const q = [0, 1, 2].map(() => [r.f32(), r.f32(), r.u8()]); if (old) n = r.i32(); const o = new Float32Array(sane(n) * 3); if (comps < 2 || comps > 4) throw new RangeError('coords');
  for (let j = 0; j < comps; j++) {
    if (q[0][2]) { const v = ints(r, major, 'lag'), [min, max, bits] = q[Math.min(j, 2)], step = (max - min) / (bits < 32 ? 2 ** bits : 4294967295); if (j < 3) for (let i = 0; i < n; i++) o[i * 3 + j] = min + ((v[i] >>> 0) - .5) * step; }
    else { const v = floats(r, major, 'lag'); if (j < 3) for (let i = 0; i < n; i++) o[i * 3 + j] = v[i]; }
  } if (!old) r.skip(4); return o;
}
const sane = (n: number) => { if (n < 0 || n > 3e7) throw new RangeError('count'); return n; };
function floats(r: Reader, major: number, how: 'lag' | 'none') { const a = ints(r, major, how); if (major < 10) { const m = ints(r, major, how); for (let i = 0; i < a.length; i++) a[i] = a[i] << 23 | m[i]; } return new Float32Array(a.buffer, a.byteOffset, a.length); }

/** Directions are kept as a place on one 48th of a sphere, and which one. */
const SWAP = [[0, 1, 2], [2, 1, 0], [1, 2, 0], [1, 0, 2], [2, 0, 1], [0, 2, 1], [0, 1, 2], [0, 1, 2]], TOP = .615479709;
function directions(r: Reader, major: number, old = false): Float32Array {
  let bits = 0, n, comps = 3; if (old) { bits = r.u8(); n = r.i32(); } else { n = r.i32(); comps = r.u8(); bits = r.u8(); } const o = new Float32Array(sane(n) * 3); if (bits > 13) throw new RangeError('normals');
  if (!bits) { for (let j = 0; j < comps; j++) { const v = floats(r, major, 'none'); if (j < 3) for (let i = 0; i < n; i++) o[i * 3 + j] = v[i]; } r.skip(4); return o; }
  const how = old ? 'lag' : 'none', packed = major >= 10, v = Array.from({ length: packed ? 1 : 4 }, () => ints(r, major, how)), size = 2 ** bits; if (!old) r.skip(4);
  for (let i = 0; i < n; i++) {
    let six, eight, t, p; if (packed) { const c = v[0][i] >>> 0; six = c >>> 2 * bits + 3 & 7; eight = c >>> 2 * bits & 7; t = c >>> bits & size - 1; p = c & size - 1; } else [six, eight, t, p] = [v[0][i], v[1][i], v[2][i], v[3][i]];
    const theta = Math.asin(Math.min(1, Math.tan(TOP * Math.max(0, size - t - (six & 1)) / size))), psi = TOP * p / size, c = [Math.cos(psi) * Math.cos(theta), Math.sin(psi), Math.cos(psi) * Math.sin(theta)], w = SWAP[six & 7]; for (let k = 0; k < 3; k++) o[i * 3 + k] = eight & 4 >> k ? c[w[k]] : -c[w[k]];
  } return o;
}

function late(r: Reader, major: number, has: Has): Net | undefined {
  const some = (n: number) => Array.from({ length: n }, () => ints(r, major)), degrees = some(8), valences = ints(r, major), groups = ints(r, major), flags = ints(r, major, 'lag'), masks = some(8), high = ints(r, major), extra = major < 10 ? ints(r, major) : undefined, large = new Uint32Array(sane(r.i32())); if (large.length * 4 > r.left) throw new RangeError('past the end'); for (let i = 0; i < large.length; i++) large[i] = r.u32();
  const splits = ints(r, major, 'lag'), places = ints(r, major); r.skip(4); binding(r); r.skip(4); const n = r.i32(); r.skip(4); if (!n || !has.coords) return undefined; const p = coords(r, major), q = has.normals ? directions(r, major) : undefined; void flags;
  const g = new Grow(degrees, valences, groups, masks, high, extra, large, splits, places); g.run(); const { points, sides } = g.corners(), of = new Map<number, number>(), from: number[] = [], indices = new Uint32Array(points.length), wide = p.length / 3 + 1;
  for (let i = 0; i < points.length; i++) { const k = points[i] + (q ? (sides[i] + 1) * wide : 0); let id = of.get(k); if (id === undefined) { of.set(k, id = of.size); from.push(i); } indices[i] = id; }
  const positions = new Float32Array(from.length * 3), normals = q ? new Float32Array(from.length * 3) : undefined; from.forEach((i, j) => { if (points[i] < 0 || points[i] * 3 >= p.length) throw new RangeError('corner'); positions.set(p.subarray(points[i] * 3, points[i] * 3 + 3), j * 3); if (normals && sides[i] >= 0) normals.set(q!.subarray(sides[i] * 3, sides[i] * 3 + 3), j * 3); }); return { positions, normals, indices };
}

/** Here a "vertex" is a triangle and a "face" is a corner point shared by triangles: the file describes the net inside out. */
class Grow {
  valence: number[] = []; group: number[] = []; base: number[] = []; faceOf: number[] = [];
  degree: number[] = []; empty: number[] = []; start: number[] = []; vertexOf: number[] = []; mask: number[][] = []; attr: number[] = []; attrs: number[] = [];
  private active: number[] = []; private gone = new Set<number>(); private count = 0; private at = { d: new Array<number>(8).fill(0), m: new Array<number>(8).fill(0), v: 0, big: 0, s: 0 };
  private readonly degrees: Int32Array[]; private readonly valences: Int32Array; private readonly groups: Int32Array; private readonly masks: Int32Array[]; private readonly high: Int32Array; private readonly extra: Int32Array | undefined; private readonly large: Uint32Array; private readonly splits: Int32Array; private readonly places: Int32Array;
  constructor(degrees: Int32Array[], valences: Int32Array, groups: Int32Array, masks: Int32Array[], high: Int32Array, extra: Int32Array | undefined, large: Uint32Array, splits: Int32Array, places: Int32Array) { this.degrees = degrees; this.valences = valences; this.groups = groups; this.masks = masks; this.high = high; this.extra = extra; this.large = large; this.splits = splits; this.places = places; }
  run() { for (;;) { const v = this.vertex(); if (v < 0) return; for (let s = 0; s < this.valence[v]; s++) this.grow(v, s); for (let f = this.next(); f >= 0; f = this.next()) { this.finish(f); this.gone.add(f); } } }
  private face(v: number, s: number) { return this.faceOf[this.base[v] + s] ?? -1; } private point(f: number, s: number) { return this.vertexOf[this.start[f] + s] ?? -1; }
  private vertex() { const i = this.at.v++; if (i >= this.valences.length || this.valences[i] < 0) return -1; const n = this.valences[i]; if (n > 1 << 20) throw new RangeError('ring'); this.base.push(this.faceOf.length); for (let k = 0; k < n; k++) this.faceOf.push(-1); this.group.push(this.groups[i] ?? -1); return this.valence.push(n) - 1; }
  private context(v: number) { const n = this.valence[v]; let k = 0, d = 0; for (let s = 0; s < n; s++) { const f = this.face(v, s); if (f >= 0 && this.degree[f]) { k++; d += this.degree[f]; } } return n === 3 ? d < k * 6 ? 0 : d === k * 6 ? 1 : 2 : n === 4 ? d < k * 4 ? 3 : d === k * 4 ? 4 : 5 : n === 5 ? 6 : 7; }
  /** A new corner point, -1 when an old one closes the ring here, -2 at the end. */
  private fresh(v: number) {
    const c = this.context(v), n = this.degrees[c][this.at.d[c]++]; if (n === 0) return -1; if (n === undefined || n < 0) return -2; if (n > 1 << 20) throw new RangeError('ring'); let m: number[];
    if (n <= 64) { const k = Math.min(7, Math.max(0, n - 2)), i = this.at.m[k]++, lo = this.masks[k][i] ?? 0; if (k < 7) m = [lo, 0]; else { const s = this.extra ? 30n : 32n, f = (1n << s) - 1n; let w = BigInt.asUintN(32, BigInt(lo)) & f | (BigInt.asUintN(32, BigInt(this.high[i] ?? 0)) & f) << s; if (this.extra) w |= (BigInt(this.extra[i] ?? 0) & 15n) << 60n; m = [Number(w & 0xffffffffn), Number(w >> 32n)]; } }
    else { const w = Math.ceil(n / 32); m = Array.from(this.large.subarray(this.at.big, this.at.big + w)); this.at.big += w; }
    let a = 0; for (const w of m) for (let x = w >>> 0; x; x = (x & x - 1) >>> 0) a++; const f = this.degree.push(n) - 1; this.empty.push(n); this.mask.push(m); this.start.push(this.vertexOf.length); for (let k = 0; k < n; k++) this.vertexOf.push(-1); this.attr.push(this.count); this.attrs.push(a); if (a > n) return -1; this.count += a; return f;
  }
  private set(f: number, s: number, v: number) { const i = this.start[f] + s; if (!(s >= 0 && s < this.degree[f])) throw new RangeError('slot'); if (this.vertexOf[i] !== v) { this.empty[f]--; this.vertexOf[i] = v; } }
  private put(v: number, s: number, f: number) { if (!(s >= 0 && s < this.valence[v])) throw new RangeError('slot'); this.faceOf[this.base[v] + s] = f; }
  private find(f: number, v: number) { for (let s = 0; s < this.degree[f]; s++) if (this.point(f, s) === v) return s; return -1; }
  private grow(v: number, s: number) {
    const f = this.fresh(v); if (f >= 0) { this.put(v, s, f); this.set(f, 0, v); this.active.push(f); }
    else if (f === -1) { const i = this.at.s++, back = this.splits[i] ?? -1, place = this.places[i] ?? -1, old = back > 0 && back <= this.active.length ? this.active[this.active.length - back] : -1; if (old < 0 || place < 0) throw new RangeError('split'); this.put(v, s, old); this.join(v, s, old, place); } return f;
  }
  private join(v: number, side: number, f: number, s: number) {
    const n = this.degree[f], k = this.valence[v]; this.set(f, s, v); const slot = (p: number) => { for (let i = 0; i < this.valence[p]; i++) if (this.face(p, i) === f) return i; return -1; };
    const a = this.point(f, s === 0 ? n - 1 : s - 1); if (a !== -1) { const t = side === k - 1 ? 0 : side + 1; if (this.face(v, t) === -1) { const b = slot(a); this.put(v, t, this.face(a, b === 0 ? this.valence[a] - 1 : b - 1)); } }
    const c = this.point(f, s === n - 1 ? 0 : s + 1); if (c !== -1) { const t = side === 0 ? k - 1 : side - 1; if (this.face(v, t) === -1) { const b = slot(c); this.put(v, t, this.face(c, b === this.valence[c] - 1 ? 0 : b + 1)); } }
  }
  private finish(f: number) { for (;;) { const s = this.find(f, -1); if (s < 0) return; const v = this.vertex(); if (v < 0) throw new RangeError('ended inside a face'); this.put(v, 0, f); this.join(v, 0, f, s); if (this.point(f, s) !== v || this.face(v, 0) !== f) return; this.around(v, s); } }
  /** Joins a triangle to what is already around it, first one way, then the other, and opens the corners still missing. */
  private around(v: number, slot: number) {
    const n = this.valence[v], walk = (from: number, step: number, stop: (i: number) => boolean) => { let f = this.face(v, 0), s = slot, i = from; for (;;) { const g = this.face(v, i); if (g === -1) return i; const d = this.degree[f]; s = step > 0 ? s === 0 ? d - 1 : s - 1 : s === d - 1 ? 0 : s + 1; const near = this.point(f, s); if (near === -1) return i; let t = this.find(g, near); if (t < 0) return NaN; const e = this.degree[g]; t = step > 0 ? t === 0 ? e - 1 : t - 1 : t === e - 1 ? 0 : t + 1; this.join(v, i, g, t); f = g; s = t; i += step; if (stop(i)) return NaN; } };
    let i = walk(1, 1, i => i >= n); if (Number.isNaN(i)) return; const low = i, end = walk(n - 1, -1, i => i < low); if (Number.isNaN(end)) return; for (; i <= end; i++) if (this.grow(v, i) < -1) return;
  }
  private next() { while (this.active.length && this.gone.has(this.active[this.active.length - 1])) this.active.pop(); let best = -1, low = Infinity; for (let i = this.active.length - 1; i >= Math.max(0, this.active.length - 16); i--) { const f = this.active[i]; if (this.gone.has(f)) { this.active.splice(i, 1); continue; } if (this.empty[f] < low) { low = this.empty[f]; best = f; } } return best; }
  private side(v: number, f: number) { const n = this.attrs[f], m = this.mask[f]; if (!n) return -1; let a = n - 1; for (let s = 0; s < this.degree[f]; s++) { if (m[s >> 5] >>> (s & 31) & 1) a++; if (a >= n) a -= n; if (this.point(f, s) === v) return this.attr[f] + a; } return -1; }
  corners() { const points: number[] = [], sides: number[] = []; for (let v = 0; v < this.valence.length; v++) if (this.group[v] >= 0) for (let i = 2; i < this.valence[v]; i++) for (const s of [0, i - 1, i]) { const f = this.face(v, s); points.push(f); sides.push(this.side(v, f)); } return { points, sides }; }
}
