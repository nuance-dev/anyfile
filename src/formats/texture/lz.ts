import type { Bytes } from '../../core/types.ts';

const bad = () => new Error('damaged packing');
/** One LZ4 block, appended at `o`. Returns the new end, so linked blocks can look back. */
export function lz4(s: Bytes, out: Uint8Array, o = 0): number {
  let p = 0; while (p < s.length) {
    const t = s[p++]; let n = t >> 4; if (n === 15) { let c; do { c = s[p++]; n += c; } while (c === 255); }
    if (p + n > s.length || o + n > out.length) throw bad(); out.set(s.subarray(p, p + n), o); p += n; o += n; if (p >= s.length) break;
    const d = s[p] | s[p + 1] << 8; p += 2; let m = (t & 15) + 4; if (m === 19) { let c; do { c = s[p++]; m += c; } while (c === 255); }
    if (!d || d > o || o + m > out.length) throw bad(); for (const e = o + m; o < e; o++) out[o] = out[o - d];
  } return o;
}

/** LZO1X, from the published description of its byte codes. */
export function lzo(s: Bytes, out: Uint8Array): number {
  let p = 0, o = 0, state = 0; const lit = (n: number) => { if (p + n > s.length || o + n > out.length) throw bad(); out.set(s.subarray(p, p + n), o); p += n; o += n; }, copy = (d: number, n: number) => { if (d > o || o + n > out.length) throw bad(); for (const e = o + n; o < e; o++) out[o] = out[o - d]; }, long = (base: number) => { let n = base; while (s[p] === 0) { n += 255; p++; } if (p >= s.length) throw bad(); return n + s[p++]; };
  if (s[0] > 17) { const n = s[p++] - 17; lit(n); state = n < 4 ? n : 4; }
  for (;;) {
    if (p >= s.length) return o; const c = s[p++]; let n, d;
    if (c < 16) { if (state === 0) { lit((c || long(15)) + 3); state = 4; continue; } const h = s[p++]; if (state === 4) { d = 2049 + (h << 2) + (c >> 2); n = 3; } else { d = 1 + (h << 2) + (c >> 2); n = 2; } copy(d, n); lit(state = c & 3); continue; }
    if (c >= 64) { d = 1 + (s[p++] << 3) + (c >> 2 & 7); n = (c >> 5) + 1; copy(d, n); lit(state = c & 3); continue; }
    if (c >= 32) { n = (c & 31 || long(31)) + 2; d = 1 + ((s[p] | s[p + 1] << 8) >> 2); } else { n = (c & 7 || long(7)) + 2; d = 16384 + ((c & 8) << 11) + ((s[p] | s[p + 1] << 8) >> 2); if (d === 16384) return o; }
    const tail = s[p] & 3; p += 2; copy(d, n); lit(state = tail);
  }
}

/** The LZSS older Bohemia files use: eight flags, then literals or 12 bit distances. */
export function lzss(s: Bytes, out: Uint8Array): number {
  let p = 0, o = 0; while (o < out.length && p < s.length) { const f = s[p++]; for (let i = 0; i < 8 && o < out.length && p < s.length; i++) { if (f >> i & 1) { out[o++] = s[p++]; continue; } const a = s[p++], b = s[p++], n = (b & 15) + 3, d = a + ((b & 0xf0) << 4); for (let k = 0; k < n && o < out.length; k++, o++) out[o] = o - d < 0 ? 0x20 : out[o - d]; } } return o;
}

class Huff { count = new Uint16Array(17); sym: Uint16Array; constructor(l: Uint8Array) { for (const x of l) this.count[x]++; this.count[0] = 0; const at = new Uint16Array(18); for (let i = 1; i < 17; i++) at[i + 1] = at[i] + this.count[i]; this.sym = new Uint16Array(at[17]); for (let i = 0; i < l.length; i++) if (l[i]) this.sym[at[l[i]]++] = i; } }
/** LZX as XNA uses it: a 64 KB window shared by all frames. */
export class Lzx {
  private r = [1, 1, 1]; private main = new Uint8Array(512); private len = new Uint8Array(249); private first = true; private left = 0; private type = 0; private hm?: Huff; private hl?: Huff; private ha?: Huff; private odd = false;
  private s: Bytes = new Uint8Array(); private p = 0; private buf = 0; private n = 0;
  private bit() { if (!this.n) { if (this.p >= this.s.length + 4) throw bad(); this.buf = this.s[this.p] | this.s[this.p + 1] << 8; this.p += 2; this.n = 16; } return this.buf >> --this.n & 1; }
  private bits(k: number) { let v = 0; while (k--) v = v << 1 | this.bit(); return v >>> 0; }
  private get(h: Huff) { let code = 0, first = 0, at = 0; for (let i = 1; i < 17; i++) { code |= this.bit(); const c = h.count[i]; if (code - c < first) return h.sym[at + code - first]; at += c; first = first + c << 1; code <<= 1; } throw bad(); }
  private lens(l: Uint8Array, a: number, b: number) { const pre = new Uint8Array(20); for (let i = 0; i < 20; i++) pre[i] = this.bits(4); const h = new Huff(pre); while (a < b) { const c = this.get(h); let n = 1, v = 0; if (c === 17) n = this.bits(4) + 4; else if (c === 18) n = this.bits(5) + 20; else { let k = c; if (c === 19) { n = this.bits(1) + 4; k = this.get(h); } v = (l[a] - k + 17) % 17; } while (n-- && a < b) l[a++] = v; } }
  frame(s: Bytes, out: Uint8Array, o: number, size: number): number {
    this.s = s; this.p = 0; this.n = 0; const end = o + size, r = this.r; if (end > out.length) throw bad();
    if (this.first) { this.first = false; if (this.bit()) throw new Error('unusual packing'); }
    while (o < end) {
      if (!this.left) {
        if (this.odd) { this.p++; this.odd = false; } this.type = this.bits(3); this.left = this.bits(24); if (!this.left) throw bad();
        if (this.type === 2) { const a = new Uint8Array(8); for (let i = 0; i < 8; i++) a[i] = this.bits(3); this.ha = new Huff(a); }
        if (this.type === 1 || this.type === 2) { this.lens(this.main, 0, 256); this.lens(this.main, 256, 512); this.hm = new Huff(this.main); this.lens(this.len, 0, 249); this.hl = new Huff(this.len); }
        else if (this.type === 3) { if (!this.n) this.p += 2; this.n = 0; for (let i = 0; i < 3; i++, this.p += 4) r[i] = s[this.p] | s[this.p + 1] << 8 | s[this.p + 2] << 16 | s[this.p + 3] << 24; this.odd = !!(this.left & 1); } else throw bad();
      }
      const stop = Math.min(end, o + this.left), from = o;
      if (this.type === 3) { if (this.p + stop - o > s.length) throw bad(); out.set(s.subarray(this.p, this.p + stop - o), o); this.p += stop - o; o = stop; }
      else while (o < stop) {
        const c = this.get(this.hm!); if (c < 256) { out[o++] = c; continue; } let n = c & 7; const slot = c - 256 >> 3; if (n === 7) n += this.get(this.hl!); n += 2; let d;
        if (slot < 3) { d = r[slot]; r[slot] = r[0]; r[0] = d; }
        else { const x = slot < 4 ? 0 : (slot >> 1) - 1, base = slot < 4 ? slot : (2 | slot & 1) << x; d = base - 2; if (this.type === 2 && x >= 3) d += this.bits(x - 3) * 8 + this.get(this.ha!); else d += this.bits(x); r[2] = r[1]; r[1] = r[0]; r[0] = d; }
        if (d > o || d < 1) throw bad(); if (o + n > out.length) n = out.length - o; for (const e = o + n; o < e; o++) out[o] = out[o - d];
      }
      this.left -= o - from; if (this.left < 0) throw bad();
    } return o;
  }
}
