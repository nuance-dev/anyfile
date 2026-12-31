import type { Bytes, Input } from '../../core/types.ts';
import { area, canvas, flip, u16, u32, type Img } from './px.ts';

/** Kind 2: the GIF flavour of LZW, codes from the low bit, 9 to 12 bits. */
function lzw(b: Bytes, p: number, end: number, size: number): Uint8Array {
  const o = new Uint8Array(size), at = new Int32Array(4097), len = new Int32Array(4097); let q = 0, bit = p * 8, w = 9, next = 258, last = -1, lastN = 0; const stop = end * 8;
  while (q < size && bit + w <= stop) {
    const i = bit >> 3, c = (b[i] | b[i + 1] << 8 | b[i + 2] << 16) >> (bit & 7) & (1 << w) - 1; bit += w; if (c === 256) { w = 9; next = 258; last = -1; continue; } if (c === 257) break; const start = q;
    if (c < 256) o[q++] = c; else if (c < next) { const s = at[c], n = len[c]; for (let k = 0; k < n && q < size; k++) o[q++] = o[s + k]; } else if (c === next && last >= 0) { for (let k = 0; k < lastN && q < size; k++) o[q++] = o[last + k]; if (q < size) o[q++] = o[last]; } else break;
    if (last >= 0 && next < 4096) { at[next] = last; len[next] = lastN + 1; next++; if (next === (1 << w) - 1 && w < 12) w++; } last = start; lastN = q - start;
  } return o;
}
/** Kind 5: runs of up to 32 small differences, each run with its own width. */
function runs(b: Bytes, p: number, end: number, size: number): Uint8Array { const o = new Uint8Array(size); let bit = p * 8, q = 0; const stop = end * 8, get = (n: number) => { const i = bit >> 3, v = (b[i] | b[i + 1] << 8) >> (bit & 7) & (1 << n) - 1; bit += n; return v; }; while (q < size && bit + 8 <= stop) { const n = get(5) + 1, c = get(3), w = c && c + 1, half = 1 << w - 1; if (!w) q += n; else for (let i = 0; i < n; i++) { const v = get(w); if (q < size) o[q++] = v & half ? v - (1 << w) : v; } } return o; }

interface Plate { w: number; h: number; ch: number; type: number; head: number; d: Uint8Array }
function plate(b: Bytes, o: number): Plate {
  const w = u32(b, o), h = u32(b, o + 4), tw = u32(b, o + 8), th = u32(b, o + 12), bpp = u32(b, o + 16), head = o + 60, type = u32(b, o + 24); area(w, h); if (!tw || !th || tw > 65536 || th > 65536) throw new Error('damaged'); if (bpp !== 8 && bpp !== 24) throw new Error(`${bpp} bit colour is not understood yet`); const ch = bpp / 8, d = new Uint8Array(w * h * ch), cols = Math.ceil(w / tw), rows = Math.ceil(h / th), t = head + u32(b, o + 32);
  for (let i = 0; i < cols * rows; i++) {
    const p = u32(b, t + i * 8), n = u32(b, t + i * 8 + 4), x0 = i % cols * tw, y0 = Math.floor(i / cols) * th, W = Math.min(tw, w - x0), H = Math.min(th, h - y0), L = tw * ch + 3 & ~3; if (!n || p + 8 > b.length) throw new Error('cut off'); const end = Math.min(p + n, b.length), kind = u16(b, p); let s: Uint8Array;
    if (kind === 4) { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < ch; c++) d[((y0 + y) * w + x0 + x) * ch + c] = b[p + 12 + c]; continue; }
    if (kind === 2) s = lzw(b, p + 4, end, L * H); else if (kind === 5) s = runs(b, p + 4, end, L * H); else if (kind === 0) s = b.subarray(p + 4, end); else throw new Error('packed in a way that is not known');
    if (u16(b, p + 2) === 3) for (let k = ch; k < L * H; k++) s[k] += s[k < L ? k - ch : k - L]; else if (u16(b, p + 2)) throw new Error('packed in a way that is not known'); for (let y = 0; y < H; y++) d.set(s.subarray(y * L, y * L + W * ch), ((y0 + y) * w + x0) * ch);
  } return { w, h, ch, type, head, d };
}
/** Corel Photo-Paint 7 and later. Rows run from the bottom up, colours blue first. */
export function cpt({ bytes: b }: Input): Img {
  const kind = u32(b, 8), pal = u32(b, 12), n = u32(b, 40), t = 316 + pal; if (!n || n > 4096 || pal > 768) throw new Error('damaged'); if (kind !== 1 && kind !== 10 && kind !== 5) throw new Error('only its RGB, grey and palette pictures are understood'); const colours = pal ? b.subarray(316, 316 + pal) : null, at = (i: number) => u32(b, t + i * 8); let out: Img | null = null, objects = 0; const missing = new Set<string>();
  const put = (p: Plate, m: Plate | null, X: number, Y: number, o: Img, op: number) => { for (let y = Math.max(0, -Y); y < p.h && Y + y < o.h; y++) for (let x = Math.max(0, -X); x < p.w && X + x < o.w; x++) { const s = y * p.w + x, a = op * (m ? m.d[s] / 255 : 1), q = ((Y + y) * o.w + X + x) * 4; if (a <= 0) continue; for (let c = 0; c < 3; c++) { const v = p.ch === 3 ? p.d[s * 3 + 2 - c] : colours ? colours[p.d[s] * 3 + c] : p.d[s]; o.rgba[q + c] = a >= 1 ? v : v * a + o.rgba[q + c] * (1 - a) + .5; } o.rgba[q + 3] = 255; } };
  for (let i = 0; i < n; i++) {
    const o = at(i); if (o + 68 > b.length) throw new Error('cut off'); const type = u32(b, o + 24), e = o + 60; if (type === 1 && !out) { const p = plate(b, o); out = canvas(p.w, p.h); put(p, null, 0, 0, out, 1); } else if (type === 8 && out) {
      const seen = u32(b, e + 28), op = u32(b, e + 40) / 100, mode = u32(b, e + 44); objects++; if (!seen) continue; const p = plate(b, o); let m: Plate | null = null; if (i + 1 < n && u32(b, at(i + 1) + 24) === 4) { m = plate(b, at(i + 1)); if (m.w !== p.w || m.h !== p.h || m.ch !== 1) throw new Error('damaged'); } if (mode) missing.add('merge modes'); put(p, m, u32(b, e + 8) | 0, u32(b, e + 20), out, Math.min(1, op));
    }
  }
  if (!out) throw new Error('no picture inside'); out = flip(out); out.facts = { Objects: objects || undefined, Missing: [...missing].join(', ') || undefined }; return out;
}
