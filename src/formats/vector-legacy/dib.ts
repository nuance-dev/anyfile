// Windows bitmaps without their file header, as they sit inside metafiles, clipboards and Corel files.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import type { Pix } from './pen.ts';

const room = (w: number, h: number) => { if (!(w > 0 && h > 0 && w * h <= 6e7)) throw new Error('picture size'); };
/** bits: when the pixels are somewhere else in the file. pal: colours for files that only point into a palette. */
export function dib(b: Bytes, bits?: Bytes, pal?: number[][], byIndex = false): Pix {
  const r = new Reader(b), hs = r.u32(); let w = 0, h = 0, bpp = 0, comp = 0, used = 0, ps = 4, mr = 0, mg = 0, mb = 0, ma = 0;
  if (hs === 12) { w = r.u16(); h = r.i16(); r.skip(2); bpp = r.u16(); ps = 3; } else { if (hs < 40 || hs > 1000) throw new Error('not a bitmap'); w = r.i32(); h = r.i32(); r.skip(2); bpp = r.u16(); comp = r.u32(); r.skip(12); used = r.u32(); r.skip(4); if (hs >= 52) { mr = r.u32(); mg = r.u32(); mb = r.u32(); if (hs >= 56) ma = r.u32(); } }
  const up = h > 0; h = Math.abs(h); room(w, h); r.seek(hs); if (comp === 3 && hs === 40) { mr = r.u32(); mg = r.u32(); mb = r.u32(); }
  const n = bpp <= 8 ? Math.min(used || 1 << bpp, 1 << bpp) : used < 4096 ? used : 0, cs: number[][] = []; for (let i = 0; i < n && r.left >= ps; i++) { if (byIndex) { cs.push(pal?.[r.u16()] ?? [i, i, i]); continue; } const B = r.u8(), G = r.u8(), R = r.u8(); if (ps === 4) r.skip(1); if (bpp <= 8) cs.push([R, G, B]); }
  const d = bits ?? b.subarray(r.pos); if (comp === 4 || comp === 5) return { w, h, blob: { type: comp === 4 ? 'image/jpeg' : 'image/png', data: d } };
  const out = new Uint8ClampedArray(w * h * 4); let x = 0, y = 0; const put = (x: number, y: number, R: number, G: number, B: number, A = 255) => { const o = ((up ? h - 1 - y : y) * w + x) * 4; out[o] = R; out[o + 1] = G; out[o + 2] = B; out[o + 3] = A; };
  if (comp === 1 || comp === 2) {
    let p = 0; const dot = (i: number) => { if (x < w && y < h) { const c = cs[i] ?? [0, 0, 0]; put(x, y, c[0], c[1], c[2]); } x++; };
    for (let i = 0; i < w * h; i++) { const c = cs[0] ?? [0, 0, 0]; out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255; }
    while (p + 1 < d.length && y < h) { const c = d[p++], v = d[p++]; if (c) { for (let i = 0; i < c; i++) dot(comp === 1 ? v : i & 1 ? v & 15 : v >> 4); } else if (v === 0) { x = 0; y++; } else if (v === 1) break; else if (v === 2) { x += d[p++]; y += d[p++]; } else { for (let i = 0; i < v; i++) dot(comp === 1 ? d[p + i] : i & 1 ? d[p + (i >> 1)] & 15 : d[p + (i >> 1)] >> 4); p += (comp === 1 ? v + 1 : ((v + 1) >> 1) + 1) & ~1; } }
    return { w, h, rgba: out };
  }
  const row = Math.ceil(w * bpp / 32) * 4; if (row * h > d.length + row) h = Math.max(1, h); let alpha = false;
  const ch = (m: number) => { if (!m) return { s: 0, k: 0, m: 0 }; m >>>= 0; let s = 0; while (!(m >>> s & 1)) s++; return { s, m, k: 255 / (m >>> s) }; };
  if (bpp === 16 && !mr) { mr = 0x7c00; mg = 0x3e0; mb = 0x1f; } if (bpp === 32 && (!mr || comp !== 3)) { mr = 0xff0000; mg = 0xff00; mb = 0xff; ma = 0xff000000; } const R = ch(mr), G = ch(mg), B = ch(mb), A = ch(ma);
  for (y = 0; y < h; y++) { const p = y * row; if (p + 1 > d.length) break; for (x = 0; x < w; x++) {
    if (bpp <= 8) { const v = bpp === 8 ? d[p + x] : bpp === 4 ? x & 1 ? d[p + (x >> 1)] & 15 : d[p + (x >> 1)] >> 4 : bpp === 1 ? d[p + (x >> 3)] >> (7 - (x & 7)) & 1 : 0, c = cs[v] ?? [0, 0, 0]; put(x, y, c[0], c[1], c[2]); }
    else if (bpp === 24) put(x, y, d[p + x * 3 + 2], d[p + x * 3 + 1], d[p + x * 3]);
    else { const v = bpp === 16 ? d[p + x * 2] | d[p + x * 2 + 1] << 8 : (d[p + x * 4] | d[p + x * 4 + 1] << 8 | d[p + x * 4 + 2] << 16 | d[p + x * 4 + 3] << 24) >>> 0, a = A.m ? ((v & A.m) >>> A.s) * A.k : 255; if (a) alpha = true; put(x, y, ((v & R.m) >>> R.s) * R.k, ((v & G.m) >>> G.s) * G.k, ((v & B.m) >>> B.s) * B.k, a); }
  } }
  if (bpp > 8 && A.m && !alpha) for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { w, h, rgba: out };
}
/** The old device bitmap: one plane, rows on even bytes. */
export function ddb(w: number, h: number, bpp: number, row: number, d: Bytes, fg = [0, 0, 0], bg = [255, 255, 255]): Pix {
  room(w, h); const out = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, p = y * row; let c = [0, 0, 0]; if (bpp === 1) c = d[p + (x >> 3)] >> (7 - (x & 7)) & 1 ? bg : fg; else if (bpp === 24) c = [d[p + x * 3 + 2], d[p + x * 3 + 1], d[p + x * 3]]; else if (bpp === 32) c = [d[p + x * 4 + 2], d[p + x * 4 + 1], d[p + x * 4]]; else if (bpp === 16) { const v = d[p + x * 2] | d[p + x * 2 + 1] << 8; c = [(v >> 10 & 31) * 8.2, (v >> 5 & 31) * 8.2, (v & 31) * 8.2]; } else if (bpp === 8) c = [d[p + x], d[p + x], d[p + x]]; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; }
  return { w, h, rgba: out };
}
