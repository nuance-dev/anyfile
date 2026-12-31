// Smaller archive formats, each simple enough to read here.
import type { Bytes, Entry } from '../../core/types.ts';
import { inflate } from '../../core/bytes.ts';
import { type Arc, Shelf, tidy } from './arc.ts';
import { bunzip2 } from './codecs.ts';
import { le32, le64 } from './out.ts';

/** Electron apps: one JSON table, then every file end to end. */
export function asar(b: Bytes): Arc {
  if (b.length < 16 || le32(b, 0) !== 4) throw new Error('not asar'); const size = le32(b, 4), n = le32(b, 12), base = 8 + size; if (16 + n > b.length || base > b.length) throw new Error('damaged'); const root = (() => { try { return JSON.parse(new TextDecoder().decode(b.subarray(16, 16 + n))) as Dir; } catch { throw new Error('damaged'); } })(); interface Dir { files?: Record<string, Dir>; size?: number; offset?: string; unpacked?: boolean; link?: string } if (!root?.files) throw new Error('not asar');
  const shelf = new Shelf<Entry & { at: number; out?: boolean; link?: string }>(), q: [string, Dir, number][] = [['', root, 0]]; let away = 0;
  while (q.length) { const [at, d, deep] = q.pop()!; for (const [name, f] of Object.entries(d.files ?? {})) { const path = at + name; if (f.files) { shelf.add({ path: path + '/', dir: true, at: 0 }); if (deep < 200) q.push([path + '/', f, deep + 1]); } else { if (f.unpacked) away++; shelf.add({ path, size: f.size ?? (f.link ? undefined : 0), at: base + +(f.offset ?? 0), out: f.unpacked, link: f.link }); } } }
  return { files: shelf.list, facts: { 'Kept beside it': away || undefined }, read(p) { let e = shelf.get(p); if (e.link) e = shelf.get(e.link); if (e.out) throw new Error('kept in the folder beside this file'); if (e.at + e.size! > b.length) throw new Error('cut short'); return b.slice(e.at, e.at + e.size!); } };
}
/** Nix: the same files always give the same bytes. */
export function nar(b: Bytes): Arc {
  let p = 0; const dec = new TextDecoder(), raw = () => { if (p + 8 > b.length) throw new Error('cut short'); const n = le64(b, p); if (p + 8 + n > b.length) throw new Error('cut short'); const at = p + 8; p = at + Math.ceil(n / 8) * 8; return { at, n }; }, str = () => { const { at, n } = raw(); return n > 65536 ? '' : dec.decode(b.subarray(at, at + n)); }, need = (s: string) => { if (str() !== s) throw new Error('damaged'); }; const shelf = new Shelf<Entry & { at: number; link?: string }>(); need('nix-archive-1'); let cut = false;
  const node = (path: string, deep: number) => {
    if (deep > 200) throw new Error('damaged'); need('('); need('type'); const t = str();
    if (t === 'regular') { let k = str(); if (k === 'executable') { str(); k = str(); } let at = p, n = 0; if (k === 'contents') { ({ at, n } = raw()); k = str(); } shelf.add({ path: path || 'contents', size: n, at }); if (k !== ')') throw new Error('damaged'); }
    else if (t === 'symlink') { need('target'); const link = str(); shelf.add({ path: path || 'link', at: 0, link }); need(')'); }
    else if (t === 'directory') { if (path) shelf.add({ path: path + '/', dir: true, at: 0 }); for (;;) { const k = str(); if (k === ')') break; if (k !== 'entry') throw new Error('damaged'); need('('); need('name'); const name = str(); need('node'); node(path ? `${path}/${name}` : name, deep + 1); need(')'); } } else throw new Error('damaged');
  };
  try { node('', 0); } catch (e) { if (!shelf.map.size) throw e; cut = true; }
  return { files: shelf.list, cut, read(q) { const e = shelf.get(q); return e.link !== undefined ? new TextEncoder().encode(e.link) : b.slice(e.at, e.at + e.size!); } };
}
/** PHP programs in one file: a script to start with, then a table, then the files. */
export function phar(b: Bytes): Arc {
  const mark = new TextEncoder().encode('__HALT_COMPILER();'); let p = -1; for (let i = b.indexOf(95); i >= 0 && i < b.length - 30; i = b.indexOf(95, i + 1)) { let k = 0; while (k < mark.length && b[i + k] === mark[k]) k++; if (k === mark.length) { p = i + k; break; } } if (p < 0) throw new Error('not a phar');
  if (b[p] === 32) p++; if (b[p] === 63 && b[p + 1] === 62) p += 2; if (b[p] === 13) p++; if (b[p] === 10) p++; const len = le32(b, p), end = p + 4 + len, n = le32(b, p + 4); if (end > b.length || n > len / 24) throw new Error('damaged'); p += 14; const al = le32(b, p); p += 4; const alias = new TextDecoder().decode(b.subarray(p, p + al)); p += al; p += 4 + le32(b, p);
  const shelf = new Shelf<Entry & { at: number; packed: number; how: number }>(); let at = end; for (let i = 0; i < n && p + 28 <= end; i++) { const nl = le32(b, p); p += 4; const path = tidy(new TextDecoder().decode(b.subarray(p, p + nl))); p += nl; const size = le32(b, p), date = le32(b, p + 4) * 1000, packed = le32(b, p + 8), how = le32(b, p + 16) & 0xf000, ml = le32(b, p + 20); p += 24 + ml; const dir = path.endsWith('/'); shelf.add({ path, size: dir ? undefined : size, dir, date, at, packed, how }); at += packed; }
  if (!shelf.map.size) throw new Error('damaged'); return { files: shelf.list, facts: { Name: alias || undefined }, cut: at > b.length, read(q) { const e = shelf.get(q), d = b.subarray(e.at, e.at + e.packed); return e.how === 0x1000 ? inflate(d, 'deflate-raw', 1e9) : e.how === 0x2000 ? bunzip2(d) : d.slice(); } };
}
