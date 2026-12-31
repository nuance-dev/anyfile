import type { Bytes, Opened, View } from '../../core/types.ts';
export type Image = Extract<View, { kind: 'image' }>;
/** A console that can draw its next frame. Colours are 0xAABBGGRR, which is RGBA in memory. */
export interface Machine { wide: number; high: number; hz: number; aspect?: number; px: Uint32Array; run(): void; art?(): Image | null }
export const rgb = (r: number, g: number, b: number) => (0xff000000 | b << 16 | g << 8 | r) >>> 0, x5 = (v: number) => v << 3 | v >> 2;
export const bgr555 = Uint32Array.from({ length: 32768 }, (_, c) => rgb(x5(c & 31), x5(c >> 5 & 31), x5(c >> 10 & 31)));
const bytes = (p: Uint32Array) => new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
const rich = (p: Uint32Array) => { const seen = new Map<number, number>(); let n = 0; for (let i = 0; i < p.length; i += 3) { seen.set(p[i], (seen.get(p[i]) ?? 0) + 1); n++; } return 1 - Math.max(...seen.values()) / n; };
const same = (a: Uint32Array, b: Uint32Array) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** Switches the console on, lets it run for a while with nobody at the controls, and keeps the last seconds worth seeing. Null when the screen stays empty. */
export function watch(m: Machine, seconds = 14, budget = 2600): Image | null {
  const total = Math.round(seconds * m.hz), step = m.hz > 40 ? 2 : 1, keep = 4 * m.hz, t0 = performance.now(), clip: { p: Uint32Array; at: number; r: number }[] = []; let best: Uint32Array | null = null, most = 0, n = 0, w = m.wide, h = m.high;
  for (; n < total; n++) {
    try { m.run(); } catch (e) { if (!best) throw e; break; }
    if (n % step) continue; if (m.wide !== w || m.high !== h) { w = m.wide; h = m.high; clip.length = 0; best = null; most = 0; }
    const last = clip.at(-1); if (!last || !same(last.p, m.px)) { const p = m.px.slice(0, w * h), r = rich(p); clip.push({ p, at: n, r }); if (r > most) { most = r; best = p; } } else if (n - last.at > (most > .2 ? 4 : 9) * m.hz && most > .04) break;   // a picture that stands still for four seconds will go on doing so
    while (clip.length > 1 && clip[1].at < n - keep) clip.shift(); if (n % 8 === 0 && performance.now() - t0 > budget) break;
  }
  if (!best || most < .001) return null; const base = { kind: 'image' as const, w, h, pixelated: true, ...(m.aspect ? { aspect: m.aspect } : {}) };
  while (clip.length && clip[0].r < most * .12) clip.shift(); while (clip.length && clip.at(-1)!.r < most * .12) { n = clip.at(-1)!.at; clip.pop(); }
  if (clip.length < 2) return { ...base, rgba: bytes(clip[0]?.p ?? best) };
  const from = Math.max(clip[0].at, n - keep); return { ...base, frames: clip.map((c, i) => ({ rgba: bytes(c.p), ms: Math.max(16, Math.round(((clip[i + 1]?.at ?? n + 1) - Math.max(from, c.at)) * 1000 / m.hz)) })) };
}

/* ---- Drawings straight from the file ---- */
/** How one 8 by 8 (or w by h) tile is stored: gives the colour number of every pixel. */
export interface Tile { w: number; h: number; size: number; depth: number; read(b: Bytes, at: number, out: Uint8Array): void }
const planar = (depth: number, plane: (y: number, p: number) => number, size = depth * 8): Tile => ({ w: 8, h: 8, size, depth, read(b, at, out) { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let c = 0; for (let p = 0; p < depth; p++) c |= (b[at + plane(y, p)] >> 7 - x & 1) << p; out[y * 8 + x] = c; } } });
export const TILE = {
  one: planar(1, y => y), gb: planar(2, (y, p) => y * 2 + p), nes: planar(2, (y, p) => y + p * 8), snes: planar(4, (y, p) => y * 2 + (p & 1) + (p >> 1) * 16), sms: planar(4, (y, p) => y * 4 + p),
  /** Four bits a pixel, the left one first or last. */
  four: { w: 8, h: 8, size: 32, depth: 4, read(b, at, out) { for (let i = 0; i < 64; i++) out[i] = i & 1 ? b[at + (i >> 1)] & 15 : b[at + (i >> 1)] >> 4; } } as Tile,
  fourLow: { w: 8, h: 8, size: 32, depth: 4, read(b, at, out) { for (let i = 0; i < 64; i++) out[i] = i & 1 ? b[at + (i >> 1)] >> 4 : b[at + (i >> 1)] & 15; } } as Tile,
  /** Two bits a pixel in 16-bit words: lowest bits first (Virtual Boy) or highest first (Neo Geo Pocket). */
  vb: { w: 8, h: 8, size: 16, depth: 2, read(b, at, out) { for (let i = 0; i < 64; i++) out[i] = b[at + (i >> 2)] >> (i & 3) * 2 & 3; } } as Tile,
  ngp: { w: 8, h: 8, size: 16, depth: 2, read(b, at, out) { for (let y = 0; y < 8; y++) { const v = b[at + y * 2] | b[at + y * 2 + 1] << 8; for (let x = 0; x < 8; x++) out[y * 8 + x] = v >> 14 - x * 2 & 3; } } } as Tile,
  /** Columns of eight dots, top one lowest. */
  column: { w: 8, h: 8, size: 8, depth: 1, read(b, at, out) { for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) out[y * 8 + x] = b[at + x] >> y & 1; } } as Tile,
};
export const grey = (n: number) => Array.from({ length: n }, (_, i) => { const v = Math.round(255 * i / (n - 1)); return rgb(v, v, v); });
export const ramp = (...hex: number[]) => hex.map(h => rgb(h >> 16, h >> 8 & 255, h & 255));

/** Lays tiles out in squares of 16 by 16, squares side by side, about as wide as a window. */
export function sheet(b: Bytes, t: Tile, at: number[], pal: ArrayLike<number>, shade?: (i: number) => number): Image | null {
  if (!at.length) return null; const n = Math.ceil(at.length / 16), across = Math.max(1, Math.min(n, Math.round(Math.sqrt(n / 16 * 1.5)) || 1)), rows = Math.ceil(n / across), W = across * 16 * t.w, H = rows * t.h, px = new Uint32Array(W * H).fill(pal[0]), o = new Uint8Array(t.w * t.h);
  at.forEach((p, i) => { const line = i >> 4, col = Math.floor(line / rows), x0 = (col * 16 + (i & 15)) * t.w, y0 = line % rows * t.h, s = shade ? shade(i) : 0; t.read(b, p, o); for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) px[(y0 + y) * W + x0 + x] = pal[s + o[y * t.w + x]] ?? pal[0]; });
  return { kind: 'image', w: W, h: H, rgba: bytes(px), pixelated: true };
}

/** Finds the drawings among the program: neighbouring dots of a drawing are mostly alike, those of code are not. */
export function drawings(b: Bytes, t: Tile, max = 6144): number[] {
  const n = Math.min(Math.floor(b.length / t.size), 262144), score = new Float32Array(n), o = new Uint8Array(t.w * t.h), full = new Uint8Array(n), want = t.depth === 1 ? .74 : t.depth === 2 ? .66 : .56;
  for (let i = 0; i < n; i++) {
    t.read(b, i * t.size, o); let eq = 0, all = 0, seen = 0; for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const c = o[y * t.w + x]; seen |= 1 << c; if (x) { all++; if (o[y * t.w + x - 1] === c) eq++; } if (y) { all++; if (o[(y - 1) * t.w + x] === c) eq++; } }
    full[i] = seen & seen - 1 ? 1 : 0; score[i] = full[i] ? eq / all : -1;
  }
  // A run of sixteen tiles stands or falls together, so a font does not lose single letters.
  const runs = Math.ceil(n / 16), keep = new Uint8Array(runs), some = new Uint8Array(runs), out: number[] = []; for (let r = 0; r < runs; r++) { const i = r * 16; let s = 0, k = 0, live = 0; for (let j = Math.max(0, i - 8); j < Math.min(n, i + 24); j++) if (score[j] >= 0) { s += score[j]; k++; } for (let j = i; j < Math.min(n, i + 16); j++) live += full[j]; some[r] = live; keep[r] = live > 4 && k > 6 && s / k > want ? 1 : 0; }
  for (let r = 0, last = -9; r < runs; r++) if (keep[r]) { if (r - last < 5) for (let q = last + 1; q < r; q++) keep[q] = some[q] ? 1 : 0; last = r; }   // plain stretches inside a picture belong to it
  for (let r = 0; r < runs && out.length < max; r++) if (keep[r]) for (let j = r * 16; j < Math.min(n, r * 16 + 16); j++) out.push(j * t.size);
  return out;
}
export const art = (b: Bytes, t: Tile, pal: ArrayLike<number>) => sheet(b, t, drawings(b, t), pal);

/** The running game first, its drawings beside it. Whatever is missing makes room for the rest. */
export function show(screen: Image | null, tiles: Image | null, facts: Opened['facts']): Opened {
  if (screen) return { view: screen, facts, ...(tiles ? { also: [{ name: 'Graphics', view: tiles }] } : {}) };
  if (tiles) return { view: tiles, facts }; throw new Error('There is nothing to show in this game');
}
export const tidy = (s: string) => s.replace(/[\0\xff][\s\S]*$/, '').replace(/[^\x20-\x7e\xa0-\uffff]+/g, ' ').replace(/\s+/g, ' ').trim();
export const kb = (n: number) => n >= 1 << 20 ? `${+(n / (1 << 20)).toFixed(1)} MB` : `${+(n / 1024).toFixed(1)} KB`;
export const u16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8, u32 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0, w16 = (b: Bytes, p: number) => b[p] << 8 | b[p + 1], w32 = (b: Bytes, p: number) => (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0;
export const is = (b: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (b[p + i] !== s.charCodeAt(i)) return false; return true; };
