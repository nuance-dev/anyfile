import type { Colour } from './bits.ts';
// The 256 numbered colours: nine plain ones, 24 hues in ten shades each, six greys.
const PLAIN = [0, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0x808080, 0xc0c0c0], GREY = [0x333333, 0x505050, 0x696969, 0x828282, 0xbebebe, 0xffffff], LEVEL = [255, 204, 153, 127, 76];
export function indexed(i: number): number { if (i < 10) return PLAIN[i] ?? 0xffffff; if (i >= 250) return GREY[Math.min(i, 255) - 250]; const hue = (Math.floor(i / 10) - 1) / 4, v = LEVEL[(i % 10) >> 1], pale = i & 1, k = Math.floor(hue), f = hue - k, [r, g, b] = [[1, f, 0], [1 - f, 1, 0], [0, 1, f], [0, 1 - f, 1], [f, 0, 1], [1, 0, 1 - f]][k % 6].map(c => Math.floor(v * (pale ? .5 + c / 2 : c))); return r << 16 | g << 8 | b; }
export const hex = (n: number) => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
/** A colour on the sheet it lies on: number 7 is black on white and white on dark. */
export const ink = (c: Colour, paper: boolean) => hex(c.rgb ?? (c.aci === 7 || c.aci === 0 || c.aci > 255 || c.aci < 0 ? (paper ? 0 : 0xffffff) : indexed(c.aci)));
const seen = new Map<string, string>();
/** Lines and letters too dark for the dark sheet are lifted until they can be read. */
export function clear(c: string): string { let o = seen.get(c); if (o) return o; o = c; if (/^#[0-9a-f]{6}$/.test(c)) { const n = parseInt(c.slice(1), 16), q = [n >> 16, n >> 8 & 255, n & 255], light = q[0] * .3 + q[1] * .59 + q[2] * .11; if (light < 85) { const k = (85 - light) / (255 - light); o = hex(q.reduce((a, v) => a << 8 | Math.round(v + (255 - v) * k), 0)); } } seen.set(c, o); return o; }
