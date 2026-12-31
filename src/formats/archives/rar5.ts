// The table of a RAR 5 archive. Unpacking is libarchive's work; the names, the locks and the comment are read here.
import type { Bytes, Entry } from '../../core/types.ts';
import { type Arc, Locked, tidy } from './arc.ts';
import { le32, le64 } from './out.ts';

const MARK = [0x52, 0x61, 0x72, 0x21, 0x1a, 7, 1, 0];
export function rar5(b: Bytes): Arc {
  if (!MARK.every((c, i) => b[i] === c)) throw new Error('not RAR 5'); const files: Entry[] = [], by = new Map<string, Entry>(), dec = new TextDecoder(); let p = 8, cut = true, note = '', lib: Promise<Arc> | undefined;
  const v = (at: { p: number }, end: number) => { let n = 0, m = 1; while (at.p < end) { const c = b[at.p++]; n += (c & 127) * m; if (c < 128) return n; m *= 128; if (m > 2 ** 56) break; } throw new Error('damaged'); };
  for (let i = 0; i < 1e6 && p + 7 < b.length; i++) {
    if (MARK.every((c, k) => b[p + k] === c)) { p += 8; continue; } // the next part of a set
    const at = { p: p + 4 }; let end: number, size = 0, extra = 0, type: number, flags: number;
    try { const n = v(at, b.length); end = at.p + n; if (!n || end > b.length) break; type = v(at, end); flags = v(at, end); if (flags & 1) extra = v(at, end); if (flags & 2) size = v(at, end); } catch { break; }
    if (type === 4) { if (!files.length) throw new Locked(); break; } p = end + size; if (type === 5) { cut = false; if (p + 8 > b.length) break; continue; } if (type !== 2 && type !== 3) continue;
    try {
      const f = v(at, end), full = v(at, end); v(at, end); let date = 0; if (f & 2) { date = le32(b, at.p) * 1000; at.p += 4; } if (f & 4) at.p += 4; const how = v(at, end); v(at, end); const n = v(at, end), name = dec.decode(b.subarray(at.p, Math.min(at.p + n, end))); let encrypted = false; at.p = end - extra;
      while (at.p < end) { const s = v(at, end), stop = at.p + s; if (!s || stop > end) break; const t = v(at, stop); if (t === 1) encrypted = true; else if (t === 3) { const k = v(at, stop); if (k & 2) date = k & 1 ? le32(b, at.p) * 1000 : le64(b, at.p) / 1e4 - 11644473600000; } at.p = stop; }
      if (type === 3) { if (name === 'CMT' && !(how >> 7 & 7) && !encrypted && size < 1e6) note = dec.decode(b.subarray(end, end + size)).replace(/\0+$/, ''); continue; }
      if (flags & 8 && files.length) continue; const path = tidy(name) + (f & 1 ? '/' : ''); if (!path || path === '/') continue; const e: Entry = { path, dir: !!(f & 1), size: f & 9 ? undefined : full, date, encrypted }, old = by.get(path); if (old) Object.assign(old, e); else { by.set(path, e); files.push(e); } if (files.length > 3e5) break;
    } catch { continue; }
    if (p > b.length) break;
  }
  if (!files.length && cut) throw new Error('damaged');
  return { files, cut, note: note || undefined, async read(path) { const e = by.get(path); if (!e) throw new Error('not in here'); if (e.encrypted) throw new Locked(); if (!e.size) return new Uint8Array(0); return (await (lib ??= import('./lib.ts').then(m => m.library(b)))).read(path); } };
}
