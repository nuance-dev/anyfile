// Small helpers for writing SVG, shared by every reader here.
import { esc } from '../../core/bytes.ts';
import type { View } from '../../core/types.ts';

export interface Drawing { svg: string; w: number; h: number; dark?: boolean; facts?: Record<string, string | number | undefined> }
export type Rgba = [number, number, number, number];   // 0..255, alpha too
export const n = (v: number) => { if (!Number.isFinite(v)) throw new Error('bad number'); return String(+v.toFixed(4)); };
const h2 = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
export const hex = (c: ArrayLike<number>) => `#${h2(c[0])}${h2(c[1])}${h2(c[2])}`;
export const argb = (v: number): Rgba => [v >>> 16 & 255, v >>> 8 & 255, v & 255, v >>> 24];
export const ink = (k: 'fill' | 'stroke', c: Rgba) => `${k}="${hex(c)}"${c[3] < 255 ? ` ${k}-opacity="${n(c[3] / 255)}"` : ''}`;
export const stop = (at: number, c: Rgba) => `<stop offset="${n(at)}" stop-color="${hex(c)}"${c[3] < 255 ? ` stop-opacity="${n(c[3] / 255)}"` : ''}/>`;
/** SVG mixes colour and transparency apart, most compiled forms mix them together. Extra stops make up the difference. */
export const mixed = (l: readonly (readonly [number, Rgba])[]) => l.map(([at, c], i) => { const [was, p] = l[i - 1] ?? [at, c]; let s = ''; if (p[3] !== c[3] && at > was) { for (let k = p[3] ? 1 : 0; k <= (c[3] ? 7 : 8); k++) { const t = k / 8, a = p[3] + (c[3] - p[3]) * t, f = (j: number) => a > 0 ? (p[j] * p[3] * (1 - t) + c[j] * c[3] * t) / a : (p[3] ? p : c)[j]; s += stop(was + (at - was) * t, [f(0), f(1), f(2), a]); } if (!c[3]) return s; } return s + stop(at, c); }).join('');
export const attrs = (a: Record<string, string | number | undefined | false>) => Object.entries(a).map(([k, v]) => v === undefined || v === false || v === '' ? '' : ` ${k}="${typeof v === 'number' ? n(v) : esc(v)}"`).join('');
export const wrap = (body: string, x: number, y: number, w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(w)}" height="${n(h)}" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}">${body}</svg>`;
export const base64 = (b: ArrayLike<number> & { subarray(a: number, b: number): Uint8Array }) => { let s = ''; for (let i = 0; i < b.length; i += 0x6000) s += String.fromCharCode(...b.subarray(i, i + 0x6000)); return btoa(s); };
export const kind = (b: Uint8Array) => b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b[0] === 0x47 ? 'image/gif' : b[0] === 0x52 ? 'image/webp' : b[0] === 0x42 ? 'image/bmp' : 'image/png';
export const dataUrl = (b: Uint8Array, type = kind(b)) => `data:${type};base64,${base64(b)}`;

const SHAPE = /<(svg|g|path|rect|circle|ellipse|polygon|polyline|line|text)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
/** White art on nothing would be invisible on white. True only when every colour is said, none is dark or strong, and some are white. */
export function pale(svg: string): boolean {
  if (svg.length > 400000 || /<(style|image|use)\b/.test(svg)) return false; let white = false, handed = false;
  for (const m of svg.replace(/<(clipPath|mask|defs)\b[\s\S]*?<\/\1>/g, '').matchAll(SHAPE)) {
    const holds = m[1] === 'g' || m[1] === 'svg', c = [...m[2].matchAll(/\b(fill|stroke)\s*[=:]\s*["']?\s*([^"';>]+)/g)]; if (c.some(x => x[1] === 'fill')) handed ||= holds; else if (!holds && !handed) return false;
    for (const x of c) { const v = x[2].trim().toLowerCase(); if (v === 'none') continue; const q = v === 'white' ? 'ffffff' : /^#([\da-f]{3}|[\da-f]{6})$/.exec(v)?.[1]; if (!q) return false; const low = Math.min(...(q.length === 3 ? [...q].map(d => d + d) : q.match(/../g)!).map(d => parseInt(d, 16))); if (low < 150) return false; if (low >= 225) white = true; }
  }
  return white;
}
/** One drawing on a surface without edges. */
export const still = (d: Drawing, name?: string): View => ({ kind: 'boards', boards: [{ x: 0, y: 0, w: d.w, h: d.h, svg: d.svg, name }], background: d.dark ?? pale(d.svg) ? '#1d1d20' : '#ffffff' });
export const dims = (w: number, h: number) => `${+w.toFixed(2)} × ${+h.toFixed(2)}`;
