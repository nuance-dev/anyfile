// ZIP with everything people have put into it since 1989, also when its table of contents is gone.
import { inflate, readZipEntry } from '../../core/bytes.ts';
import { near } from '../../core/far.ts';
import type { Bytes, Entry, Far } from '../../core/types.ts';
import { type Arc, Locked, MAX_PATH, memberPath, names, Shelf } from './arc.ts';
import { bunzip2, explode, inflate64, unreduce, unshrink } from './codecs.ts';
import { lzma, xz } from './lzma.ts';
import { le16, le32, le64, MAX } from './out.ts';
import { unzstd } from './single.ts';

export interface Item extends Entry { size: number; packed: number; method: number; flag: number; at: number; }
const HOW: Record<number, string> = { 1: 'Shrink', 2: 'Reduce', 3: 'Reduce', 4: 'Reduce', 5: 'Reduce', 6: 'Implode', 9: 'Deflate64', 12: 'BZip2', 14: 'LZMA', 20: 'Zstandard', 93: 'Zstandard', 94: 'MP3', 95: 'XZ', 96: 'JPEG', 97: 'WavPack', 98: 'PPMd' };
const stamp = (t: number, d: number) => d ? Date.UTC((d >> 9) + 1980, (d >> 5 & 15) - 1, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2) : 0;

/** Of a big file only the table at its end is read, and then what is asked for. */
export function zip(all: Bytes | Far, starts: number[] = [0]): Arc & { items: Item[]; text(p: string): Promise<string | null>; has(p: string): boolean } {
  const big = 'get' in all, src = big ? all : near(all), low0 = big ? Math.max(0, src.size - 2 ** 20) : 0; let b: Bytes = src.get(low0, src.size - low0);   // b begins at low0
  const items: Item[] = [], raw: Bytes[] = [], given: (string | undefined)[] = []; let note = '', cut = false, directory = src.size;
  const extra = (p: number, end: number, it: Item, n: Bytes) => { let name: string | undefined; while (p + 4 <= end) { const id = le16(b, p), l = le16(b, p + 2); let q = p + 4; p = q + l; if (p > end) break; if (id === 1) { if (it.size === 0xffffffff && q + 8 <= p) { it.size = le64(b, q); q += 8; } if (it.packed === 0xffffffff && q + 8 <= p) { it.packed = le64(b, q); q += 8; } if (it.at === 0xffffffff && q + 8 <= p) it.at = le64(b, q); } else if (id === 0x7075 && l > 5) name = new TextDecoder().decode(b.subarray(q + 5, p)); else if (id === 0x5455 && b[q] & 1 && l >= 5) it.date = le32(b, q + 1) * 1000; else if (id === 0x9901 && l >= 7) it.encrypted = true; } raw.push(n); given.push(it.flag & 0x800 ? new TextDecoder().decode(n) : name); items.push(it); };
  let e = b.length - 22; const low = Math.max(0, b.length - 65557 - 4096); while (e >= low && le32(b, e) !== 0x06054b50) e--;
  if (e >= low) {
    const split = starts.length > 1; let n = le16(b, e + 10), size = le32(b, e + 12), at = le32(b, e + 16) + (split ? starts[le16(b, e + 6)] ?? 0 : 0), end = e; const cl = le16(b, e + 20); if (cl) note = names([b.subarray(e + 22, e + 22 + cl) as Uint8Array])[0].trim();
    if (e >= 20 && le32(b, e - 20) === 0x07064b50) { let z = le64(b, e - 12) - low0; if (le32(b, z) !== 0x06064b50) { z = e - 76; } if (z >= 0 && le32(b, z) === 0x06064b50) { n = le64(b, z + 32); size = le64(b, z + 40); at = le64(b, z + 48); end = z; } }
    // Whatever was put in front (a program that unpacks itself, a script) moves everything along.
    const sign = (p: number) => { const h = src.get(p, 4); return h.length === 4 && le32(h, 0) === 0x02014b50; }, shift = split ? 0 : low0 + end - size - at, base = shift && !sign(at) && sign(at + shift) ? shift : 0; let p = at + base; directory = p; if (big) { b = src.get(p, low0 + end - p); p = 0; }
    for (let i = 0; i < n && p + 46 <= b.length && le32(b, p) === 0x02014b50; i++) { const nl = le16(b, p + 28), xl = le16(b, p + 30), flag = le16(b, p + 8), it: Item = { path: '', flag, method: le16(b, p + 10), date: stamp(le16(b, p + 12), le16(b, p + 14)), packed: le32(b, p + 20), size: le32(b, p + 24), at: le32(b, p + 42), encrypted: !!(flag & 1) }; extra(p + 46 + nl, p + 46 + nl + xl, it, b.subarray(p + 46, p + 46 + nl)); it.at += split ? starts[le16(b, p + 34)] ?? 0 : base; p += 46 + nl + xl + le16(b, p + 32); }
  }
  if (!items.length && big) throw new Error('This archive has lost its table of contents, and is too big to search.');
  if (!items.length && !(e >= low && !le16(b, e + 10))) {   // no table: walk from file to file
    cut = true; let p = 0; const next = (q: number, sig: number) => { for (;;) { q = b.indexOf(0x50, q); if (q < 0 || q + 4 > b.length) return -1; if (le32(b, q) === sig) return q; q++; } };
    if (le32(b, 0) !== 0x04034b50) p = next(0, 0x04034b50);
    while (p >= 0 && p + 30 <= b.length && le32(b, p) === 0x04034b50 && items.length < 5e5) {
      const flag = le16(b, p + 6), nl = le16(b, p + 26), xl = le16(b, p + 28), from = p + 30 + nl + xl, it: Item = { path: '', flag, method: le16(b, p + 8), date: stamp(le16(b, p + 10), le16(b, p + 12)), packed: le32(b, p + 18), size: le32(b, p + 22), at: p, encrypted: !!(flag & 1) }; if (from > b.length) break; const was = items.length; extra(p + 30 + nl, from, it, b.subarray(p + 30, p + 30 + nl)); it.at = p;
      if (flag & 8 && !it.packed) { let q = from; for (;;) { q = next(q, 0x08074b50); if (q < 0) { it.packed = b.length - from; it.size = -1; p = -1; break; } if (le32(b, q + 8) === q - from) { it.packed = q - from; it.size = le32(b, q + 12); p = q + 16; break; } q++; } } else p = from + it.packed; if (p > b.length) { it.packed = b.length - from; p = -1; } if (items.length === was) break;
    }
    if (!items.length) throw new Error('not a ZIP, or nothing left of it');
  }
  const n = names(raw as Uint8Array[]), shelf = new Shelf<Item>(); let skipped = 0;
  // Keep the original item indices for the libarchive fallback.
  items.forEach((it, i) => {
    const path = given[i] === undefined && raw[i].length > MAX_PATH ? null : memberPath((given[i] ?? n[i]).replace(/\\/g, '/'));
    if (path === null) { skipped++; return; }
    it.path = path; it.dir = path.endsWith('/') || undefined;
    if (it.size < 0) it.size = undefined as unknown as number;
    shelf.add(it);
  });
  let whole: ReturnType<typeof import('./lib.ts').library> | null = null;
  const read = async (path: string): Promise<Uint8Array> => {
    const f = shelf.get(path); if (f.encrypted) throw new Locked();
    if (!cut && (f.method === 0 || f.method === 8)) return readZipEntry(src, f, directory, MAX);
    const h = src.get(f.at, 30); if (h.length < 30 || le32(h, 0) !== 0x04034b50) throw new Error('damaged'); const from = f.at + 30 + le16(h, 26) + le16(h, 28), d = src.get(from, f.packed), size = f.size ?? d.length * 4; if (!d.length && !f.size) return new Uint8Array();
    switch (f.method) {
      case 0: if (d.length > Math.min(MAX, f.size ?? MAX)) throw new RangeError('too big to unpack here'); return d.slice();
      case 8: return inflate(d, 'deflate-raw', Math.min(MAX, f.size ?? MAX));
      case 1: return unshrink(d, size); case 2: case 3: case 4: case 5: return unreduce(d, size, f.method - 1); case 6: return explode(d, size, f.flag); case 9: return inflate64(d, size); case 12: return bunzip2(d); case 20: case 93: return unzstd(d); case 95: return xz(d);
      case 14: { const n = le16(d, 2); return lzma(d.subarray(4 + n), d.subarray(4, 4 + n), size); }
      case 98: { if (big) throw new Error('too big to unpack here'); whole ??= import('./lib.ts').then(l => l.library(all as Bytes)); return (await whole).nth([...items].sort((x, y) => x.at - y.at).indexOf(f)); }
    }
    throw new Error('packed in a way that is not known here');
  };
  const list = shelf.list, ways = [...new Set(list.filter(f => !f.dir && f.method !== 0 && f.method !== 8 && f.method !== 99).map(f => HOW[f.method] ?? ''))].filter(Boolean);
  return { files: list, items: list, note: note || undefined, cut, read, has: p => shelf.map.has(p), text: async p => { if (!shelf.map.has(p)) return null; try { return new TextDecoder().decode(await read(p)).replace(/^\ufeff/, ''); } catch { return null; } }, facts: { 'Paths skipped': skipped || undefined, Packing: ways.join(', ') || undefined } };
}
