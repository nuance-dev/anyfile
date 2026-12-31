// Inflating with a known or bounded size; what came out before the damage is kept.
import { Inflate, Unzlib } from 'fflate';
import type { Bytes } from '../../core/types.ts';
import { concat, Reader, type Zip } from '../../core/bytes.ts';
export function unpack(b: Bytes, kind: 'raw' | 'zlib', max = 4e8): Uint8Array {
  const out: Uint8Array[] = []; let n = 0; const s = new (kind === 'raw' ? Inflate : Unzlib)(d => { out.push(d); if ((n += d.length) > max) throw new Error('too big'); });
  try { for (let p = 0; p < b.length; p += 65536) s.push(b.subarray(p, p + 65536) as Uint8Array, p + 65536 >= b.length); } catch (e) { if (!n || n > max) throw e; } return concat(out);
}
/** ZIP members as CAD programs pack them: also with Zstandard, which the shared reader leaves out. */
export async function member(z: Zip, p: string, max = 4e8): Promise<Uint8Array> {
  const f = z.entries.get(p); if (!f) throw new Error(`no ${p}`); if (f.size > max) throw new Error('too big'); if (f.encrypted) throw new Error('This file is locked.'); if (f.method === 0 || !f.size) return z.read(p); const r = new Reader(z.b, true, f.at + 26), nl = r.u16(), xl = r.u16(), at = f.at + 30 + nl + xl, raw = z.b.subarray(at, at + f.packed);
  if (f.method === 8) return unpack(raw, 'raw', max); if (f.method === 93) return (await import('fzstd')).decompress(raw as Uint8Array, new Uint8Array(f.size)); throw new Error(`zip method ${f.method}`);
}
