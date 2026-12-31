// Consoles store pixels in the order their memory likes. These put them back in rows.
import type { Bytes } from '../../core/types.ts';
import { enough, size, block } from './pix.ts';

/** Interleaves the bits of x and y, y first or x first, up to the smaller side; the rest of the longer side follows. */
export function morton(x: number, y: number, w: number, h: number, yFirst = false) { let r = 0, s = 0; for (let b = 1; b < w || b < h; b <<= 1) { if (yFirst) { if (b < h) { if (y & b) r |= 1 << s; s++; } if (b < w) { if (x & b) r |= 1 << s; s++; } } else { if (b < w) { if (x & b) r |= 1 << s; s++; } if (b < h) { if (y & b) r |= 1 << s; s++; } } } return r; }

/** Rebuilds rows of `n`-byte units from any address function. */
export function rows(d: Bytes, w: number, h: number, n: number, at: (x: number, y: number) => number): Uint8Array { if (w * h * n > 4e8 || w * h * n > d.length * 16 + 65536) throw new Error('cut short'); const o = new Uint8Array(w * h * n); for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += n) { const a = at(x, y); if (a + n <= d.length) for (let i = 0; i < n; i++) o[p + i] = d[a + i]; } return o; }
const units = (f: string, w: number, h: number) => { const [bw, bh, n] = block(f); return { X: Math.ceil(w / bw), Y: Math.ceil(h / bh), n }; };

export function zcurve(f: string, d: Bytes, w: number, h: number, yFirst = false) { const { X, Y, n } = units(f, w, h), p2 = (v: number) => 1 << Math.ceil(Math.log2(v)); const W = p2(X), H = p2(Y); return rows(d, X, Y, n, (x, y) => morton(x, y, W, H, yFirst) * n); }

/** Nintendo Switch: 64 byte by 8 row cells, stacked `2^k` high. */
export function tegra(f: string, d: Bytes, w: number, h: number, k: number) {
  const { X, Y, n } = units(f, w, h), bh = 1 << k, gw = Math.ceil(X * n / 64), o = new Uint8Array(size(f, w, h)); enough(d, o.length); let p = 0;
  for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, p += n) { const b = x * n, a = Math.floor(y / (8 * bh)) * 512 * bh * gw + (b >> 6) * 512 * bh + (y % (8 * bh) >> 3) * 512 + ((b & 63) >> 5) * 256 + ((y & 7) >> 1) * 64 + ((b & 31) >> 4) * 32 + (y & 1) * 16 + (b & 15); for (let i = 0; i < n; i++) o[p + i] = d[a + i]; }
  return o;
}
/** The usual cell height for a picture of `rows` units, when the file does not say. */
export const tegraHeight = (rows: number) => { let k = 4; while (k > 0 && rows <= 8 << k - 1) k--; return k; };

/** Xbox 360: 32 by 32 unit tiles, two pipes. Bytes are swapped in pairs. */
export function xenos(f: string, d: Bytes, w: number, h: number) {
  const { X, Y, n } = units(f, w, h), W = X + 31 & ~31, lg = Math.log2(n);
  return rows(d, X, Y, n, (x, y) => { const mac = (x >> 5) + (y >> 5) * (W >> 5) << lg + 7, mic = (x & 7) + ((y & 6) << 2) << lg, o = mac + ((mic & ~15) << 1) + (mic & 15) + ((y & 8) << 3 + lg) + ((y & 1) << 4); return ((o & ~511) << 3) + ((o & 448) << 2) + (o & 63) + ((y & 16) << 7) + (((y & 8) >> 2) + (x >> 3) & 3) * 64; });
}
