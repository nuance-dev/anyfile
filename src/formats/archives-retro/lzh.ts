import type { Bytes } from '../../core/types.ts';
import { bad, Huff, Msb, Out } from './kit.ts';

/** The LZ77 and Huffman scheme of LHA 2, shared with small changes by ARJ, Zoo and SQZ. */
export interface Shape { np: number; pbit: number; block?: number; nc?: number; len?: (sym: number, r: Msb) => number; dist?: (sym: number, r: Msb) => number }
export function lengths(r: Msb, nn: number, nbit: number, special: number) {
  const n = r.bits(nbit); if (!n) return Huff.one(r.bits(nbit)); const len = new Uint8Array(Math.max(nn, n));
  for (let i = 0; i < n;) { let c = r.bits(3); if (c === 7) while (r.bit()) if (++c > 16) bad(); len[i++] = c; if (i === special) i += r.bits(2); }
  return new Huff(len);
}
function codes(r: Msb, nc: number, pt: Huff) {
  const n = r.bits(9); if (!n) return Huff.one(r.bits(9)); const len = new Uint8Array(Math.max(nc, n));
  for (let i = 0; i < n;) { const c = pt.read(r); if (c > 2) { len[i++] = c - 2; continue; } if (c < 2) { i += c ? r.bits(4) + 3 : 1; continue; } if (nc !== 511) { i += r.bits(9) + 20; continue; } let k = r.bits(7), t = 20 + k; while (k === 127 && t < 600) t += k = r.bits(7); i += t; }
  return new Huff(len);
}
const far = (p: number, r: Msb) => p < 2 ? p : (1 << p - 1) + r.bits(p - 1);
export function lzh(b: Bytes, size: number, s: Shape) {
  const r = new Msb(b), o = new Out(size, 32), nc = s.nc ?? 510; let left = 0, c = Huff.one(0), p = c;
  while (o.n < size) {
    if (!left) { left = r.bits(s.block ?? 16) || 65536; c = codes(r, nc, lengths(r, 19, 5, 3)); p = lengths(r, s.np, s.pbit, -1); }
    left--; const v = c.read(r); if (v < 256) { o.put(v); continue; } const n = s.len ? s.len(v, r) : v - 253, q = p.read(r); o.copy((s.dist ? s.dist(q, r) : far(q, r)) + 1, n);
  }
  return o.done(size);
}
export const LH: Record<string, Shape> = { lh4: { np: 14, pbit: 4 }, lh5: { np: 14, pbit: 4 }, lh6: { np: 16, pbit: 5 }, lh7: { np: 17, pbit: 5 }, lhx: { np: 21, pbit: 5 }, arj: { np: 17, pbit: 5 } };

/** The upper six bits of a distance in LZHUF: 64 codes of 3 to 8 bits. */
export const UPPER = new Huff(Array.from({ length: 64 }, (_, i) => i < 1 ? 3 : i < 4 ? 4 : i < 12 ? 5 : i < 24 ? 6 : i < 48 ? 7 : 8));
/** The self-adjusting code of LZHUF. */
export class Adaptive {
  private f: Uint32Array; private up: Uint16Array; private kid: Uint16Array; private t: number; private n: number;
  constructor(n = 314) {
    this.n = n; const t = this.t = n * 2 - 1; this.f = new Uint32Array(t + 1); this.up = new Uint16Array(t + n); this.kid = new Uint16Array(t);
    for (let i = 0; i < n; i++) { this.f[i] = 1; this.kid[i] = i + t; this.up[i + t] = i; }
    for (let i = 0, j = n; j < t; i += 2, j++) { this.f[j] = this.f[i] + this.f[i + 1]; this.kid[j] = i; this.up[i] = this.up[i + 1] = j; }
    this.f[t] = 0xffffffff; this.up[t - 1] = 0;
  }
  private rebuild() {
    const { f, up, kid, t, n } = this; let j = 0; for (let i = 0; i < t; i++) if (kid[i] >= t) { f[j] = f[i] + 1 >> 1; kid[j++] = kid[i]; }
    for (let i = 0, k = n; k < t; i += 2, k++) { const v = f[i] + f[i + 1]; let a = k; while (a > 0 && v < f[a - 1]) a--; f.copyWithin(a + 1, a, k); f[a] = v; kid.copyWithin(a + 1, a, k); kid[a] = i; }
    for (let i = 0; i < t; i++) { const k = kid[i]; up[k] = i; if (k < t) up[k + 1] = i; }
  }
  read(r: Msb) {
    const { f, up, kid, t } = this; let c = kid[t - 1]; while (c < t) c = kid[c + r.bit()]; const sym = c - t;
    if (f[t - 1] === 0x8000) this.rebuild(); c = up[c];
    do { const k = ++f[c]; let l = c + 1; if (k > f[l]) { while (k > f[l + 1]) l++; f[c] = f[l]; f[l] = k; const i = kid[c], j = kid[l]; up[i] = l; if (i < t) up[i + 1] = l; kid[l] = i; up[j] = c; if (j < t) up[j + 1] = c; kid[c] = j; c = l; } c = up[c]; } while (c);
    return sym;
  }
}
export function lh1(b: Bytes, size: number) {
  const r = new Msb(b), o = new Out(size, 32), h = new Adaptive();
  while (o.n < size) { const c = h.read(r); if (c < 256) o.put(c); else { const u = UPPER.read(r); o.copy((u << 6 | r.bits(6)) + 1, c - 253); } }
  return o.done(size);
}
/** LArc: copies name a place in a ring rather than a distance. */
export function larc(b: Bytes, size: number, five: boolean) {
  const o = new Out(size), n = five ? 4096 : 2048, ring = new Uint8Array(n).fill(32); let w = n - (five ? 18 : 17), i = 0;
  if (five) { for (let c = 0; c < 256; c++) { ring.fill(c, c * 13, c * 13 + 13); ring[3328 + c] = c; ring[3584 + c] = 255 - c; } ring.fill(0, 3840, 3968); }
  const put = (v: number) => { if (o.n < size) o.put(v); ring[w] = v; w = w + 1 & n - 1; };
  if (!five) { const r = new Msb(b); while (o.n < size) if (r.bit()) put(r.bits(8)); else { const p = r.bits(11), l = r.bits(4) + 2; for (let k = 0; k < l; k++) put(ring[p + k & 2047]); } return o.done(size); }
  while (o.n < size) { let f = b[i++]; if (f === undefined) bad(); for (let k = 0; k < 8 && o.n < size; k++, f >>= 1) if (f & 1) put(b[i++]); else { const x = b[i++], y = b[i++]; if (y === undefined) bad(); const p = x | (y & 0xf0) << 4, l = (y & 15) + 3; for (let q = 0; q < l; q++) put(ring[p + q & 4095]); } }
  return o.done(size);
}
