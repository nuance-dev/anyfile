import type { Bytes } from '../../core/types.ts';

/** LZMA without a wrapper: five bytes of settings, a known length, one stream. */
export function lzma(src: Bytes, props: Bytes, size: number): Uint8Array {
  let d = props[0]; if (d >= 225 || size > src.length * 8000 + 65536) throw new Error('This file is damaged.'); const lc = d % 9; d = d / 9 | 0; const lp = d % 5, pb = d / 5 | 0;
  const out = new Uint8Array(size), P = (n: number) => new Uint16Array(n).fill(1024), lit = P(0x300 << lc + lp), isMatch = P(192), isRep = P(12), g0 = P(12), g1 = P(12), g2 = P(12), long0 = P(192), slot = [P(64), P(64), P(64), P(64)], spec = P(128), low = P(16);
  const lens = () => ({ c: P(2), lo: Array.from({ length: 16 }, () => P(8)), mid: Array.from({ length: 16 }, () => P(8)), hi: P(256) }), ml = lens(), rl = lens();
  let at = 5, range = 0xffffffff, code = (src[1] << 24 | src[2] << 16 | src[3] << 8 | src[4]) >>> 0, pos = 0, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  const norm = () => { if (range < 0x1000000) { range = range * 256 >>> 0; if (at > src.length + 8) throw new Error('This file is cut short.'); code = (code << 8 | (src[at++] ?? 0)) >>> 0; } };
  const bit = (p: Uint16Array, i: number) => { const v = p[i], b = (range >>> 11) * v; let r; if (code < b) { range = b; p[i] = v + (2048 - v >> 5); r = 0; } else { range = range - b >>> 0; code = code - b >>> 0; p[i] = v - (v >> 5); r = 1; } norm(); return r; };
  const tree = (p: Uint16Array, n: number) => { let m = 1; for (let i = 0; i < n; i++) m = m << 1 | bit(p, m); return m - (1 << n); }, back = (p: Uint16Array, o: number, n: number) => { let m = 1, s = 0; for (let i = 0; i < n; i++) { const b = bit(p, o + m); m = m << 1 | b; s |= b << i; } return s; };
  const direct = (n: number) => { let r = 0; while (n--) { range >>>= 1; const b = code >= range ? 1 : 0; if (b) code = code - range >>> 0; norm(); r = r * 2 + b; } return r; };
  const len = (l: ReturnType<typeof lens>, ps: number) => bit(l.c, 0) ? bit(l.c, 1) ? 16 + tree(l.hi, 8) : 8 + tree(l.mid[ps], 3) : tree(l.lo[ps], 3);
  while (pos < size) {
    const ps = pos & (1 << pb) - 1;
    if (!bit(isMatch, state * 16 + ps)) {
      const prev = pos ? out[pos - 1] : 0, o = 0x300 * (((pos & (1 << lp) - 1) << lc) + (prev >> 8 - lc)); let s = 1;
      if (state >= 7) { let m = out[pos - r0 - 1]; while (s < 256) { const mb = m >> 7 & 1; m <<= 1; const b = bit(lit, o + (1 + mb << 8) + s); s = s << 1 | b; if (mb !== b) break; } } while (s < 256) s = s << 1 | bit(lit, o + s); out[pos++] = s; state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6; continue;
    }
    let n: number;
    if (bit(isRep, state)) {
      if (!pos) throw new Error('This file is damaged.');
      if (!bit(g0, state)) { if (!bit(long0, state * 16 + ps)) { state = state < 7 ? 9 : 11; if (r0 >= pos) throw new Error('This file is damaged.'); out[pos] = out[pos - r0 - 1]; pos++; continue; } }
      else { let q; if (!bit(g1, state)) q = r1; else { if (!bit(g2, state)) q = r2; else { q = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = q; } n = len(rl, ps); state = state < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0; n = len(ml, ps); state = state < 7 ? 7 : 10; const sl = tree(slot[Math.min(n, 3)], 6);
      if (sl < 4) r0 = sl; else { const k = (sl >> 1) - 1, base = (2 | sl & 1) * 2 ** k; r0 = sl < 14 ? base + back(spec, base - sl, k) : base + direct(k - 4) * 16 + back(low, 0, 4); } if (r0 === 0xffffffff) break;
    }
    if (r0 >= pos) throw new Error('This file is damaged.'); n += 2; const from = pos - r0 - 1; for (let i = 0; i < n && pos < size; i++) out[pos++] = out[from + i];
  }
  return out;
}
