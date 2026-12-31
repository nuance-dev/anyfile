import type { Bytes } from '../../core/types.ts';
/** One LZ4 block. dst may already hold earlier output that matches can reach back into. Returns the new end. */
export function lz4Block(src: Bytes, dst: Uint8Array, to = 0): number {
  let s = 0, d = to; const n = src.length, more = (l: number) => { if (l === 15) { let c; do { c = src[s++]; l += c; } while (c === 255 && s < n); } return l; };
  while (s < n) {
    const t = src[s++], lit = more(t >> 4); if (s + lit > n || d + lit > dst.length) throw new RangeError('damaged LZ4 data'); dst.set(src.subarray(s, s + lit), d); s += lit; d += lit; if (s >= n) break;
    const back = src[s] | src[s + 1] << 8; s += 2; const len = more(t & 15) + 4; if (!back || back > d || d + len > dst.length) throw new RangeError('damaged LZ4 data');
    if (back >= len) dst.copyWithin(d, d - back, d - back + len); else for (let i = 0; i < len; i++) dst[d + i] = dst[d - back + i]; d += len;
  }
  return d;
}
/** The LZ4 frame format, for a result whose size is known. */
export function lz4Frame(b: Bytes, size: number): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Uint8Array(size); let p = 0, d = 0;
  while (p + 7 <= b.length && d < size) {
    if (v.getUint32(p, true) !== 0x184d2204) throw new Error('not an LZ4 frame'); const f = b[p + 4]; p += 6 + (f & 8 ? 8 : 0) + (f & 1 ? 4 : 0) + 1;
    for (;;) { const n = v.getUint32(p, true); p += 4; if (!n) break; const l = n & 0x7fffffff; if (p + l > b.length) throw new RangeError('damaged LZ4 data'); const part = b.subarray(p, p + l); if (n >>> 31) { out.set(part, d); d += l; } else d = lz4Block(part, out, d); p += l + (f & 16 ? 4 : 0); }
    if (f & 4) p += 4;
  }
  return out;
}
