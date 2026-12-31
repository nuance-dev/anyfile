import { ascii } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { jpeg } from './jpg.ts';
import { area, canvas, need, paint, w16, w32, type Img } from './px.ts';

/** The Macintosh system palettes, by depth. */
export function macpal(bits: number): Uint8Array {
  const p = new Uint8Array(768), n = 1 << bits; if (bits === 1) { p.set([255, 255, 255, 0, 0, 0]); return p; } if (bits === 2) { p.set([255, 255, 255, 172, 172, 172, 85, 85, 85, 0, 0, 0]); return p; }
  if (bits === 4) { p.set([255, 255, 255, 252, 243, 5, 255, 100, 2, 221, 8, 6, 242, 8, 132, 70, 0, 165, 0, 0, 212, 2, 171, 234, 31, 183, 20, 0, 100, 17, 86, 44, 5, 144, 113, 58, 192, 192, 192, 128, 128, 128, 64, 64, 64, 0, 0, 0]); return p; } void n;
  let k = 0; for (let i = 0; i < 215; i++) { p[k++] = 255 - 51 * (i / 36 | 0); p[k++] = 255 - 51 * ((i / 6 | 0) % 6); p[k++] = 255 - 51 * (i % 6); } const r = [238, 221, 187, 170, 136, 119, 85, 68, 34, 17]; for (let c = 0; c < 4; c++) for (const v of r) { if (c === 3) { p[k] = p[k + 1] = p[k + 2] = v; } else p[k + c] = v; k += 3; } return p;
}
export interface Desc { codec: string; w: number; h: number; depth: number; pal?: Uint8Array; name: string }
export function describe(b: Bytes, p: number): Desc {
  const d: Desc = { codec: ascii(b, p + 4, 4), w: w16(b, p + 32), h: w16(b, p + 34), depth: w16(b, p + 82), name: ascii(b, p + 51, Math.min(31, b[p + 50])) }, id = w16(b, p + 84), g = d.depth > 32; const bpp = d.depth & 31;
  if (bpp <= 8 && bpp) { if (g) { d.pal = new Uint8Array(768); const n = 1 << bpp; for (let i = 0; i < n; i++) d.pal.fill(255 - i * 255 / (n - 1), i * 3, i * 3 + 3); } else if (id === 0) { d.pal = new Uint8Array(768); const n = w16(b, p + 92); for (let i = 0; i <= n && i < 256; i++) { const q = p + 94 + i * 8; for (let c = 0; c < 3; c++) d.pal[i * 3 + c] = b[q + 2 + c * 2]; } } else d.pal = macpal(bpp); } return d;
}
/** One still, decoded by the codecs QuickTime shipped with. Null when it should go to the browser as it is. */
export async function still(d: Desc, b: Bytes): Promise<Img> {
  const { w, h } = d, bpp = d.depth & 31 || (d.depth === 32 ? 32 : 8); area(w, h);
  if (d.codec === 'jpeg' || d.codec === 'mjpa') return jpeg(b);
  if (d.codec === 'raw ') { const s0 = Math.ceil(w * bpp / 8), s = s0 + (s0 & 1), st = b.length >= s * h ? s : s0; need(b, 0, st * h); return px(b, 0, st, bpp, w, h, d.pal); }
  if (d.codec === 'rle ') return anim(d, b, bpp);
  if (d.codec === 'yuv2' || d.codec === '2vuy') { const i = canvas(w, h), s = (w + 1 >> 1) * 4, o = d.codec === 'yuv2'; need(b, 0, s * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * s + (x >> 1) * 4, Y = b[p + (x & 1) * 2 + (o ? 0 : 1)], u = o ? (b[p + 1] << 24 >> 24) : b[p] - 128, v = o ? (b[p + 3] << 24 >> 24) : b[p + 2] - 128, k = o ? Y : (Y - 16) * 1.164; const q = (y * w + x) * 4, cl = (t: number) => Math.max(0, Math.min(255, t)); i.rgba[q] = cl(k + 1.402 * v); i.rgba[q + 1] = cl(k - .344 * u - .714 * v); i.rgba[q + 2] = cl(k + 1.772 * u); i.rgba[q + 3] = 255; } return i; }
  if (d.codec === '8BPS') { const n = bpp >> 3, i = canvas(w, h); let p = h * 2 * n; for (let c = 0; c < n; c++) for (let y = 0; y < h; y++) { const e = p + w16(b, (c * h + y) * 2); let x = 0; while (p < e && x < w) { const k = b[p++]; if (k < 128) for (let q = 0; q <= k && x < w; q++) i.rgba[(y * w + x++) * 4 + c] = b[p++]; else if (k > 128) { for (let q = 0; q < 257 - k && x < w; q++) i.rgba[(y * w + x++) * 4 + c] = b[p]; p++; } } p = e; } if (n < 4) for (let q = 3; q < w * h * 4; q += 4) i.rgba[q] = 255; if (n === 1 && d.pal) return paint(w, h, i.rgba.filter((_, q) => !(q & 3)), d.pal); return i; }
  if (d.codec === 'rpza') return rpza(w, h, b); if (d.codec === 'smc ') return smc(w, h, b, d.pal ?? macpal(8));
  throw new Error(`a kind of still (${d.codec.trim()}) that cannot be read yet`);
}
export function px(b: Bytes, at: number, s: number, bpp: number, w: number, h: number, pal?: Uint8Array): Img {
  const i = canvas(w, h), o = i.rgba; for (let y = 0, q = 0; y < h; y++) for (let x = 0, r = at + y * s; x < w; x++, q += 4) { o[q + 3] = 255; if (bpp <= 8) { const c = (b[r + (x * bpp >> 3)] >> (8 - bpp - x * bpp % 8) & (1 << bpp) - 1) * 3; o[q] = pal![c]; o[q + 1] = pal![c + 1]; o[q + 2] = pal![c + 2]; } else if (bpp === 16) rgb5(o, q, w16(b, r + x * 2)); else { const p = r + x * (bpp >> 3) + (bpp === 32 ? 1 : 0); o[q] = b[p]; o[q + 1] = b[p + 1]; o[q + 2] = b[p + 2]; } } return i;
}
export function rgb5(o: Uint8Array, q: number, v: number) { const r = v >> 10 & 31, g = v >> 5 & 31, l = v & 31; o[q] = r << 3 | r >> 2; o[q + 1] = g << 3 | g >> 2; o[q + 2] = l << 3 | l >> 2; o[q + 3] = 255; }
function anim(d: Desc, b: Bytes, bpp: number): Img {
  const { w, h } = d, unit = bpp === 1 ? 2 : bpp < 16 ? 4 : bpp >> 3, per = bpp < 16 ? unit * 8 / bpp : 1, i = canvas(w, h), o = i.rgba; let p = 4, y = 0, n = h; const hd = w16(b, p); p += 2; if (hd & 8) { y = w16(b, p); n = w16(b, p + 4); p += 8; }
  const put = (x: number, at: number) => { if (y >= h) return; for (let k = 0; k < per && x + k < w; k++) { const q = (y * w + x + k) * 4; if (bpp < 16) { const c = (b[at + (k * bpp >> 3)] >> (8 - bpp - k * bpp % 8) & (1 << bpp) - 1) * 3; o[q] = d.pal![c]; o[q + 1] = d.pal![c + 1]; o[q + 2] = d.pal![c + 2]; o[q + 3] = 255; } else if (bpp === 16) rgb5(o, q, w16(b, at)); else { const z = at + (bpp === 32 ? 1 : 0); o[q] = b[z]; o[q + 1] = b[z + 1]; o[q + 2] = b[z + 2]; o[q + 3] = 255; } } };
  for (let r = 0; r < n && p < b.length; r++, y++) { let x = (b[p++] - 1) * per; if (bpp === 1) x &= 0x7ff; while (p < b.length) { const c = b[p++] << 24 >> 24; if (c === 0) x += (b[p++] - 1) * per; else if (c === -1) break; else if (c > 0) for (let k = 0; k < c; k++) { put(x, p); p += unit; x += per; } else { for (let k = 0; k < -c; k++) { put(x, p); x += per; } p += unit; } if (x > w * 2 + 512) throw new Error('damaged'); } } return i;
}
function rpza(w: number, h: number, b: Bytes): Img {
  const i = canvas(w, h), bw = w + 3 >> 2, total = bw * (h + 3 >> 2); let p = 4, k = 0; const set = (x: number, y: number, v: number) => { if (x < w && y < h) rgb5(i.rgba, (y * w + x) * 4, v); };
  while (p < b.length && k < total) { let op = b[p], n = (op & 31) + 1; const X = () => k % bw * 4, Y = () => Math.floor(k / bw) * 4; if (!(op & 128)) { const c = [w16(b, p), 0, 0, 0]; if (b[p + 2] & 128) { c[3] = c[0]; c[0] = w16(b, p + 2); p += 4; four(c); n = 1; } else { for (let q = 0; q < 16; q++) set(X() + q % 4, Y() + (q >> 2), w16(b, p + q * 2)); p += 32; k++; } continue; }
    p++; op &= 0xe0; if (op === 0x80) k += n; else if (op === 0xa0) { const c = w16(b, p); p += 2; while (n-- && k < total) { for (let q = 0; q < 16; q++) set(X() + q % 4, Y() + (q >> 2), c); k++; } } else if (op === 0xc0) { const c = [w16(b, p + 2), 0, 0, w16(b, p)]; p += 4; while (n-- && k < total) four(c); } else throw new Error('damaged');
    function four(c: number[]) { for (let s = 0; s < 15; s += 5) { const a = c[0] >> s & 31, z = c[3] >> s & 31; c[1] = c[1] & ~(31 << s) | (11 * z + 21 * a >> 5) << s; c[2] = c[2] & ~(31 << s) | (21 * z + 11 * a >> 5) << s; } for (let y = 0; y < 4; y++) { const v = b[p++]; for (let x = 0; x < 4; x++) set(X() + x, Y() + y, c[v >> (6 - x * 2) & 3]); } k++; } }
  return i;
}
function smc(w: number, h: number, b: Bytes, pal: Uint8Array): Img {
  const idx = new Uint8Array(area(w, h)), bw = w + 3 >> 2, total = bw * (h + 3 >> 2), c2: number[][] = [], c4: number[][] = [], c8: number[][] = []; let p = 4, k = 0; const at = (j: number, q: number) => (Math.floor(j / bw) * 4 + (q >> 2)) * w + j % bw * 4 + (q & 3), put = (q: number, v: number) => { const x = k % bw * 4 + (q & 3), y = Math.floor(k / bw) * 4 + (q >> 2); if (x < w && y < h) idx[y * w + x] = v; };
  const copy = (from: number) => { for (let q = 0; q < 16; q++) put(q, idx[at(from, q)]); k++; }; let n2 = 0, n4 = 0, n8 = 0;
  while (p < b.length && k < total) { const op = b[p++], lo = (op & 15) + 1; let n = op & 16 ? b[p++] + 1 : lo; switch (op >> 5) { case 0: k += n; break; case 1: while (n-- && k < total) copy(k - 1); break; case 2: n *= 2; while (n-- && k < total) copy(k - 2); break; case 3: { const v = b[p++]; while (n-- && k < total) { for (let q = 0; q < 16; q++) put(q, v); k++; } break; }
    case 4: { n = lo; let c: number[]; if (op & 16) c = c2[b[p++ - 0]]; else { c = [b[p], b[p + 1]]; p += 2; c2[n2++ & 255] = c; } if (op & 16 && !c) throw new Error('damaged'); while (n-- && k < total) { const v = w16(b, p); p += 2; for (let q = 0; q < 16; q++) put(q, c[v >> (15 - q) & 1]); k++; } break; }
    case 5: { n = lo; let c: number[]; if (op & 16) c = c4[b[p++]]; else { c = [...b.subarray(p, p + 4)]; p += 4; c4[n4++ & 255] = c; } if (!c) throw new Error('damaged'); while (n-- && k < total) { const v = w32(b, p); p += 4; for (let q = 0; q < 16; q++) put(q, c[v >>> (30 - q * 2) & 3]); k++; } break; }
    case 6: { n = lo; let c: number[]; if (op & 16) c = c8[b[p++]]; else { c = [...b.subarray(p, p + 8)]; p += 8; c8[n8++ & 255] = c; } if (!c) throw new Error('damaged'); while (n-- && k < total) { const a = w16(b, p), m = w16(b, p + 2), z = w16(b, p + 4); p += 6; const hi = (a >> 4) * 4096 + (m >> 4), low = (z >> 4) * 4096 + ((a & 15) << 8 | (m & 15) << 4 | z & 15); for (let q = 0; q < 8; q++) { put(q, c[hi >> (21 - q * 3) & 7]); put(q + 8, c[low >> (21 - q * 3) & 7]); } k++; } break; }
    default: n = lo; while (n-- && k < total) { for (let q = 0; q < 16; q++) put(q, b[p + q]); p += 16; k++; } } }
  return paint(w, h, idx, pal);
}

/** A single picture in QuickTime's own wrapper. */
export async function qtif({ bytes: b }: Input): Promise<Img | Opened> {
  let d: Desc | undefined, data: Bytes | undefined; for (let p = 0; p + 8 <= b.length;) { const n = w32(b, p) || b.length - p, id = ascii(b, p + 4, 4); if (n < 8) break; if (id === 'idsc') d = describe(b, p + 8); if (id === 'idat') data = b.subarray(p + 8, p + n); p += n; }
  if (!d || !data) throw new Error('parts missing'); const type = d.codec === 'png ' ? 'image/png' : d.codec === 'jpeg' ? 'image/jpeg' : d.codec === 'gif ' ? 'image/gif' : '', facts = { Dimensions: `${d.w} × ${d.h}`, Codec: d.name.trim() || d.codec.trim() }; if (type) return { view: { kind: 'image', w: d.w, h: d.h, blob: { type, data: data.slice() } }, facts }; const i = await still(d, data); i.facts = facts; return i;
}
