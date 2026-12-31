import { inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

/** LZO1X, the raw stream with its end mark. */
export function lzo(b: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size); let i = 0, o = 0, lits = 0, t: number;
  const more = (base: number) => { let n = base; for (;;) { if (i >= b.length) throw new Error('cut short'); const c = b[i++]; if (c) return n + c; n += 255; if (n > size + 512) throw new Error('bad run'); } };
  const copy = (n: number) => { if (i + n > b.length || o + n > size) throw new Error('cut short'); out.set(b.subarray(i, i + n), o); i += n; o += n; };
  const back = (d: number, n: number) => { let p = o - d; if (p < 0 || o + n > size) throw new Error('bad distance'); while (n--) out[o++] = out[p++]; };
  if (b[0] > 17) { t = b[i++] - 17; copy(t); lits = t < 4 ? t : 4; }
  while (i < b.length) {
    t = b[i++]; let keep = t & 3;
    if (t < 16) {
      if (lits === 0) { copy(t ? t + 3 : more(18)); lits = 4; continue; }
      const d = (b[i++] << 2) + (t >> 2); if (lits === 4) back(d + 2049, 3); else back(d + 1, 2);
    } else if (t >= 64) back((b[i++] << 3) + (t >> 2 & 7) + 1, (t >> 5) + 1);
    else if (t >= 32) { const n = t & 31 ? (t & 31) + 2 : more(33), v = b[i] | b[i + 1] << 8; i += 2; keep = v & 3; back((v >> 2) + 1, n); }
    else { const n = t & 7 ? (t & 7) + 2 : more(9), v = b[i] | b[i + 1] << 8; i += 2; keep = v & 3; const d = ((t & 8) << 11) + (v >> 2); if (!d) break; back(d + 16384, n); }
    if (keep) copy(keep); lits = keep;
  }
  if (o !== size) throw new Error('wrong size'); return out;
}

/** Apple's LZ4 frame: blocks that lean on everything before them. */
export function lz4(b: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size), v = new DataView(b.buffer, b.byteOffset, b.length); let i = 0, o = 0;
  while (i + 4 <= b.length) {
    const tag = v.getUint32(i, true); i += 4; if (tag === 0x24347662) break;
    if (tag === 0x2d347662) { const n = v.getUint32(i, true); i += v.getUint32(i + 4, true) === n ? 8 : 4; out.set(b.subarray(i, i + n), o); i += n; o += n; continue; }
    if (tag !== 0x31347662) throw new Error('not LZ4'); const n = v.getUint32(i, true), stop = i + 8 + v.getUint32(i + 4, true), full = o + n; i += 8; if (full > size || stop > b.length) throw new Error('cut short');
    while (i < stop) {
      const t = b[i++]; let l = t >> 4, m = t & 15; if (l === 15) { let c; do { c = b[i++]; l += c; } while (c === 255); }
      if (i + l > stop || o + l > full) throw new Error('cut short'); out.set(b.subarray(i, i + l), o); i += l; o += l; if (i >= stop) break;
      const d = b[i] | b[i + 1] << 8; i += 2; if (m === 15) { let c; do { c = b[i++]; m += c; } while (c === 255); } m += 4;
      let p = o - d; if (!d || p < 0 || o + m > full) throw new Error('bad distance'); while (m--) out[o++] = out[p++];
    }
    i = stop; if (o !== full) throw new Error('cut short');
  }
  if (o !== size) throw new Error('wrong size'); return out;
}

/** PNG to RGBA for 8-bit grey, RGB and RGBA without interlace: what these programs write. */
export async function png(b: Bytes): Promise<{ w: number; h: number; px: Uint8Array }> {
  const v = new DataView(b.buffer, b.byteOffset, b.length); if (v.getUint32(0) !== 0x89504e47) throw new Error('not a PNG'); const w = v.getUint32(16), h = v.getUint32(20), kind = b[25], n = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[kind];
  if (b[24] !== 8 || !n || b[28] || w * h > 2e8) throw new Error('unusual PNG'); const parts: Bytes[] = []; let p = 8, all = 0;
  while (p + 12 <= b.length) { const l = v.getUint32(p); if (v.getUint32(p + 4) === 0x49444154) { parts.push(b.subarray(p + 8, p + 8 + l)); all += l; } p += l + 12; }
  const z = new Uint8Array(all); all = 0; for (const x of parts) { z.set(x, all); all += x.length; }
  const d = await inflate(z, 'deflate', (w * n + 1) * h + 1), s = w * n, px = new Uint8Array(w * h * 4); if (d.length < (s + 1) * h) throw new Error('cut short');
  for (let y = 0; y < h; y++) {
    const at = y * (s + 1), f = d[at], r = at + 1, u = r - s - 1;
    if (f) for (let x = 0; x < s; x++) { const a = x >= n ? d[r + x - n] : 0, c = y ? d[u + x] : 0, e = x >= n && y ? d[u + x - n] : 0; let g = a; if (f === 2) g = c; else if (f === 3) g = a + c >> 1; else if (f === 4) { const q = a + c - e, i = Math.abs(q - a), j = Math.abs(q - c), k = Math.abs(q - e); g = i <= j && i <= k ? a : j <= k ? c : e; } d[r + x] += g; }
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) { const i = r + x * n; if (n > 2) { px[o] = d[i]; px[o + 1] = d[i + 1]; px[o + 2] = d[i + 2]; px[o + 3] = n === 4 ? d[i + 3] : 255; } else { px[o] = px[o + 1] = px[o + 2] = d[i]; px[o + 3] = n === 2 ? d[i + 1] : 255; } }
  }
  return { w, h, px };
}
export const isPng = (b: Bytes, i = 0) => b[i] === 0x89 && b[i + 1] === 0x50 && b[i + 2] === 0x4e && b[i + 3] === 0x47;

/** Snappy, one raw block. */
export function snappy(b: Bytes, size: number): Uint8Array {
  let i = 0, o = 0, n = 0; for (let s = 0; s < 35; s += 7) { const c = b[i++]; n += (c & 127) * 2 ** s; if (!(c & 128)) break; } if (!(n <= size)) throw new Error('damaged data'); const out = new Uint8Array(n);
  while (o < n) {
    if (i >= b.length) throw new Error('cut short'); const c = b[i++], k = c & 3; let len: number, off: number;
    if (!k) { len = c >> 2; if (len > 59) { const w = len - 59; len = 0; for (let j = 0; j < w; j++) len += b[i++] * 2 ** (8 * j); } len++; if (!(i + len <= b.length && o + len <= n)) throw new Error('damaged data'); out.set(b.subarray(i, i + len), o); i += len; o += len; continue; }
    if (k === 1) { len = (c >> 2 & 7) + 4; off = (c >> 5) << 8 | b[i++]; } else { len = (c >> 2) + 1; off = b[i] | b[i + 1] << 8; i += 2; if (k === 3) { off += (b[i] | b[i + 1] << 8) * 65536; i += 2; } }
    if (!(off > 0 && off <= o && o + len <= n)) throw new Error('damaged data'); for (; len--; o++) out[o] = out[o - off];
  } return out;
}
/** FastLZ, both levels. */
export function fastlz(b: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size), two = b[0] >> 5 === 1; let i = 0, o = 0, first = true;
  while (i < b.length) {
    const c = first ? b[i++] & 31 : b[i++]; first = false; if (c < 32) { const n = c + 1; if (i + n > b.length || o + n > size) throw new Error('damaged data'); out.set(b.subarray(i, i + n), o); i += n; o += n; continue; }
    let n = c >> 5, off = (c & 31) << 8; if (n === 7) { let x: number; do { x = b[i++] ?? 0; n += x; } while (two && x === 255); } const l = b[i++] ?? 0; off += l; if (two && l === 255 && (c & 31) === 31) { off = 8191 + (b[i] << 8 | b[i + 1]); i += 2; } n += 2; off += 1;
    if (!(off <= o && o + n <= size)) throw new Error('damaged data'); for (; n--; o++) out[o] = out[o - off];
  } return out.subarray(0, o);
}
