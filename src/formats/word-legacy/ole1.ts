// Objects from before compound files: a class name, the program's own data, and usually a picture of it.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import type { Album } from './pictures.ts';
import { guess } from './pictures.ts';

export async function object(b: Bytes, album: Album): Promise<{ key: string; w?: number; h?: number } | null> {
  const r = new Reader(b), str = () => { const n = r.u32(); if (n > 1000) throw new Error('damaged object'); return r.text(n, 'windows-1252'); }; let own: Bytes | null = null;
  try {
    for (let pass = 0; pass < 2 && r.left > 12; pass++) {
      r.skip(4); const kind = r.u32(), name = str(); if (kind === 0) break;
      if (kind === 5 || kind === 3) { const w = r.i32(), h = Math.abs(r.i32()), n = r.u32(), d = r.bytes(Math.min(n, r.left)), W = w / 2540 * 72, H = h / 2540 * 72; if (/METAFILE/i.test(name)) { const g = await album.put(d.subarray(8), 'wmf', { w: W, h: H }); return g && { ...g, w: W || g.w, h: H || g.h }; } if (/DIB/i.test(name)) return album.put(d, 'dib'); if (/BITMAP/i.test(name)) return album.put(bitmap(d), 'dib'); break; }
      str(); str(); if (kind === 2) { const n = r.u32(); own = r.bytes(Math.min(n, r.left)); if (/^sound|wave/i.test(name)) { album.other.push('one sound'); return null; } if (guess(own) === 'bmp') { const g = await album.put(own); if (g) return g; } }
    }
  } catch { /* judged below */ }
  if (own && guess(own)) return album.put(own); album.lost++; return null;
}
/** A device bitmap with its small header, turned into the common kind. */
export function bitmap(d: Bytes): Bytes {
  const r = new Reader(d, true, 2), w = r.u16(), h = r.u16(), row = r.u16(), planes = r.u8(), bits = r.u8(); r.skip(4); return deviceBits(d.subarray(r.pos), w, h, row, planes * bits);
}
const VGA = [0, 0x800000, 0x008000, 0x808000, 0x000080, 0x800080, 0x008080, 0xc0c0c0, 0x808080, 0xff0000, 0x00ff00, 0xffff00, 0x0000ff, 0xff00ff, 0x00ffff, 0xffffff];
export function deviceBits(px: Bytes, w: number, h: number, row: number, bpp: number): Bytes {
  if (!(w > 0 && h > 0 && row * h <= px.length + row && [1, 4, 8, 24].includes(bpp))) throw new Error('bitmap'); const n = bpp > 8 ? 0 : 1 << bpp, out = new Uint8Array(40 + n * 4 + (row + 3 & ~3) * h), v = new DataView(out.buffer); v.setUint32(0, 40, true); v.setInt32(4, w, true); v.setInt32(8, h, true); v.setUint16(12, 1, true); v.setUint16(14, bpp, true);
  for (let i = 0; i < n; i++) v.setUint32(40 + i * 4, n === 2 ? i * 0xffffff : n === 16 ? VGA[i] : i < 8 ? VGA[i] : i > 247 ? VGA[i - 240] : i === 8 ? 0xc0dcc0 : i === 9 ? 0xa6caf0 : i === 246 ? 0xfffbf0 : i === 247 ? 0xa0a0a4 : i * 0x10101, true); for (let y = 0; y < h; y++) out.set(px.subarray(y * row, y * row + row), 40 + n * 4 + (h - 1 - y) * (row + 3 & ~3)); return out;
}
