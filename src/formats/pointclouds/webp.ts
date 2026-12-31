// Lossless WebP, read exactly: a canvas would blend the numbers with their alpha.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

interface Code { fast: Uint16Array; count: Uint16Array; sym: Uint16Array; one: number }   // one: the only symbol, which takes no bits, or -1
const ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], FAST = 9;
const NEAR = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, 2], [2, 0], [1, 2], [-1, 2], [2, 1], [-2, 1], [2, 2], [-2, 2], [0, 3], [3, 0], [1, 3], [-1, 3], [3, 1], [-3, 1], [2, 3], [-2, 3], [3, 2], [-3, 2], [0, 4], [4, 0], [1, 4], [-1, 4], [4, 1], [-4, 1], [3, 3], [-3, 3], [2, 4], [-2, 4], [4, 2], [-4, 2], [0, 5], [3, 4], [-3, 4], [4, 3], [-4, 3], [5, 0], [1, 5], [-1, 5], [5, 1], [-5, 1], [2, 5], [-2, 5], [5, 2], [-5, 2], [4, 4], [-4, 4], [3, 5], [-3, 5], [5, 3], [-5, 3], [0, 6], [6, 0], [1, 6], [-1, 6], [6, 1], [-6, 1], [2, 6], [-2, 6], [6, 2], [-6, 2], [4, 5], [-4, 5], [5, 4], [-5, 4], [3, 6], [-3, 6], [6, 3], [-6, 3], [0, 7], [7, 0], [1, 7], [-1, 7], [5, 5], [-5, 5], [7, 1], [-7, 1], [4, 6], [-4, 6], [6, 4], [-6, 4], [2, 7], [-2, 7], [7, 2], [-7, 2], [3, 7], [-3, 7], [7, 3], [-7, 3], [5, 6], [-5, 6], [6, 5], [-6, 5], [8, 0], [4, 7], [-4, 7], [7, 4], [-7, 4], [8, 1], [8, 2], [6, 6], [-6, 6], [8, 3], [5, 7], [-5, 7], [7, 5], [-7, 5], [8, 4], [6, 7], [-6, 7], [7, 6], [-7, 6], [8, 5], [7, 7], [-7, 7], [8, 6], [8, 7]];
const broken = () => new Error('A picture inside this file is damaged.');

class Bits {
  private p = 0; private hold = 0; private have = 0; readonly b: Bytes; constructor(b: Bytes) { this.b = b; }
  private fill() { while (this.have <= 24) { if (this.p > this.b.length + 8) throw broken(); this.hold |= (this.b[this.p++] ?? 0) << this.have; this.have += 8; } }
  get(n: number): number { if (n > 16) return this.get(16) | this.get(n - 16) << 16; if (n === 0) return 0; if (this.have < n) this.fill(); const v = this.hold & (1 << n) - 1; this.hold >>>= n; this.have -= n; return v; }
  read(c: Code): number {
    if (c.one >= 0) return c.one; if (this.have < 15) this.fill(); const f = c.fast[this.hold & (1 << FAST) - 1]; if (f) { const n = f >> 12; this.hold >>>= n; this.have -= n; return f & 4095; }
    let code = 0, first = 0, at = 0; for (let n = 1; n < 16; n++) { code |= this.hold >>> n - 1 & 1; const k = c.count[n]; if (code - k < first) { this.hold >>>= n; this.have -= n; return c.sym[at + code - first]; } at += k; first = first + k << 1; code <<= 1; } throw broken();
  }
}
function code(len: Uint8Array): Code {
  const count = new Uint16Array(16), from = new Uint16Array(16), sym = new Uint16Array(len.length), fast = new Uint16Array(1 << FAST), next = new Uint16Array(16); let used = 0, one = 0; for (let i = 0; i < len.length; i++) if (len[i]) { count[len[i]]++; used++; one = i; }
  if (used < 2) return { fast, count, sym, one }; let left = 1, c = 0; for (let n = 1; n < 16; n++) { left = left * 2 - count[n]; if (left < 0) throw broken(); from[n] = from[n - 1] + count[n - 1]; c = c + count[n - 1] << 1; next[n] = c; }
  for (let i = 0; i < len.length; i++) { const n = len[i]; if (!n) continue; sym[from[n]++] = i; const v = next[n]++; if (n <= FAST) { let r = 0; for (let k = 0; k < n; k++) r |= (v >> k & 1) << n - 1 - k; for (; r < 1 << FAST; r += 1 << n) fast[r] = n << 12 | i; } } return { fast, count, sym, one: -1 };
}
function table(r: Bits, size: number): Code {
  const len = new Uint8Array(size); if (r.get(1)) { const two = r.get(1), a = r.get(r.get(1) ? 8 : 1); if (a < size) len[a] = 1; if (two) { const b = r.get(8); if (b < size) len[b] = 1; } return code(len); }
  const l = new Uint8Array(19), n = 4 + r.get(4); for (let i = 0; i < n; i++) l[ORDER[i]] = r.get(3); const c = code(l); let most = r.get(1) ? 2 + r.get(2 + 2 * r.get(3)) : size, last = 8;
  for (let i = 0; i < size && most-- > 0;) { const s = r.read(c); if (s < 16) { len[i++] = s; if (s) last = s; } else { const [bits, base] = s === 16 ? [2, 3] : s === 17 ? [3, 3] : [7, 11]; let k = r.get(bits) + base; while (k-- && i < size) len[i++] = s === 16 ? last : 0; } } return code(len);
}

function image(r: Bits, w: number, h: number, top: boolean): Uint32Array {
  const cache = r.get(1) ? r.get(4) : 0; if (cache > 11) throw broken(); const kept = cache ? new Uint32Array(1 << cache) : null; let meta: Uint32Array | null = null, bits = 0, mw = 0, groups = 1;
  if (top && r.get(1)) { bits = r.get(3) + 2; mw = Math.ceil(w / 2 ** bits); meta = image(r, mw, Math.ceil(h / 2 ** bits), false); for (let i = 0; i < meta.length; i++) { meta[i] = meta[i] >>> 8 & 0xffff; groups = Math.max(groups, meta[i] + 1); } }
  const sets: Code[][] = []; for (let i = 0; i < groups; i++) sets.push([280 + (cache ? 1 << cache : 0), 256, 256, 256, 40].map(n => table(r, n)));
  const o = new Uint32Array(w * h), long = (s: number) => { if (s < 4) return s + 1; const e = s - 2 >> 1; return (2 + (s & 1) << e) + r.get(e) + 1; }; let p = 0, x = 0, y = 0, saved = 0; const keep = () => { if (kept) for (; saved < p; saved++) kept[Math.imul(o[saved], 0x1e35a7bd) >>> 32 - cache] = o[saved]; };
  while (p < o.length) {
    const c = meta ? sets[meta[(y >> bits) * mw + (x >> bits)]] : sets[0], g = r.read(c[0]); if (g < 256) { const red = r.read(c[1]), blue = r.read(c[2]), a = r.read(c[3]); o[p++] = (a << 24 | red << 16 | g << 8 | blue) >>> 0; if (++x === w) { x = 0; y++; } }
    else if (g < 280) { const n = long(g - 256), d = long(r.read(c[4])), q = d > 120 ? null : NEAR[d - 1], back = q ? Math.max(1, q[0] + q[1] * w) : d - 120; if (back > p || p + n > o.length) throw broken(); for (let i = 0; i < n; i++, p++) o[p] = o[p - back]; x += n; while (x >= w) { x -= w; y++; } }
    else { keep(); o[p++] = kept![g - 280]; if (++x === w) { x = 0; y++; } }
  } return o;
}

const mean = (a: number, b: number) => ((a ^ b) >>> 1 & 0x7f7f7f7f) + (a & b) >>> 0, plus = (a: number, b: number) => (((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0) & 0xff00ff00 | (a & 0xff00ff) + (b & 0xff00ff) & 0xff00ff) >>> 0, clip = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;
const each = (f: (s: number) => number) => (f(24) << 24 | f(16) << 16 | f(8) << 8 | f(0)) >>> 0, ch = (v: number, s: number) => v >>> s & 255;
const select = (l: number, t: number, tl: number) => { let pl = 0, pt = 0; for (const s of [0, 8, 16, 24]) { pl += Math.abs(ch(t, s) - ch(tl, s)); pt += Math.abs(ch(l, s) - ch(tl, s)); } return pl < pt ? l : t; };
const guess = (m: number, l: number, t: number, tr: number, tl: number): number => { switch (m) { case 1: return l; case 2: return t; case 3: return tr; case 4: return tl; case 5: return mean(mean(l, tr), t); case 6: return mean(l, tl); case 7: return mean(l, t); case 8: return mean(tl, t); case 9: return mean(t, tr); case 10: return mean(mean(l, tl), mean(t, tr)); case 11: return select(l, t, tl); case 12: return each(s => clip(ch(l, s) + ch(t, s) - ch(tl, s))); case 13: { const a = mean(l, t); return each(s => clip(ch(a, s) + ((ch(a, s) - ch(tl, s)) / 2 | 0))); } default: return 0xff000000; } };

/** RGBA bytes, not multiplied by alpha. */
export function webp(b: Bytes): { w: number; h: number; rgba: Uint8Array } {
  const f = new Reader(b, true, 8); if (f.str(4) !== 'WEBP') throw broken(); let data: Bytes | null = null; while (f.left > 8) { const id = f.str(4), n = f.u32(); if (id === 'VP8L') { data = f.bytes(Math.min(n, f.left)); break; } if (id === 'VP8 ') throw new Error('This file keeps its numbers in a lossy picture, which cannot be read exactly.'); f.skip(n + (n & 1)); }
  if (!data || data[0] !== 0x2f) throw broken(); const r = new Bits(data.subarray(1)), w = r.get(14) + 1, h = r.get(14) + 1; r.get(4); if (w * h > 64e6) throw broken(); const undo: { t: number; bits: number; d: Uint32Array; w: number }[] = []; let now = w;
  while (r.get(1)) { const t = r.get(2); if (undo.length > 3) throw broken(); if (t === 2) undo.push({ t, bits: 0, d: new Uint32Array(), w: now }); else if (t === 3) { const n = r.get(8) + 1, d = image(r, n, 1, false); for (let i = 1; i < n; i++) d[i] = plus(d[i], d[i - 1]); const bits = n > 16 ? 0 : n > 4 ? 1 : n > 2 ? 2 : 3; undo.push({ t, bits, d, w: now }); now = Math.ceil(now / 2 ** bits); } else { const bits = r.get(3) + 2; undo.push({ t, bits, d: image(r, Math.ceil(now / 2 ** bits), Math.ceil(h / 2 ** bits), false), w: now }); } }
  let px = image(r, now, h, true);
  for (const { t, bits, d, w } of undo.reverse()) {
    const dw = Math.ceil(w / 2 ** bits); if (t === 0) for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) px[i] = plus(px[i], i === 0 ? 0xff000000 : y === 0 ? px[i - 1] : x === 0 ? px[i - w] : guess(d[(y >> bits) * dw + (x >> bits)] >>> 8 & 15, px[i - 1], px[i - w], px[i - w + 1], px[i - w - 1]));
    else if (t === 1) for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const e = d[(y >> bits) * dw + (x >> bits)], v = px[i], s = (a: number, b: number) => (a << 24 >> 24) * (b << 24 >> 24) >> 5, g = v >>> 8 & 255; const red = (v >>> 16) + s(e, g) & 255, blue = v + s(e >>> 8, g) + s(e >>> 16, red) & 255; px[i] = (v & 0xff00ff00 | red << 16 | blue) >>> 0; }
    else if (t === 2) for (let i = 0; i < px.length; i++) { const v = px[i], g = v >>> 8 & 255; px[i] = (v & 0xff00ff00 | (v & 0xff00ff) + (g << 16 | g) & 0xff00ff) >>> 0; }
    else { const o = new Uint32Array(w * h), n = 1 << bits, each = 8 >> bits, src = Math.ceil(w / n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = d[(px[y * src + (x >> bits)] >>> 8 & 255) >> (x & n - 1) * each & (1 << each) - 1] ?? 0; px = o; }
  }
  const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < px.length; i++) { const v = px[i]; rgba[i * 4] = v >>> 16; rgba[i * 4 + 1] = v >>> 8; rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = v >>> 24; } return { w, h, rgba };
}
