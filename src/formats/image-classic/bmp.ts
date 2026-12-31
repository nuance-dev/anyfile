import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, bitmap, inked, room, type Pic } from './pix.ts';
import { fax } from './fax.ts';

const spread = (m: number) => { m >>>= 0; if (!m) return () => 0; let s = 0; while (!(m >>> s & 1)) s++; const x = m >>> s; return (v: number) => Math.round(((v & m) >>> s) / x * 255); };
/** A device independent bitmap: the part of a BMP after its file header, also found in icons, cursors and the clipboard. half: icons store the mask below, so their height is double. */
export function dib(b: Bytes, at: number, bits = 0, half = false): Pic {
  const r = new Reader(b, true, at), hs = r.u32(), old = hs === 12; if (hs < 12 || hs > 300) bad();
  const w = old ? r.u16() : r.i32(); let h = old ? r.u16() : r.i32(); const planes = r.u16(), bpp = r.u16(), two = hs === 64 || (hs === 16) || (hs > 16 && hs < 40); let comp = 0, used = 0; if (hs > 16) { comp = r.u32(); r.skip(12); used = r.u32(); } if (planes > 1 && planes !== bpp) bad();
  const down = h < 0; h = Math.abs(h); if (half) h >>= 1;
  let mask = [0, 0, 0, 0], p = at + hs; if (comp === 3 && two && bpp === 1) comp = 99; if (comp === 4 && two) comp = 24;
  if ((comp === 3 || comp === 6) && !two) { r.seek(at + 40); mask = [r.u32(), r.u32(), r.u32(), hs >= 56 || comp === 6 ? r.u32() : 0]; if (hs === 40) p += comp === 6 ? 16 : 12; } else if (bpp === 16) mask = [0x7c00, 0x3e0, 0x1f, 0]; else if (bpp === 32) mask = [0xff0000, 0xff00, 0xff, 0];
  const esz = old || (two && bpp <= 8 && bits - p === 3 << bpp) ? 3 : 4, most = bits > p ? Math.floor((bits - p) / esz) : 256; let n = bpp <= 8 ? used || 1 << bpp : used; if (n > most || n > 65536) n = most; if (old && bpp <= 8) n = Math.min(1 << bpp, most); if (p + n * esz > b.length) n = 0;
  const P = new Uint8Array(256 * 3); if (bpp <= 8) for (let i = 0; i < Math.min(n, 256); i++) { P[i * 3] = b[p + i * esz + 2]; P[i * 3 + 1] = b[p + i * esz + 1]; P[i * 3 + 2] = b[p + i * esz]; }
  const s0 = bits || p + n * esz, facts = { Colours: comp === 4 || comp === 5 ? undefined : bpp === 1 ? 'Two' : bpp <= 8 ? 1 << bpp : `${bpp}-bit` };
  if ((comp === 4 || comp === 5) && !two) return { w, h, blob: { type: comp === 4 ? 'image/jpeg' : 'image/png', data: b.subarray(s0) }, facts: { Stored: comp === 4 ? 'JPEG inside' : 'PNG inside' } };
  if (comp === 99) { const m = bitmap(w, h); fax(b.subarray(s0), m, { k: 0 }); const o = inked(m).rgba; for (let y = 0; y < h >> 1; y++) { const a = o.slice(y * w * 4, y * w * 4 + w * 4); o.copyWithin(y * w * 4, (h - 1 - y) * w * 4, (h - y) * w * 4); o.set(a, (h - 1 - y) * w * 4); } return { w, h, rgba: o, facts }; }
  const out = room(w, h, b), row = (y: number) => (down ? y : h - 1 - y) * w * 4;
  if (comp === 1 || comp === 2 || comp === 24) { // run lengths, 8, 4 or 24 bits
    let x = 0, y = 0, i = s0; const put = (v: number) => { if (x < w && y < h) { const q = row(y) + x * 4; out[q] = P[v * 3]; out[q + 1] = P[v * 3 + 1]; out[q + 2] = P[v * 3 + 2]; out[q + 3] = 255; } x++; }, rgb = (j: number) => { if (x < w && y < h) { const q = row(y) + x * 4; out[q] = b[j + 2]; out[q + 1] = b[j + 1]; out[q + 2] = b[j]; out[q + 3] = 255; } x++; };
    while (i + 1 < b.length && y < h) {
      const c = b[i++];
      if (c) { if (comp === 24) { for (let k = 0; k < c; k++) rgb(i); i += 3; } else { const v = b[i++]; for (let k = 0; k < c; k++) put(comp === 1 ? v : k & 1 ? v & 15 : v >> 4); } continue; }
      const e = b[i++]; if (e === 0) { x = 0; y++; } else if (e === 1) break; else if (e === 2) { x += b[i++]; y += b[i++]; }
      else if (comp === 24) { for (let k = 0; k < e; k++, i += 3) rgb(i); i += e & 1; } else if (comp === 1) { for (let k = 0; k < e; k++) put(b[i++]); i += e & 1; } else { for (let k = 0; k < e; k++) put(k & 1 ? b[i + (k >> 1)] & 15 : b[i + (k >> 1)] >> 4); i += (e + 3 >> 2) << 1; }
    }
    return { w, h, rgba: out, facts };
  }
  if (comp && comp !== 3 && comp !== 6 && !(comp >= 11 && comp <= 13)) bad(`compression ${comp}`);
  const st = Math.floor((w * bpp + 31) / 32) * 4, f = mask.map(spread), v = r.v; if (s0 + st * h > b.length + st * Math.ceil(h * .9)) bad('cut short');
  const five = bpp === 16 && mask[0] === 0x7c00 && mask[1] === 0x3e0 && !mask[3], full = bpp === 32 && mask[0] === 0xff0000 && mask[1] === 0xff00 && mask[2] === 0xff;
  for (let y = 0; y < h; y++) {
    const s = s0 + y * st; let q = row(y);
    for (let x = 0; x < w; x++, q += 4) {
      if (s + (x + 1) * bpp / 8 > b.length) break; out[q + 3] = 255;
      if (bpp <= 8) { const k = x * bpp, c = b[s + (k >> 3)] >> (8 - bpp - (k & 7)) & (1 << bpp) - 1; out[q] = P[c * 3]; out[q + 1] = P[c * 3 + 1]; out[q + 2] = P[c * 3 + 2]; }
      else if (bpp === 24) { const j = s + x * 3; out[q] = b[j + 2]; out[q + 1] = b[j + 1]; out[q + 2] = b[j]; }
      else if (full) { const j = s + x * 4; out[q] = b[j + 2]; out[q + 1] = b[j + 1]; out[q + 2] = b[j]; if (mask[3]) out[q + 3] = b[j + 3]; else if (half) out[q + 3] = b[j + 3]; }
      else if (five) { const c = v.getUint16(s + x * 2, true); out[q] = (c >> 10 & 31) * 255 / 31 + .5; out[q + 1] = (c >> 5 & 31) * 255 / 31 + .5; out[q + 2] = (c & 31) * 255 / 31 + .5; }
      else if (bpp === 16 || bpp === 32) { const c = bpp === 16 ? v.getUint16(s + x * 2, true) : v.getUint32(s + x * 4, true); out[q] = f[0](c); out[q + 1] = f[1](c); out[q + 2] = f[2](c); if (mask[3]) out[q + 3] = f[3](c); }
      else if (bpp === 64) { const j = s + x * 8, g = (k: number) => { const l = Math.max(0, Math.min(1, v.getInt16(j + k, true) / 8192)); return (l <= .0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - .055) * 255 + .5; }; out[q] = g(4); out[q + 1] = g(2); out[q + 2] = g(0); out[q + 3] = Math.max(0, Math.min(1, v.getInt16(j + 6, true) / 8192)) * 255; }
      else bad(`${bpp} bits`);
    }
  }
  return { w, h, rgba: out, facts };
}
export function bmp(b: Bytes): Pic {
  let r = new Reader(b), at = 0; if (r.str(2) === 'BA') at = 14; r.seek(at); if (r.str(2) !== 'BM') bad('not a bitmap'); r.skip(8); const off = r.u32(); if (off > b.length) bad('cut short');
  return dib(b, at + 14, off);
}
