import type { Bytes } from '../../core/types.ts';

export type Pal = Uint8Array;                                   // rgb triplets
export interface Img { w: number; h: number; rgba: Uint8Array; crisp?: boolean; facts?: Record<string, string | number | undefined> }

export function area(w: number, h: number) { if (!(w > 0 && h > 0) || w > 65535 || h > 65535 || w * h > 150e6) throw new Error(`no picture is ${w} × ${h}`); return w * h; }
export const canvas = (w: number, h: number): Img => ({ w, h, rgba: new Uint8Array(area(w, h) * 4) });
/** Refuses files that are far too short for the picture they claim to hold. */
export function need(b: Bytes, at: number, n: number, slack = 0.5) { if (at < 0 || b.length - at < n * slack) throw new Error('the picture is cut off'); }

/** Packed samples, most significant bits first, to one byte per pixel. */
export function unpack(b: Bytes, at: number, stride: number, bpp: number, w: number, h: number, lsb = false): Uint8Array {
  const out = new Uint8Array(area(w, h)), per = 8 / bpp, m = (1 << bpp) - 1;
  for (let y = 0, o = 0; y < h; y++) { const r = at + y * stride; if (bpp === 8) { out.set(b.subarray(r, Math.max(r, Math.min(r + w, b.length))), o); o += w; continue; } for (let x = 0; x < w; x++) { const s = (x % per) * bpp; out[o++] = b[r + (x / per | 0)] >> (lsb ? s : 8 - bpp - s) & m; } }
  return out;
}
/** Bit planes to one byte per pixel. The first plane is the lowest bit. */
export function planes(b: Bytes, at: number, stride: number, span: number, n: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(area(w, h));
  for (let p = 0; p < n; p++) for (let y = 0, o = 0; y < h; y++) { const r = at + p * span + y * stride; for (let x = 0; x < w; x++, o++) if (b[r + (x >> 3)] >> (7 - (x & 7)) & 1) out[o] |= 1 << p; }
  return out;
}
export function paint(w: number, h: number, idx: Bytes, pal: Pal, crisp = true): Img {
  const i = canvas(w, h), o = i.rgba; for (let k = 0, n = w * h, q = 0; k < n; k++, q += 4) { const c = idx[k] * 3; o[q] = pal[c]; o[q + 1] = pal[c + 1]; o[q + 2] = pal[c + 2]; o[q + 3] = 255; } i.crisp = crisp; return i;
}
/** One bit per pixel. ink: what a set bit means. */
export const bits = (b: Bytes, at: number, stride: number, w: number, h: number, ink: 'black' | 'white' = 'black', lsb = false) => paint(w, h, unpack(b, at, stride, 1, w, h, lsb), ink === 'black' ? WB : BW);
export function gray(w: number, h: number, g: Bytes): Img { const i = canvas(w, h), o = i.rgba; for (let k = 0, q = 0; k < w * h; k++, q += 4) { o[q] = o[q + 1] = o[q + 2] = g[k]; o[q + 3] = 255; } return i; }
/** Interleaved samples. order gives the byte of r, g, b and, if there is one, a. */
export function rgb(b: Bytes, at: number, stride: number, step: number, order: number[], w: number, h: number): Img {
  const i = canvas(w, h), o = i.rgba, [r, g, l, a] = order; for (let y = 0, q = 0; y < h; y++) for (let x = 0, p = at + y * stride; x < w; x++, p += step, q += 4) { o[q] = b[p + r]; o[q + 1] = b[p + g]; o[q + 2] = b[p + l]; o[q + 3] = a === undefined ? 255 : b[p + a]; } return i;
}
export function flip(i: Img): Img { const s = i.w * 4, t = new Uint8Array(s), d = i.rgba; for (let y = 0; y < i.h >> 1; y++) { const a = y * s, b = (i.h - 1 - y) * s; t.set(d.subarray(a, a + s)); d.copyWithin(a, b, b + s); d.set(t, b); } return i; }
/** Old screens had pixels that were not square. Repeats each one sx by sy times so the picture keeps its shape. */
export function shape(i: Img, sx: number, sy: number): Img {
  if (sx === 1 && sy === 1 || i.w * i.h * sx * sy > 60e6) return i; const W = i.w * sx, out = canvas(W, i.h * sy), s = new Uint32Array(i.rgba.buffer, i.rgba.byteOffset, i.w * i.h), d = new Uint32Array(out.rgba.buffer);
  for (let y = 0; y < i.h; y++) { const r = y * sy * W; for (let x = 0; x < i.w; x++) d.fill(s[y * i.w + x], r + x * sx, r + x * sx + sx); for (let k = 1; k < sy; k++) d.copyWithin(r + k * W, r, r + W); }
  out.crisp = i.crisp; out.facts = { Dimensions: `${i.w} × ${i.h}`, ...i.facts }; return out;
}
/** The shape of the common PC screen modes. */
export const screen = (i: Img, w: number, h: number) => h <= 200 ? w <= 320 ? shape(i, 5, 6) : shape(i, 2, 5) : h === 350 || h === 348 ? shape(i, 3, 4) : h === 400 && w === 640 ? shape(i, 5, 6) : i;

const WB = new Uint8Array([255, 255, 255, 0, 0, 0]); export const BW = new Uint8Array([0, 0, 0, 255, 255, 255]);
const hex = (s: string) => new Uint8Array(s.match(/../g)!.map(x => parseInt(x, 16)));
export const PC16 = hex('0000000000aa00aa0000aaaaaa0000aa00aaaa5500aaaaaa5555555555ff55ff5555ffffff5555ff55ffffff55ffffff');
export const EGA64 = Uint8Array.from({ length: 192 }, (_, i) => { const c = i / 3 | 0, k = 2 - i % 3; return (c >> k & 1) * 170 + (c >> (k + 3) & 1) * 85; });
/** The four CGA colour sets, dark and bright, by [set][bright]. */
export const cga = (set: number, bright: boolean, back = 0): Pal => { const l = [back, ...(set === 0 ? [2, 4, 6] : set === 1 ? [3, 5, 7] : [3, 4, 7]).map(c => c + (bright ? 8 : 0))]; return Uint8Array.from(l.flatMap(c => [...PC16.subarray(c * 3, c * 3 + 3)])); };
/** 6-bit palettes of the VGA. Some writers stored 8 bits instead. */
export function vga(b: Bytes, at: number, n: number, eight?: boolean): Pal { const p = new Uint8Array(768); p.set(b.subarray(at, at + n * 3)); if (eight ?? p.some(v => v > 63)) return p; for (let i = 0; i < 768; i++) p[i] = p[i] << 2 | p[i] >> 4; return p; }
export function bgra(b: Bytes, at: number, n: number, step = 4): Pal { const p = new Uint8Array(768); for (let i = 0; i < n; i++) { p[i * 3] = b[at + i * step + 2]; p[i * 3 + 1] = b[at + i * step + 1]; p[i * 3 + 2] = b[at + i * step]; } return p; }
export const VGA256 = (() => {
  const p = new Uint8Array(768); p.set(PC16); [0, 5, 8, 11, 14, 17, 20, 24, 28, 32, 36, 40, 45, 50, 56, 63].forEach((v, i) => p.fill(v * 255 / 63 + .5 | 0, 48 + i * 3, 51 + i * 3));
  const lv = [[0, 16, 31, 47, 63], [31, 39, 47, 55, 63], [45, 49, 54, 58, 63], [0, 7, 14, 21, 28], [14, 17, 21, 24, 28], [20, 22, 24, 26, 28], [0, 4, 8, 12, 16], [8, 10, 12, 14, 16], [11, 12, 13, 15, 16]];
  lv.forEach((l, s) => { for (let i = 0; i < 24; i++) { const seg = i >> 2, k = i & 3, up = l[k], dn = l[4 - k], a = l[0], z = l[4]; const c = [[up, a, z], [z, a, dn], [z, up, a], [dn, z, a], [a, z, up], [a, dn, z]][seg]; for (let j = 0; j < 3; j++) p[(32 + s * 24 + i) * 3 + j] = c[j] * 255 / 63 + .5 | 0; } }); return p;
})();

/** Apple's run lengths, the same in MacPaint, PICT, TIFF and Photoshop. unit 2 repeats 16-bit words. */
export function packbits(b: Bytes, at: number, end: number, size: number, unit = 1): { out: Uint8Array; at: number } {
  const out = new Uint8Array(size); let o = 0; end = Math.min(end, b.length);
  while (o < size && at < end) { const c = b[at++]; if (c < 128) { const n = (c + 1) * unit; out.set(b.subarray(at, Math.min(at + n, at + size - o, end)), o); at += n; o += n; } else if (c > 128) { const n = 257 - c; if (unit === 1) out.fill(b[at], o, o + n); else for (let i = 0; i < n && o + i * 2 + 1 < size; i++) { out[o + i * 2] = b[at]; out[o + i * 2 + 1] = b[at + 1]; } at += unit; o += n * unit; } }
  return { out, at };
}
export const u16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8, u32 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0;
export const w16 = (b: Bytes, p: number) => b[p] << 8 | b[p + 1], w32 = (b: Bytes, p: number) => (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0;
export const s16 = (b: Bytes, p: number) => w16(b, p) << 16 >> 16;
