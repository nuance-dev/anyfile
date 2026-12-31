import type { Bytes } from '../../core/types.ts';
import { bad, Out } from './kit.ts';

/** A bare LZMA stream, following the public domain description of the format. Size -1 means it ends itself. */
export function lzma(b: Bytes, at: number, props: number, size = -1) {
  if (props >= 225) bad(); const lc = props % 9, lp = Math.floor(props / 9) % 5, pb = Math.floor(props / 45), o = new Out(size < 0 ? 1 << 29 : size), P = (n: number) => new Uint16Array(n).fill(1024);
  let range = 0xffffffff, code = 0; if (b[at++]) bad(); for (let i = 0; i < 4; i++) code = (code << 8 | b[at++]) >>> 0;
  const norm = () => { if (range < 0x1000000) { if (at >= b.length + 8) bad(); range = range << 8 >>> 0; code = (code << 8 | (b[at++] ?? 0)) >>> 0; } };
  const bit = (p: Uint16Array, i: number) => { const v = p[i], k = (range >>> 11) * v; if (code < k) { range = k; p[i] = v + (2048 - v >> 5); norm(); return 0; } range -= k; code -= k; p[i] = v - (v >> 5); norm(); return 1; };
  const tree = (p: Uint16Array, from: number, n: number) => { let m = 1; for (let i = 0; i < n; i++) m = m << 1 | bit(p, from + m); return m - (1 << n); }, back = (p: Uint16Array, from: number, n: number) => { let m = 1, v = 0; for (let i = 0; i < n; i++) { const x = bit(p, from + m); m = m << 1 | x; v |= x << i; } return v; };
  const direct = (n: number) => { let v = 0; while (n--) { range >>>= 1; const x = code >= range ? 1 : 0; if (x) code -= range; v = v * 2 + x; norm(); } return v; };
  const lit = P(0x300 << lc + lp), match = P(192), rep = P(12), g0 = P(12), g1 = P(12), g2 = P(12), long = P(192), slot = P(256), spec = P(128), align = P(16), mk = () => ({ c: P(2), low: P(128), mid: P(128), high: P(256) }), ml = mk(), rl = mk();
  const length = (l: ReturnType<typeof mk>, ps: number) => bit(l.c, 0) ? bit(l.c, 1) ? 16 + tree(l.high, 0, 8) : 8 + tree(l.mid, ps << 3, 3) : tree(l.low, ps << 3, 3);
  let s = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  while (size < 0 || o.n < size) {
    const ps = o.n & (1 << pb) - 1; let n = 0;
    if (!bit(match, s << 4 | ps)) { const prev = o.n ? o.a[o.n - 1] : 0, base = 0x300 * (((o.n & (1 << lp) - 1) << lc) + (prev >> 8 - lc)); let m = 1; if (s >= 7) { let c = o.a[o.n - r0 - 1]; do { const x = c >> 7 & 1; c <<= 1; const y = bit(lit, base + (1 + x << 8) + m); m = m << 1 | y; if (x !== y) break; } while (m < 256); } while (m < 256) m = m << 1 | bit(lit, base + m); o.put(m & 255); s = s < 4 ? 0 : s < 10 ? s - 3 : s - 6; continue; }
    if (bit(rep, s)) {
      if (!o.n) bad(); if (!bit(g0, s)) { if (!bit(long, s << 4 | ps)) { s = s < 7 ? 9 : 11; o.copy(r0 + 1, 1); continue; } } else { let d; if (!bit(g1, s)) d = r1; else { if (!bit(g2, s)) d = r2; else { d = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = d; } n = length(rl, ps); s = s < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0; n = length(ml, ps); s = s < 7 ? 7 : 10; const k = tree(slot, Math.min(n, 3) << 6, 6);
      if (k < 4) r0 = k; else { const x = (k >> 1) - 1; r0 = (2 | k & 1) * 2 ** x; r0 += k < 14 ? back(spec, r0 - k, x) : direct(x - 4) * 16 + back(align, 0, 4); } if (r0 === 0xffffffff) return o.done(size);
    }
    if (r0 >= o.n) bad(); o.copy(r0 + 1, n + 2);
  }
  return o.done(size);
}
