import { decodeText, esc, inflate } from '../../core/bytes.ts';
import type { Bytes, Input, Json, Opened, View } from '../../core/types.ts';
import { picture, toPng } from '../pixel-art/png.ts';
import { lay, pix, type Mode, type Pix } from '../pixel-art/raster.ts';

export { cut, lay, pix, remap, paint, stretch } from '../pixel-art/raster.ts';
export type { Pix } from '../pixel-art/raster.ts';
export { fromBase64, isPng, png, toPng } from '../pixel-art/png.ts';
export type J = Record<string, any>;

export const tail = (p: string) => p.split(/[\\/]/).pop()!, stem = (p: string) => tail(p).replace(/\.[^.]*$/, '');
export const json = (b: Bytes): J => { const v = JSON.parse(decodeText(b).replace(/^\ufeff/, '')); if (!v || typeof v !== 'object') throw new Error('not an object'); return v; };
export const source = (text: string, lang?: string, name = 'Source') => ({ name, view: { kind: 'text', text, lang } as View });
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** A file next to this one. The path may climb out of the folder; the bare name is tried last. */
export async function beside(i: Input, path: string | undefined | null): Promise<Bytes | null> {
  if (!path) return null; const p = path.replace(/\\/g, '/').replace(/^\.\//, '');
  for (const q of new Set([p, tail(p), '_' + tail(p)])) { try { const b = await i.sibling(q); if (b?.length) return b; } catch { /* the next spelling */ } } return null;
}
export async function art(i: Input, path: string | undefined | null): Promise<Pix | null> { const b = await beside(i, path); return b ? decoded(b) : null; }
export async function decoded(b: Bytes): Promise<Pix | null> {
  const plain = async (v: Promise<{ w: number; h: number; rgba?: Uint8Array | Uint8ClampedArray }>) => { const p = await v; return p.rgba && p.w ? { w: p.w, h: p.h, rgba: new Uint8Array(p.rgba) } : null; };
  if (b[0] === 0xff && b[1] === 0xd8) return plain(import('../image-legacy/jpg.ts').then(m => m.jpeg(b))).catch(() => picture(b)).catch(() => null);
  if (b[0] === 66 && b[1] === 77) return plain(import('../image-classic/bmp.ts').then(m => m.bmp(b))).catch(() => picture(b)).catch(() => null); return picture(b).catch(() => null);
}

/** #rgb, #rrggbb or #aarrggbb (the order most game tools use). */
export function colour(s: unknown, d = 0): [number, number, number, number] { const h = String(s ?? '').replace(/^#/, ''); if (/^[\da-f]{3}$/i.test(h)) return [...[...h].map(c => parseInt(c + c, 16)), 255] as [number, number, number, number]; if (!/^([\da-f]{6}|[\da-f]{8})$/i.test(h)) return [d >> 16 & 255, d >> 8 & 255, d & 255, d ? 255 : 0]; const n = parseInt(h.slice(-6), 16); return [n >> 16, n >> 8 & 255, n & 255, h.length === 8 ? parseInt(h.slice(0, 2), 16) : 255]; }
export function hsl(h: number, s: number, l: number): [number, number, number] { const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; }
/** A steady colour for something whose own picture is not here. */
export const stand = (n: number): [number, number, number] => hsl((n * 137.508 + 200) % 360, .32 + n * 7 % 5 * .05, .46 + n * 13 % 7 * .05);
export function fill(p: Pix, x: number, y: number, w: number, h: number, c: ArrayLike<number>) {
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(p.w, Math.round(x + w)), y1 = Math.min(p.h, Math.round(y + h)), a = c.length > 3 ? c[3] : 255; if (a <= 0) return;
  for (let j = y0; j < y1; j++) for (let i = x0, d = (j * p.w + x0) * 4; i < x1; i++, d += 4) { if (a >= 255 || !p.rgba[d + 3]) { p.rgba[d] = c[0]; p.rgba[d + 1] = c[1]; p.rgba[d + 2] = c[2]; p.rgba[d + 3] = a; } else { for (let k = 0; k < 3; k++) p.rgba[d + k] += (c[k] - p.rgba[d + k]) * a / 255; p.rgba[d + 3] = Math.max(p.rgba[d + 3], a); } }
}
/** Any size to any size: averages when smaller, keeps hard pixels when larger. */
export function resize(s: Pix, w: number, h: number): Pix {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); if (w === s.w && h === s.h) return s; const o = pix(w, h), kx = s.w / w, ky = s.h / h;
  for (let y = 0, d = 0; y < h; y++) for (let x = 0; x < w; x++, d += 4) {
    const x0 = x * kx | 0, y0 = y * ky | 0, x1 = Math.max(x0 + 1, Math.min(s.w, Math.floor((x + 1) * kx))), y1 = Math.max(y0 + 1, Math.min(s.h, Math.floor((y + 1) * ky))); let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let j = y0; j < y1; j++) for (let i = x0, p = (j * s.w + x0) * 4; i < x1; i++, p += 4, n++) { const k = s.rgba[p + 3]; r += s.rgba[p] * k; g += s.rgba[p + 1] * k; b += s.rgba[p + 2] * k; a += k; }
    if (a) { o.rgba[d] = r / a; o.rgba[d + 1] = g / a; o.rgba[d + 2] = b / a; o.rgba[d + 3] = a / n; }
  }
  return o;
}
/** A flat drawing of any extent. Very large ones are drawn smaller, all by the same step. */
export class Sheet {
  readonly p: Pix; readonly k: number; readonly w: number; readonly h: number; private small = new Map<Pix, Pix>();
  constructor(w: number, h: number, bg?: ArrayLike<number> | null, most = 2.4e7) {
    if (!(w > 0 && h > 0 && w < 4e6 && h < 4e6)) throw new Error('This map has no size.'); this.w = w; this.h = h; let k = 1; while (w * k * h * k > most || Math.max(w, h) * k > 16384) k /= 2; this.k = k;
    this.p = pix(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); if (bg) fill(this.p, 0, 0, this.p.w, this.p.h, bg);
  }
  put(s: Pix, x: number, y: number, opacity = 1, mode: Mode = 'normal') { const k = this.k; if (x + s.w <= 0 || y + s.h <= 0 || x >= this.w || y >= this.h) return; if (k === 1) return lay(this.p, s, Math.round(x), Math.round(y), opacity, mode); let q = this.small.get(s); if (!q) this.small.set(s, q = resize(s, Math.ceil(s.w * k), Math.ceil(s.h * k))); lay(this.p, q, Math.round(x * k), Math.round(y * k), opacity, mode); }
  box(x: number, y: number, w: number, h: number, c: ArrayLike<number>) { const k = this.k; fill(this.p, x * k, y * k, w * k, h * k, c); }
}
/** Turned pictures: angle in degrees, clockwise, about a point given in the picture. Returns the picture and where its corner went, seen from that point. */
export function rotate(s: Pix, deg: number, px: number, py: number): { p: Pix; x: number; y: number } {
  deg = (deg % 360 + 360) % 360; if (deg < .01) return { p: s, x: -px, y: -py }; const a = deg * Math.PI / 180, c = Math.cos(a), n = Math.sin(a), at = (x: number, y: number) => [(x - px) * c - (y - py) * n, (x - px) * n + (y - py) * c], q = [at(0, 0), at(s.w, 0), at(0, s.h), at(s.w, s.h)];
  const x0 = Math.floor(Math.min(...q.map(v => v[0])) + 1e-6), y0 = Math.floor(Math.min(...q.map(v => v[1])) + 1e-6), w = Math.ceil(Math.max(...q.map(v => v[0])) - 1e-6) - x0, h = Math.ceil(Math.max(...q.map(v => v[1])) - 1e-6) - y0, o = pix(Math.max(1, w), Math.max(1, h));
  for (let y = 0, d = 0; y < o.h; y++) for (let x = 0; x < o.w; x++, d += 4) { const X = x + x0 + .5, Y = y + y0 + .5, i = Math.floor(X * c + Y * n + px), j = Math.floor(-X * n + Y * c + py); if (i < 0 || j < 0 || i >= s.w || j >= s.h) continue; const p = (j * s.w + i) * 4; o.rgba[d] = s.rgba[p]; o.rgba[d + 1] = s.rgba[p + 1]; o.rgba[d + 2] = s.rgba[p + 2]; o.rgba[d + 3] = s.rgba[p + 3]; }
  return { p: o, x: x0, y: y0 };
}
export function mirror(s: Pix, h: boolean, v: boolean, d = false): Pix {
  if (!h && !v && !d) return s; const o = pix(d ? s.h : s.w, d ? s.w : s.h), S = new Uint32Array(s.rgba.slice().buffer), D = new Uint32Array(o.rgba.buffer);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) { const a = h ? o.w - 1 - x : x, b = v ? o.h - 1 - y : y; D[y * o.w + x] = d ? S[a * s.w + b] : S[b * s.w + a]; } return o;
}
export const picture1 = (p: Pix, more: Partial<Opened> = {}): Opened => ({ view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba, pixelated: true }, ...more });
export async function href(p: Pix) { return uri('image/png', (await toPng(p)).data); }
export function uri(type: string, b: Bytes) { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return `data:${type};base64,${s}`; }

export interface Shown { name?: string; p: Pix; svg?: string; scale?: number }
/** Pictures side by side in rows, each under its name. */
export function wall(list: Shown[], more: Partial<Opened> = {}, wide = 0): Opened {
  if (!list.length) throw new Error('nothing to show'); const W = (s: Shown) => s.p.w * (s.scale ?? 1), H = (s: Shown) => s.p.h * (s.scale ?? 1), area = list.reduce((a, s) => a + (W(s) + 24) * (H(s) + 40), 0), max = wide || Math.max(Math.sqrt(area) * 1.35, ...list.map(W)); let x = 0, y = 0, row = 0; const boards = [];
  for (const s of list) { const w = W(s), h = H(s); if (x && x + w > max) { x = 0; y += row + Math.max(24, max * (list.some(t => t.name) ? .04 : .016)); row = 0; } boards.push({ x, y, w, h, name: s.name, image: { w: s.p.w, h: s.p.h, rgba: s.p.rgba }, svg: s.svg }); x += w + Math.max(12, Math.min(40, w * .25)); row = Math.max(row, h); }
  return { view: { kind: 'boards', boards }, ...more };
}
/** Lines and boxes over a map: thin at every zoom. */
export const over = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+w.toFixed(2)} ${+h.toFixed(2)}">${body}</svg>`;
export const line = (c: string, o = .16) => `fill="${c}" fill-opacity="${o}" stroke="${c}" stroke-width="1.2" vector-effect="non-scaling-stroke"`;
export const label = (x: number, y: number, s: string, size: number, c = '#fff', more = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="system-ui,sans-serif" font-size="${size}" fill="${c}" ${more}>${esc(s)}</text>`;

export async function unpack(b: Bytes, how: string | undefined): Promise<Bytes> {
  if (!how) return b; if (how === 'gzip') return inflate(b, 'gzip', 1 << 28); if (how === 'zlib') return inflate(b, 'deflate', 1 << 28); if (how === 'zstd') { const { decompress } = await import('fzstd'); return decompress(b as Uint8Array); } throw new Error('This map is packed in a way that is not known.');
}
/** Plain data for the tree view, bounded. */
export function plain(v: unknown, deep = 0): Json { if (v === null || v === undefined) return null; if (typeof v === 'string' || typeof v === 'boolean') return v; if (typeof v === 'number') return Number.isFinite(v) ? v : String(v); if (typeof v === 'bigint') return String(v); if (deep > 60) return '...'; if (Array.isArray(v)) return v.map(x => plain(x, deep + 1)); if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), plain(x, deep + 1)])); if (ArrayBuffer.isView(v)) return `${v.byteLength} bytes`; return Object.fromEntries(Object.entries(v as J).map(([k, x]) => [k, plain(x, deep + 1)])); }
