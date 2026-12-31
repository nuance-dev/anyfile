// Coasts and borders drawn over a grid, so weather and radar can be placed at a glance.
import { inflate } from '../../core/bytes.ts';
import type { Picture } from './paint.ts';

export type Fwd = (lon: number, lat: number) => [number, number] | null;
let lines: Promise<Int32Array[][]> | null = null;
/** Coasts, borders, provinces, lakes: each a list of lines of x, y in hundredths of a degree. */
const load = () => lines ??= (async () => {
  const s = atob((await import('./earth-lines.ts')).default), b = await inflate(Uint8Array.from(s, c => c.charCodeAt(0))); let p = 0;
  const v = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r % 2 ? -(r + 1) / 2 : r / 2; };
  return Array.from({ length: 4 }, () => Array.from({ length: v() }, () => { const n = v(), a = new Int32Array(n * 2); let x = 0, y = 0; for (let i = 0; i < n; i++) { a[i * 2] = x += v(); a[i * 2 + 1] = y += v(); } return a; }));
})();

/** Draws the lines of the world into a picture. fwd gives pixels, or null where the map does not reach. */
export async function coasts(pic: Picture, fwd: Fwd, ink: [number, number, number] = [20, 24, 32], strong = .8, provinces = true): Promise<void> {
  const { w, h, rgba } = pic, all = await load(), cover = new Uint8Array(w * h);
  const dot = (x: number, y: number, a: number) => { const i = Math.floor(x - .5), j = Math.floor(y - .5), fx = x - .5 - i, fy = y - .5 - j; for (let q = 0; q < 4; q++) { const X = i + (q & 1), Y = j + (q >> 1); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const c = Math.min(255, a * 1.5 * (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy)), k = Y * w + X; if (c > cover[k]) cover[k] = c; } };
  all.forEach((set, kind) => { if (kind === 2 && !provinces) return; const a = 255 * strong * [1, .72, .4, .7][kind];
    for (const l of set) { let last: [number, number] | null = null; for (let i = 0; i < l.length; i += 2) { const p = fwd(l[i] / 100, l[i + 1] / 100);
      if (p && last) { const dx = p[0] - last[0], dy = p[1] - last[1], n = Math.hypot(dx, dy); if (n < w / 3 && !(p[0] < -9 && last[0] < -9 || p[1] < -9 && last[1] < -9 || p[0] > w + 9 && last[0] > w + 9 || p[1] > h + 9 && last[1] > h + 9)) { const s = Math.max(1, Math.ceil(n * 2)); for (let k = 0; k <= s; k++) dot(last[0] + dx * k / s, last[1] + dy * k / s, a); } } last = p && Number.isFinite(p[0] + p[1]) ? p : null; } } });
  for (let i = 0; i < w * h; i++) { const a = cover[i] / 255; if (a) { const o = i * 4, b = rgba[o + 3] / 255, t = a + b * (1 - a); for (let c = 0; c < 3; c++) rgba[o + c] = (ink[c] * a + rgba[o + c] * b * (1 - a)) / t; rgba[o + 3] = t * 255; } }
}
const R = Math.PI / 180;
/** Straight distances and directions around one place, in kilometres. x east, y north. */
export function around(lon0: number, lat0: number) {
  const s0 = Math.sin(lat0 * R), c0 = Math.cos(lat0 * R);
  return (lon: number, lat: number): [number, number] | null => { const s = Math.sin(lat * R), c = Math.cos(lat * R), d = (lon - lon0) * R, cc = s0 * s + c0 * c * Math.cos(d); if (cc < .7) return null; const a = Math.acos(Math.min(1, cc)), k = a < 1e-9 ? 1 : a / Math.sin(a); return [6371 * k * c * Math.sin(d), 6371 * k * (c0 * s - s0 * c * Math.cos(d))]; };
}
