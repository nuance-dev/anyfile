import { ascii } from '../../core/bytes.ts';
import type { Bytes, Input } from '../../core/types.ts';
import { turn } from './jpg.ts';
import { canvas, need, type Img } from './px.ts';

/** Kodak Photo CD. The disc stores a small picture, then what is missing to double it, twice. */
export function photocd({ bytes: b }: Input): Img {
  if (ascii(b, 0, 7) === 'PCD_OPA') throw new Error('an index of small pictures'); const base = 0x30000; need(b, base, 768 * 768, .99); let w = 768, h = 512, Y: Uint8Array = new Uint8Array(w * h), C1: Uint8Array = new Uint8Array(w * h / 4), C2: Uint8Array = new Uint8Array(w * h / 4);
  for (let y = 0; y < h; y += 2) { const p = base + y / 2 * 2304; Y.set(b.subarray(p, p + 1536), y * w); C1.set(b.subarray(p + 1536, p + 1920), y / 2 * 384); C2.set(b.subarray(p + 1920, p + 2304), y / 2 * 384); }
  let best = 'Base', at = 0xc0000; try { for (const [skip, name] of [[4, '4 Base'], [12, '16 Base']] as const) { const p = at + skip * 2048; if (b.length < p + 4096) break; const l = [grow(Y, w, h), grow(C1, w / 2, h / 2), grow(C2, w / 2, h / 2)], e = deltas(b, p, l, w * 2, h * 2, skip === 12); if (!e) break; [Y, C1, C2] = l; w *= 2; h *= 2; best = name; at = Math.ceil(e / 2048) * 2048; } } catch { /* the smaller one is whole */ }
  const i = canvas(w, h), o = i.rgba; for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++, q += 4) { const c = (y >> 1) * (w >> 1) + (x >> 1), v = ycc(Y[y * w + x], C1[c], C2[c]); o[q] = v[0]; o[q + 1] = v[1]; o[q + 2] = v[2]; o[q + 3] = 255; }
  const r = turn(i, [1, 8, 3, 6][b[0xe02] & 3]); r.facts = { Resolution: best }; return r;
}
/** Photo CD keeps whites brighter than paper. They are rolled off instead of cut. */
const CURVE = Uint8Array.from({ length: 400 }, (_, i) => i < 200 ? i * .98 + .5 : Math.min(255, 196 + 59 * (1 - Math.exp(-(i - 200) / 52)) * 1.06));
const tone = (v: number) => CURVE[v < 0 ? 0 : v > 399 ? 399 : v | 0];
/** Photo YCC to red, green and blue. */
export const ycc = (y: number, a: number, b: number): [number, number, number] => { const l = 1.3584 * y, u = a - 156, v = b - 137; return [tone(l + 1.8215 * v), tone(l - .4303 * u - .9271 * v), tone(l + 2.2179 * u)]; };
function grow(s: Uint8Array, w: number, h: number): Uint8Array { const W = w * 2, o = new Uint8Array(W * h * 2); for (let y = 0; y < h; y++) { const a = y * w, z = Math.min(h - 1, y + 1) * w, r = y * 2 * W; for (let x = 0; x < w; x++) { const n = x + 1 < w ? x + 1 : x, p = s[a + x], q = s[a + n], t = s[z + x], v = s[z + n]; o[r + x * 2] = p; o[r + x * 2 + 1] = p + q + 1 >> 1; o[r + W + x * 2] = p + t + 1 >> 1; o[r + W + x * 2 + 1] = p + q + t + v + 2 >> 2; } } return o; }
/** Huffman coded corrections, line by line behind sync marks. Returns where they end, or 0 when there are none. */
function deltas(b: Bytes, p: number, l: Uint8Array[], w: number, h: number, colour: boolean): number {
  const tables: { len: Uint8Array; key: Int8Array }[] = []; for (let t = 0; t < (colour ? 3 : 1); t++) { const len = new Uint8Array(65536), key = new Int8Array(65536), n = b[p++] + 1; for (let i = 0; i < n; i++, p += 4) { const k = b[p] + 1, c = b[p + 1] << 8 | b[p + 2]; if (k > 16) return 0; len.fill(k, c, c + (1 << 16 - k)); key.fill(b[p + 3], c, c + (1 << 16 - k)); } tables.push({ len, key }); }
  let bit = p * 8, seen = 0; const end = b.length * 8 - 32, peek = (n: number) => { const q = bit >> 3, s = bit & 7; return ((b[q] << 16 | b[q + 1] << 8 | b[q + 2]) >> (24 - n - s)) & (1 << n) - 1; }, sync = () => { const q = bit >> 3, s = bit & 7, a = (b[q] << 24 | b[q + 1] << 16 | b[q + 2] << 8 | b[q + 3]) >>> 0; return ((a << s) >>> 8) === 0xfffffe; };
  const seek = () => { while (bit < end && !sync()) bit++; return bit < end; };
  while (seek()) {
    bit += 24; const v = peek(16); bit += 16; const plane = v >> 14, row = v >> 1 & 0x1fff; if (row >= h) break; const k = plane === 0 ? 0 : plane === 2 ? 1 : plane === 3 ? 2 : -1; if (k < 0 || k && !colour) continue; const W = k ? w >> 1 : w, o = l[k], at = (k ? row >> 1 : row) * W, t = tables[k]; seen++;
    for (let x = 0; x < W && bit < end; x++) { const c = peek(16), n = t.len[c]; if (!n) break; bit += n; const s = o[at + x] + t.key[c]; o[at + x] = s < 0 ? 0 : s > 255 ? 255 : s; }
  } return seen > h / 2 ? bit + 7 >> 3 : 0;
}
