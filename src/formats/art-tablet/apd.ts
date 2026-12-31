import { Reader, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { sane } from './paint.ts';

/** AzPainter 3: the finished picture comes first, in strips. */
export async function apd(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false).seek(8), start = r.u16() + 10, w = r.u32(), h = r.u32(), dpi = r.u32(); sane(w, h); r.skip(5); const layers = r.u16(); r.seek(start);
  while (r.left >= 8) {
    const id = r.str(4), size = r.u32(), end = r.pos + size; if (id !== 'pict') { if (id === '\0\0\0\0' || end > b.length) break; r.seek(end); continue; }
    const px = new Uint8Array(w * h * 4); let y = 0; while (y < h) { const n = r.u16(), s = await inflate(r.bytes(r.u32()), 'deflate-raw', Math.min(n, h - y) * w * 3 + 16); if (!n || s.length < Math.min(n, h - y) * w * 3) throw new Error('damaged picture'); for (let i = 0, o = y * w * 4, e = Math.min(n, h - y) * w * 3; i < e; i += 3, o += 4) { px[o] = s[i]; px[o + 1] = s[i + 1]; px[o + 2] = s[i + 2]; px[o + 3] = 255; } y += n; }
    return { view: { kind: 'image', w, h, rgba: px }, facts: { Dimensions: `${w} × ${h}`, Layers: layers || undefined, Resolution: dpi ? `${dpi} dpi` : undefined } };
  } throw new Error('no picture inside');
}
