// The same ZIP with a few parts replaced. Every other part keeps the very bytes it had.
import { deflateSync } from 'fflate';
import { Reader, Zip } from './bytes.ts';
import type { Bytes } from './types.ts';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
export const crc = (b: Bytes) => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
/** null takes a part out, bytes put it in or in the place of the old one. */
export function rezip(b: Bytes, change: Map<string, Bytes | null>): Uint8Array {
  const zip = new Zip(b), files = zip.list(), out: Uint8Array[] = [], dir: Uint8Array[] = [], left = new Map(change); let at = 0;
  const put = (name: Bytes, flag: number, method: number, stamp: number, sum: number, size: number, data: Bytes, ext: number) => {
    if (at > 0xfffffff0) throw new Error('This file is too big to save.'); const h = new Uint8Array(30 + name.length), v = new DataView(h.buffer), d = new Uint8Array(46 + name.length), w = new DataView(d.buffer);
    const same = (v: DataView, p: number) => { v.setUint16(p, 20, true); v.setUint16(p + 2, flag, true); v.setUint16(p + 4, method, true); v.setUint32(p + 6, stamp, true); v.setUint32(p + 10, sum, true); v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, size, true); v.setUint16(p + 22, name.length, true); };
    v.setUint32(0, 0x04034b50, true); same(v, 4); h.set(name, 30); w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); same(w, 6); w.setUint32(38, ext, true); w.setUint32(42, at, true); d.set(name, 46); out.push(h, data as Uint8Array); dir.push(d); at += h.length + data.length;
  };
  const fresh = (path: string, name: Bytes, data: Bytes, stamp: number) => { const p = deflateSync(data as Uint8Array, { level: 6 }); put(name, 0x800, 8, stamp, crc(data), data.length, p, 0); left.delete(path); };
  let e = b.length - 22; const r = new Reader(b); while (e >= 0 && r.v.getUint32(e, true) !== 0x06054b50) e--; r.seek(r.v.getUint32(e + 16, true));
  for (const f of files) {
    if (r.u32() !== 0x02014b50) throw new Error('This file is put together in an unusual way and cannot be saved here.'); const p = r.pos - 4, v = r.v, flag = v.getUint16(p + 8, true), stamp = v.getUint32(p + 12, true), nl = v.getUint16(p + 28, true), name = b.subarray(p + 46, p + 46 + nl); r.seek(p + 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true));
    const c = change.get(f.path); if (c === null) { left.delete(f.path); continue; } if (c) { fresh(f.path, name, c, stamp); continue; }
    put(name, flag & ~8, f.method, stamp, v.getUint32(p + 16, true), f.size, zip.packed(f.path), v.getUint32(p + 38, true));
  }
  for (const [path, data] of left) if (data) fresh(path, new TextEncoder().encode(path), data, 0x5a210000);
  const end = new Uint8Array(22), v = new DataView(end.buffer), size = dir.reduce((a, d) => a + d.length, 0); v.setUint32(0, 0x06054b50, true); v.setUint16(8, dir.length, true); v.setUint16(10, dir.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  const all = new Uint8Array(at + size + 22); let n = 0; for (const x of [...out, ...dir, end]) { all.set(x, n); n += x.length; } return all;
}
