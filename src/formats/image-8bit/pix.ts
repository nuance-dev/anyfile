import type { Bytes, Input } from '../../core/types.ts';
/** A finished picture. Colours are 0xRRGGBB. */
export interface Pic { w: number; h: number; rgba: Uint8Array; facts?: Record<string, string | number | undefined> }
export type Dot = (x: number, y: number) => number;
export type Decode = (b: Bytes, input: Input) => Pic | Promise<Pic>;

/** Every picture here is a function of x and y. sx and sy make machine pixels as wide or tall as they were on screen. */
export function draw(w: number, h: number, dot: Dot, sx = 1, sy = 1, facts?: Pic['facts']): Pic {
  if (!(w > 0 && h > 0 && w * h * sx * sy <= 1 << 24)) throw new Error('bad size');
  const W = w * sx, out = new Uint8Array(W * h * sy * 4), row = W * 4;
  for (let y = 0; y < h; y++) {
    const at = y * sy * row; let p = at;
    for (let x = 0; x < w; x++) { const c = dot(x, y); for (let i = 0; i < sx; i++) { out[p++] = c >> 16; out[p++] = c >> 8; out[p++] = c; out[p++] = 255; } }
    for (let i = 1; i < sy; i++) out.copyWithin(at + i * row, at, at + row);
  }
  return { w: W, h: h * sy, rgba: out, facts: { Dimensions: `${w} × ${h}`, ...facts } };
}
/** Two fields shown in turn fifty times a second look like their average. */
export const mix = (...d: Dot[]): Dot => (x, y) => { let r = 0, g = 0, b = 0; for (const f of d) { const c = f(x, y); r += c >> 16; g += c >> 8 & 255; b += c & 255; } const n = d.length; return Math.round(r / n) << 16 | Math.round(g / n) << 8 | Math.round(b / n); };
export const need = (b: Bytes, n: number) => { if (b.length < n) throw new Error('cut short'); };
export const rgb = (r: number, g: number, b: number) => r << 16 | g << 8 | b;
export const u16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8;
export const be16 = (b: Bytes, p: number) => b[p] << 8 | b[p + 1];
export const hex = (s: string) => s.trim().split(/\s+/).map(x => parseInt(x, 16));
export const tag = (b: Bytes, s: string, at = 0) => { for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false; return true; };
export const grey = (n: number, max: number) => Math.round(n * 255 / max) * 0x10101;
/** Escape, value, count: the packing of half the paint programs of the eighties. */
export function unrle(b: Bytes, at: number, esc: number, size: number, countFirst = false): Uint8Array {
  const out = new Uint8Array(size); let o = 0;
  while (at < b.length && o < size) { const c = b[at++]; if (c !== esc) { out[o++] = c; continue; } let v = b[at++], n = b[at++]; if (countFirst) [v, n] = [n, v]; if (n === undefined) break; if (!n) n = 256; out.fill(v, o, o += n); }
  return out;
}
/** A file beside this one with another extension, in either case. */
export async function beside(i: Input, ...exts: string[]): Promise<Bytes | null> { const base = i.name.replace(/\.[^.]*$/, ''); for (const e of exts) for (const x of [e.toUpperCase(), e]) { const b = await i.sibling(`${base}.${x}`).catch(() => null); if (b) return b; } return null; }
