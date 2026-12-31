import type { Bytes, Opened } from '../../core/types.ts';
import { bunzip2 } from './bzip2.ts';
import { bad, crc32, dosDate, files, gather, Out, slice, starts, sure, UNKNOWN } from './kit.ts';
import { lzma } from './lzma.ts';

const u16 = (b: Bytes, at: number) => b[at] | b[at + 1] << 8, u32 = (b: Bytes, at: number) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;
const name = (b: Bytes) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('euc-kr').decode(b); } };

export async function alz(b: Bytes): Promise<Opened> {
  if (!starts(b, 'ALZ\x01')) bad(); const { inflateSync } = await import('fflate');
  return files(gather(add => { for (let at = 8; starts(b, 'BLZ\x01', at);) {
    const h = slice(b, at, 13), nl = u16(h, 4), attr = h[6], date = dosDate(u32(h, 7)), w = h[11] >> 4; at += 13; if (![0, 1, 2, 4, 8].includes(w)) bad(); let method = 0, crc = 0, packed = 0, size = 0;
    if (w) { const m = slice(b, at, 6 + w * 2); method = m[0]; crc = u32(m, 2); for (let i = w; i--;) { packed = packed * 256 + m[6 + i]; size = size * 256 + m[6 + w + i]; } at += 6 + w * 2; } const path = name(slice(b, at, nl)), encrypted = !!(h[11] & 1); at += nl + (encrypted ? 12 : 0); const from = at; at += packed;
    if (attr & 16) { add({ path, dir: true, date }); continue; } add({ path, size, date, encrypted, get: () => { const d = slice(b, from, packed), x = method === 0 ? d : method === 2 ? inflateSync(d, { out: new Uint8Array(size) }) : method === 1 && d[0] === 66 ? bunzip2(d, size) : bad(UNKNOWN); return sure(x, x.length === size && crc32(x) === crc); } });
  } }));
}

export async function egg(b: Bytes): Promise<Opened> {
  if (!starts(b, 'EGGA')) bad(); const { inflateSync } = await import('fflate'); let at = 14;
  /** Runs of small labelled fields, closed by a marker. */
  const fields = (fn: (id: number, d: Bytes, flags: number) => void) => { for (let i = 0; i < 1000; i++) { const id = u32(slice(b, at, 4), 0); at += 4; if (id === 0x08e28222) return; const f = slice(b, at, 5), n = f[0] & 1 ? u32(f, 1) : u16(f, 1); at += f[0] & 1 ? 5 : 3; fn(id, slice(b, at, n), f[0]); at += n; } bad(); };
  let locked = false, split = false; fields(id => { if (id === 0x24f5a262) split = true; if (id === 0x08d1470f) locked = true; });
  const items = gather(add => { let file: { path: string; size: number; date?: number; encrypted?: boolean; parts: (() => Uint8Array)[] } | undefined; const flush = () => { const f = file; if (!f) return; file = undefined; if (f.path.endsWith('/') || f.path.endsWith('\\')) return add({ path: f.path, dir: true }); add({ path: f.path, size: f.size, date: f.date, encrypted: f.encrypted, get: () => { const o = new Out(f.size); for (const p of f.parts) for (const c of p()) o.put(c); return o.done(f.size); } }); };
    try { while (at + 4 <= b.length) {
      const id = u32(b, at); if (id === 0x08e28222) break; at += 4;
      if (id === 0x0a8590e3) { flush(); const size = u32(slice(b, at, 12), 4) + u32(b, at + 8) * 2 ** 32, f = { path: 'file', size, date: undefined as number | undefined, encrypted: locked, parts: [] }; at += 12; let dir = false; fields((k, d, fl) => { if (k === 0x0a8591ac) f.path = fl & 8 ? name(d.subarray(2)) : name(d); else if (k === 0x2c86950b) { f.date = (u32(d, 0) + u32(d, 4) * 2 ** 32) / 1e4 - 11644473600000; dir = !!(d[8] & 128); } else if (k === 0x08d1470f) f.encrypted = true; }); if (dir) f.path += '/'; file = f; }
      else if (id === 0x02b50c13) { const h = slice(b, at, 14), way = h[0], size = u32(h, 2), packed = u32(h, 6), crc = u32(h, 10); at += 14; fields(() => {}); const from = at; at += packed; file?.parts.push(() => { const d = slice(b, from, packed), x = way === 0 ? d : way === 1 ? inflateSync(d, { out: new Uint8Array(size) }) : way === 2 ? bunzip2(d, size) : way === 4 ? lzma(d, 4 + u16(d, 2), d[4], size) : bad(UNKNOWN); return sure(x, x.length === size && crc32(x) === crc); }); }
      else bad();
    } } finally { flush(); }
  });
  return files(items, split ? { Part: 'One of several' } : {});
}
