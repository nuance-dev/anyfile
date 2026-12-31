// ACE archives, as comics were packed around 2000. Stored files and the common compression of versions 1 and 2.
// The layout and the exact order of the code tables follow the acefile project; its licence is in ace.LICENSE.txt.
import { ascii, decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

const cut = () => new Error('This part of the archive is damaged');
/** Bits come from little-endian words of 32, highest first. */
class Bits {
  p = 0; private v: DataView; private end: number;
  constructor(b: Bytes) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); this.end = b.length >> 2; }
  private word(i: number) { return i < this.end ? this.v.getUint32(i * 4, true) : 0; }
  peek(n: number) { if (!n) return 0; const i = this.p >> 5, o = this.p & 31, a = this.word(i); return o + n <= 32 ? a << o >>> 32 - n : (a << o | this.word(i + 1) >>> 32 - o) >>> 32 - n; }
  get(n: number) { const v = this.peek(n); this.p += n; if (this.p > this.end * 32 + 64) throw cut(); return v; }
}
interface Tree { codes: Uint16Array; wide: Uint8Array; max: number }
/** Equal widths must end up in exactly this order, so a library sort will not do. */
function sort(k: number[], v: number[], l: number, r: number) {
  let a = l, b = r; const m = k[r], swap = (i: number, j: number) => { [k[i], k[j]] = [k[j], k[i]]; [v[i], v[j]] = [v[j], v[i]]; };
  do { while (k[a] > m) a++; while (k[b] < m) b--; if (a <= b) { swap(a, b); a++; b--; } } while (a < b);
  if (l < b) { if (l < b - 1) sort(k, v, l, b); else if (k[l] < k[b]) swap(l, b); } if (r > a) { if (a < r - 1) sort(k, v, a, r); else if (k[a] < k[r]) swap(a, r); }
}
function plant(w: number[], max: number): Tree {
  const wide = Uint8Array.from(w), k = [...w], v = w.map((_, i) => i); sort(k, v, 0, k.length - 1); let used = 0; while (used < k.length && k[used]) used++; if (used < 2) { wide[v[0]] = 1; k[0] ||= 1; if (!used) used = 1; }
  const codes = new Uint16Array(1 << max).fill(0xffff); let at = 0; for (let i = used - 1; i >= 0; i--) { if (k[i] > max) throw cut(); const n = 1 << max - k[i]; if (at + n > codes.length) throw cut(); codes.fill(v[i], at, at += n); } return { codes, wide, max };
}
const symbol = (b: Bits, t: Tree) => { const s = t.codes[b.peek(t.max)]; if (s === 0xffff) throw cut(); b.get(t.wide[s]); return s; };
function tree(b: Bits, max: number, count: number): Tree {
  const n = Math.min(b.get(9), count) + 1, low = b.get(4), up = b.get(4), t = plant(Array.from({ length: up + 1 }, () => b.get(3)), 7), w: number[] = [];
  while (w.length < n) { const s = symbol(b, t); if (s < up) w.push(s); else for (let i = Math.min(b.get(4) + 4, n - w.length); i > 0; i--) w.push(0); }
  if (up) for (let i = 1; i < n; i++) w[i] = (w[i] + w[i - 1]) % up; return plant(w.map(x => x ? x + low : 0), max);
}

/** What was unpacked before, for archives where files lean on each other. */
class Unpacker {
  private past: Bytes = new Uint8Array();
  stored(b: Bytes, size: number) { if (b.length < size) throw cut(); const o = b.slice(0, size); this.keep(o); return o; }
  private keep(o: Bytes) { const all = new Uint8Array(Math.min(1 << 22, this.past.length + o.length)), n = Math.min(o.length, all.length); all.set(o.subarray(o.length - n), all.length - n); if (n < all.length) all.set(this.past.subarray(this.past.length - (all.length - n)), 0); this.past = all; }
  packed(src: Bytes, size: number, two: boolean): Uint8Array {
    const b = new Bits(src), start = this.past.length, d = new Uint8Array(start + size), out = new Uint8Array(size), hist = [0, 0, 0, 0]; d.set(this.past); let p = start, o = 0, main: Tree | null = null, lens: Tree | null = null, left = 0;
    type Mode = { kind: number; dist: number; len: number }; let mode: Mode = { kind: 0, dist: 0, len: 0 }, next: Mode | null = null;
    /** Runs until n bytes are there or the way of packing changes. */
    const run = (n: number) => {
      const from = p, end = Math.min(p + n, d.length);
      while (p < end) {
        if (!left) { main = tree(b, 11, 284); lens = tree(b, 11, 255); left = b.get(15); if (!left) throw cut(); } left--; const s = symbol(b, main!); if (s < 256) { d[p++] = s; continue; }
        if (s > 283) throw cut(); if (s === 283) { if (!two) throw cut(); const kind = b.get(8); next = { kind, dist: 0, len: 0 }; if (kind === 1) { next.dist = b.get(8); next.len = b.get(17); } else if (kind === 2) next.dist = b.get(8); break; }
        let dist: number, n: number; if (s < 260) { const k = s & 3; n = symbol(b, lens!) + (k > 1 ? 3 : 2); [dist] = hist.splice(3 - k, 1); hist.push(dist); } else { const w = s - 260; dist = w < 2 ? w : b.get(w - 1) + (1 << w - 1); n = symbol(b, lens!); hist.shift(); hist.push(dist); n += dist < 256 ? 2 : dist < 8192 ? 3 : 4; }
        let q = p - dist - 1; if (q < 0 || p + n > end) throw cut(); while (n--) d[p++] = d[q++];
      } return d.subarray(from, p);
    };
    let carry = 0; for (let idle = 0; o < size;) {
      if (next) { mode = next; next = null; } const was = o;
      if (mode.kind === 1) { const { len, dist: n } = mode; if (!n || !len) throw cut(); const parts: number[] = []; while (parts.length < len) { for (const c of run(len - parts.length)) { carry = carry + c & 255; parts.push(carry); } if (next) break; } const plane = Math.floor(len / n); for (let i = 0; parts.length && i < plane; i++) for (let k = i; k < parts.length && o < size; k += plane) out[o++] = parts[k]; }
      else if (mode.kind === 0) { const c = run(size - o); out.set(c, o); o += c.length; } else throw new Error('This comic is packed in a way that cannot be read');
      if (o === was) { if (++idle > 1000) throw cut(); } else idle = 0;
    }
    this.keep(d.subarray(start, p)); return out;
  }
}

export interface Item { path: string; size: number; read(): Uint8Array }
export function ace(b: Bytes): Item[] {
  let at = ascii(b, 7, 7) === '**ACE**' ? 0 : -1; if (at < 0) throw new Error('This is not an ACE archive'); const list: { path: string; size: number; kind: number; data: Bytes; locked: boolean }[] = []; let solid = false;
  while (at + 7 <= b.length) {
    const r = new Reader(b, true, at + 2), len = r.u16(), end = r.pos + len, type = r.u8(), flags = r.u16(); if (end > b.length) break; let add = 0;
    if (type === 0) solid = !!(flags & 0x8000);
    else if (flags & 1) { add = flags & 4 ? r.u64() : r.u32(); if (type === 1 || type === 3) { const size = flags & 4 ? r.u64() : r.u32(); r.skip(4); const attr = r.u32(); r.skip(4); const kind = r.u8(); r.skip(5); const path = decodeText(r.bytes(r.u16())).replace(/\\/g, '/'); if (!(attr & 16) && size < 1 << 29) list.push({ path, size, kind, data: b.subarray(end, end + add), locked: !!(flags & 0x4000) }); } }
    at = end + add;
  }
  let u = new Unpacker(), done = 0; const kept = new Map<number, Uint8Array>();
  const one = (i: number, u: Unpacker) => { const f = list[i]; if (f.locked) throw new Error('This comic is locked with a password'); return f.kind === 0 ? u.stored(f.data, f.size) : f.kind < 3 ? u.packed(f.data, f.size, f.kind === 2) : (() => { throw new Error('This comic is packed in a way that cannot be read'); })(); };
  return list.map((f, i) => ({ path: f.path, size: f.size, read() { if (!solid) return one(i, new Unpacker()); const k = kept.get(i); if (k) return k; if (done > i) { u = new Unpacker(); done = 0; } while (done <= i) { kept.set(done, one(done, u)); done++; if (kept.size > 12) kept.delete(kept.keys().next().value!); } return kept.get(i)!; } }));
}
