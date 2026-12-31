import { gunzipSync, unzlibSync } from 'fflate';
import { Reader, ascii, concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export interface Pixels { w: number; h: number; rgba: Uint8Array }
const u8 = (b: Bytes) => b as Uint8Array<ArrayBuffer>;
export const isPng = (b: Bytes) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
export const gunzip = (b: Bytes) => gunzipSync(u8(b)) as Uint8Array;

export function* pngChunks(b: Bytes) { const r = new Reader(b, false, 8); while (r.left >= 12) { const n = r.u32(), type = r.str(4); if (n > r.left) return; yield { type, data: r.bytes(n) }; r.skip(4); } }
/** Text notes inside a PNG, packed or not. */
export function pngText(b: Bytes): Record<string, string> {
  const o: Record<string, string> = {}, dec = new TextDecoder(); for (const { type, data } of pngChunks(b)) { if (!/^(tEXt|zTXt|iTXt)$/.test(type)) continue; const z = data.indexOf(0), k = ascii(data, 0, z); try { if (type === 'tEXt') o[k] = dec.decode(data.subarray(z + 1)); else if (type === 'zTXt') o[k] = dec.decode(unzlibSync(u8(data.subarray(z + 2)))); else { const a = data.indexOf(0, z + 3), c = data.indexOf(0, a + 1), t = data.subarray(c + 1); o[k] = dec.decode(data[z + 1] ? unzlibSync(u8(t)) : t); } } catch { /* skip a damaged note */ } } return o;
}

const undo = (d: Uint8Array, at: number, stride: number, rows: number, bpp: number) => {
  for (let y = 0; y < rows; y++) { const f = d[at + y * (stride + 1)], o = at + y * (stride + 1) + 1, up = y ? o - stride - 1 : -1;
    if (f === 1) for (let i = bpp; i < stride; i++) d[o + i] += d[o + i - bpp]; else if (f === 2) { if (up >= 0) for (let i = 0; i < stride; i++) d[o + i] += d[up + i]; }
    else if (f === 3) for (let i = 0; i < stride; i++) d[o + i] += (i >= bpp ? d[o + i - bpp] : 0) + (up >= 0 ? d[up + i] : 0) >> 1;
    else if (f === 4) for (let i = 0; i < stride; i++) { const a = i >= bpp ? d[o + i - bpp] : 0, b = up >= 0 ? d[up + i] : 0, c = i >= bpp && up >= 0 ? d[up + i - bpp] : 0, p = a + b - c, x = Math.abs(p - a), z = Math.abs(p - b), q = Math.abs(p - c); d[o + i] += x <= z && x <= q ? a : z <= q ? b : c; } }
};
/** Pixels of a PNG, for pictures that still have to be mixed. */
export function png(b: Bytes, maxPixels = 2.2e8): Pixels {
  if (!isPng(b)) throw new Error('not a PNG'); const idat: Bytes[] = []; let pal: Bytes | undefined, tr: Bytes | undefined, hd: Bytes | undefined; for (const { type, data } of pngChunks(b)) { if (type === 'IHDR') hd = data; if (type === 'PLTE') pal = data; if (type === 'tRNS') tr = data; if (type === 'IDAT') idat.push(data); }
  const r = new Reader(hd ?? new Uint8Array(), false), w = r.u32(), h = r.u32(), depth = r.u8(), ct = r.u8(); r.skip(2); const lace = r.u8(), ch = [1, 0, 3, 1, 2, 0, 4][ct]; if (!w || !h || w * h > maxPixels || !ch || ![1, 2, 4, 8, 16].includes(depth)) throw new Error('bad PNG');
  const passes = lace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]], bpp = Math.max(1, ch * depth >> 3), rgba = new Uint8Array(w * h * 4); let need = 0;
  const parts = passes.map(([x, y, dx, dy]) => { const pw = Math.ceil((w - x) / dx), ph = Math.ceil((h - y) / dy), stride = Math.ceil(pw * ch * depth / 8), at = need; if (pw > 0 && ph > 0) need += (stride + 1) * ph; return { x, y, dx, dy, pw, ph, stride, at }; });
  const d = new Uint8Array(need); unzlibSync(u8(concat(idat)), { out: d }); const max = (1 << depth) - 1, key = tr && ct !== 3 ? Array.from({ length: ch }, (_, i) => tr![i * 2] << 8 | tr![i * 2 + 1]) : null;
  for (const p of parts) { if (p.pw <= 0 || p.ph <= 0) continue; undo(d, p.at, p.stride, p.ph, bpp);
    for (let y = 0; y < p.ph; y++) { const row = p.at + y * (p.stride + 1) + 1; for (let x = 0; x < p.pw; x++) {
      const o = ((p.y + y * p.dy) * w + p.x + x * p.dx) * 4, i = x * ch, raw = (k: number) => depth === 8 ? d[row + i + k] : depth === 16 ? d[row + (i + k) * 2] << 8 | d[row + (i + k) * 2 + 1] : d[row + (i * depth >> 3)] >> 8 - depth - (i * depth & 7) & max, v = (k: number) => depth === 8 ? d[row + i + k] : depth === 16 ? d[row + (i + k) * 2] : raw(k) * 255 / max;
      if (ct === 3) { const q = raw(0); rgba[o] = pal?.[q * 3] ?? 0; rgba[o + 1] = pal?.[q * 3 + 1] ?? 0; rgba[o + 2] = pal?.[q * 3 + 2] ?? 0; rgba[o + 3] = tr?.[q] ?? 255; continue; }
      if (ch < 3) { rgba[o] = rgba[o + 1] = rgba[o + 2] = v(0); rgba[o + 3] = ch === 2 ? v(1) : 255; } else { rgba[o] = v(0); rgba[o + 1] = v(1); rgba[o + 2] = v(2); rgba[o + 3] = ch === 4 ? v(3) : 255; } if (key && key.every((q, k) => raw(k) === q)) rgba[o + 3] = 0;
    } } }
  return { w, h, rgba };
}

/** The TIFF that macOS writes: strips, 8 or 16 bits, plain, LZW, PackBits or deflate. */
export function tiff(b: Bytes): Pixels {
  const r = new Reader(b, b[0] === 0x49), t = new Map<number, number[]>(); r.seek(4); r.seek(r.u32()); const n = r.u16(); for (let i = 0, p = r.pos; i < n; i++, p += 12) { r.seek(p); const id = r.u16(), ty = r.u16(), c = r.u32(), s = ty === 3 ? 2 : ty === 4 ? 4 : 1; if (c > 1e6) continue; if (c * s > 4) r.seek(r.u32()); t.set(id, Array.from({ length: c }, () => s === 2 ? r.u16() : s === 4 ? r.u32() : r.u8())); }
  const g = (id: number, d = 0) => t.get(id)?.[0] ?? d, w = g(256), h = g(257), depth = g(258, 1), pack = g(259, 1), ph = g(262), ch = g(277, 1), rows = Math.min(h, g(278, h)), pred = g(317, 1), S = depth >> 3, off = t.get(273) ?? [], cnt = t.get(279) ?? [], pre = g(338) === 1; if (!w || !h || w * h > 2.2e8 || (depth !== 8 && depth !== 16) || (ph !== 1 && ph !== 2) || g(284, 1) !== 1 || ch < (ph === 2 ? 3 : 1)) throw new Error('a TIFF kind not read here');
  const rgba = new Uint8Array(w * h * 4), stride = w * ch * S, hi = S === 2 && r.le ? 1 : 0;
  off.forEach((at, k) => { const y0 = k * rows, nr = Math.min(rows, h - y0); if (nr <= 0) return; const src = b.subarray(at, at + (cnt[k] ?? 0)), len = stride * nr; let d = new Uint8Array(len);
    if (pack === 1) d.set(src.subarray(0, len)); else if (pack === 8 || pack === 32946) unzlibSync(u8(src), { out: d }); else if (pack === 32773) { for (let i = 0, o = 0; i < src.length && o < len;) { const c = src[i++]; if (c < 128) for (let j = 0; j <= c && o < len; j++) d[o++] = src[i++]; else if (c > 128) { const v = src[i++]; for (let j = 0; j < 257 - c && o < len; j++) d[o++] = v; } } } else if (pack === 5) d = lzw(src, len); else throw new Error('a TIFF packing not read here');
    for (let y = 0; y < nr; y++) { const row = y * stride; if (pred === 2) for (let i = ch * S; i < stride; i += S) if (S === 1) d[row + i] += d[row + i - ch]; else { const j = row + i, q = j - ch * 2, v = (d[j + hi] << 8 | d[j + 1 - hi]) + (d[q + hi] << 8 | d[q + 1 - hi]); d[j + hi] = v >> 8; d[j + 1 - hi] = v; }
      for (let x = 0; x < w; x++) { const i = row + x * ch * S + hi, o = ((y0 + y) * w + x) * 4, a = ph === 2 ? 3 : 1, al = ch > a ? d[i + a * S] : 255, un = pre && al && al < 255 ? 255 / al : 1; for (let c = 0; c < 3; c++) rgba[o + c] = Math.min(255, d[i + (ph === 2 ? c * S : 0)] * un); rgba[o + 3] = al; } } });
  return { w, h, rgba };
}
function lzw(s: Bytes, len: number) { const d = new Uint8Array(len), at = new Uint32Array(4097), ln = new Uint16Array(4097); let o = 0, bits = 0, acc = 0, size = 9, next = 258, prev = -1, i = 0; while (o < len) { while (bits < size) { if (i >= s.length) return d; acc = (acc << 8 | s[i++]) >>> 0 & 0xffffff; bits += 8; } const c = acc >>> bits - size & (1 << size) - 1; bits -= size; if (c === 256) { size = 9; next = 258; prev = -1; continue; } if (c === 257) break; const start = o; if (c < 256) d[o++] = c; else if (c < next && prev >= 0) for (let k = 0, p = at[c]; k < ln[c] && o < len; k++) d[o++] = d[p++]; else throw new Error('damaged LZW'); if (prev >= 0 && next < 4096) { at[next] = prev; ln[next] = start - prev + 1; next++; } prev = start; if (next + 1 >= 1 << size && size < 12) size++; } return d; }
