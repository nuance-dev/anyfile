import type { Bytes } from '../../core/types.ts';
import { be16, be32, need } from './paint.ts';

/** PackBits. Stops when `size` bytes are out or the data ends; `at` comes back through the result. */
export function packbits(b: Bytes, at: number, size: number, end = b.length): { out: Uint8Array; at: number; got: number } {
  const out = new Uint8Array(size); let o = 0;
  while (o < size && at < end) { const c = b[at++]; if (c < 128) { const n = Math.min(c + 1, size - o, end - at); out.set(b.subarray(at, at + n), o); at += c + 1; o += n; } else if (c > 128) { if (at >= end) break; const n = Math.min(257 - c, size - o); out.fill(b[at++], o, o + n); o += n; } } return { out, at, got: o };
}
/** The CrackArt packer, also used by DelmPaint: runs spread over the screen a fixed step apart. */
export function crack(b: Bytes, at: number, end: number, size = 32000): Uint8Array {
  need(b, at, 4); const esc = b[at], delta = b[at + 1], step = be16(b, at + 2), out = new Uint8Array(size).fill(delta); at += 4; if (!step) return out;
  let pos = 0, first = 0, left = size; const put = (v: number) => { if (left <= 0) return; out[pos] = v; left--; pos += step; if (pos >= size) pos = ++first; };
  while (left > 0 && at < end) { const c = b[at++]; if (c !== esc) { put(c); continue; } const k = b[at++]; if (k === esc) { put(k); continue; } let n, v; if (k === 0) { n = b[at++] + 1; v = b[at++]; } else if (k === 1) { n = be16(b, at) + 1; v = b[at + 2]; at += 3; } else if (k === 2) { const m = b[at++]; if (!m) break; n = (m << 8 | b[at++]) + 1; v = delta; } else { n = k + 1; v = b[at++]; } while (n-- > 0 && left > 0) put(v); }
  return out;
}
/** Tiny, Cyber Paint and PhotoChrome: orders in one list, words in another. */
export function orders(b: Bytes, ctl: number, ctlEnd: number, data: number, words: number, unit = 2): { out: Uint8Array; at: number } {
  const out = new Uint8Array(words * unit); let o = 0; const total = out.length;
  while (ctl < ctlEnd && o < total) { let c = b[ctl++] << 24 >> 24, lit = c < 0, n = Math.abs(c); if (c === 0 || c === 1) { n = be16(b, ctl); ctl += 2; lit = c === 1; } const m = Math.min(n * unit, total - o); if (lit) { need(b, data, m); out.set(b.subarray(data, data + m), o); data += n * unit; } else { need(b, data, unit); for (let i = 0; i < m; i++) out[o + i] = b[data + i % unit]; data += unit; } o += m; } return { out, at: data };
}
/** Pack-Ice, the usual cruncher on the Atari: read and written from the end backwards. */
export const isIce = (b: Bytes) => b.length > 12 && (b[0] | 32) === 105 && (b[1] | 32) === 99 && (b[2] | 32) === 101 && b[3] === 33;
/** Old packers ("Ice!") fetch their bits four bytes at a time, later ones ("ICE!") one. */
export function ice(b: Bytes): Uint8Array {
  if (b[1] !== 0x63) return iceBy(b, 1); try { return iceBy(b, 4); } catch { return iceBy(b, 1); }
}
function iceBy(b: Bytes, unit: 1 | 4): Uint8Array {
  const packed = Math.min(be32(b, 4), b.length), size = be32(b, 8); if (size > 16e6 || size < 1) throw new Error('strange packed size'); const out = new Uint8Array(size); let s = packed, d = size; const top = unit * 8 - 1, load = () => { if (s < 12 + unit) throw new RangeError('the packed data ends early'); s -= unit; return unit === 1 ? b[s] : be32(b, s); }; let acc = load();
  const shl = (v: number, c: number) => unit === 1 ? (v << 1 | c) & 255 : (v << 1 | c) >>> 0; const bit = () => { let c = acc >>> top & 1; acc = shl(acc, 0); if (!acc) { const v = load(); acc = shl(v, c); c = v >>> top & 1; } return c; };
  const bits = (n: number) => { let v = 0; while (n--) v = v << 1 | bit(); return v; };
  while (d > 0) {
    if (bit()) { let n = 1; if (bit()) { n = 0; const w = [2, 2, 3, 8, 15], add = [2, 5, 8, 15, 270]; for (let i = 0; i < 5; i++) { const v = bits(w[i]); if (v !== (1 << w[i]) - 1 || i === 4) { n = v + add[i]; break; } } } while (n-- > 0 && d > 0) { if (s <= 12) throw new RangeError('the packed data ends early'); out[--d] = b[--s]; } }
    if (d <= 0) break;
    let k = 0; while (k < 4 && bit()) k++; const len = [0, 1, 2, 4, 8][k] + (k < 2 ? 0 : bits([0, 0, 1, 2, 10][k])); let off;
    if (len === 0) off = bit() ? bits(9) + 63 : bits(6) - 1; else { let j = 0; while (j < 2 && bit()) j++; off = bits([8, 5, 12][j]) + [31, -1, 287][j]; if (off < 0) off -= len; }
    let from = d + len + 2 + off + (unit === 4 ? 1 : 0); for (let n = len + 2; n > 0 && d > 0; n--) { from--; if (from >= size) { out[--d] = 0; continue; } out[--d] = out[from]; }
  }
  let mode = 0; if (unit === 1) try { mode = bit(); } catch { /* nothing more to say */ }
  if (mode) { let n = 0x0fa0; try { if (bit()) n = bits(16) + 1; } catch { /* old packers stop here */ } let p = size; for (; n > 0 && p >= 8; n--) { p -= 8; const v = [0, 0, 0, 0]; for (let i = 3; i >= 0; i--) { let w = out[p + i * 2] << 8 | out[p + i * 2 + 1]; for (let j = 0; j < 4; j++) for (let q = 0; q < 4; q++) { v[q] = v[q] << 1 | w >> 15 & 1; w <<= 1; } } for (let q = 0; q < 4; q++) { out[p + q * 2] = v[q] >> 8 & 255; out[p + q * 2 + 1] = v[q] & 255; } } }
  return out;
}
/** One LZ4 block, or a whole LZ4 file. */
export function lz4(b: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size); let o = 0;
  const block = (s: number, end: number) => { while (s < end && o < size) { const t = b[s++]; let n = t >> 4; if (n === 15) { let v; do { v = b[s++]; n += v; } while (v === 255 && s < end); } n = Math.min(n, size - o, end - s); out.set(b.subarray(s, s + n), o); o += n; s += n; if (s >= end) break; const back = b[s] | b[s + 1] << 8; s += 2; let m = (t & 15) + 4; if (m === 19) { let v; do { v = b[s++]; m += v; } while (v === 255 && s < end); } if (!back || back > o) throw new Error('damaged packing'); while (m-- > 0 && o < size) { out[o] = out[o - back]; o++; } } };
  if (b[0] === 4 && b[1] === 0x22 && b[2] === 0x4d && b[3] === 0x18) { const f = b[4]; let s = 7 + (f & 8 ? 8 : 0) + (f & 1 ? 4 : 0); while (s + 4 <= b.length && o < size) { const n = (b[s] | b[s + 1] << 8 | b[s + 2] << 16 | b[s + 3] << 24) >>> 0; s += 4; if (!n) break; const m = n & 0x7fffffff, e = Math.min(b.length, s + m); if (n >>> 31) { const k = Math.min(size - o, e - s); out.set(b.subarray(s, s + k), o); o += k; } else block(s, e); s = e + (f & 16 ? 4 : 0); } } else block(0, b.length);
  if (o < size) throw new RangeError('the packed data ends early'); return out;
}
/** The picture packer shared by STOS and AMOS: bytes, "is it new" bits, and "are the bits new" bits. */
export function bank(b: Bytes, pic: number, rle: number, points: number, size: number): Uint8Array {
  if (size > 8e6) throw new Error('strange size'); need(b, pic, 1); need(b, rle, 1); need(b, points, 1); const out = new Uint8Array(size); let v = b[pic++], r = b[rle++]; if (b[points] & 128) r = b[rle++]; let rr = 6, rb = 7;
  for (let i = 0; i < size; i++) { if (r >> rb & 1) v = b[pic++]; out[i] = v; if (rb) rb--; else { rb = 7; if (b[points] >> rr & 1) r = b[rle++]; if (rr) rr--; else { points++; rr = 7; } } if (pic > b.length + 1) throw new RangeError('the packed data ends early'); } return out;
}
