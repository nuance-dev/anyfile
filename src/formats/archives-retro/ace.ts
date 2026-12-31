import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, crc32, dosDate, dosName, gather, Out, slice, sure, UNKNOWN } from './kit.ts';

/** Bits from the top of little-endian 32-bit words. */
class Long {
  pos = 0; b: Bytes; constructor(b: Bytes) { this.b = b; }
  peek(n: number) { let v = 0, p = this.pos; if (p > this.b.length * 8 + 64) bad(); while (n > 0) { const k = p & 7, t = Math.min(n, 8 - k), x = this.b[(p >> 3) ^ 3] ?? 0; v = v * (1 << t) + (x >> 8 - k - t & (1 << t) - 1); p += t; n -= t; } return v; }
  bits(n: number) { const v = this.peek(n); this.pos += n; return v; }
}
/** Codes run from the longest down, and equal lengths keep the order that the program's own quicksort left them in. */
class Tree {
  code: Uint16Array; width: number[]; max: number;
  constructor(w: number[], max: number) {
    const k = [...w], v = w.map((_, i) => i), swap = (a: number, b: number) => { [k[a], k[b]] = [k[b], k[a]]; [v[a], v[b]] = [v[b], v[a]]; };
    const sort = (l: number, r: number) => { let a = l, b = r; const p = k[r]; for (;;) { while (k[a] > p) a++; while (k[b] < p) b--; if (a <= b) swap(a++, b--); if (a >= b) break; } if (l < b) { if (l < b - 1) sort(l, b); else if (k[l] < k[b]) swap(l, b); } if (r > a) { if (a < r - 1) sort(a, r); else if (k[a] < k[r]) swap(a, r); } };
    if (k.length > 1) sort(0, k.length - 1); let n = k.findIndex(x => !x); if (n < 0) n = k.length; this.width = [...w]; this.max = max; if (n < 2) { this.width[v[0]] = 1; k[0] = k[0] || 1; if (!n) n = 1; }
    this.code = new Uint16Array(1 << max); let at = 0; for (let i = n - 1; i >= 0; i--) { if (k[i] > max) bad(); const s = 1 << max - k[i]; if (at + s > 1 << max) bad(); this.code.fill(v[i], at, at += s); }
  }
  read(r: Long) { const s = this.code[r.peek(this.max)]; r.pos += this.width[s]; return s; }
  static from(r: Long, codes: number) {
    const n = Math.min(r.bits(9) + 1, codes + 1), low = r.bits(4), high = r.bits(4), t = new Tree(Array.from({ length: high + 1 }, () => r.bits(3)), 7), w: number[] = [];
    while (w.length < n) { const s = t.read(r); if (s < high) w.push(s); else for (let k = r.bits(4) + 4; k && w.length < n; k--) w.push(0); } if (high) for (let i = 1; i < n; i++) w[i] = (w[i] + w[i - 1]) % high; return new Tree(w.map(x => x ? x + low : 0), 11);
  }
}
interface Mode { m: number; dist: number; len: number; exe: number }
/** One archive may be a single stream, so the window lives across files. */
class Lz {
  o = new Out(); past = [0, 0, 0, 0]; left = 0; a!: Tree; l!: Tree; next: Mode | null = null;
  reset() { this.past = [0, 0, 0, 0]; this.left = 0; this.next = null; }
  read(r: Long, want: number) {
    const from = this.o.n; this.next = null;
    while (this.o.n - from < want) {
      if (!this.left) { this.a = Tree.from(r, 284); this.l = Tree.from(r, 255); this.left = r.bits(15); if (!this.left) bad(); } this.left--; const s = this.a.read(r); if (s < 256) { this.o.put(s); continue; }
      if (s === 283) { const m = r.bits(8); this.next = { m, dist: m === 1 ? r.bits(8) : 0, len: m === 1 ? r.bits(17) : 0, exe: m === 2 ? r.bits(8) : 0 }; break; } if (s > 283) bad();
      let d, n; if (s < 260) { const k = s & 3; n = this.l.read(r) + (k > 1 ? 3 : 2); d = this.past.splice(3 - k, 1)[0]; this.past.push(d); } else { const k = s - 260; d = k < 2 ? k : r.bits(k - 1) + 2 ** (k - 1); n = this.l.read(r) + (d < 256 ? 2 : d < 8192 ? 3 : 4); this.past.shift(); this.past.push(d); }
      if (this.o.n - from + n > want || d >= this.o.n) bad(); this.o.copy(d + 1, n);
    }
    return this.o.a.slice(from, this.o.n);
  }
}
function blocked(z: Lz, d: Bytes, size: number) {
  const r = new Long(d), o = new Out(size); let mode: Mode = { m: 0, dist: 0, len: 0, exe: 0 }, next: Mode | null = null, last = 0, spare: number[] = [], idle = 0; z.reset();
  while (o.n < size) {
    if (next) { mode = next; next = null; } if (idle++ > 1e6) bad();
    if (mode.m === 1) { const x: number[] = []; if (!mode.len || !mode.dist) bad(); while (x.length < mode.len) { const c = z.read(r, mode.len - x.length); for (const v of c) x.push(v); if (z.next) { if (next) bad(); next = z.next; if (!x.length) break; } } if (!x.length) continue; for (let i = 0; i < x.length; i++) x[i] = last = x[i] + last & 255; const p = Math.floor(mode.len / mode.dist); for (let i = 0; i < p; i++) for (let k = 0; k < mode.len; k += p) if (o.n < size) o.put(x[k + i] ?? 0); continue; }
    if (mode.m !== 0 && mode.m !== 2) bad(UNKNOWN);
    let x = [...spare]; spare = []; for (const v of z.read(r, size - o.n - x.length)) x.push(v); next = z.next;
    if (mode.m === 2) { let i = 0; for (; i + 4 < x.length; i++) { const at = o.n + i; if (x[i] === 0xe9 || x[i] === 0xe8 && !mode.exe) { const v = (x[i + 1] | x[i + 2] << 8) - at; x[i + 1] = v & 255; x[i + 2] = v >> 8 & 255; i += 2; } else if (x[i] === 0xe8) { const v = (x[i + 1] | x[i + 2] << 8 | x[i + 3] << 16 | x[i + 4] << 24) - at; for (let k = 0; k < 4; k++) x[i + 1 + k] = v >> 8 * k & 255; i += 4; } } if (o.n + x.length < size) for (; i < x.length; i++) if (x[i] === 0xe8 || x[i] === 0xe9) { spare = x.slice(i); x = x.slice(0, i); break; } }
    for (const v of x) o.put(v);
  }
  return o.done(size);
}
export const ace = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, true, at); let z = new Lz(), done = 0, solid = false, unit: { run: () => Uint8Array; seen?: Uint8Array }[] = [];
  while (r.left > 6) {
    const sum = r.u16(), n = r.u16(); if (!n) break; const h = new Reader(r.bytes(n)); if ((~crc32(h.b) & 0xffff) !== sum) bad(); const type = h.u8(), fl = h.u16(); if (!type) { solid = !!(fl & 0x8000); continue; } const big = fl & 4, num = () => big ? h.u64() : h.u32(), packed = fl & 1 ? num() : 0, data = r.pos; r.skip(packed); if (type !== 1) continue;
    const size = num(), date = dosDate(h.u32()), attr = h.u32(), crc = h.u32(), how = h.u8(); h.skip(1); h.skip(4); const path = dosName(h.bytes(h.u16())), dir = !!(attr & 16);
    if (dir) { add({ path, dir, date }); continue; } const i = unit.length, all = unit;
    unit.push({ run: () => { const d = slice(b, data, packed); if (how > 2) bad(UNKNOWN); if (!solid) z = new Lz(); const o = !how ? d.slice() : how === 1 ? (z.reset(), z.read(new Long(d), size)) : blocked(z, d, size); if (!how && solid) for (const v of o) z.o.put(v); return o; } });
    add({ path, size, date, encrypted: !!(fl & 0x80), get: () => { if (fl & 0x3000) bad('This file goes on in the next part of the archive.'); let o; if (!solid) o = all[i].run(); else { while (done <= i) { all[done].seen = all[done].run(); done++; } o = all[i].seen!; } return sure(o, (~crc32(o) >>> 0) === crc); } });
  }
});
