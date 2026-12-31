import type { Bytes, Opened } from '../../core/types.ts';
import { bzBlock } from './bzip2.ts';
import { bad, files, find, gather, Msb, Out, slice, starts, UNKNOWN } from './kit.ts';
import { lzma } from './lzma.ts';

const u16 = (b: Bytes, at: number) => b[at] | b[at + 1] << 8, u32 = (b: Bytes, at: number) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;

const VARS = ['CMDLINE', 'INSTDIR', 'OUTDIR', 'EXEDIR', 'LANGUAGE', 'TEMP', 'PLUGINSDIR', 'EXEPATH', 'EXEFILE', 'HWNDPARENT', '_CLICK', '_OUTDIR'], NULLSOFT = '\xef\xbe\xad\xdeNullsoftInst';
/** Installers made with NSIS: the list of files comes from the install script inside. */
export async function nsis(b: Bytes): Promise<Opened> {
  const fh = find(b, NULLSOFT) - 4; if (fh < 0 || !starts(b, 'MZ')) bad(); const want = u32(slice(b, fh, 28), 20), all = u32(b, fh + 24), end = Math.min(b.length, fh + all), data = b.subarray(fh + 28, end), { inflateSync } = await import('fflate'); if (want < 60) bad();
  const unpack = (d: Bytes, size = -1) => {
    if (d[0] === 0x5d && u32(d, 1) >= 4096) return lzma(d, 5, d[0], size);
    if (d[0] === 49) { const r = new Msb(d), o = new Out(size < 0 ? 1 << 29 : size + 900000); for (let k; (k = r.bits(8)) !== 23;) { if (k !== 49) bad(); bzBlock(r, o, 900000, false); } return o.done(); }
    return inflateSync(d);
  };
  let head: Bytes, block: Bytes, solid = false; const first = u32(data, 0), n = first & 0x7fffffff;
  if (first === want) { head = slice(data, 4, want); block = data.subarray(4 + want); } else if (first >>> 31 && n !== 0x5d && n + 4 <= data.length && n < want + 1000) { head = unpack(data.subarray(4, 4 + n)); block = data.subarray(4 + n); } else { const x = unpack(data); if (u32(x, 0) !== want) bad(); solid = true; head = slice(x, 4, want); block = x.subarray(4 + want); }
  if (head.length < want) bad(); const wide = !u32(head, 8) && !u32(head, 20) && !u32(head, 32), at = (i: number) => wide ? 4 + i * 12 : 4 + i * 8, off = (i: number) => u32(head, at(i)), num = (i: number) => u32(head, at(i) + (wide ? 8 : 4)); const ents = off(2), count = num(2), strs = off(3), se = off(4) > strs ? off(4) : head.length; if (ents + count * 28 > head.length || strs >= head.length || !count) throw new Error(UNKNOWN);
  const S = head.subarray(strs, se), uni = !S[0] && !S[1], three = !uni && find(S, '\x03\x95\x80') >= 0 || uni, variable = (i: number) => i < 10 ? '$' + i : i < 20 ? '$R' + (i - 10) : VARS[i - 20] ? '$' + VARS[i - 20] : '';
  const text = (i: number) => {
    let s = ''; const w = uni ? 2 : 1; for (let p = i * w, k = 0; p < S.length && k < 2000; k++) {
      const c = uni ? u16(S, p) : S[p]; p += w; if (!c) break; const op = uni ? c < 5 ? [0, 3, 2, 1, 0][c] : c >= 0xe000 && c < 0xe004 ? c - 0xe000 : -1 : three ? c < 5 ? [0, 3, 2, 1, 0][c] : -1 : c > 251 ? c - 252 : -1;
      if (op < 0) { s += uni ? String.fromCharCode(c) : new TextDecoder('windows-1252').decode(S.subarray(p - 1, p)); continue; } if (!op) { s += String.fromCharCode(uni ? u16(S, p) : S[p]); p += w; continue; }
      const a = u16(S, p); p += 2; if (op === 1) s += variable(c >= 0xe000 ? a & 0x7fff : a & 127 | (a >> 8 & 127) << 7); else if (op === 2) s += '$SHELL';
    } return s;
  };
  let dir = ''; const seen = new Set<string>(), items = gather(add => { for (let i = 0; i < count; i++) {
    const e = ents + i * 28, op = u32(head, e); if (op === 11 && u32(head, e + 8)) { dir = text(u32(head, e + 4)).replace(/^\$OUTDIR/, dir); continue; } if (op !== 20) continue; const name = text(u32(head, e + 8)), pos = u32(head, e + 12), lo = u32(head, e + 16), hi = u32(head, e + 20); if (!name || pos + 4 > block.length && b.length >= fh + all) continue;
    const path = (/^(\$|[A-Z]:)/i.test(name) ? name : dir + '\\' + name).replace(/^\$INSTDIR\\*|^\\+/, ''), key = path + pos; if (seen.has(key)) continue; seen.add(key);
    const len = u32(block, pos), packed = !solid && len >>> 31 === 1, size = len & 0x7fffffff; add({ path, size: packed ? undefined : size, date: hi && hi !== 0xffffffff ? (lo + hi * 2 ** 32) / 1e4 - 11644473600000 : undefined, get: () => { const d = slice(block, pos + 4, size); return packed ? unpack(d) : d; } });
  } });
  return files(items, {});
}

/** Where a packed archive starts inside a program, and what it is. */
export function packedAt(b: Bytes, from = 0): { at: number; kind: string } | undefined {
  if (b[0] !== 77 && b[0] !== 90) return; const to = b.length;
  for (let i = Math.max(from, 32); i + 30 < to; i++) {
    const c = b[i];
    if (c === 0x2d && b[i + 1] === 0x6c && (b[i + 2] === 0x68 || b[i + 2] === 0x7a) && b[i + 4] === 0x2d && b[i + 18] < 3 && b[i + 3] > 47 && i >= 2) { if (b[i + 18] === 2) return { at: i - 2, kind: 'lha' }; const n = b[i - 2]; if (n > 20 && i - 2 + n + 2 < to) { let s = 0; for (let k = 0; k < n; k++) s += b[i + k]; if ((s & 255) === b[i - 1]) return { at: i - 2, kind: 'lha' }; } }
    else if (c === 0x60 && b[i + 1] === 0xea) { const n = u16(b, i + 2); if (n >= 30 && n <= 2600 && b[i + 4] >= 30 && b[i + 4] < 60 && b[i + 5] < 13 && b[i + 6] < 13 && b[i + 7] < 12 && b[i + 10] === 2) return { at: i, kind: 'arj' }; }
    else if (c === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4) { const n = u16(b, i + 26), m = u16(b, i + 8); if (b[i + 4] < 64 && !b[i + 5] && n && n < 512 && (m < 13 || m > 90 && m < 100) && b[i + 30] > 31) return { at: i, kind: 'zip' }; }
    else if (c === 0x52 && starts(b, 'Rar!\x1a\x07', i) && b[i + 6] < 2) return { at: i, kind: 'rar' };
    else if (c === 0x37 && starts(b, '7z\xbc\xaf\x27\x1c\0', i)) return { at: i, kind: '7z' };
    else if (c === 0x4d && starts(b, 'MSCF\0\0\0\0', i) && b[i + 24] === 3 && b[i + 25] === 1) return { at: i, kind: 'cab' };
    else if (c === 0x2a && starts(b, '**ACE**', i) && b[i - 3] === 0) return { at: i - 7, kind: 'ace' };
    else if (c === 0xdc && b[i + 1] === 0xa7 && b[i + 2] === 0xc4 && b[i + 3] === 0xfd && i >= 20 && u32(b, i + 4) < 1000) return { at: i - 20, kind: 'zoo' };
  }
}
