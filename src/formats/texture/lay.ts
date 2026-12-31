import type { Opened, Blobby } from '../../core/types.ts';
import { px, type Px } from './pix.ts';

const put = (o: Px, s: Px, x: number, y: number) => { for (let i = 0; i < s.h; i++) o.rgba.set(s.rgba.subarray(i * s.w * 4, (i + 1) * s.w * 4), ((y + i) * o.w + x) * 4); };
/** Six faces unfolded: +x -x +y -y +z -z. */
export function cross(f: Px[]): Px { const { w, h } = f[0], o = px(w * 4, h * 3); [[2, 1], [0, 1], [1, 0], [1, 2], [1, 1], [3, 1]].forEach(([x, y], i) => f[i] && f[i].w === w && put(o, f[i], x * w, y * h)); return o; }
/** Layers of a stack side by side, as near to a square as they go. */
export function grid(f: Px[]): Px {
  if (f.length === 1) return f[0]; const w = Math.max(...f.map(x => x.w)), h = Math.max(...f.map(x => x.h)); let best = 1, bs = Infinity;
  for (let c = 1; c <= f.length; c++) { const r = Math.ceil(f.length / c), s = Math.max(c * w, r * h * 1.4) + (c * r - f.length) * w * .25; if (s < bs) { bs = s; best = c; } }
  const o = px(best * w, Math.ceil(f.length / best) * h); f.forEach((x, i) => put(o, x, i % best * w, Math.floor(i / best) * h)); return o;
}

type Facts = Record<string, string | number | undefined>;
const dims = (w: number, h: number) => `${w} × ${h}`;
/** Games keep gloss and masks in the alpha channel. When it hides the picture entirely, or almost, the picture wins; otherwise both are offered. */
export function show(o: Px, facts: Facts = {}): Opened {
  const a = o.rgba; let clear = 0, solid = 0; for (let i = 3; i < a.length; i += 4) a[i] < 8 ? clear++ : a[i] > 247 && solid++;
  const n = a.length / 4, view = (rgba: Uint8ClampedArray) => ({ kind: 'image' as const, w: o.w, h: o.h, rgba, pixelated: Math.max(o.w, o.h) <= 128 }), opaque = () => { const b = a.slice(); for (let i = 3; i < b.length; i += 4) b[i] = 255; return b; }, f = { Dimensions: dims(o.w, o.h), ...facts };
  if (solid === n) return { view: view(a), facts: f }; let hidden = false; if (clear > 0) for (let i = 0, k = 0; i < a.length; i += 4) if (a[i + 3] < 8 && a[i] + a[i + 1] + a[i + 2] > 24 && ++k > n * .02) { hidden = true; break; }
  if (clear === n) return { view: view(opaque()), facts: f };
  return { view: view(a), facts: f, also: n <= 1 << 24 && (hidden || clear + solid < n * .9) ? [{ name: 'Without transparency', view: view(opaque()) }] : undefined };
}
export function film(f: Px[], ms: number, facts: Facts = {}): Opened { if (f.length === 1) return show(f[0], facts); const { w, h } = f[0]; return { view: { kind: 'image', w, h, frames: f.map(x => ({ rgba: x.rgba, ms })), pixelated: Math.max(w, h) <= 128 }, facts: { Dimensions: dims(w, h), Frames: f.length, ...facts } }; }
/** One picture fills the window. Several lie next to each other, each with its name. */
export function sheet(f: Px[], facts: Facts = {}): Opened {
  if (!f.length) throw new Error('no pictures inside'); if (f.length === 1) return show(f[0], { ...facts, Name: /^\d+$/.test(f[0].name ?? '') ? undefined : f[0].name });
  const gap = 24, sorted = [...f], wide = Math.max(...f.map(x => x.w), Math.sqrt(f.reduce((s, x) => s + (x.w + gap) * (x.h + gap + 16), 0)) * 1.25); let x = 0, y = 0, row = 0;
  return { view: { kind: 'boards', boards: sorted.map(p => { if (x && x + p.w > wide) { x = 0; y += row + gap + 24; row = 0; } const b = { x, y, w: p.w, h: p.h, name: p.name, image: { w: p.w, h: p.h, rgba: p.rgba } }; x += p.w + gap; row = Math.max(row, p.h); return b; }) }, facts: { Pictures: f.length, ...facts } };
}
/** A picture that is a PNG, WebP or JPEG inside: the browser draws it. */
export function wrapped(b: Blobby['data'], facts: Facts = {}, w = 0, h = 0): Opened {
  const type = b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x52 && b[8] === 0x57 ? 'image/webp' : ''; if (!type) throw new Error('unknown picture inside');
  if (!w && type === 'image/png') { const v = new DataView(b.buffer, b.byteOffset); w = v.getUint32(16); h = v.getUint32(20); }
  return { view: { kind: 'image', w, h, blob: { type, data: b.slice() } }, facts: { Dimensions: w ? dims(w, h) : undefined, ...facts } };
}
export const NAME: Record<string, string> = { bc1: 'BC1', bc1x: 'BC1', bc2: 'BC2', bc3: 'BC3', bc4: 'BC4', bc4s: 'BC4', bc5: 'BC5', bc5s: 'BC5', bc6h: 'BC6H, high dynamic range', bc6hs: 'BC6H, high dynamic range', bc7: 'BC7', etc1: 'ETC1', etc2: 'ETC2', etc2a1: 'ETC2', etc2a8: 'ETC2', eacr: 'EAC', eacrs: 'EAC', eacrg: 'EAC', eacrgs: 'EAC', atc: 'ATC', atce: 'ATC', atci: 'ATC', pvrtc4: 'PVRTC', pvrtc2: 'PVRTC' };
export const packed = (f: string) => NAME[f] ?? (f.startsWith('astc') ? `ASTC ${f.slice(4)}` : f.endsWith('f') || f === 'rgb9e5' ? 'None, high dynamic range' : undefined);
