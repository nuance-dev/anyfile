// The packed whole numbers of a JT file. mark 1 is versions up to 8, mark 2 is 9 and later.
import type { Reader } from '../../core/bytes.ts';

/** Bits from the top of each byte down. */
class Bits {
  p: number; readonly b: Uint8Array; constructor(b: Uint8Array, at = 0) { this.b = b; this.p = at * 8; }
  u(n: number): number { let r = 0; if (this.p + n > this.b.length * 8) throw new RangeError('past the end'); while (n > 0) { const at = this.p & 7, k = Math.min(n, 8 - at); r = r * (1 << k) + (this.b[this.p >> 3] >> 8 - at - k & (1 << k) - 1); this.p += k; n -= k; } return r; }
  i(n: number): number { const v = this.u(n); return n === 0 ? 0 : n === 32 ? v | 0 : v >= 2 ** (n - 1) ? v - 2 ** n : v; }
}
interface Entry { escape: boolean; count: number; value: number; next: number }
export type Unpack = 'none' | 'lag' | 'stride' | 'strip';
const len = (r: Reader) => { const n = r.i32(); if (n < 0 || n > 3e7) throw new RangeError('count'); return n; };

export function ints(r: Reader, major: number, unpack: Unpack = 'none'): Int32Array { const v = major < 9 ? first(r, 0) : second(r, major, 0); if (unpack !== 'none') predict(v, unpack); return v; }
function predict(v: Int32Array, how: Unpack) { for (let i = 4; i < v.length; i++) { const a = v[i - 1], b = v[i - 2]; if (how === 'lag') v[i] += a; else if (how === 'stride') v[i] += a + (a - b); else { const d = b - v[i - 4] | 0; v[i] += b + (d > -8 && d < 8 ? d : 2); } } }

function words(r: Reader, n: number): Uint8Array { const b = r.bytes(n * 4); if (!r.le) return b; const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i += 4) { o[i] = b[i + 3]; o[i + 1] = b[i + 2]; o[i + 2] = b[i + 1]; o[i + 3] = b[i]; } return o; }
function plain(r: Reader, n: number) { r.bytes(0); if (n * 4 > r.left) throw new RangeError('past the end'); const o = new Int32Array(n); for (let i = 0; i < n; i++) o[i] = r.i32(); return o; }
function table(b: Bits, w: number[], from?: Entry[]): Entry[] { const [n, s, c, v, x, m] = w.map(k => b.u(k)), min = m | 0; if (n > 1e6) throw new RangeError('table'); return Array.from({ length: n }, () => { const symbol = b.u(s) - 2, e = { symbol, escape: symbol === -2, count: b.u(c), value: b.u(v) + min | 0, next: b.u(x) }; if (from) { const o = (from as (Entry & { symbol?: number })[]).findLast(q => q.symbol === symbol); if (o) e.value = o.value; } return e; }); }

function first(r: Reader, depth: number): Int32Array {
  if (depth > 32) throw new RangeError('nested'); const codec = r.u8(); if (codec === 0) return plain(r, len(r)); if (codec === 5) return recent(first(r, depth + 1), first(r, depth + 1)); if (codec > 3) throw new Error('codec');
  const tables: Entry[][] = []; let spare: Int32Array = new Int32Array(); if (codec > 1) { const n = r.u8(), b = new Bits(r.b, r.pos); for (let i = 0; i < n; i++) tables.push(table(b, i ? [32, 6, 6, 0, 6, 0] : [32, 6, 6, 6, 6, 32], tables[0])); r.pos = Math.ceil(b.p / 8); if (r.i32() > 0) spare = first(r, depth + 1); }
  r.skip(4); const n = len(r); if (tables.length > 1) r.skip(4); const b = new Bits(words(r, len(r))); return codec === 1 ? steps(b, n) : codec === 2 ? huffman(b, n, tables[0] ?? [], spare) : arithmetic(b, n, tables, spare);
}
function second(r: Reader, major: number, depth: number): Int32Array {
  if (depth > 32) throw new RangeError('nested'); const n = len(r); if (!n) return new Int32Array(); const codec = r.u8();
  if (codec === 4) { const chop = r.u8(); if (!chop) return second(r, major, depth + 1); const bias = r.i32(), shift = r.u8() - chop, hi = second(r, major, depth + 1), lo = second(r, major, depth + 1); return hi.map((h, i) => (h << shift | lo[i]) + bias); }
  if (codec === 5) return recent(second(r, major, depth + 1), second(r, major, depth + 1)); if (codec !== 0 && codec !== 1 && codec !== 3) throw new Error('codec');
  const size = Math.ceil(len(r) / 32); if (codec === 0) return plain(r, size); const code = new Bits(words(r, size)); if (codec === 1) return major >= 10 ? runs10(code, n) : runs9(code, n);
  const b = new Bits(r.b, r.pos); let t: Entry[]; if (major < 10) t = table(b, [16, 6, 6, 6, 0, 32]); else { const k = b.u(16), c = b.u(6), v = b.u(7), min = b.i(32); t = Array.from({ length: k }, () => ({ escape: b.u(1) === 1, count: b.u(c), value: b.u(v) + min | 0, next: 0 })); }
  r.pos = Math.ceil(b.p / 8); return arithmetic(code, n, [t], major < 10 || t.some(e => e.escape) ? second(r, major, depth + 1) : new Int32Array());
}
/** Values that repeat soon are stored as how long ago they were seen. */
function recent(fresh: Int32Array, slots: Int32Array) { const seen: number[] = []; let at = 0; return slots.map(s => { const v = s >= 0 && s < seen.length ? seen.splice(s, 1)[0] : fresh[at++]; seen.unshift(v); if (seen.length > 16) seen.pop(); return v; }); }
function steps(b: Bits, n: number) { const o = new Int32Array(n); let w = 0; for (let i = 0; i < n; i++) { if (b.u(1)) { const up = b.u(1); do w += up ? 2 : -2; while (b.u(1) === up); } if (w < 0 || w > 32) throw new RangeError('width'); o[i] = b.i(w); } return o; }
function runs9(b: Bits, n: number) {
  const o = new Int32Array(n); if (!b.u(1)) { const p = b.u(6), q = b.u(6), min = b.i(p), max = b.i(q), w = max > min ? 32 - Math.clz32(max - min) : 0; return o.map(() => b.u(w) + min); }
  const mean = b.i(32), c = b.u(3), l = b.u(3); if (!c || !l) throw new RangeError('width'); return varying(b, o, mean, c, l);
}
function varying(b: Bits, o: Int32Array, mean: number, c: number, l: number) { let w = 0, idle = 0; for (let i = 0; i < o.length;) { let d; do { d = b.i(c); w += d; } while (d === -(1 << c - 1) || d === (1 << c - 1) - 1); if (w < 0 || w > 32) throw new RangeError('width'); const n = b.u(l); if (!n && ++idle > 1e6) throw new RangeError('runs'); for (let k = 0; k < n && i < o.length; k++) o[i++] = b.i(w) + mean; } return o; }
function runs10(b: Bits, n: number) {
  const nibbles = () => { let v = 0, k = 0, more; do { v |= b.u(4) << k * 4; more = b.u(1); k++; } while (more && k < 8); return k < 8 ? v << 32 - k * 4 >> 32 - k * 4 : v; }, o = new Int32Array(n);
  if (!b.u(1)) { const min = nibbles(), span = nibbles() - min >>> 0, w = 32 - Math.clz32(span); return o.map(() => b.u(w) + min); } return varying(b, o, nibbles(), 4, 4);
}
interface Tree { count: number; left?: Tree; right?: Tree; e?: Entry }
function huffman(b: Bits, n: number, t: Entry[], spare: Int32Array) {
  if (t.length < 2) throw new RangeError('table'); const heap: Tree[] = [];
  const push = (x: Tree) => { heap.push(x); let i = heap.length; while (i !== 1 && heap[(i >> 1) - 1].count > x.count) { heap[i - 1] = heap[(i >> 1) - 1]; i >>= 1; } heap[i - 1] = x; };
  const pop = () => { const top = heap[0], y = heap[heap.length - 1], size = heap.length - 1; let i = 1, c = 2; while (c <= size) { if (c < size && heap[c - 1].count > heap[c].count) c++; if (y.count < heap[c - 1].count) break; heap[i - 1] = heap[c - 1]; i = c; c *= 2; } heap[i - 1] = y; heap.pop(); return top; };
  for (const e of t) push({ count: e.count, e }); while (heap.length > 1) { const left = pop(), right = pop(); push({ count: left.count + right.count, left, right }); }
  const root = heap[0], o = new Int32Array(n); let at = 0; for (let i = 0; i < n; i++) { let x = root; while (!x.e) x = b.u(1) ? x.left! : x.right!; o[i] = x.e.escape ? spare[at++] : x.e.value; } return o;
}
function arithmetic(b: Bits, n: number, tables: Entry[][], spare: Int32Array) {
  const ends = tables.map(t => { let s = 0; return Float64Array.from(t, e => s += e.count); }), o = new Int32Array(n); let ctx = 0, low = 0, high = 0xffff, code = b.u(16), at = 0, idle = 0;
  for (let i = 0; i < n;) {
    const t = tables[ctx], sum = ends[ctx], total = sum?.[sum.length - 1], range = high - low + 1; if (!total || range <= 0) throw new RangeError('table'); const target = Math.floor(((code - low + 1) * total - 1) / range); let p = 0, q = sum.length - 1; if (target >= total || target < 0) throw new RangeError('table'); while (p < q) { const m = p + q >> 1; sum[m] > target ? q = m : p = m + 1; }
    const e = t[p], to = sum[p], from = to - e.count; if (!e.escape) o[i++] = e.value; else if (ctx === 0) o[i++] = spare[at++]; else if (++idle > 1e7) throw new RangeError('table'); ctx = e.next;
    high = low + Math.floor(range * to / total) - 1 & 0xffff; low = low + Math.floor(range * from / total) & 0xffff;
    const pull = (k: number) => { low = low << k & 0xffff; high = ~((~high & 0xffff) << k) & 0xffff; code = code << k & 0xffff | b.u(k); };
    if (!((high ^ low) & 0x8000)) { let k = 1, m = ~(high ^ low) & 0xffff; while (m & 0x4000) { m = m << 1 & 0xffff; k++; } pull(Math.min(16, k)); }
    if (!(high & 0x4000) && low & 0x4000) { let k = 1, m = 0x2000; while (m && !(high & m) && low & m) { m >>= 1; k++; } pull(k); low &= 0x7fff; high |= 0x8000; code ^= 0x8000; }
  } return o;
}
