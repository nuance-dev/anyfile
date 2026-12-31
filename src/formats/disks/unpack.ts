import { inflateSync, unzlibSync } from 'fflate';
import { decompress as unzstd } from 'fzstd';
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

const bad = (): never => { throw new Error('This part of the disk is damaged.'); };
const calm = (f: () => Uint8Array, max: number): Uint8Array => { let b: Uint8Array; try { b = f(); } catch { return bad(); } return b.length > max ? bad() : b; };
export const zlib = (b: Bytes, max: number) => calm(() => unzlibSync(b as Uint8Array, { out: new Uint8Array(max) }), max);
export const deflate = (b: Bytes, max: number) => calm(() => inflateSync(b as Uint8Array, { out: new Uint8Array(max) }), max);
export const zstd = (b: Bytes, max: number) => calm(() => unzstd(b as Uint8Array, new Uint8Array(max)), max);

export function lz4(b: Bytes, max: number, exact = false): Uint8Array {
  const out = new Uint8Array(max); let i = 0, o = 0;
  while (i < b.length && (!exact || o < max)) {
    const t = b[i++]; let n = t >> 4, c; if (n === 15) do { c = b[i++]; n += c; } while (c === 255);
    if (exact && o + n > max) n = max - o; if (i + n > b.length || o + n > max) bad(); out.set(b.subarray(i, i + n), o); i += n; o += n; if (i >= b.length || (exact && o >= max)) break;
    const d = b[i] | b[i + 1] << 8; i += 2; let m = (t & 15) + 4; if (m === 19) do { c = b[i++]; m += c; } while (c === 255);
    if (!d || d > o) bad(); if (o + m > max) { if (!exact) bad(); m = max - o; } while (m--) { out[o] = out[o - d]; o++; }
  }
  return out.subarray(0, o);
}

/** LZO1X, from the description of its stream in the Linux documentation. */
export function lzo(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max); let i = 0, o = 0, state = 0;
  const lit = (n: number) => { if (i + n > b.length || o + n > max) bad(); while (n--) out[o++] = b[i++]; }, copy = (d: number, n: number) => { if (d > o || o + n > max) bad(); while (n--) { out[o] = out[o - d]; o++; } }, long = (n: number) => { while (b[i] === 0) { n += 255; if (++i >= b.length) bad(); } return n + b[i++]; };
  if (b[0] > 17) { const n = b[i++] - 17; lit(n); state = n < 4 ? n : 4; }
  for (;;) {
    if (i >= b.length) bad(); const t = b[i++]; let n: number, d: number, s: number;
    if (t < 16) { if (state === 0) { lit(3 + (t || long(15))); state = 4; continue; } s = t & 3; if (state < 4) { d = (b[i++] << 2) + (t >> 2) + 1; n = 2; } else { d = (b[i++] << 2) + (t >> 2) + 2049; n = 3; } }
    else if (t >= 64) { n = (t >> 5) + 1; d = (b[i++] << 3) + (t >> 2 & 7) + 1; s = t & 3; }
    else if (t >= 32) { n = 2 + (t & 31 || long(31)); s = b[i] & 3; d = (b[i] >> 2) + (b[i + 1] << 6) + 1; i += 2; }
    else { n = 2 + (t & 7 || long(7)); s = b[i] & 3; d = 16384 + ((t & 8) << 11) + (b[i] >> 2) + (b[i + 1] << 6); i += 2; if (d === 16384) return out.subarray(0, o); }
    copy(d, n); lit(s); state = s;
  }
}

/** The LZMA decoder at the heart of xz, lzma and microlzma. */
class Lzma {
  p = new Uint16Array(0); lc = 0; lp = 0; pb = 0; state = 0; rep = [0, 0, 0, 0]; range = 0; code = 0; i = 0; b: Bytes; end = 0; readonly out: Uint8Array; o = 0; base = 0;
  constructor(b: Bytes, out: Uint8Array) { this.b = b; this.out = out; this.end = b.length; }
  props(x: number) { if (x >= 225) bad(); this.lc = x % 9; x = Math.floor(x / 9); this.lp = x % 5; this.pb = Math.floor(x / 5); this.reset(); }
  reset() { this.p = new Uint16Array(1846 + (768 << (this.lc + this.lp))).fill(1024); this.state = 0; this.rep = [0, 0, 0, 0]; }
  start(skip = 1) { this.i += skip; this.range = 0xffffffff; this.code = 0; for (let k = 0; k < 5 - 1; k++) this.code = (this.code << 8 | this.b[this.i++]) >>> 0; }
  private next() { if (this.range < 0x1000000) { this.range = this.range * 256 >>> 0; this.code = (this.code << 8 | (this.i < this.end ? this.b[this.i] : 0)) >>> 0; if (this.i++ > this.end + 8) bad(); } }
  bit(a: number) { this.next(); const p = this.p, v = p[a], bound = (this.range >>> 11) * v; if (this.code < bound) { this.range = bound; p[a] = v + (2048 - v >> 5); return 0; } this.range -= bound; this.code -= bound; p[a] = v - (v >> 5); return 1; }
  tree(a: number, n: number) { let m = 1; for (let k = 0; k < n; k++) m = m << 1 | this.bit(a + m); return m - (1 << n); }
  back(a: number, n: number) { let m = 1, r = 0; for (let k = 0; k < n; k++) { const x = this.bit(a + m); m = m << 1 | x; r |= x << k; } return r; }
  direct(n: number) { let r = 0; while (n--) { this.next(); this.range >>>= 1; const x = this.code >= this.range ? 1 : 0; if (x) this.code -= this.range; r = (r << 1 | x) >>> 0; } return r; }
  len(a: number, ps: number) { return !this.bit(a) ? this.tree(a + 2 + (ps << 3), 3) : !this.bit(a + 1) ? 8 + this.tree(a + 130 + (ps << 3), 3) : 16 + this.tree(a + 258, 8); }
  /** Places in p: match 0, rep 192, repG0 204, repG1 216, repG2 228, rep0long 240, slot 432, spec 688, align 802, len 818, repLen 1332, literals 1846. */
  run(to: number) {
    const out = this.out; if (to > out.length) bad(); let o = this.o, s = this.state, [r0, r1, r2, r3] = this.rep; const pm = (1 << this.pb) - 1, lm = (1 << this.lp) - 1;
    while (o < to) {
      const at = o - this.base, ps = at & pm;
      if (!this.bit((s << 4) + ps)) {
        const a = 1846 + 768 * (((at & lm) << this.lc) + (o > this.base ? out[o - 1] >> (8 - this.lc) : 0)); let m = 1;
        if (s >= 7) { let mb = out[o - r0 - 1]; do { const x = mb >> 7 & 1; mb <<= 1; const y = this.bit(a + ((1 + x) << 8) + m); m = m << 1 | y; if (x !== y) break; } while (m < 256); }
        while (m < 256) m = m << 1 | this.bit(a + m); out[o++] = m; s = s < 4 ? 0 : s < 10 ? s - 3 : s - 6; continue;
      }
      let n: number;
      if (this.bit(192 + s)) {
        if (!this.bit(204 + s)) { if (!this.bit(240 + (s << 4) + ps)) { if (r0 >= at) bad(); out[o] = out[o - r0 - 1]; o++; s = s < 7 ? 9 : 11; continue; } }
        else { let d; if (!this.bit(216 + s)) d = r1; else { if (!this.bit(228 + s)) d = r2; else { d = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = d; }
        n = this.len(1332, ps); s = s < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0; n = this.len(818, ps); s = s < 7 ? 7 : 10; const slot = this.tree(432 + (Math.min(n, 3) << 6), 6);
        if (slot < 4) r0 = slot; else { const k = (slot >> 1) - 1; r0 = ((2 | slot & 1) << k) >>> 0; r0 = slot < 14 ? r0 + this.back(688 + r0 - slot - 1, k) : (r0 + this.direct(k - 4) * 16 + this.back(802, 4)) >>> 0; if (r0 === 0xffffffff) break; }
      }
      n += 2; if (r0 >= at) bad(); if (o + n > to) bad(); const d = r0 + 1; while (n--) { out[o] = out[o - d]; o++; }
    }
    this.o = o; this.state = s; this.rep = [r0, r1, r2, r3]; return o;
  }
}
/** The old .lzma stream: 13 bytes of header, then data. */
export function lzma(b: Bytes, max: number): Uint8Array { const out = new Uint8Array(max), z = new Lzma(b, out); z.props(b[0]); z.i = 13; z.start(); const n = new Reader(b, true, 5).u32(); return out.subarray(0, z.run(n === 0xffffffff ? max : Math.min(n, max))); }
/** erofs: the first byte, always 0 elsewhere, holds the settings upside down. */
export function microlzma(b: Bytes, max: number): Uint8Array { const out = new Uint8Array(max), z = new Lzma(b, out); z.props(~b[0] & 255); z.start(); return out.subarray(0, z.run(max)); }
function lzma2(z: Lzma) {
  for (;;) {
    if (z.i >= z.end) bad(); const c = z.b[z.i++]; if (!c) return;
    if (c < 128) { if (c > 2) bad(); if (c === 1) z.base = z.o; const n = (z.b[z.i] << 8 | z.b[z.i + 1]) + 1; z.i += 2; if (z.i + n > z.end || z.o + n > z.out.length) bad(); z.out.set(z.b.subarray(z.i, z.i + n), z.o); z.i += n; z.o += n; continue; }
    const n = ((c & 31) << 16 | z.b[z.i] << 8 | z.b[z.i + 1]) + 1, m = (z.b[z.i + 2] << 8 | z.b[z.i + 3]) + 1, k = c >> 5 & 3; z.i += 4; if (k === 3) z.base = z.o; if (k >= 2) z.props(z.b[z.i++]); else if (k === 1) z.reset(); const e = z.i + m; z.start(); z.run(z.o + n); z.i = e;
  }
}
const TAB = Int32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? i >>> 1 ^ 0xedb88320 : i >>> 1; return i; });
const crc = (b: Bytes) => { let c = -1; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
export function xz(b: Bytes, max: number): Uint8Array {
  if (b[0] !== 0xfd || b[1] !== 0x37) bad(); const out = new Uint8Array(max), z = new Lzma(b, out), check = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32][b[7] & 15] ?? 64; let p = 12;
  while (p < b.length && b[p]) {
    const r = new Reader(b, true, p), hl = (r.u8() + 1) * 4, fl = r.u8(); if (fl & 64) r.varint(); if (fl & 128) r.varint(); let bcj = 0, delta = 0;
    for (let k = 0; k <= (fl & 3); k++) { const id = r.varint(), n = r.varint(), q = r.pos; if (id === 4) bcj = 4; else if (id === 3) delta = r.u8() + 1; else if (id === 7) bcj = 7; else if (id !== 0x21) throw new Error('This disk is packed in a way that is not known here yet.'); r.seek(q + n); }
    const from = z.o; z.i = p + hl; lzma2(z); if (bcj === 4) x86(out.subarray(from, z.o)); if (bcj === 7) arm(out.subarray(from, z.o)); if (delta) for (let k = from + delta; k < z.o; k++) out[k] += out[k - delta];
    p = Math.ceil(z.i / 4) * 4; if (check === 4 && (b[7] & 15) === 1 && p + 4 <= b.length && crc(out.subarray(from, z.o)) !== new Reader(b, true, p).u32()) bad(); p += check;
  }
  return out.subarray(0, z.o);
}
function arm(b: Uint8Array) { for (let i = 0; i + 4 <= b.length; i += 4) if (b[i + 3] === 0xeb) { let v = (b[i] | b[i + 1] << 8 | b[i + 2] << 16) << 2; v = v - (i + 8) >> 2; b[i] = v; b[i + 1] = v >> 8; b[i + 2] = v >> 16; } }
/** Undoes the x86 filter of xz. */
function x86(b: Uint8Array) {
  const hi = (x: number) => x === 0 || x === 255, ok = [1, 1, 1, 0, 1, 0, 0, 0], num = [0, 1, 2, 2, 3, 3, 3, 3]; let mask = 0, prev = -1;
  for (let i = 0; i + 5 <= b.length;) {
    if ((b[i] & 0xfe) !== 0xe8) { i++; continue; } const gap = i - prev; prev = i;
    if (gap > 3) mask = 0; else { mask = mask << (gap - 1) & 7; if (mask && (!ok[mask] || hi(b[i + 4 - num[mask]]))) { mask = mask << 1 | 1; i++; continue; } }
    if (!hi(b[i + 4])) { mask = mask << 1 | 1; i++; continue; }
    let v = b[i + 1] | b[i + 2] << 8 | b[i + 3] << 16 | b[i + 4] << 24, d; for (;;) { d = v - (i + 5) | 0; if (!mask) break; const k = num[mask] * 8, c = d >> (24 - k) & 255; if (!hi(c)) break; v = d ^ ((1 << (32 - k)) - 1); }
    d = d & 0x1000000 ? d | 0xff000000 : d & 0xffffff; b[i + 1] = d; b[i + 2] = d >> 8; b[i + 3] = d >> 16; b[i + 4] = d >> 24; i += 5; prev = i - 1; mask = 0;
  }
}

/** NTFS: units of 4 KB, each with its own length. */
export function lznt1(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max); let i = 0, o = 0;
  while (i + 2 <= b.length && o < max) {
    const h = b[i] | b[i + 1] << 8; i += 2; if (!h) break; const e = Math.min(b.length, i + (h & 0xfff) + 1), from = o;
    if (!(h & 0x8000)) { const n = Math.min(e - i, max - o); out.set(b.subarray(i, i + n), o); o += n; }
    else while (i < e && o < max) { let f = b[i++]; for (let k = 0; k < 8 && i < e && o < max; k++, f >>= 1) { if (!(f & 1)) { out[o++] = b[i++]; continue; } const v = b[i] | b[i + 1] << 8; i += 2; let s = 12; for (let p = o - from - 1; p >= 16; p >>= 1) s--; const d = (v >> s) + 1; let n = (v & (1 << s) - 1) + 3; if (d > o - from) bad(); while (n-- && o < max) { out[o] = out[o - d]; o++; } } }
    i = e; o = Math.min(max, from + 4096);
  }
  return out;
}

/** Huffman codes by length then symbol, looked up one length at a time. */
class Codes {
  first = new Int32Array(17); start = new Int32Array(18); syms: Uint16Array; empty = true;
  constructor(lens: ArrayLike<number>) { const n = new Int32Array(17); for (let i = 0; i < lens.length; i++) if (lens[i]) { n[lens[i]]++; this.empty = false; } let c = 0, s = 0; for (let l = 1; l <= 16; l++) { c = c + n[l - 1] << 1; this.first[l] = c; this.start[l] = s; s += n[l]; } this.start[17] = s; this.syms = new Uint16Array(s); const at = this.start.slice(); for (let i = 0; i < lens.length; i++) if (lens[i]) this.syms[at[lens[i]]++] = i; }
  read(bit: () => number) { let c = 0; for (let l = 1; l <= 16; l++) { c = c << 1 | bit(); const k = c - this.first[l]; if (k >= 0 && k < this.start[l + 1] - this.start[l]) return this.syms[this.start[l] + k]; } return bad(); }
}
/** Bits from 16-bit little-endian words, highest first. */
class Words {
  i = 0; w = 0; n = 0; readonly b: Bytes; readonly dir: number; constructor(b: Bytes, dir = 1) { this.b = b; this.dir = dir; if (dir < 0) this.i = b.length - 2; }
  bit = () => { if (!this.n) { if (this.i < -64 || this.i > this.b.length + 64) bad(); this.w = (this.b[this.i] ?? 0) | (this.b[this.i + 1] ?? 0) << 8; this.i += 2 * this.dir; this.n = 16; } return this.w >> --this.n & 1; };
  bits(n: number) { let v = 0; while (n--) v = v * 2 + this.bit(); return v; }
}
/** XPRESS with Huffman codes, as WIM files use it. */
export function xpress(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max); let o = 0; if (b.length < 260) bad(); const lens = new Uint8Array(512); for (let i = 0; i < 256; i++) { lens[2 * i] = b[i] & 15; lens[2 * i + 1] = b[i] >> 4; }
  const codes = new Codes(lens); let i = 256, w = 0, n = 0; const more = () => { const v = (b[i] ?? 0) | (b[i + 1] ?? 0) << 8; i += 2; return v; }; w = (more() * 65536 + more()) >>> 0; n = 32;
  const eat = (k: number) => { const v = k ? w >>> 32 - k : 0; w = k ? w << k >>> 0 : w; n -= k; if (n < 16) { w = (w | more() << 16 - n) >>> 0; n += 16; } return v; };
  while (o < max) {
    let c = 0, l = 0, s = -1; for (l = 1; l <= 15; l++) { c = w >>> 32 - l; const k = c - codes.first[l]; if (k >= 0 && k < codes.start[l + 1] - codes.start[l]) { s = codes.syms[codes.start[l] + k]; break; } } if (s < 0 || i > b.length + 8) bad(); eat(l);
    if (s < 256) { out[o++] = s; continue; } s -= 256; let m = s & 15; if (m === 15) { const x = b[i++]; if (x === 255) { m = b[i] | b[i + 1] << 8; i += 2; } else m += x; } m += 3; const k = s >> 4, d = (1 << k) + eat(k); if (d > o || o + m > max) bad(); while (m--) { out[o] = out[o - d]; o++; }
  }
  return out;
}
/** LZX as WIM files use it: every piece stands alone. */
export function lzx(b: Bytes, max: number, order = 15): Uint8Array {
  const out = new Uint8Array(max), w = new Words(b), slots = [30, 32, 34, 36, 38, 42, 50][order - 15] ?? bad(), nMain = 256 + 8 * slots, main = new Uint8Array(nMain), lenL = new Uint8Array(249); let o = 0, r0 = 1, r1 = 1, r2 = 1;
  const base: number[] = [], extra: number[] = []; for (let i = 0, p = 0; i < slots; i++) { extra[i] = i < 4 ? 0 : Math.min(17, (i >> 1) - 1); base[i] = p; p += 2 ** extra[i]; }
  const readLens = (to: Uint8Array, from: number, end: number) => { const pre = new Uint8Array(20); for (let i = 0; i < 20; i++) pre[i] = w.bits(4); const c = new Codes(pre); for (let i = from; i < end;) { const s = c.read(w.bit); let n = 1, v: number; if (s < 17) v = (to[i] - s + 17) % 17; else if (s === 17) { n = 4 + w.bits(4); v = 0; } else if (s === 18) { n = 20 + w.bits(5); v = 0; } else { n = 4 + w.bits(1); v = (to[i] - c.read(w.bit) + 17) % 17; } if (v < 0) bad(); while (n-- && i < end) to[i++] = v; } };
  while (o < max) {
    const type = w.bits(3); let size = w.bit() ? 32768 : w.bits(16); if (order >= 16 && size !== 32768) size = size * 256 + w.bits(8); if (!size || o + size > max) bad(); const end = o + size;
    if (type === 3) { if (!w.n) w.i += 2; w.n = 0; const r = new Reader(b, true, w.i); r0 = r.u32(); r1 = r.u32(); r2 = r.u32(); out.set(r.bytes(size), o); o = end; w.i = r.pos + (size & 1); continue; }
    if (type !== 1 && type !== 2) bad(); let al: Codes | null = null; if (type === 2) { const a = new Uint8Array(8); for (let i = 0; i < 8; i++) a[i] = w.bits(3); al = new Codes(a); }
    readLens(main, 0, 256); readLens(main, 256, nMain); readLens(lenL, 0, 249); const mc = new Codes(main), lc = new Codes(lenL);
    while (o < end) {
      const s = mc.read(w.bit); if (s < 256) { out[o++] = s; continue; } let n = s & 7; const slot = s - 256 >> 3; if (n === 7) n += lc.read(w.bit); n += 2; let d: number;
      if (slot === 0) d = r0; else if (slot === 1) { d = r1; r1 = r0; r0 = d; } else if (slot === 2) { d = r2; r2 = r0; r0 = d; } else { const e = extra[slot]; d = base[slot] - 2 + (al && e >= 3 ? w.bits(e - 3) * 8 + al.read(w.bit) : w.bits(e)); r2 = r1; r1 = r0; r0 = d; }
      if (!d || d > o || o + n > end) bad(); while (n--) { out[o] = out[o - d]; o++; }
    }
  }
  for (let i = 0; i < max - 10; i++) if (out[i] === 0xe8) { const v = out[i + 1] | out[i + 2] << 8 | out[i + 3] << 16 | out[i + 4] << 24, F = 12000000; if (v >= -i && v < F) { const t = v >= 0 ? v - i : v + F; out[i + 1] = t; out[i + 2] = t >> 8; out[i + 3] = t >> 16; out[i + 4] = t >> 24; } i += 4; }
  return out;
}
/** jffs2 "rtime": each byte says how often to repeat what followed it last time. */
export function rtime(b: Bytes, max: number): Uint8Array { const out = new Uint8Array(max), last = new Int32Array(256); let i = 0, o = 0; while (o < max) { if (i + 2 > b.length) bad(); const v = b[i++]; let n = b[i++], p = last[v]; out[o++] = v; last[v] = o; while (n-- && o < max) out[o++] = out[p++]; } return out; }
