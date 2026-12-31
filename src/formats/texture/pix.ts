import type { Bytes } from '../../core/types.ts';
import { texture } from './wasm.ts';

export interface Px { w: number; h: number; rgba: Uint8ClampedArray; name?: string }
export const checkSize = (w: number, h: number) => { if (!(w > 0 && h > 0 && w <= 32768 && h <= 32768 && w * h <= 1.5e8)) throw new Error(`impossible size ${w} x ${h}`); };
export const px = (w: number, h: number): Px => { checkSize(w, h); return { w, h, rgba: new Uint8ClampedArray(w * h * 4) }; };
/** A cut file still shows what it has, but a header alone is not a picture. Checked before anything is allocated. */
export const enough = (d: Bytes, need: number): Bytes => { if (d.length >= need) return d.subarray(0, need); if (d.length < need * .1 || !d.length) throw new Error('cut short'); const o = new Uint8Array(need); o.set(d); return o; };

const u16 = (d: Bytes, p: number) => d[p] | d[p + 1] << 8, x5 = (v: number) => v << 3 | v >> 2, x6 = (v: number) => v << 2 | v >> 4;
export const half = (h: number) => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? 0 : s * 65504) : s * (1 + f / 1024) * 2 ** (e - 15); };

const pal = new Uint8Array(16), al = new Uint8Array(8);
export function colours(d: Bytes, p: number, mode: 1 | 3, be = false) {
  const a = be ? d[p] << 8 | d[p + 1] : u16(d, p), b = be ? d[p + 2] << 8 | d[p + 3] : u16(d, p + 2);
  pal[0] = x5(a >> 11); pal[1] = x6(a >> 5 & 63); pal[2] = x5(a & 31); pal[3] = 255; pal[4] = x5(b >> 11); pal[5] = x6(b >> 5 & 63); pal[6] = x5(b & 31); pal[7] = 255;
  if (mode === 3 || a > b) for (let i = 0; i < 3; i++) { pal[8 + i] = (2 * pal[i] + pal[4 + i] + 1) / 3; pal[12 + i] = (pal[i] + 2 * pal[4 + i] + 1) / 3; pal[11] = pal[15] = 255; }
  else { for (let i = 0; i < 3; i++) { pal[8 + i] = pal[i] + pal[4 + i] >> 1; pal[12 + i] = 0; } pal[11] = 255; pal[15] = 0; }
  return pal;
}
function alphas(d: Bytes, p: number, signed: boolean) {
  const f = (v: number) => signed ? ((v << 24 >> 24) + 128) * 255 / 255 : v, a = f(d[p]), b = f(d[p + 1]); al[0] = a; al[1] = b;
  if (a > b) for (let i = 1; i < 7; i++) al[i + 1] = ((7 - i) * a + i * b + 3) / 7; else { for (let i = 1; i < 5; i++) al[i + 1] = ((5 - i) * a + i * b + 2) / 5; al[6] = 0; al[7] = 255; }
}
function bc(d: Bytes, o: Px, kind: string) {
  const { w, h, rgba } = o, n = kind === 'bc1' || kind === 'bc1x' || kind.startsWith('bc4') ? 8 : 16, sg = kind.endsWith('s'), c4 = kind.startsWith('bc4'), c5 = kind.startsWith('bc5'); let p = 0;
  const chan = (at: number, bx: number, by: number, c: number) => { alphas(d, at, sg); let lo = d[at + 2] | d[at + 3] << 8 | d[at + 4] << 16, hi = d[at + 5] | d[at + 6] << 8 | d[at + 7] << 16; for (let i = 0; i < 16; i++) { const v = i < 8 ? lo >> 3 * i & 7 : hi >> 3 * (i - 8) & 7, x = bx + (i & 3), y = by + (i >> 2); if (x < w && y < h) rgba[(y * w + x) * 4 + c] = al[v]; } };
  for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4, p += n) {
    if (c4) { chan(p, bx, by, 0); continue; } if (c5) { chan(p, bx, by, 0); chan(p + 8, bx, by, 1); continue; }
    const q = n === 16 ? p + 8 : p, c = colours(d, q, n === 16 ? 3 : 1), bits = u16(d, q + 4) | u16(d, q + 6) << 16;
    for (let i = 0; i < 16; i++) { const x = bx + (i & 3), y = by + (i >> 2); if (x >= w || y >= h) continue; const s = (bits >>> 2 * i & 3) * 4, t = (y * w + x) * 4; rgba[t] = c[s]; rgba[t + 1] = c[s + 1]; rgba[t + 2] = c[s + 2]; rgba[t + 3] = kind === 'bc1x' ? 255 : c[s + 3]; }
    if (kind === 'bc2') for (let i = 0; i < 16; i++) { const x = bx + (i & 3), y = by + (i >> 2); if (x < w && y < h) rgba[(y * w + x) * 4 + 3] = (d[p + (i >> 1)] >> (i & 1) * 4 & 15) * 17; }
    if (kind === 'bc3') chan(p, bx, by, 3);
  }
  if (c4) grey(o); if (c5) normal(o);
}
export const grey = (o: Px) => { const a = o.rgba; for (let i = 0; i < a.length; i += 4) { a[i + 1] = a[i + 2] = a[i]; a[i + 3] = 255; } return o; };
/** Two channels: when they behave like a surface normal the third is implied, so the map looks the way it was painted. */
export const normal = (o: Px) => {
  const a = o.rgba; let ok = 0, n = 0, sx = 0, sy = 0; const st = Math.max(4, (a.length >> 14) & ~3);
  for (let i = 0; i < a.length; i += st) { const x = a[i] / 127.5 - 1, y = a[i + 1] / 127.5 - 1; sx += x; sy += y; n++; if (x * x + y * y <= 1.02) ok++; }
  const yes = ok / n > .98 && Math.abs(sx / n) < .3 && Math.abs(sy / n) < .3;
  for (let i = 0; i < a.length; i += 4) { if (yes) { const x = a[i] / 127.5 - 1, y = a[i + 1] / 127.5 - 1; a[i + 2] = (Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 1) * 127.5; } a[i + 3] = 255; } return o;
};

/** Light beyond white, brought back to a screen: exposed from the average, highlights rolled off. */
export function tone(f: Float32Array, o: Px) {
  let max = 0, sum = 0, n = 0; const L = (i: number) => .2126 * f[i] + .7152 * f[i + 1] + .0722 * f[i + 2], st = Math.max(4, (f.length >> 18) & ~3), all: number[] = [];
  for (let i = 0; i < f.length; i += st) { const l = L(i); if (!(l >= 0) || l === Infinity) continue; all.push(l); if (l > 1e-6) { sum += Math.log(l); n++; } }
  all.sort((a, b) => a - b); max = all[Math.floor(all.length * .999)] ?? 1;
  const hot = max > 1.05, k = hot && n ? Math.min(4, Math.max(1 / 4096, .2 / Math.exp(sum / n))) : 1, wh = Math.max(1, max * k), a = o.rgba, enc = (v: number) => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
  for (let i = 0; i < f.length; i += 4) { let s = 1; if (hot) { const l = L(i) * k; s = l > 0 ? k * (1 + l / (wh * wh)) / (1 + l) : 0; } 
    // A colour too strong for the screen fades toward its own brightness, so it keeps its hue.
    const y = Math.min(1, Math.max(0, L(i) * s)), m = Math.max(f[i], f[i + 1], f[i + 2]) * s, t = hot && m > 1 ? (1 - y) / (m - y) : 1;
    for (let c = 0; c < 3; c++) a[i + c] = enc(Math.max(0, y * (1 - t) + f[i + c] * s * t)) * 255; a[i + 3] = f[i + 3] * 255; }
  return o;
}

/** Any packed pixel up to 32 bits described by its channel masks. A mask of 0 means the channel is absent. */
export function masked(d: Bytes, w: number, h: number, bytes: number, m: [number, number, number, number], opt: { be?: boolean; stride?: number; grey?: boolean } = {}): Px {
  const st = opt.stride ?? w * bytes; d = enough(d, st * h); const o = px(w, h), a = o.rgba, [R, G, B, A] = m.map(v => { v >>>= 0; if (!v) return { v, s: 0, k: 0 }; const s = 31 - Math.clz32(v & -v); return { v, s, k: 255 / (v >>> s) }; });
  for (let y = 0, t = 0; y < h; y++) for (let x = 0, p = y * st; x < w; x++, p += bytes, t += 4) {
    let v = d[p]; if (bytes === 2) v = opt.be ? v << 8 | d[p + 1] : v | d[p + 1] << 8; else if (bytes === 3) v = opt.be ? v << 16 | d[p + 1] << 8 | d[p + 2] : v | d[p + 1] << 8 | d[p + 2] << 16; else if (bytes === 4) v = opt.be ? v << 24 | d[p + 1] << 16 | d[p + 2] << 8 | d[p + 3] : v | d[p + 1] << 8 | d[p + 2] << 16 | d[p + 3] << 24;
    a[t] = ((v & R.v) >>> R.s) * R.k; if (opt.grey) a[t + 1] = a[t + 2] = a[t]; else { a[t + 1] = ((v & G.v) >>> G.s) * G.k; a[t + 2] = ((v & B.v) >>> B.s) * B.k; } a[t + 3] = A.v ? ((v & A.v) >>> A.s) * A.k : 255;
  }
  return o;
}
/** Indexed pixels: `at(i)` gives the index of pixel i, the palette is RGBA. */
export function indexed(w: number, h: number, at: (i: number) => number, p: Uint8Array | Uint8ClampedArray): Px { const o = px(w, h), a = o.rgba; for (let i = 0, t = 0; i < w * h; i++, t += 4) { const s = at(i) * 4; a[t] = p[s]; a[t + 1] = p[s + 1]; a[t + 2] = p[s + 2]; a[t + 3] = p[s + 3]; } return o; }

type M = [number, number, number, number];
const PACK: Record<string, [number, M, { be?: boolean; grey?: boolean }?]> = {
  rgba8: [4, [0xff, 0xff00, 0xff0000, 0xff000000]], bgra8: [4, [0xff0000, 0xff00, 0xff, 0xff000000]], rgbx8: [4, [0xff, 0xff00, 0xff0000, 0]], bgrx8: [4, [0xff0000, 0xff00, 0xff, 0]], argb8: [4, [0xff00, 0xff0000, 0xff000000, 0xff]], abgr8: [4, [0xff000000, 0xff0000, 0xff00, 0xff]],
  rgb8: [3, [0xff, 0xff00, 0xff0000, 0]], bgr8: [3, [0xff0000, 0xff00, 0xff, 0]], rgb565: [2, [0xf800, 0x7e0, 0x1f, 0]], bgr565: [2, [0x1f, 0x7e0, 0xf800, 0]],
  rgba4: [2, [0xf000, 0xf00, 0xf0, 0xf]], argb4: [2, [0xf00, 0xf0, 0xf, 0xf000]], bgra4: [2, [0xf0, 0xf00, 0xf000, 0xf]], abgr4: [2, [0xf, 0xf0, 0xf00, 0xf000]], xrgb4: [2, [0xf00, 0xf0, 0xf, 0]],
  rgb5a1: [2, [0xf800, 0x7c0, 0x3e, 1]], argb1555: [2, [0x7c00, 0x3e0, 0x1f, 0x8000]], abgr1555: [2, [0x1f, 0x3e0, 0x7c00, 0x8000]], xrgb1555: [2, [0x7c00, 0x3e0, 0x1f, 0]], bgr5a1: [2, [0x3e, 0x7c0, 0xf800, 1]],
  rgb10a2: [4, [0x3ff, 0xffc00, 0x3ff00000, 0xc0000000]], bgr10a2: [4, [0x3ff00000, 0xffc00, 0x3ff, 0xc0000000]],
  r8: [1, [255, 0, 0, 0], { grey: true }], l8: [1, [255, 0, 0, 0], { grey: true }], a8: [1, [0xff, 0, 0, 0], { grey: true }], la8: [2, [0xff, 0, 0, 0xff00], { grey: true }], al8: [2, [0xff00, 0, 0, 0xff], { grey: true }], la4: [1, [0xf, 0, 0, 0xf0], { grey: true }], r16: [2, [0xffff, 0, 0, 0], { grey: true }], rg8: [2, [0xff, 0xff00, 0, 0]], rg16: [4, [0xffff, 0xffff0000, 0, 0]],
  rgb332: [1, [0xe0, 0x1c, 3, 0]], argb8332: [2, [0xe0, 0x1c, 3, 0xff00]],
};
const FLOAT: Record<string, [number, number]> = { r16f: [2, 1], rg16f: [2, 2], rgb16f: [2, 3], rgba16f: [2, 4], r32f: [4, 1], rg32f: [4, 2], rgb32f: [4, 3], rgba32f: [4, 4], rgb9e5: [0, 4], r11g11b10f: [0, 4] };
const BLOCK: Record<string, [number, number, number, string?]> = { bc1: [4, 4, 8], bc1x: [4, 4, 8], bc2: [4, 4, 16], bc3: [4, 4, 16], bc4: [4, 4, 8], bc4s: [4, 4, 8], bc5: [4, 4, 16], bc5s: [4, 4, 16], bc6h: [4, 4, 16], bc6hs: [4, 4, 16], bc7: [4, 4, 16, 'decode_bc7'], etc1: [4, 4, 8, 'decode_etc1'], etc2: [4, 4, 8, 'decode_etc2'], etc2a1: [4, 4, 8, 'decode_etc2a1'], etc2a8: [4, 4, 16, 'decode_etc2a8'], eacr: [4, 4, 8, 'decode_eacr'], eacrs: [4, 4, 8, 'decode_eacr_signed'], eacrg: [4, 4, 16, 'decode_eacrg'], eacrgs: [4, 4, 16, 'decode_eacrg_signed'], atc: [4, 4, 8, 'decode_atc_rgb4'], atce: [4, 4, 16], atci: [4, 4, 16, 'decode_atc_rgba8'], pvrtc4: [4, 4, 8], pvrtc2: [8, 4, 8] };

/** Bytes one image takes. */
export function size(f: string, w: number, h: number): number {
  if (PACK[f]) return PACK[f][0] * w * h; if (FLOAT[f]) return (FLOAT[f][0] * FLOAT[f][1] || 4) * w * h; if (f === 'rgba16' || f === 'rgba16s') return 8 * w * h; if (f === 'rgb16') return 6 * w * h; if (f === 'l4') return Math.ceil(w * h / 2);
  if (f.startsWith('astc')) { const [bw, bh] = f.slice(4).split('x').map(Number); return Math.ceil(w / bw) * Math.ceil(h / bh) * 16; }
  const b = BLOCK[f]; if (!b) throw new Error(`pixel layout ${f} is not known`); if (f === 'pvrtc4' || f === 'pvrtc2') return Math.max(w, b[0] * 2) * Math.max(h, 8) * (f === 'pvrtc4' ? 4 : 2) / 8; return Math.ceil(w / b[0]) * Math.ceil(h / b[1]) * b[2];
}
export const block = (f: string): [number, number, number] => { if (f.startsWith('astc')) { const [a, b] = f.slice(4).split('x').map(Number); return [a, b, 16]; } const b = BLOCK[f]; return b ? [b[0], b[1], b[2]] : [1, 1, size(f, 2, 1) / 2]; };

const bgra = (r: ArrayLike<number> | null, o: Px) => { if (!r) throw new Error('damaged pixels'); const s = r as Uint8Array, a = o.rgba, n = Math.min(s.length, a.length); for (let i = 0; i < n; i += 4) { a[i] = s[i + 2]; a[i + 1] = s[i + 1]; a[i + 2] = s[i]; a[i + 3] = s[i + 3]; } return o; };

export async function decode(f: string, d: Bytes, w: number, h: number): Promise<Px> {
  if (!(w > 0 && h > 0 && w <= 32768 && h <= 32768)) throw new Error(`impossible size ${w} x ${h}`);
  d = enough(d, size(f, w, h));
  if (PACK[f]) { const [n, m, o] = PACK[f], r = masked(d, w, h, n, m, o); return f === 'rg8' || f === 'rg16' ? normal(r) : r; }
  const o = px(w, h), v = new DataView(d.buffer, d.byteOffset, d.length), a = o.rgba;
  if (f === 'l4') { for (let i = 0; i < w * h; i++) { const c = (d[i >> 1] >> (i & 1) * 4 & 15) * 17; a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = c; a[i * 4 + 3] = 255; } return o; }
  if (f === 'rgba16' || f === 'rgb16') { const n = f === 'rgb16' ? 3 : 4; for (let i = 0; i < w * h; i++) { for (let c = 0; c < n; c++) a[i * 4 + c] = d[(i * n + c) * 2 + 1]; if (n === 3) a[i * 4 + 3] = 255; } return o; }
  if (f === 'rgba16s') { for (let i = 0; i < a.length; i++) a[i] = (v.getInt16(i * 2, true) / 32767 + 1) * 127.5; return o; }
  if (FLOAT[f]) {
    const [b, n] = FLOAT[f], x = new Float32Array(w * h * 4), small = (e: number, m: number, bits: number) => e === 0 ? m * 2 ** (-14 - bits) : e === 31 ? 65504 : (1 + m / 2 ** bits) * 2 ** (e - 15);
    for (let i = 0; i < w * h; i++) {
      if (f === 'rgb9e5') { const q = v.getUint32(i * 4, true), k = 2 ** ((q >>> 27) - 24); x[i * 4] = (q & 511) * k; x[i * 4 + 1] = (q >>> 9 & 511) * k; x[i * 4 + 2] = (q >>> 18 & 511) * k; x[i * 4 + 3] = 1; continue; }
      if (f === 'r11g11b10f') { const q = v.getUint32(i * 4, true); x[i * 4] = small(q >>> 6 & 31, q & 63, 6); x[i * 4 + 1] = small(q >>> 17 & 31, q >>> 11 & 63, 6); x[i * 4 + 2] = small(q >>> 27, q >>> 22 & 31, 5); x[i * 4 + 3] = 1; continue; }
      for (let c = 0; c < n; c++) x[i * 4 + c] = b === 2 ? half(v.getUint16((i * n + c) * 2, true)) : v.getFloat32((i * n + c) * 4, true); if (n < 4) x[i * 4 + 3] = 1; if (n === 1) x[i * 4 + 1] = x[i * 4 + 2] = x[i * 4];
    }
    return tone(x, o);
  }
  if (f === 'bc6h' || f === 'bc6hs') return tone(await bc6(d, w, h, f === 'bc6hs'), o);
  if (f.startsWith('bc') && f !== 'bc7') { bc(d, o, f); return o; }
  const t = await texture();
  if (f.startsWith('astc')) { const [bw, bh] = f.slice(4).split('x').map(Number); return bgra(t.decode_astc(d as Uint8Array, w, h, bw, bh), o); }
  if (f.startsWith('pvrtc')) { const W = Math.max(w, f === 'pvrtc2' ? 16 : 8), H = Math.max(h, 8), big = px(W, H); bgra(t.decode_pvrtc(d as Uint8Array, W, H, f === 'pvrtc2'), big); return W === w && H === h ? big : crop(big, 0, 0, w, h); }
  if (f === 'atce') { const c = new Uint8Array(d.length / 2); for (let i = 0; i < c.length; i += 8) c.set(d.subarray(i * 2 + 8, i * 2 + 16), i); bgra(t.decode_atc_rgb4(c, w, h), o); let p = 0; for (let y = 0; y < h; y += 4) for (let X = 0; X < w; X += 4, p += 16) for (let i = 0; i < 16; i++) { const x = X + (i & 3), Y = y + (i >> 2); if (x < w && Y < h) a[(Y * w + x) * 4 + 3] = (d[p + (i >> 1)] >> (i & 1) * 4 & 15) * 17; } return o; }
  bgra(t[BLOCK[f][3]!](d as Uint8Array, w, h), o); if (f === 'eacr' || f === 'eacrs') grey(o); if (f === 'eacrg' || f === 'eacrgs') normal(o); return o;
}

export function crop(s: Px, x: number, y: number, w: number, h: number): Px { const o = px(w, h), W = Math.min(w, s.w - x); for (let i = 0; i < h && y + i < s.h; i++) o.rgba.set(s.rgba.subarray(((y + i) * s.w + x) * 4, ((y + i) * s.w + x + W) * 4), i * w * 4); return o; }
export function flip(s: Px): Px { const n = s.w * 4, t = new Uint8ClampedArray(n), a = s.rgba; for (let y = 0; y < s.h >> 1; y++) { const p = y * n, q = (s.h - 1 - y) * n; t.set(a.subarray(p, p + n)); a.copyWithin(p, q, q + n); a.set(t, q); } return s; }

/* BC6H, written from the public description of the format: 14 modes, one or two regions, half float endpoints. */
const PART = 'cccc 8888 eeee ecc8 c880 feec fec8 ec80 c800 ffec fe80 e800 ffe8 ff00 fff0 f000 f710 008e 7100 08ce 008c 7310 3100 8cce 088c 3110 6666 366c 17e8 0ff0 718e 399c'.split(' ').map(v => parseInt(v, 16));
const FIX2 = [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2];
// Each field is channel+endpoint with a bit range, low bit first, in stream order. w x y z are the four endpoints.
const MODES: Record<number, [boolean, number, [number, number, number], string]> = {
  0: [true, 10, [5, 5, 5], 'gy4 by4 bz4 rw0-9 gw0-9 bw0-9 rx0-4 gz4 gy0-3 gx0-4 bz0 gz0-3 bx0-4 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'],
  1: [true, 7, [6, 6, 6], 'gy5 gz4 gz5 rw0-6 bz0 bz1 by4 gw0-6 by5 bz2 gy4 bw0-6 bz3 bz5 bz4 rx0-5 gy0-3 gx0-5 gz0-3 bx0-5 by0-3 ry0-5 rz0-5'],
  2: [true, 11, [5, 4, 4], 'rw0-9 gw0-9 bw0-9 rx0-4 rw10 gy0-3 gx0-3 gw10 bz0 gz0-3 bx0-3 bw10 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'],
  6: [true, 11, [4, 5, 4], 'rw0-9 gw0-9 bw0-9 rx0-3 rw10 gz4 gy0-3 gx0-4 gw10 gz0-3 bx0-3 bw10 bz1 by0-3 ry0-3 bz0 bz2 rz0-3 gy4 bz3'],
  10: [true, 11, [4, 4, 5], 'rw0-9 gw0-9 bw0-9 rx0-3 rw10 by4 gy0-3 gx0-3 gw10 bz0 gz0-3 bx0-4 bw10 by0-3 ry0-3 bz1 bz2 rz0-3 bz4 bz3'],
  14: [true, 9, [5, 5, 5], 'rw0-8 by4 gw0-8 gy4 bw0-8 bz4 rx0-4 gz4 gy0-3 gx0-4 bz0 gz0-3 bx0-4 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'],
  18: [true, 8, [6, 5, 5], 'rw0-7 gz4 by4 gw0-7 bz2 gy4 bw0-7 bz3 bz4 rx0-5 gy0-3 gx0-4 bz0 gz0-3 bx0-4 bz1 by0-3 ry0-5 rz0-5'],
  22: [true, 8, [5, 6, 5], 'rw0-7 bz0 by4 gw0-7 gy5 gy4 bw0-7 gz5 bz4 rx0-4 gz4 gy0-3 gx0-5 gz0-3 bx0-4 bz1 by0-3 ry0-4 bz2 rz0-4 bz3'],
  26: [true, 8, [5, 5, 6], 'rw0-7 bz1 by4 gw0-7 by5 gy4 bw0-7 bz5 bz4 rx0-4 gz4 gy0-3 gx0-4 bz0 gz0-3 bx0-5 by0-3 ry0-4 bz2 rz0-4 bz3'],
  30: [true, 6, [6, 6, 6], 'rw0-5 gz4 bz0 bz1 by4 gw0-5 gy5 by5 bz2 gy4 bw0-5 gz5 bz3 bz5 bz4 rx0-5 gy0-3 gx0-5 gz0-3 bx0-5 by0-3 ry0-5 rz0-5'],
  3: [false, 10, [10, 10, 10], 'rw0-9 gw0-9 bw0-9 rx0-9 gx0-9 bx0-9'], 7: [false, 11, [9, 9, 9], 'rw0-9 gw0-9 bw0-9 rx0-8 rw10 gx0-8 gw10 bx0-8 bw10'],
  11: [false, 12, [8, 8, 8], 'rw0-9 gw0-9 bw0-9 rx0-7 rw11-10 gx0-7 gw11-10 bx0-7 bw11-10'], 15: [false, 16, [4, 4, 4], 'rw0-9 gw0-9 bw0-9 rx0-3 rw15-10 gx0-3 gw15-10 bx0-3 bw15-10'],
};
const plan = Object.fromEntries(Object.entries(MODES).map(([m, [, , , s]]) => [m, s.split(' ').map(t => { const c = 'rgb'.indexOf(t[0]), e = 'wxyz'.indexOf(t[1]), [a, b = a] = t.slice(2).split('-').map(Number); return [e * 3 + c, a, b] as const; })]));
const W3 = [0, 9, 18, 27, 37, 46, 55, 64], W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
export async function bc6(d: Bytes, w: number, h: number, sg: boolean): Promise<Float32Array> {
  const out = new Float32Array(w * h * 4), e = new Int32Array(12), c = new Float32Array(48); let base = 0, pos = 0;
  const bit = () => { const r = d[base + (pos >> 3)] >> (pos & 7) & 1; pos++; return r; }, bits = (n: number) => { let r = 0; for (let i = 0; i < n; i++) r |= bit() << i; return r; }, sx = (v: number, n: number) => v << 32 - n >> 32 - n;
  const un = (v: number, n: number) => { if (!sg) return n >= 15 ? v : v === 0 ? 0 : v === (1 << n) - 1 ? 0xffff : (v << 16) + 0x8000 >> n; if (n >= 16) return v; const s = v < 0; if (s) v = -v; const u = v === 0 ? 0 : v >= (1 << n - 1) - 1 ? 0x7fff : (v << 15) + 0x4000 >> n - 1; return s ? -u : u; };
  const fin = (v: number) => sg ? (v < 0 ? half(0x8000 | (-v * 31) >> 5) : half(v * 31 >> 5)) : half(v * 31 >> 6);
  for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4, base += 16) {
    pos = 0; let m = bits(2); if (m > 1) m |= bits(3) << 2; const M = MODES[m]; if (!M) continue; const [two, eb, db] = M; e.fill(0);
    for (const [i, a, b] of plan[m]) if (a <= b) for (let k = a; k <= b; k++) e[i] |= bit() << k; else for (let k = a; k >= b; k--) e[i] |= bit() << k;
    const part = two ? bits(5) : 0, delta = m !== 3 && m !== 30, n = two ? 12 : 6;
    if (sg) for (let i = 0; i < 3; i++) e[i] = sx(e[i], eb);
    for (let i = 3; i < n; i++) { if (delta) { e[i] = e[i % 3] + sx(e[i], db[i % 3]) & (1 << eb) - 1; if (sg) e[i] = sx(e[i], eb); } else if (sg) e[i] = sx(e[i], eb); }
    for (let i = 0; i < n; i++) e[i] = un(e[i], eb);
    const T = two ? W3 : W4, ib = two ? 3 : 4, set = two ? PART[part] : 0;
    for (let i = 0; i < 16; i++) {
      const s = set >> i & 1, q = T[bits(i === 0 || (two && i === FIX2[part]) ? ib - 1 : ib)], x = bx + (i & 3), y = by + (i >> 2); if (x >= w || y >= h) continue; const t = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) out[t + k] = fin(e[s * 6 + k] * (64 - q) + e[s * 6 + 3 + k] * q + 32 >> 6); out[t + 3] = 1;
    }
  }
  return out;
}
