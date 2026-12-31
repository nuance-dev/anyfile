import type { Bytes } from '../../core/types.ts';
import { bad, Huff, Lsb, Msb, Out, UNKNOWN } from './kit.ts';
import { lh1 } from './lzh.ts';
import { lzw, rle90 } from './lzw.ts';
import { FAR, FIRST, FLIPS, META, META_LEN, SECOND } from './sit-tables.ts';

/** The packing methods of StuffIt, by number. Method 14 is a plain deflate stream in version 5 files, which the caller handles. */
export function unsit(m: number, b: Bytes, size: number): Uint8Array {
  if (!size) return new Uint8Array(); if (m === 0) return b.slice(0, size); if (m === 1) return rle90(b, size); if (m === 2) return lzw(b, new Out(size + 16384), { max: 14, grouped: true, size }).done(size).subarray(0, size);
  if (m === 3) { const r = new Msb(b), t = tree(r), o = new Out(size); while (o.n < size) o.put(t()); return o.done(); } if (m === 5) return lh1(b, size); if (m === 13) return m13(b, size); if (m === 14) return m14(b, size); if (m === 15) return arsenic(b, size); return bad(UNKNOWN);
}
/** A Huffman tree written out branch by branch, shared with PackIt. */
export function tree(r: Msb) {
  const kid: number[] = []; const grow = (deep: number): number => { if (deep > 64 || kid.length > 1100) bad(); if (r.bit()) return ~r.bits(8); const at = kid.push(0, 0) - 2; kid[at] = grow(deep + 1); kid[at + 1] = grow(deep + 1); return at; }, root = grow(0);
  return () => { let n = root; while (n >= 0) n = kid[n + r.bit()]; return ~n; };
}
const meta = new Map(META.map((c, i) => [META_LEN[i] << 16 | c, i]));
function m13(b: Bytes, size: number) {
  const r = new Lsb(b), o = new Out(size), h = r.bits(8), set = h >> 4; let a, z, f; if (set > 5) bad();
  const code = (n: number) => { const len = new Uint8Array(n); let l = 0; for (let i = 0; i < n;) { let c = 0, k = 0, v: number | undefined; while (v === undefined) { c |= r.bit() << k++; if (k > 12) bad(); v = meta.get(k << 16 | c); } let run = 0; if (v < 31) l = v + 1; else if (v === 31) l = -1; else if (v === 32) l++; else if (v === 33) l--; else run = v === 34 ? r.bit() : v === 35 ? r.bits(3) + 2 : r.bits(6) + 10; for (run++; run && i < n; run--) len[i++] = Math.max(0, l); } return new Huff(len); };
  if (set) { a = new Huff(FIRST[set - 1]); z = new Huff(SECOND[set - 1]); f = new Huff(FAR[set - 1]); } else { a = code(321); z = h & 8 ? a : code(321); f = code((h & 7) + 10); }
  for (let t = a; o.n < size;) { const s = t.read(r); if (s < 256) { o.put(s); t = a; continue; } t = z; if (s === 320) break; const n = s < 318 ? s - 253 : r.bits(s === 318 ? 10 : 15) + 65, k = f.read(r); o.copy(k ? (1 << k - 1) + r.bits(k - 1) + 1 : 1, n); }
  return o.done(size);
}
function m14(b: Bytes, size: number) {
  const r = new Lsb(b), o = new Out(size), blocks = r.bits(16);
  const sorted = (p: [number, number][]): [number, number][] => { if (p.length < 2) return p; let l = 0, h = p.length; const v = p[0][0]; for (;;) { do l++; while (l < p.length && v > p[l][0]); do h--; while (h > 0 && v < p[h][0]); if (h <= l) break; [p[l], p[h]] = [p[h], p[l]]; } if (!h) return [p[0], ...sorted(p.slice(1))]; [p[0], p[h]] = [p[h], p[0]]; return [...sorted(p.slice(0, h)), p[h], ...sorted(p.slice(h + 1))]; };
  const code = (n: number, deep = 0): () => number => {
    if (deep > 4) bad(); const z = r.bit(), w = r.bits(2) + 2, off = r.bits(3) + 1, top = 1 << w, in1 = r.bits(2) & 1 ? code(top, deep + 1) : () => r.bits(w), len: number[] = [];
    while (len.length < n) { const v = in1(); if (z && v === top - 2) len.push(0); else if (v === top - 1) { for (let k = in1() + 3; k && len.length < n; k--) len.push(len[len.length - 1] ?? bad()); } else len.push(v + off); }
    const kid: number[] = [-1, -1]; let c = 0n, was = 0; for (const [l, s] of sorted(len.map((l, i) => [l, i] as [number, number]))) { if (!l) continue; c <<= BigInt(l - was); was = l; let at = 0; for (let i = l - 1; i >= 0; i--) { const x = at + Number(c >> BigInt(i) & 1n); if (!i) kid[x] = -2 - s; else { if (kid[x] < -1) bad(); if (kid[x] < 0) kid[x] = kid.push(-1, -1) - 2; at = kid[x]; } } c++; }
    r.align(); return () => { let at = 0; do { at = kid[at + r.bit()]; if (at === -1) bad(); } while (at >= 0); return -2 - at; };
  };
  const slot = (s: number, free: number, base: number) => { for (let i = 0; i < s; i++) base += 1 << (Math.max(0, i - free) >> 2); return base + r.bits(Math.max(0, s - free) >> 2); };
  for (let i = 0; i < blocks; i++) { r.bits(32); const end = o.n + r.bits(32); if (end > size) bad(); const a = code(308), f = code(75); while (o.n < end) { const s = a(); if (s < 256) o.put(s); else { const n = slot(s - 256, 4, 4), d = slot(f(), 3, 1); if (d > o.n) bad(); o.copy(d, n); } } r.align(); }
  return o.done(size);
}
class Model { f: number[]; tot = 0; first: number; n: number; step: number; max: number; constructor(first: number, n: number, step: number, max: number) { this.first = first; this.n = n; this.step = step; this.max = max; this.f = []; this.reset(); } reset() { this.f = Array(this.n).fill(this.step); this.tot = this.n * this.step; } }
/** Method 15: block sorting with arithmetic coding. */
function arsenic(b: Bytes, size: number) {
  const r = new Msb(b), o = new Out(size); let range = 1 << 25, code = r.bits(26);
  const next = (m: Model) => { const w = Math.floor(range / m.tot), v = Math.floor(code / w); let i = 0, c = 0; for (; i < m.n - 1; i++) { if (c + m.f[i] > v) break; c += m.f[i]; } code -= w * c; range = i === m.n - 1 ? range - w * c : w * m.f[i]; if (range < 1) bad(); while (range <= 1 << 24) { range *= 2; code = code * 2 + r.bit(); } m.f[i] += m.step; m.tot += m.step; if (m.tot > m.max) { m.tot = 0; for (let k = 0; k < m.n; k++) m.tot += m.f[k] = m.f[k] + 1 >> 1; } return m.first + i; };
  const head = new Model(0, 2, 1, 256), pick = new Model(0, 11, 8, 1024), far = [8, 4, 4, 4, 2, 2, 1].map((s, i) => new Model(2 << i, 2 << i, s, 1024)), num = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v += next(head) * 2 ** i; return v; };
  if (num(8) !== 65 || num(8) !== 115) bad(); const w = num(4) + 9, max = 1 << w, buf = new Uint8Array(max), to = new Uint32Array(max), order = new Uint8Array(256);
  while (!next(head)) {
    const mixed = next(head), start = num(w); let n = 0; for (let i = 0; i < 256; i++) order[i] = i;
    for (;;) {
      let s = next(pick); if (s < 2) { let bit = 1, k = 0; while (s < 2) { k += (s + 1) * bit; if (k > max) bad(); bit *= 2; s = next(pick); } if (n + k > max) bad(); buf.fill(order[0], n, n += k); }
      if (s === 10) break; const at = s === 2 ? 1 : next(far[s - 3]), v = order[at]; order.copyWithin(1, 0, at); order[0] = v; if (n >= max) bad(); buf[n++] = v;
    }
    if (start >= n) bad(); pick.reset(); for (const m of far) m.reset();
    const sum = new Uint32Array(257); for (let i = 0; i < n; i++) sum[buf[i] + 1]++; for (let i = 0; i < 256; i++) sum[i + 1] += sum[i]; for (let i = 0; i < n; i++) to[sum[buf[i]]++] = i;
    let at = to[start], same = 0, last = 0, k = 0, flip = FLIPS[0]; for (let i = 0; i < n && o.n < size; i++) { let v = buf[at]; at = to[at]; if (mixed && flip === i) { v ^= 1; k = k + 1 & 255; flip += FLIPS[k]; } if (same === 4) { same = 0; o.run(last, v); } else { if (v === last) same++; else { same = 1; last = v; } o.put(v); } }
  }
  return o.done(size);
}
