// One file, packed. unwrap() says what came out, and under which name it went in.
import { inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bunzip2, framed, lz4, lzop, lzw } from './codecs.ts';
import { alone, lzip, xz } from './lzma.ts';
import { CUT, Grow, le16, le32 } from './out.ts';

export interface Inside { data: Uint8Array; name?: string; date?: number }
export async function gunzip(b: Bytes): Promise<Inside> {
  if (b[0] !== 0x1f || b[1] !== 0x8b || b[2] !== 8) throw new Error('not gzip'); const f = b[3], date = le32(b, 4) * 1000; let p = 10, name: string | undefined; if (f & 4) p += 2 + le16(b, p); if (f & 8) { const z = b.indexOf(0, p); if (z < 0) throw new Error('damaged'); try { name = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(p, z)); } catch { name = new TextDecoder('latin1').decode(b.subarray(p, z)); } }
  let data: Uint8Array | null = null; try { data = await inflate(b, 'gzip', 1.6e9); } catch (e) { if (e instanceof RangeError) throw e; /* retry damaged streams below */ }
  // Browsers stop after the first of several streams in one file, so the length written at the end is compared.
  if (!data || data.length % 2 ** 32 !== le32(b, b.length - 4)) { const { Gunzip } = await import('fflate'), out = new Grow(b.length * 4); const all = out.keep(() => { const g = new Gunzip(d => out.add(d)); for (let i = 0; i < b.length; i += 1 << 20) g.push(b.subarray(i, i + (1 << 20)) as Uint8Array, i + (1 << 20) >= b.length); }); if (!data || all.length > data.length) data = all; else if (b.length > 18) CUT.add(data); }
  return { data, name: name?.split(/[\\/]/).pop() || undefined, date: date || undefined };
}
export async function unzstd(b: Bytes): Promise<Uint8Array> {
  const { Decompress } = await import('fzstd'), out = new Grow(b.length * 4); let p = 0;
  // Skippable frames in front are notes for other programs.
  while (p + 8 <= b.length && b[p + 1] === 0x2a && b[p + 2] === 0x4d && b[p + 3] === 0x18 && b[p] >> 4 === 5) p += 8 + le32(b, p + 4);
  return out.keep(() => { const d = new Decompress(x => out.add(x)); for (let i = p; i < b.length; i += 1 << 20) d.push(b.subarray(i, i + (1 << 20)) as Uint8Array, i + (1 << 20) >= b.length); });
}
async function unbrotli(b: Bytes): Promise<Uint8Array> { const { decompress } = await import('brotli/decompress.js') as unknown as { decompress: (b: Bytes) => Uint8Array }, r = (() => { try { return decompress(b); } catch { throw new Error('not Brotli, or damaged'); } })(); if (!r?.length) throw new Error('not Brotli'); return r; }

export async function unwrap(id: string, b: Bytes): Promise<Inside> {
  switch (id) {
    case 'gz': return gunzip(b); case 'bz2': return { data: bunzip2(b) }; case 'xz': return { data: xz(b) }; case 'zst': return { data: await unzstd(b) };
    case 'lz4': return { data: lz4(b) }; case 'lzma': return { data: alone(b) }; case 'lz': return { data: lzip(b) }; case 'z': return { data: lzw(b) }; case 'br': return { data: await unbrotli(b) }; case 'snappy': return { data: framed(b) }; case 'lzo': return lzop(b);
    case 'zlib': return { data: await inflate(b, 'deflate', 1.6e9) };
    case 'lrz': return { data: (await import('./lrzip.ts')).lrzip(b) }; case 'rz': return { data: (await import('./lrzip.ts')).rzip(b) };
  }
  throw new Error(id);
}
/** Which compressor, by what the bytes say. */
export function wrapping(b: Bytes): string {
  const a = b[0], c = b[1], m = le32(b, 0); if (a === 0x1f && c === 0x8b) return 'gz'; if (a === 0x1f && c === 0x9d) return 'z'; if (a === 0x42 && c === 0x5a && b[2] === 0x68) return 'bz2'; if (a === 0xfd && c === 0x37 && b[2] === 0x7a) return 'xz'; if (m === 0xfd2fb528) return 'zst'; if (m === 0x184d2204 || m === 0x184c2102) return 'lz4'; if (m === 0x50495a4c) return 'lz'; if (a === 0x89 && m === 0x4f5a4c89) return 'lzo'; if (m === 0x495a524c) return 'lrz'; if (a === 0xff && c === 6 && b[4] === 0x73) return 'snappy'; return '';
}
