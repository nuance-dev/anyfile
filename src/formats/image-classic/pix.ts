import type { Blobby, Bytes, Page } from '../../core/types.ts';

/** What every reader in this folder returns. */
export interface Pic {
  w: number; h: number; rgba?: Uint8Array; blob?: Blobby; frames?: { rgba: Uint8Array; ms: number }[]; repetitions?: number;
  pixelated?: boolean; facts?: Record<string, string | number | undefined>;
  /** Paper: more than one, or a scan. */
  pages?: { count: number; size: [number, number]; get(i: number): Page };
  also?: { name: string; pics: { w: number; h: number; rgba?: Uint8Array; blob?: Blobby; name?: string }[] }[];
}
export const bad = (why = 'damaged'): never => { throw new Error(why); };

/** A canvas, refused when the size cannot be true for a file this long. */
export function room(w: number, h: number, b?: Bytes, perByte = 1 << 15): Uint8Array {
  if (!(w > 0 && h > 0 && Number.isInteger(w) && Number.isInteger(h)) || w * h > 1.3e8 || (b && w * h > b.length * perByte + 65536)) bad(`impossible size ${w} x ${h}`);
  return new Uint8Array(w * h * 4);
}
export const EGA = pal('000000 0000AA 00AA00 00AAAA AA0000 AA00AA AA5500 AAAAAA 555555 5555FF 55FF55 55FFFF FF5555 FF55FF FFFF55 FFFFFF');
export function pal(s: string) { return Uint8Array.from(s.trim().split(/\s+/).flatMap(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)))); }
export const BW = pal('000000 FFFFFF'), WB = pal('FFFFFF 000000');
export const ramp = (n: number, inv = false) => { const p = new Uint8Array(n * 3); for (let i = 0; i < n; i++) p.fill(Math.round((inv ? n - 1 - i : i) * 255 / (n - 1)), i * 3, i * 3 + 3); return p; };
/** 6-bit VGA levels to 8 bits. */
export const vga = (b: Bytes) => Uint8Array.from(b, v => (v & 63) << 2 | (v & 63) >> 4);

/** Packed 1, 2, 4 or 8 bit pixels through a palette of rgb triplets. */
export function packed(w: number, h: number, d: Bytes, o: { bits?: number; stride?: number; at?: number; pal: Uint8Array; lsb?: boolean; flip?: boolean; clear?: number }) {
  const bits = o.bits ?? 1, stride = o.stride ?? Math.ceil(w * bits / 8), at = o.at ?? 0, out = room(w, h), m = (1 << bits) - 1, per = 8 / bits, P = o.pal; if (at + stride * (h - 1) + Math.ceil(w * bits / 8) > d.length + stride * h / 2) bad('cut short');
  for (let y = 0; y < h; y++) {
    const s = at + (o.flip ? h - 1 - y : y) * stride; let q = y * w * 4;
    for (let x = 0; x < w; x++, q += 4) { const i = s + (x / per | 0); if (i >= d.length) break; const k = x % per, v = d[i] >> (o.lsb ? k * bits : 8 - bits - k * bits) & m; out[q] = P[v * 3]; out[q + 1] = P[v * 3 + 1]; out[q + 2] = P[v * 3 + 2]; out[q + 3] = v === o.clear ? 0 : 255; }
  }
  return out;
}
/** Bits in planes, one row of each plane after another, lowest plane first. */
export function planar(w: number, h: number, planes: number, d: Bytes, stride: number, P: Uint8Array) {
  const out = room(w, h);
  for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++, q += 4) { let v = 0; for (let p = 0; p < planes; p++) v |= (d[(y * planes + p) * stride + (x >> 3)] >> (7 - (x & 7)) & 1) << p; out[q] = P[v * 3]; out[q + 1] = P[v * 3 + 1]; out[q + 2] = P[v * 3 + 2]; out[q + 3] = 255; }
  return out;
}
/** Samples of one byte each. order "rgb", "bgra", "xrgb", "g": where each channel sits. */
export function direct(w: number, h: number, d: Bytes, order: string, o: { at?: number; stride?: number; flip?: boolean } = {}) {
  const n = order.length, stride = o.stride ?? w * n, at = o.at ?? 0, out = room(w, h), I = (c: string) => order.indexOf(c), g = I('g') >= 0 && I('r') < 0, r = g ? I('g') : I('r'), G = I('g'), b = g ? I('g') : I('b'), a = I('a'); if (d.length - at < stride * h / 4) bad('cut short');
  for (let y = 0; y < h; y++) { let s = at + (o.flip ? h - 1 - y : y) * stride, q = y * w * 4; for (let x = 0; x < w && s + n <= d.length; x++, s += n, q += 4) { out[q] = d[s + r]; out[q + 1] = d[s + G]; out[q + 2] = d[s + b]; out[q + 3] = a < 0 ? 255 : d[s + a]; } }
  return out;
}
/** Doubles rows for screens and faxes whose pixels are twice as tall as wide. */
export function tall(w: number, h: number, p: Uint8Array) { const o = new Uint8Array(w * h * 8), s = w * 4; for (let y = 0; y < h; y++) { const r = p.subarray(y * s, y * s + s); o.set(r, y * 2 * s); o.set(r, (y * 2 + 1) * s); } return o; }
/** 1 bit per pixel, 1 is black: what scanners and fax machines keep. */
export interface Bits { w: number; h: number; stride: number; d: Uint8Array }
export const bitmap = (w: number, h: number): Bits => { if (!(w > 0 && h > 0) || w > 1e7 || h > 1e6 || w * h > 4e8) bad(`impossible size ${w} x ${h}`); const stride = (w + 7) >> 3; return { w, h, stride, d: new Uint8Array(stride * h) }; };
export const inked = (b: Bits, twice = false) => { const p = packed(b.w, b.h, b.d, { stride: b.stride, pal: WB }); return twice ? { w: b.w, h: b.h * 2, rgba: tall(b.w, b.h, p) } : { w: b.w, h: b.h, rgba: p }; };
export const paper = (n: number, size: [number, number], get: (i: number) => { w: number; h: number; rgba: Uint8Array }): Pic['pages'] => ({ count: n, size, get: i => { const p = get(Math.max(0, Math.min(n - 1, i))); return { w: p.w, h: p.h, image: p }; } });
/** A palette on its own: one square a colour. */
export function swatches({ rgb, n }: { rgb: Uint8Array; n: number }): Pic { const s = 48, c = n <= 16 ? 8 : 16, w = c * s, h = Math.ceil(n / c) * s, o = room(w, h); for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++, q += 4) { const i = (y / s | 0) * c + (x / s | 0); if (i >= n) continue; o[q] = rgb[i * 3]; o[q + 1] = rgb[i * 3 + 1]; o[q + 2] = rgb[i * 3 + 2]; o[q + 3] = 255; } return { w, h, rgba: o, facts: { Colours: n } }; }
