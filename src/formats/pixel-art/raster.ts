
/** Straight (not premultiplied) RGBA pixels. */
export interface Pix { w: number; h: number; rgba: Uint8Array }
export interface Shot { rgba: Uint8Array; ms: number }

/** Pixels one file may ask for in all its frames together. */
export const BUDGET = 72e6;
export function pix(w: number, h: number): Pix { if (!(w > 0 && h > 0 && w <= 32768 && h <= 32768 && w * h <= BUDGET)) throw new Error(`bad size ${w} x ${h}`); return { w, h, rgba: new Uint8Array(w * h * 4) }; }
/** How many frames of this size fit in memory. */
export const room = (w: number, h: number, n: number) => Math.max(1, Math.min(n, Math.floor(BUDGET / (w * h)), 2000));

type Mode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'dodge' | 'burn' | 'hard' | 'soft' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity' | 'add' | 'subtract' | 'divide' | 'linearburn' | 'erase';
export type { Mode };
const hard = (b: number, s: number) => s <= .5 ? b * 2 * s : b + (2 * s - 1) - b * (2 * s - 1);
const one: Partial<Record<Mode, (b: number, s: number) => number>> = {
  multiply: (b, s) => b * s, screen: (b, s) => b + s - b * s, overlay: (b, s) => hard(s, b), darken: Math.min, lighten: Math.max, hard,
  dodge: (b, s) => b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)), burn: (b, s) => b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s),
  soft: (b, s) => s <= .5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= .25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b),
  difference: (b, s) => Math.abs(b - s), exclusion: (b, s) => b + s - 2 * b * s, add: (b, s) => Math.min(1, b + s), subtract: (b, s) => Math.max(0, b - s), divide: (b, s) => b === 0 ? 0 : b >= s ? 1 : b / s, linearburn: (b, s) => Math.max(0, b + s - 1),
};
type C = [number, number, number];
const lum = (c: C) => .3 * c[0] + .59 * c[1] + .11 * c[2], sat = (c: C) => Math.max(...c) - Math.min(...c);
const clip = (c: C): C => { const l = lum(c), n = Math.min(...c), x = Math.max(...c); if (n < 0) c = c.map(v => l + (v - l) * l / (l - n)) as C; if (x > 1) c = c.map(v => l + (v - l) * (1 - l) / (x - l)) as C; return c; };
const setLum = (c: C, l: number) => { const d = l - lum(c); return clip([c[0] + d, c[1] + d, c[2] + d]); };
const setSat = (c: C, s: number): C => { const n = Math.min(...c), x = Math.max(...c); return x > n ? c.map(v => (v - n) * s / (x - n)) as C : [0, 0, 0]; };
const three: Partial<Record<Mode, (b: C, s: C) => C>> = { hue: (b, s) => setLum(setSat(s, sat(b)), lum(b)), saturation: (b, s) => setLum(setSat(b, sat(s)), lum(b)), color: (b, s) => setLum(s, lum(b)), luminosity: (b, s) => setLum(b, lum(s)) };

/** Lays src over dst at x, y. Aseprite leans further to the blended colour where both are see-through: `ase`. */
export function lay(dst: Pix, src: Pix, x = 0, y = 0, opacity = 1, mode: Mode = 'normal', ase = false) {
  const D = dst.rgba, S = src.rgba, x0 = Math.max(0, -x), y0 = Math.max(0, -y), x1 = Math.min(src.w, dst.w - x), y1 = Math.min(src.h, dst.h - y), f = one[mode], g = three[mode];
  for (let j = y0; j < y1; j++) for (let i = x0, s = (j * src.w + x0) * 4, d = ((j + y) * dst.w + x + x0) * 4; i < x1; i++, s += 4, d += 4) {
    if (!S[s + 3]) continue; const as = S[s + 3] / 255 * opacity, ab = D[d + 3] / 255;
    if (mode === 'erase') { D[d + 3] = Math.round(255 * ab * (1 - as)); continue; }
    if (as >= 1 && !f && !g) { D[d] = S[s]; D[d + 1] = S[s + 1]; D[d + 2] = S[s + 2]; D[d + 3] = 255; continue; }
    const a = as + ab * (1 - as), m = ase ? ab + (1 - ab) * ab * as : ab; if (a <= 0) continue; let r = S[s], gr = S[s + 1], b = S[s + 2];
    if (ab > 0 && f) { r = (1 - m) * r + m * 255 * f(D[d] / 255, r / 255); gr = (1 - m) * gr + m * 255 * f(D[d + 1] / 255, gr / 255); b = (1 - m) * b + m * 255 * f(D[d + 2] / 255, b / 255); }
    else if (ab > 0 && g) { const c = g([D[d] / 255, D[d + 1] / 255, D[d + 2] / 255], [r / 255, gr / 255, b / 255]); r = (1 - m) * r + m * 255 * c[0]; gr = (1 - m) * gr + m * 255 * c[1]; b = (1 - m) * b + m * 255 * c[2]; }
    const k = as / a; D[d] = Math.round(D[d] + (r - D[d]) * k); D[d + 1] = Math.round(D[d + 1] + (gr - D[d + 1]) * k); D[d + 2] = Math.round(D[d + 2] + (b - D[d + 2]) * k); D[d + 3] = Math.round(a * 255);
  }
}

/** A piece of a picture. Parts outside it stay empty. */
export function cut(src: Pix, x: number, y: number, w: number, h: number): Pix {
  const out = pix(w, h), a = Math.max(0, x), b = Math.min(src.w, x + w); if (b > a) for (let j = Math.max(0, -y); j < h && y + j < src.h; j++) { const s = ((y + j) * src.w + a) * 4; out.rgba.set(src.rgba.subarray(s, s + (b - a) * 4), (j * w + a - x) * 4); }
  return out;
}
/** Moves pixels: at(x, y) says which source pixel lands there. */
export function remap(src: Pix, w: number, h: number, at: (x: number, y: number) => [number, number]): Pix {
  const out = pix(w, h), S = new Uint32Array(src.rgba.slice().buffer), D = new Uint32Array(out.rgba.buffer);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [a, b] = at(x, y); if (a >= 0 && b >= 0 && a < src.w && b < src.h) D[y * w + x] = S[b * src.w + a]; }
  return out;
}
export const stretch = (p: Pix, kx: number, ky: number) => kx === 1 && ky === 1 ? p : remap(p, p.w * kx, p.h * ky, (x, y) => [x / kx | 0, y / ky | 0]);

/** Palette is RGBA. Index `clear` is empty; -1 for none. */
export function paint(idx: ArrayLike<number>, w: number, h: number, pal: Uint8Array, clear = -1): Pix {
  const out = pix(w, h), D = out.rgba, n = Math.min(idx.length, w * h); for (let i = 0; i < n; i++) { const c = idx[i]; if (c === clear || c * 4 + 3 >= pal.length) continue; const p = c * 4; D[i * 4] = pal[p]; D[i * 4 + 1] = pal[p + 1]; D[i * 4 + 2] = pal[p + 2]; D[i * 4 + 3] = pal[p + 3]; }
  return out;
}

/** The smallest box around anything visible, over several pictures of one size. */
export function bounds(list: Uint8Array[], w: number, h: number): [number, number, number, number] {
  let x0 = w, y0 = h, x1 = 0, y1 = 0; for (const p of list) for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (p[i]) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; }
  return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : [0, 0, w, h];
}
