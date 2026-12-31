import type { Bytes, Opened, View } from '../../core/types.ts';

/** rgb triplets */
export type Pal = Uint8Array;
export interface Pic { w: number; h: number; rgba: Uint8Array; frames?: { rgba: Uint8Array; ms: number }[]; sx?: number; sy?: number; facts?: Record<string, string | number | undefined>; also?: { name: string; pic: Pic }[] }

export const room = (w: number, h: number, max = 40e6) => { if (!(w > 0 && h > 0 && w * h <= max)) throw new Error(`strange size ${w} x ${h}`); return w * h; };
export const need = (b: Bytes, at: number, n: number) => { if (at < 0 || n < 0 || at + n > b.length) throw new RangeError('the file is cut short'); };
export const be16 = (b: Bytes, p: number) => { need(b, p, 2); return b[p] << 8 | b[p + 1]; };
export const be32 = (b: Bytes, p: number) => { need(b, p, 4); return (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0; };

/** Atari ST palette words. The STE keeps the lowest bit of each colour on top, so 0321. */
export function stPal(b: Bytes, at: number, n: number, le = false): Pal {
  need(b, at, n * 2); const p = new Uint8Array(n * 3), w = (i: number) => le ? b[at + i * 2 + 1] << 8 | b[at + i * 2] : b[at + i * 2] << 8 | b[at + i * 2 + 1]; let ste = false; for (let i = 0; i < n; i++) if (w(i) & 0x888) ste = true;
  for (let i = 0; i < n; i++) stColor(w(i), ste, p, i * 3); return p;
}
export function stColor(v: number, ste: boolean, p: Uint8Array, at: number) { for (let c = 0; c < 3; c++) { const x = v >> (8 - c * 4) & 15; p[at + c] = ste ? ((x & 7) << 1 | x >> 3) * 17 : Math.round((x & 7) * 255 / 7); } }
export const isSte = (b: Bytes, at: number, n: number) => { for (let i = 0; i < n; i++) if (b[at + i * 2] & 8 || b[at + i * 2 + 1] & 0x88) return true; return false; };
/** Falcon registers: red, green, unused, blue. */
export function falconPal(b: Bytes, at: number, n = 256): Pal { need(b, at, n * 4); const p = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = b[at + i * 4]; p[i * 3 + 1] = b[at + i * 4 + 1]; p[i * 3 + 2] = b[at + i * 4 + 3]; } return p; }
export const amigaPal = (b: Bytes, at: number, n: number): Pal => { need(b, at, n * 2); const p = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = (b[at + i * 2] & 15) * 17; p[i * 3 + 1] = (b[at + i * 2 + 1] >> 4) * 17; p[i * 3 + 2] = (b[at + i * 2 + 1] & 15) * 17; } return p; };
const PEN = [0, 15, 1, 2, 4, 6, 3, 5, 7, 8, 9, 10, 12, 14, 11, 13];
/** GEM hands out pens in its own order: which pixel value each pen stands for. */
export const pen = (i: number, n: number) => n === 4 ? [0, 3, 1, 2][i] : n < 16 ? i : n > 16 && i === 1 ? n - 1 : i < 16 ? PEN[i] : i === n - 1 ? 15 : i;
/** Palette of 0..1000 words, in GEM pen order or as the pixels count. */
export function vdiPal(b: Bytes, at: number, n: number, pens = true): Pal { need(b, at, n * 6); const p = new Uint8Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) p[(pens ? pen(i, n) : i) * 3 + c] = Math.round(Math.min(1000, be16(b, at + i * 6 + c * 2)) * 255 / 1000); return p; }
export const MONO: Pal = new Uint8Array([255, 255, 255, 0, 0, 0]);
export const MONO_BLACK: Pal = new Uint8Array([0, 0, 0, 255, 255, 255]);
export const gray = (n: number, up = true): Pal => { const p = new Uint8Array(n * 3); for (let i = 0; i < n; i++) p.fill(Math.round((up ? i : n - 1 - i) * 255 / (n - 1)), i * 3, i * 3 + 3); return p; };

/** Bitplanes whose words alternate, the way ST and Falcon screens are laid out. */
export function screen(b: Bytes, at: number, w: number, h: number, planes: number, stride = (w + 15 >> 4) * 2 * planes): Uint8Array {
  room(w, h); need(b, at, stride * (h - 1) + (w + 15 >> 4) * 2 * planes); const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { const l = at + y * stride; for (let x = 0; x < w; x++) { const o = l + (x >> 4) * 2 * planes + (x >> 3 & 1), m = 128 >> (x & 7); let v = 0; for (let p = 0; p < planes; p++) if (b[o + p * 2] & m) v |= 1 << p; out[y * w + x] = v; } } return out;
}
/** Bitplanes apart from each other. `row` steps down a line, `plane` steps to the next plane. */
export function planar(b: Bytes, at: number, w: number, h: number, planes: number, row: number, plane: number, out: Uint8Array | Uint32Array = new Uint8Array(room(w, h))) {
  need(b, at, (h - 1) * row + (planes - 1) * plane + (w + 7 >> 3));
  for (let p = 0; p < planes; p++) for (let y = 0; y < h; y++) { let o = at + p * plane + y * row, i = y * w; for (let x = 0; x < w; x += 8, o++) { const v = b[o], e = Math.min(8, w - x); if (v) for (let k = 0; k < e; k++) if (v & 128 >> k) out[i + k] |= 1 << p; i += 8; } } return out;
}
export function paint(idx: Uint8Array, pal: Pal, clear = -1): Uint8Array { const o = new Uint8Array(idx.length * 4); for (let i = 0, j = 0; i < idx.length; i++, j += 4) { const c = idx[i] * 3; o[j] = pal[c] ?? 0; o[j + 1] = pal[c + 1] ?? 0; o[j + 2] = pal[c + 2] ?? 0; o[j + 3] = idx[i] === clear ? 0 : 255; } return o; }
/** Falcon true colour, five six five bits. */
export function high(b: Bytes, at: number, w: number, h: number, stride = w * 2): Uint8Array { const n = room(w, h); need(b, at, stride * (h - 1) + w * 2); const o = new Uint8Array(n * 4); for (let y = 0, j = 0; y < h; y++) for (let x = 0, p = at + y * stride; x < w; x++, p += 2, j += 4) { const v = b[p] << 8 | b[p + 1], r = v >> 11, g = v >> 5 & 63, u = v & 31; o[j] = r << 3 | r >> 2; o[j + 1] = g << 2 | g >> 4; o[j + 2] = u << 3 | u >> 2; o[j + 3] = 255; } return o; }
/** Two pictures shown in turn fifty times a second look like their mean. */
export const blend = (a: Uint8Array, b: Uint8Array) => { const o = new Uint8Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] + b[i] + 1 >> 1; return o; };

export function stretch(s: Uint8Array, w: number, h: number, sx: number, sy: number): Uint8Array {
  if (sx === 1 && sy === 1) return s; const i32 = new Uint32Array(s.buffer, s.byteOffset, w * h), o = new Uint32Array(w * sx * h * sy), W = w * sx;
  for (let y = 0; y < h; y++) { const r = y * sy * W; for (let x = 0; x < w; x++) for (let k = 0; k < sx; k++) o[r + x * sx + k] = i32[y * w + x]; for (let k = 1; k < sy; k++) o.copyWithin(r + k * W, r, r + W); } return new Uint8Array(o.buffer);
}
const view = (p: Pic): View => { const sx = p.sx ?? 1, sy = p.sy ?? 1, w = p.w * sx, h = p.h * sy; room(w, h, 80e6); return { kind: 'image', w, h, rgba: stretch(p.rgba, p.w, p.h, sx, sy), pixelated: true, ...(p.frames && p.frames.length > 1 ? { frames: p.frames.map(f => ({ rgba: stretch(f.rgba, p.w, p.h, sx, sy), ms: f.ms })) } : {}) }; };
export const finish = (p: Pic): Opened => ({ view: view(p), facts: { Dimensions: `${p.w} × ${p.h}`, ...(p.frames && p.frames.length > 1 ? { Frames: p.frames.length } : {}), ...p.facts }, ...(p.also?.length ? { also: p.also.map(a => ({ name: a.name, view: view(a.pic) })) } : {}) });

export interface Range { lo: number; hi: number; ms: number; back?: boolean }
/** Colour cycling: water, fire and stars that move because the palette turns while the picture stays still. */
export function cycle(idx: Uint8Array, pal: Pal, w: number, h: number, ranges: Range[], sx = 1, sy = 1, alphaFrom?: Uint8Array): { name: string; pic: Pic }[] {
  const n = pal.length / 3, used = new Uint8Array(256); for (const v of idx) used[v] = 1;
  const rs = ranges.filter(r => r.hi > r.lo && r.hi < n && r.ms >= 8 && r.ms < 5000 && used.subarray(r.lo, r.hi + 1).some(v => v)); if (!rs.length) return [];
  const dt = Math.max(16, Math.min(...rs.map(r => r.ms))), most = Math.min(128, Math.floor(16e6 / (w * h * 4 * sx * sy))), len = Math.max(...rs.map(r => Math.round((r.hi - r.lo + 1) * r.ms / dt))); if (len > most || len < 2) return [];
  let total = len; const good = (t: number) => rs.every(r => Math.abs((t * dt / r.ms) % (r.hi - r.lo + 1)) < 0.5); for (let t = len; t <= most; t++) if (good(t)) { total = t; break; }
  const frames = Array.from({ length: total }, (_, k) => { const p = pal.slice(); for (const r of rs) { const m = r.hi - r.lo + 1, s = Math.floor(k * dt / r.ms + 1e-6) % m; for (let i = 0; i < m; i++) { const from = r.lo + (r.back ? (i + s) % m : (i - s + m) % m); p.set(pal.subarray(from * 3, from * 3 + 3), (r.lo + i) * 3); } }
    // The palette moves, but the source indices and mask stay in place.
    const rgba = paint(idx, p);
    if (alphaFrom) for (let i = 3; i < rgba.length; i += 4) rgba[i] = alphaFrom[i];
    return { rgba, ms: dt };
  });
  return [{ name: 'Colours moving', pic: { w, h, sx, sy, rgba: frames[0].rgba, frames } }];
}

/** Many small pictures laid out on one clear sheet. */
export function sheet(pics: Pic[], facts?: Pic['facts']): Pic {
  if (!pics.length) throw new Error('nothing drawn inside'); if (pics.length === 1) return { ...pics[0], facts };
  const gap = 4, area = pics.reduce((a, p) => a + (p.w + gap) * (p.h + gap), 0), W = Math.max(Math.ceil(Math.sqrt(area) * 1.25), ...pics.map(p => p.w)); let x = 0, y = 0, row = 0, w = 0; const at = pics.map(p => { if (x && x + p.w > W) { x = 0; y += row + gap; row = 0; } const o = [x, y]; x += p.w + gap; w = Math.max(w, x - gap); row = Math.max(row, p.h); return o; }), h = y + row;
  room(w, h); const rgba = new Uint8Array(w * h * 4); pics.forEach((p, i) => { for (let r = 0; r < p.h; r++) rgba.set(p.rgba.subarray(r * p.w * 4, (r + 1) * p.w * 4), ((at[i][1] + r) * w + at[i][0]) * 4); }); return { w, h, rgba, facts };
}
