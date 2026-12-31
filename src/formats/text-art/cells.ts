import type { Bytes, View } from '../../core/types.ts';
import type { Face } from './glyphs.ts';

/** Colours are a number in the palette, or TRUE plus 24 bits. */
export const TRUE = 0x1000000;
export const DOS = [0x000000, 0x0000aa, 0x00aa00, 0x00aaaa, 0xaa0000, 0xaa00aa, 0xaa5500, 0xaaaaaa, 0x555555, 0x5555ff, 0x55ff55, 0x55ffff, 0xff5555, 0xff55ff, 0xffff55, 0xffffff];
/** The 256 of a terminal, with the first sixteen in the order terminals count them. */
export const XTERM = (() => { const p = [0, 4, 2, 6, 1, 5, 3, 7].map(i => DOS[i]); p.push(...[8, 12, 10, 14, 9, 13, 11, 15].map(i => DOS[i])); const s = [0, 95, 135, 175, 215, 255]; for (let i = 0; i < 216; i++) p.push(s[i / 36 | 0] << 16 | s[(i / 6 | 0) % 6] << 8 | s[i % 6]); for (let i = 0; i < 24; i++) p.push((8 + i * 10) * 0x10101); return p; })();
const LIMIT = 90e6;   // points in one picture

/** A sheet of characters that grows downward. */
export class Cells {
  ch: Uint32Array[] = []; fg: Uint32Array[] = []; bg: Uint32Array[] = []; under = new Set<number>(); big = new Map<number, number>(); used = 0; readonly w: number; readonly blank: number; readonly max: number; back = 0; front = 7;
  constructor(w: number, blank = 32, max = 20000) { this.w = w; this.blank = blank; this.max = max; }
  row(y: number) { while (this.ch.length <= y) { this.ch.push(new Uint32Array(this.w).fill(this.blank)); this.fg.push(new Uint32Array(this.w).fill(this.front)); this.bg.push(new Uint32Array(this.w).fill(this.back)); } return y; }
  put(x: number, y: number, c: number, f: number, b: number) { if (x < 0 || x >= this.w || y < 0 || y >= this.max) return; this.row(y); this.ch[y][x] = c; this.fg[y][x] = f; this.bg[y][x] = b; if (y >= this.used) this.used = y + 1; }
  wipe(y: number, a = 0, z = this.w, b = this.back) { if (y >= this.ch.length || y < 0) return; this.ch[y].fill(this.blank, a, z); this.fg[y].fill(this.front, a, z); this.bg[y].fill(b, a, z); }
  /** Rows a..z move up by one. */
  roll(a: number, z: number) { this.row(z); for (const g of [this.ch, this.fg, this.bg]) { const [r] = g.splice(a, 1); g.splice(z, 0, r); } this.wipe(z); }
  /** The last row and the last column that show anything. */
  extent() { let h = 0, w = 0; for (let y = 0; y < this.ch.length; y++) for (let x = this.w - 1; x >= 0; x--) if (this.ch[y][x] !== this.blank && this.ch[y][x] !== 0 || this.bg[y][x] !== this.back) { h = y + 1; if (x >= w) w = x + 1; break; } return { w, h }; }
  text(map: (c: number) => string) { return this.ch.map(r => { let s = ''; for (const c of r) s += map(c); return s.trimEnd(); }).join('\n').trimEnd() + '\n'; }
}

const rgb = (c: number, pal: ArrayLike<number>) => c >= TRUE ? c & 0xffffff : pal[c] ?? 0;
export function paint(s: Cells, face: Face, pal: ArrayLike<number>, w = s.w, h = Math.max(1, s.used), other?: Face): { w: number; h: number; rgba: Uint8Array } {
  const H = face.h; if (w * 8 * h * H > LIMIT) h = Math.floor(LIMIT / (w * 8 * H)); const W = w * 8, out = new Uint8Array(W * h * H * 4), px = new Uint32Array(out.buffer), abgr = (c: number) => (0xff000000 | (c & 255) << 16 | c & 0xff00 | c >> 16 & 255) >>> 0;
  for (let y = 0; y < h; y++) { s.row(y); for (let x = 0; x < w; x++) {
    const c = s.ch[y][x], f = abgr(rgb(s.fg[y][x], pal)), b = abgr(rgb(s.bg[y][x], pal)); let F = face, g = face.glyph(c); if (g < 0 && other) { F = other; g = other.glyph(c); } const two = g >= 0 && !!F.wide?.(c) && x + 1 < w, n = two ? 2 : 1, tall = F.h, line = s.under.has(y * s.w + x);
    for (let r = 0; r < H; r++) { let p = (y * H + r) * W + x * 8; const q = tall === H ? r : r * tall / H | 0; for (let k = 0; k < n; k++) { const bits = g < 0 ? 0 : line && r === H - 2 ? 255 : F.bits[g + q * (F.wide?.(c) ? 2 : 1) + k]; for (let i = 128; i; i >>= 1) px[p++] = bits & i ? f : b; } }
    if (two) x++;
  }
    const big = s.big.get(y); if (big) for (let r = H - 1, o = px.slice(y * H * W, (y + 1) * H * W); r >= 0; r--) { const q = big === 1 ? r : big === 2 ? r >> 1 : (r >> 1) + (H >> 1); for (let x = 0; x < W; x++) px[(y * H + r) * W + x] = o[q * W + (x >> 1)]; }
  }
  return { w: W, h: h * H, rgba: out };
}

/** Long scrolls are read like a page; anything else is a picture. */
export function show(p: { w: number; h: number; rgba: Uint8Array }, aspect?: number): View {
  while (p.w > 12000 || p.w * p.h > 4e7) { const w = p.w >> 1, h = p.h >> 1, a = p.rgba, o = new Uint8Array(w * h * 4), W = p.w * 4; if (!w || !h) break; for (let y = 0; y < h; y++) for (let x = 0, i = y * 2 * W, q = y * w * 4; x < w; x++, i += 8, q += 4) for (let k = 0; k < 4; k++) o[q + k] = (a[i + k] + a[i + 4 + k] + a[i + W + k] + a[i + W + 4 + k]) >> 2; p = { w, h, rgba: o }; }
  if (p.h > p.w * 1.6 && p.h <= 16000) return { kind: 'pages', pages: [{ w: p.w, h: p.h, image: p }] };
  return { kind: 'image', w: p.w, h: p.h, rgba: p.rgba, pixelated: p.w <= 400 || undefined, aspect };
}

/** Colours in, the nearest of at most 256 out, then a GIF that every browser can play. Only what changed is written again. */
export function gif(w: number, h: number, frames: Iterable<{ rgba: Uint8Array; ms: number }>): Bytes {
  let out = new Uint8Array(1 << 20), n = 0; const byte = (v: number) => { if (n >= out.length) { const t = new Uint8Array(out.length * 2); t.set(out); out = t; } out[n++] = v; }, two = (v: number) => { byte(v & 255); byte(v >> 8 & 255); }, str = (s: string) => { for (const c of s) byte(c.charCodeAt(0)); };
  const seen = new Map<number, number>(), pal: number[] = [], near = (c: number) => { let k = seen.get(c); if (k !== undefined) return k; if (pal.length < 255) { pal.push(c); k = pal.length - 1; } else { let best = 1e9; k = 0; for (let i = 0; i < pal.length; i++) { const q = pal[i], d = ((q & 255) - (c & 255)) ** 2 + ((q >> 8 & 255) - (c >> 8 & 255)) ** 2 + ((q >> 16 & 255) - (c >> 16 & 255)) ** 2; if (d < best) { best = d; k = i; } } } seen.set(c, k); return k; };
  str('GIF89a'); two(w); two(h); byte(0xf7); byte(0); byte(0); const at = n; for (let i = 0; i < 768; i++) byte(0); byte(33); byte(255); byte(11); str('NETSCAPE2.0'); byte(3); byte(1); two(0); byte(0);
  let was: Uint32Array | null = null, wait = -1; const dict = new Int32Array(1 << 20).fill(-1), touched: number[] = [];
  for (const f of frames) {
    const px = new Uint32Array(f.rgba.buffer, f.rgba.byteOffset, w * h); let x0 = 0, y0 = 0, x1 = w, y1 = h;
    if (was) { x0 = w; y0 = h; x1 = y1 = 0; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (px[i] !== was[i]) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; y1 = y + 1; } if (x1 <= x0) { const ms = out[wait] + out[wait + 1] * 256 + Math.round(f.ms / 10); out[wait] = Math.min(65535, ms) & 255; out[wait + 1] = Math.min(65535, ms) >> 8; continue; } }
    byte(33); byte(0xf9); byte(4); byte(was ? 5 : 4); wait = n; two(Math.max(2, Math.round(f.ms / 10))); byte(255); byte(0); byte(44); two(x0); two(y0); two(x1 - x0); two(y1 - y0); byte(0); byte(8);
    for (const t of touched) dict[t] = -1; touched.length = 0; let bits = 9, next = 258, acc = 0, have = 0, block = n; byte(0); const code = (c: number) => { acc |= c << have; have += bits; while (have >= 8) { byte(acc & 255); acc >>>= 8; have -= 8; if (n - block === 256) { out[block] = 255; block = n; byte(0); } } };
    code(256); let cur = -1;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x, k = was && was[i] === px[i] ? 255 : near(px[i]); if (cur < 0) { cur = k; continue; } const key = cur << 8 | k, d = dict[key]; if (d >= 0) { cur = d; continue; } code(cur); if (next < 4096) { dict[key] = next; touched.push(key); if (next === 1 << bits) bits++; next++; } else { code(256); for (const t of touched) dict[t] = -1; touched.length = 0; bits = 9; next = 258; } cur = k; }
    code(cur); code(257); if (have) { byte(acc & 255); if (n - block === 256) { out[block] = 255; block = n; byte(0); } } out[block] = n - block - 1; if (n - block > 1) byte(0); was = px.slice();
  }
  byte(59); pal.forEach((c, i) => { out[at + i * 3] = c & 255; out[at + i * 3 + 1] = c >> 8 & 255; out[at + i * 3 + 2] = c >> 16 & 255; }); return out.slice(0, n);
}
