// SolidWorks files are a list of packed members: since 2015 like a ZIP with other signatures and half-byte swapped names, before that a compound file.
import type { Bytes } from '../../core/types.ts';
import { concat, Reader } from '../../core/bytes.ts';
import { cfb, isCfb } from './cfb.ts';
import { unpack } from './unpack.ts';

export interface Members { names: string[]; read(name: string): Promise<Uint8Array | null> }
const WRAP = [0x23, 0x1d, 0xd5, 0x71, 0xda, 0x81, 0x48, 0xa2, 0xa8, 0x58, 0x98, 0xb2, 0x1b, 0x89, 0xef, 0x99], LIMIT = 4e8;
const swap = (b: Bytes) => new TextDecoder().decode(b.map(c => c << 4 & 0xf0 | c >> 4));

export function members(b: Bytes): Members {
  if (isCfb(b)) { const c = cfb(b), real = new Map(c.paths.map(p => [p.replace(/__ZLB$/, ''), p])); return { names: [...real.keys()], read: async n => { const p = real.get(n); if (!p) return null; const d = c.read(p); return p.endsWith('__ZLB') && WRAP.every((x, i) => d[i] === x) ? frames(d, 16, d.length) : d; } }; }
  const r = new Reader(b), all = new Map<string, { at: number; packed: number; size: number }[]>(), n = b.length - 30;
  for (let p = 4; p < n; p++) {
    if (b[p] !== 0x14 || b[p + 1] !== 0 || b[p + 2] !== 6 || b[p + 3] !== 0 || b[p + 4] !== 8 || b[p + 5] !== 0) continue;
    const packed = r.seek(p + 14).u32(), size = r.u32(), nl = r.u16(), xl = r.u16(), at = p + 26 + nl + xl; if (!nl || nl > 400 || at + packed > b.length || size > LIMIT) continue; const name = swap(b.subarray(p + 26, p + 26 + nl)); if (/[\0-\x1f\ufffd]/.test(name)) continue;
    const old = all.get(name); if (old) old.push({ at, packed, size }); else all.set(name, [{ at, packed, size }]);
  }
  if (!all.size) throw new Error('not a SolidWorks file'); return { names: [...all.keys()], read: async name => {
    // An index with the same marks as the members lies among them, so only a member that unpacks to its size counts.
    for (const f of all.get(name) ?? []) { if (!f.size) continue; try { const d = unpack(b.subarray(f.at, f.at + f.packed), 'raw', f.size); if (d.length === f.size) return d; } catch { /* the index, or damage */ } } return null;
  } };
}

async function frames(b: Bytes, at: number, end: number) { const r = new Reader(b, true, at), out: Uint8Array[] = []; while (r.pos + 8 <= end) { const size = r.u32(), packed = r.u32(); if (!size || !packed || packed > end - r.pos || size > LIMIT) break; out.push(unpack(r.bytes(packed), 'zlib', LIMIT)); } return concat(out); }

/** Every Parasolid stream in a member, unpacked. */
export async function kernels(b: Bytes): Promise<Uint8Array[]> {
  if (b[0] === 0x50 && b[1] === 0x53 && !b[2]) return [b.slice()]; const out: Uint8Array[] = [], ends: number[] = [];
  for (let p = 0; p + 24 < b.length; p++) if (b[p] === 0x23 && b[p + 1] === 0x1d && WRAP.every((x, i) => b[p + i] === x)) ends.push(p);
  for (let i = 0; i < ends.length; i++) { const d = await frames(b, ends[i] + 16, ends[i + 1] ?? b.length).catch(() => null); if (d?.length) out.push(d); }
  return out;
}
