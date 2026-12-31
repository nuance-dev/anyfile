// Whatever a package was squeezed with.
import type { Bytes } from '../../core/types.ts';
import { concat } from '../../core/bytes.ts';
import { bunzip2 } from '../statistics/bzip2.ts';
import { unlzma, unxz } from './lzma.ts';

export const MAX = 1.5e9;
const tooBig = () => new Error('This file unpacks to more than fits in memory.');
export const starts = (b: Bytes, ...s: number[]) => s.every((x, i) => b[i] === x);

/** gzip, all of its parts: distributions like to glue several together, which the native reader refuses. */
export async function gunzip(b: Bytes, max = MAX): Promise<Uint8Array> { const { Gunzip } = await import('fflate'), parts: Uint8Array[] = []; let n = 0; const z = new Gunzip(c => { if ((n += c.length) > max) throw tooBig(); parts.push(c); }); try { for (let i = 0; i < b.length; i += 1 << 20) z.push(b.slice(i, i + (1 << 20)), i + (1 << 20) >= b.length); } catch (e) { if (!n || n > max) throw e; } return concat(parts); }

export async function unzstd(b: Bytes, max = MAX): Promise<Uint8Array> { const { Decompress } = await import('fzstd'), parts: Uint8Array[] = []; let n = 0; const d = new Decompress(c => { if ((n += c.length) > max) throw tooBig(); parts.push(c); }); for (let i = 0; i < b.length; i += 1 << 20) d.push(b.subarray(i, i + (1 << 20)) as Uint8Array, i + (1 << 20) >= b.length); return concat(parts); }

/** An LZ4 block with no frame around it. */
export function lz4(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max); let p = 0, n = 0;
  while (p < b.length) { const t = b[p++]; let l = t >> 4; if (l === 15) { let c; do { c = b[p++]; l += c; } while (c === 255); } if (n + l > max || p + l > b.length) throw new Error('The packed data is damaged.'); out.set(b.subarray(p, p + l), n); n += l; p += l; if (p >= b.length) break; const d = b[p] | b[p + 1] << 8; p += 2; let m = t & 15; if (m === 15) { let c; do { c = b[p++]; m += c; } while (c === 255); } m += 4; if (!d || d > n || n + m > max) throw new Error('The packed data is damaged.'); for (let i = 0; i < m; i++, n++) out[n] = out[n - d]; }
  return out.subarray(0, n);
}

/** LZO1X, from the published description of the stream. */
export function lzo(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max), bad = () => new Error('The packed data is damaged.'); let p = 0, n = 0, state = 0;
  const lit = (l: number) => { if (p + l > b.length || n + l > max) throw bad(); for (let i = 0; i < l; i++) out[n++] = b[p++]; }, copy = (d: number, l: number) => { if (d > n || n + l > max) throw bad(); for (let i = 0; i < l; i++, n++) out[n] = out[n - d]; }, long = (base: number) => { let l = base; while (!b[p]) { l += 255; if (++p >= b.length) throw bad(); } return l + b[p++]; };
  if (b[0] > 17) { const l = b[p++] - 17; lit(l); state = l < 4 ? l : 4; }
  while (p < b.length) {
    const t = b[p++];
    if (t < 16) {
      if (state === 0) { lit((t || long(15)) + 3); state = 4; continue; }
      const s = t & 3, h = b[p++]; if (state < 4) copy((h << 2) + (t >> 2) + 1, 2); else copy((h << 2) + (t >> 2) + 2049, 3); lit(s); state = s; continue;
    }
    let l: number, d: number, s: number;
    if (t >= 64) { s = t & 3; d = (b[p++] << 3) + (t >> 2 & 7) + 1; l = (t >> 5) + 1; }
    else { if (t >= 32) { l = t & 31; l = (l || long(31)) + 2; const x = b[p] | b[p + 1] << 8; p += 2; d = (x >> 2) + 1; s = x & 3; } else { l = t & 7; l = (l || long(7)) + 2; const x = b[p] | b[p + 1] << 8; p += 2; d = ((t & 8) << 11) + (x >> 2) + 16384; s = x & 3; if (d === 16384) break; } }
    copy(d, l); lit(s); state = s;
  }
  return out.subarray(0, n);
}

/** Undoes one layer of packing, if there is one. */
export async function unpack(b: Bytes, max = MAX): Promise<Bytes> {
  if (starts(b, 0x1f, 0x8b)) return gunzip(b, max); if (starts(b, 0xfd, 0x37, 0x7a, 0x58, 0x5a)) return unxz(b, max); if (starts(b, 0x28, 0xb5, 0x2f, 0xfd)) return unzstd(b, max);
  if (starts(b, 0x42, 0x5a, 0x68) && b[3] > 48 && b[3] < 58) return bunzip2(b, max); if (b[0] === 0x5d && !b[1] && !b[2] && b.length > 13 && (b[12] === 0 || b[12] === 255)) return unlzma(b, max);
  if (starts(b, 4, 0x22, 0x4d, 0x18)) { const v = new DataView(b.buffer, b.byteOffset), f = b[4], cap = 1 << 8 + 2 * (b[5] >> 4 & 7); let p = 7 + (f & 8 ? 8 : 0) + (f & 1 ? 4 : 0); if (!(f & 32)) throw new Error('This file is packed in a way that is not supported.'); const parts: Uint8Array[] = []; let n = 0; while (p + 4 <= b.length) { const s = v.getUint32(p, true); p += 4; if (!s) break; const l = s & 0x7fffffff, d = b.subarray(p, p + l), o = s >>> 31 ? d as Uint8Array : lz4(d, cap); parts.push(o); if ((n += o.length) > max) throw tooBig(); p += l + (f & 16 ? 4 : 0); } return concat(parts); }
  return b;
}
