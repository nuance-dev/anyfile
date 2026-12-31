import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { sane } from './paint.ts';

/** Painter: rows of mask, red, green and blue, each value the difference from its left neighbour and from the row above, then Huffman coded. */
export async function rif(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false).seek(4), h = r.u16(), w = r.u16(); sane(w, h); const n = w * 4, v = new DataView(b.buffer, b.byteOffset, b.length), T = 0x140, todo = [0], seen = new Set<number>(); let last = 0;
  while (todo.length) { const o = todo.pop()!; if (seen.has(o)) continue; if (seen.size > 1024) throw new Error('damaged picture'); seen.add(o); if (o > last) last = o; for (const k of [0, 2]) { const x = v.getUint16(T + o + k); if (!(x & 0x8000)) todo.push(x); } }
  let p = T + last + 4; const up = new Uint8Array(n), row = new Uint8Array(n), px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    if (p + 4 > b.length) throw new Error('cut short'); const type = b[p], len = v.getUint16(p + 2), end = p + len; if (len < 4 || end > b.length || (type !== 0 && type !== 2)) throw new Error('damaged picture'); let q = p + 4, i = 1; row.fill(0); row[0] = b[p + 1];
    if (type) while (i < n && q + 1 < end) { const run = b[q] === 1, k = Math.min(n - i, b[q + 1] + 1); if (run) { row.fill(b[q + 2], i, i + k); q += 3; } else { row.set(b.subarray(q + 2, q + 2 + k), i); q += 3 + b[q + 1]; } i += k; }
    else for (let o = 0; q < end && i < n; q++) for (let bit = 7; bit >= 0 && i < n; bit--) { const x = v.getUint16(T + o + (b[q] >> bit & 1) * 2); if (x & 0x8000) { row[i++] = x; o = 0; } else o = x; }
    for (let x = 0, s = 0; x < n; x++) { s = s + row[x] & 255; up[x] += s; }
    for (let x = 0, o = y * n; x < w; x++, o += 4) { px[o] = up[w + x]; px[o + 1] = up[2 * w + x]; px[o + 2] = up[3 * w + x]; px[o + 3] = 255; } p = end + (len & 1);
  }
  let more = false; for (let c = v.getUint32(0x34), i = 0; i < 500 && c >= p - 4 && c + 8 <= b.length; i++) { const size = v.getUint32(c); if (size < 8) break; if (!/^(PCOL|WRAP|FSKT|RULR|GUID|ANNO|NOTE|MOSA)$/.test(ascii(b, c + 4, 4))) more = true; c += size; }
  return { view: { kind: 'image', w, h, rgba: px }, facts: { Dimensions: `${w} × ${h}`, Shown: more ? 'the canvas, without anything floating on it' : undefined } };
}
