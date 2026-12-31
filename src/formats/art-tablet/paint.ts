// Puts layers together the way painting programs do. Colours are 8-bit RGBA with straight alpha throughout.
import type { Bytes } from '../../core/types.ts';

export interface Pixels { x: number; y: number; w: number; h: number; px: Uint8Array }
/** 8-bit coverage; everything outside the rectangle counts as `out`. */
export interface Mask { x: number; y: number; w: number; h: number; px: Uint8Array; out: number }
export interface Layer { name?: string; alpha: number; mode: string; clip?: boolean; load?(): Promise<Pixels | null> | Pixels | null; mask?(): Promise<Mask | null> | Mask | null; kids?: Layer[] }

/** A picture no program could have saved, or one that would not fit in memory. */
export const sane = (w: number, h: number) => { if (!(w > 0 && h > 0 && w <= 65535 && h <= 65535 && w * h <= 2.6e8)) throw new Error(`impossible size ${w} × ${h}`); return w * h * 4; };

const burn = (b: number, s: number) => b >= 1 ? 1 : s <= 0 ? 0 : Math.max(0, 1 - (1 - b) / s), dodge = (b: number, s: number) => b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s));
const hard = (b: number, s: number) => s <= .5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s), vivid = (b: number, s: number) => s <= .5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1);
const ONE: Record<string, (b: number, s: number) => number> = {
  multiply: (b, s) => b * s, screen: (b, s) => b + s - b * s, overlay: (b, s) => hard(s, b), darken: Math.min, lighten: Math.max, dodge, burn, 'linear burn': (b, s) => b + s - 1, add: (b, s) => b + s,
  'soft light': (b, s) => s <= .5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (Math.sqrt(b) - b), 'hard light': hard, 'vivid light': vivid, 'linear light': (b, s) => b + 2 * s - 1, 'pin light': (b, s) => s <= .5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1),
  'hard mix': (b, s) => b + s >= 1 ? 1 : 0, difference: (b, s) => Math.abs(b - s), exclusion: (b, s) => b + s - 2 * b * s, subtract: (b, s) => b - s, divide: (b, s) => s <= 0 ? 1 : b / s,
};
const tables = new Map<string, Uint8ClampedArray>();
const table = (m: string) => { let t = tables.get(m); if (!t) { const f = ONE[m]; t = new Uint8ClampedArray(65536); for (let b = 0; b < 256; b++) for (let s = 0; s < 256; s++) t[b << 8 | s] = f(b / 255, s / 255) * 255; tables.set(m, t); } return t; };

type C = [number, number, number];
const lum = (c: C) => .3 * c[0] + .59 * c[1] + .11 * c[2], sat = (c: C) => Math.max(...c) - Math.min(...c);
const clip = (c: C): C => { const l = lum(c), n = Math.min(...c), x = Math.max(...c); if (n < 0) c = c.map(v => l + (v - l) * l / (l - n)) as C; if (x > 255) c = c.map(v => l + (v - l) * (255 - l) / (x - l)) as C; return c; };
const setLum = (c: C, l: number) => { const d = l - lum(c); return clip([c[0] + d, c[1] + d, c[2] + d]); }, setSat = (c: C, s: number): C => { const n = Math.min(...c), x = Math.max(...c); return x > n ? c.map(v => (v - n) * s / (x - n)) as C : [0, 0, 0]; };
const ALL: Record<string, (b: C, s: C) => C> = {
  hue: (b, s) => setLum(setSat(s, sat(b)), lum(b)), saturation: (b, s) => setLum(setSat(b, sat(s)), lum(b)), color: (b, s) => setLum(s, lum(b)), luminosity: (b, s) => setLum(b, lum(s)),
  'darker color': (b, s) => lum(s) < lum(b) ? s : b, 'lighter color': (b, s) => lum(s) > lum(b) ? s : b,
};
/** Can this be drawn as its own program would? */
export const known = (m: string) => m === 'normal' || m === 'pass' || m in ONE || m in ALL;

/** One picture over another. `atop` keeps the alpha below: clipping. */
export function over(dst: Uint8Array, W: number, H: number, s: Pixels, alpha: number, mode: string, mask: Mask | null, atop = false) {
  const t = ONE[mode] ? table(mode) : null, all = ALL[mode], x0 = Math.max(0, s.x), x1 = Math.min(W, s.x + s.w), y0 = Math.max(0, s.y), y1 = Math.min(H, s.y + s.h), px = s.px;
  for (let y = y0; y < y1; y++) for (let x = x0, i = ((y - s.y) * s.w + x0 - s.x) * 4, o = (y * W + x0) * 4; x < x1; x++, i += 4, o += 4) {
    let a = px[i + 3]; if (!a) continue; if (mask) { const mx = x - mask.x, my = y - mask.y; a = a * (mx >= 0 && my >= 0 && mx < mask.w && my < mask.h ? mask.px[my * mask.w + mx] : mask.out) / 255; } a *= alpha; if (a <= 0) continue;
    const ba = dst[o + 3]; let r = px[i], g = px[i + 1], b = px[i + 2]; if (!ba) { if (!atop) { dst[o] = r; dst[o + 1] = g; dst[o + 2] = b; dst[o + 3] = a + .5; } continue; }
    const br = dst[o], bg = dst[o + 1], bb = dst[o + 2];
    if (t || all) { let nr: number, ng: number, nb: number; if (t) { nr = t[br << 8 | r]; ng = t[bg << 8 | g]; nb = t[bb << 8 | b]; } else [nr, ng, nb] = all([br, bg, bb], [r, g, b]); if (ba === 255 || atop) { r = nr; g = ng; b = nb; } else { const k = ba / 255; r += (nr - r) * k; g += (ng - g) * k; b += (nb - b) * k; } }
    if (ba === 255 || atop) { const k = a / 255; dst[o] = br + (r - br) * k + .5; dst[o + 1] = bg + (g - bg) * k + .5; dst[o + 2] = bb + (b - bb) * k + .5; }
    else { const ra = a + ba - a * ba / 255, k = a / ra; dst[o] = br + (r - br) * k + .5; dst[o + 1] = bg + (g - bg) * k + .5; dst[o + 2] = bb + (b - bb) * k + .5; dst[o + 3] = ra + .5; }
  }
}

async function one(dst: Uint8Array, W: number, H: number, l: Layer, alpha = l.alpha, mode = l.mode, atop = false) {
  const mask = await l.mask?.() ?? null;
  if (l.kids) {
    if (mode === 'pass' && !atop) {
      if (alpha === 1 && !mask) return paint(dst, W, H, l.kids);
      const c = dst.slice(); await paint(c, W, H, l.kids);
      for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { let k = alpha; if (mask) { const mx = x - mask.x, my = y - mask.y; k *= (mx >= 0 && my >= 0 && mx < mask.w && my < mask.h ? mask.px[my * mask.w + mx] : mask.out) / 255; } const a = dst[i + 3], b = c[i + 3], n = a + (b - a) * k; if (n) for (let q = 0; q < 3; q++) dst[i + q] = (dst[i + q] * a * (1 - k) + c[i + q] * b * k) / n + .5; dst[i + 3] = n + .5; }
      return;
    }
    const g = new Uint8Array(W * H * 4); await paint(g, W, H, l.kids); return over(dst, W, H, { x: 0, y: 0, w: W, h: H, px: g }, alpha, mode, mask, atop);
  }
  const p = await l.load?.(); if (p) over(dst, W, H, p, alpha, mode, mask, atop);
}

/** Layers from the bottom up. */
export async function paint(dst: Uint8Array, W: number, H: number, layers: Layer[]) {
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]; let n = i + 1; while (n < layers.length && layers[n].clip) n++; if (n === i + 1) { await one(dst, W, H, l); continue; }
    const g = new Uint8Array(W * H * 4); await one(g, W, H, l, 1, 'normal'); for (let k = i + 1; k < n; k++) await one(g, W, H, layers[k], layers[k].alpha, layers[k].mode, true);
    over(dst, W, H, { x: 0, y: 0, w: W, h: H, px: g }, l.alpha, l.mode === 'pass' ? 'normal' : l.mode, null); i = n - 1;
  }
}

/** How far a picture is from the small copy its own program saved with it, 0 to 255. The larger one is averaged down. */
export function apart(a: Uint8Array, w: number, h: number, b: Bytes, bw: number, bh: number) {
  let sum = 0, n = 0; const sx = w / bw, sy = h / bh, step = Math.max(1, Math.floor(Math.sqrt(bw * bh / 40000)));
  for (let y = 0; y < bh; y += step) for (let x = 0; x < bw; x += step) {
    const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(w, Math.round((x + 1) * sx))), y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(h, Math.round((y + 1) * sy))), c = [0, 0, 0, 0]; let k = 0;
    for (let v = y0; v < y1 && v < h; v++) for (let u = x0; u < x1 && u < w; u++) { const i = (v * w + u) * 4, q = a[i + 3]; c[0] += a[i] * q; c[1] += a[i + 1] * q; c[2] += a[i + 2] * q; c[3] += q; k++; }
    const o = (y * bw + x) * 4, ba = b[o + 3]; for (let q = 0; q < 3; q++) sum += Math.abs(c[q] / 255 / (k || 1) - b[o + q] * ba / 255); sum += Math.abs(c[3] / (k || 1) - ba); n += 4;
  }
  return n ? sum / n : 0;
}
export const paper = (w: number, h: number, r = 255, g = 255, b = 255, a = 255) => { const px = new Uint8Array(sane(w, h)); for (let i = 0; i < px.length; i += 4) { px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; } return px; };
