import { concat, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

/** Copies from what was already written, byte by byte because the two may overlap. */
const back = (out: Uint8Array, o: number, off: number, n: number) => { if (off < 1 || off > o || o + n > out.length) throw new Error('damaged'); for (let i = 0; i < n; i++) out[o + i] = out[o + i - off]; };
const MOST = 1 << 28;
export function snappy(b: Bytes): Uint8Array {
  const r = new Reader(b), size = r.varint(); if (size > MOST || size > b.length * 255 + 64) throw new Error('damaged'); const out = new Uint8Array(size); let o = 0;
  while (!r.end && o < size) {
    const t = r.u8(), k = t & 3; if (k === 0) { let n = t >> 2; if (n >= 60) { let v = 0; for (let i = 0; i < n - 59; i++) v += r.u8() * 256 ** i; n = v; } n++; out.set(r.bytes(n), o); o += n; continue; }
    let n: number, off: number; if (k === 1) { n = (t >> 2 & 7) + 4; off = t >> 5 << 8 | r.u8(); } else { n = (t >> 2) + 1; off = k === 2 ? r.u16() : r.u32(); } back(out, o, off, n); o += n;
  }
  if (o !== size) throw new Error('damaged'); return out;
}
export function lz4block(b: Bytes, size: number, dict?: Uint8Array): Uint8Array {
  if (size > MOST) throw new Error('damaged'); const pre = dict?.length ?? 0, out = new Uint8Array(pre + size), r = new Reader(b); if (dict) out.set(dict); let o = pre;
  while (!r.end) { const t = r.u8(); let n = t >> 4, c; if (n === 15) do { c = r.u8(); n += c; } while (c === 255); if (o + n > out.length) throw new Error('damaged'); out.set(r.bytes(n), o); o += n; if (r.end) break; const off = r.u16(); let m = t & 15; if (m === 15) do { c = r.u8(); m += c; } while (c === 255); back(out, o, off, m + 4); o += m + 4; }
  return out.subarray(pre, o);
}
/** The LZ4 frame format. */
export function lz4(b: Bytes): Uint8Array {
  const r = new Reader(b); if (r.u32() !== 0x184d2204) throw new Error('damaged'); const f = r.u8(), max = [0, 0, 0, 0, 1 << 16, 1 << 18, 1 << 20, 1 << 22][r.u8() >> 4 & 7] || 1 << 16; if (f & 8) r.skip(8); if (f & 1) r.skip(4); r.skip(1); const parts: Uint8Array[] = []; let dict: Uint8Array | undefined;
  while (r.left >= 4) { const n = r.u32(); if (!n) break; const d = r.bytes(n & 0x7fffffff), x = n >>> 31 ? d.slice() : lz4block(d, max, f & 32 ? undefined : dict); if (f & 16) r.skip(4); parts.push(x); if (!(f & 32)) { const all = dict ? concat([dict, x]) : x; dict = all.subarray(Math.max(0, all.length - 65536)); } } return concat(parts);
}
export function lzf(b: Bytes, size: number): Uint8Array {
  if (size > MOST) throw new Error('damaged'); const out = new Uint8Array(size); let i = 0, o = 0;
  while (i < b.length) { const c = b[i++]; if (c < 32) { if (i + c + 1 > b.length || o + c + 1 > size) throw new Error('damaged'); out.set(b.subarray(i, i + c + 1), o); i += c + 1; o += c + 1; } else { let n = c >> 5; if (n === 7) n += b[i++]; const off = ((c & 31) << 8 | b[i++]) + 1; back(out, o, off, n + 2); o += n + 2; } } return out;
}
