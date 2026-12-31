import { inflate, Reader, concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
/** 8 bit PNG to RGBA, for pictures that hold voxels rather than something to look at. */
export async function png(b: Bytes) {
  const r = new Reader(b, false, 8), parts: Bytes[] = []; let w = 0, h = 0, type = 6, pal: Bytes = new Uint8Array(), clear: Bytes = new Uint8Array();
  while (r.left >= 12) { const n = r.u32(), t = r.str(4), d = r.bytes(n); r.skip(4); if (t === 'IHDR') { const q = new Reader(d, false); w = q.u32(); h = q.u32(); if (q.u8() !== 8) throw new Error('png depth'); type = q.u8(); if (q.skip(2).u8()) throw new Error('interlaced png'); } else if (t === 'IDAT') parts.push(d); else if (t === 'PLTE') pal = d; else if (t === 'tRNS') clear = d; else if (t === 'IEND') break; }
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type]; if (!ch || !w || !h || w * h > 1 << 26) throw new Error('png'); const row = w * ch, s = await inflate(concat(parts), 'deflate', (row + 1) * h + 1024), cur = new Uint8Array(row), prev = new Uint8Array(row), out = new Uint8Array(w * h * 4); if (s.length < (row + 1) * h) throw new Error('png cut short');
  for (let y = 0, p = 0; y < h; y++) {
    const f = s[p++]; for (let i = 0; i < row; i++, p++) { const a = i >= ch ? cur[i - ch] : 0, u = prev[i], c = i >= ch ? prev[i - ch] : 0; let v = s[p]; if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += a + u >> 1; else if (f === 4) { const e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } cur[i] = v; }
    for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, i = x * ch; if (type === 3) { const k = cur[i]; out[o] = pal[k * 3]; out[o + 1] = pal[k * 3 + 1]; out[o + 2] = pal[k * 3 + 2]; out[o + 3] = clear[k] ?? 255; } else if (ch < 3) { out[o] = out[o + 1] = out[o + 2] = cur[i]; out[o + 3] = ch === 2 ? cur[i + 1] : 255; } else { out[o] = cur[i]; out[o + 1] = cur[i + 1]; out[o + 2] = cur[i + 2]; out[o + 3] = ch === 4 ? cur[i + 3] : 255; } } prev.set(cur);
  }
  return { w, h, rgba: out };
}
