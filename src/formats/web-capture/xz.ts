// XZ, only what older ZIM files need: one stream of LZMA2 blocks without filters.
import type { Bytes } from '../../core/types.ts';

export function unxz(b: Bytes, max = 3e8): Uint8Array {
  if (b[0] !== 0xfd || b[1] !== 0x37 || b[2] !== 0x7a) throw new Error('not xz'); let out = new Uint8Array(Math.min(max, Math.max(1 << 16, b.length * 5))), n = 0, p = 12; const check = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64][b[7] & 15];
  const room = (k: number) => { if (n + k <= out.length) return; if (n + k > max) throw new Error('too big'); const o = new Uint8Array(Math.min(max, Math.max(out.length * 2, n + k))); o.set(out.subarray(0, n)); out = o; };
  const probs = new Uint16Array(16384); let lc = 0, lp = 0, pb = 0, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0, base = 0;
  const reset = () => { probs.fill(1024); state = r0 = r1 = r2 = r3 = 0; };
  // Where each group of probabilities starts.
  const MATCH = 0, REP = 192, REP0 = 204, REP1 = 216, REP2 = 228, LONG = 240, SLOT = 432, SPEC = 688, ALIGN = 816, LEN = 832, RLEN = 1348, LIT = 1864;
  const lzma = (from: number, to: number, until: number) => {
    let range = 0xffffffff, code = 0, q = from + 1; for (let i = 0; i < 4; i++) code = (code << 8 | b[q++]) >>> 0;
    const bit = (i: number) => { const pr = probs[i], bound = (range >>> 11) * pr; let v; if (code < bound) { range = bound; probs[i] = pr + (2048 - pr >> 5); v = 0; } else { range -= bound; code -= bound; probs[i] = pr - (pr >> 5); v = 1; } if (range < 0x1000000) { range = range * 256 >>> 0; code = (code << 8 | b[q++]) >>> 0; } return v; };
    const tree = (at: number, bits: number) => { let m = 1; for (let i = 0; i < bits; i++) m = m << 1 | bit(at + m); return m - (1 << bits); }, back = (at: number, bits: number) => { let m = 1, v = 0; for (let i = 0; i < bits; i++) { const x = bit(at + m); m = m << 1 | x; v |= x << i; } return v; };
    const direct = (bits: number) => { let v = 0; while (bits--) { range >>>= 1; const x = code >= range ? 1 : 0; if (x) code -= range; if (range < 0x1000000) { range = range * 256 >>> 0; code = (code << 8 | b[q++]) >>> 0; } v = v * 2 + x; } return v; };
    const length = (at: number, ps: number) => !bit(at) ? tree(at + 2 + ps * 8, 3) : !bit(at + 1) ? 8 + tree(at + 130 + ps * 8, 3) : 16 + tree(at + 258, 8);
    while (n < until) {
      if (q > to + 5) throw new Error('damaged'); const pos = n - base, ps = pos & (1 << pb) - 1;
      if (!bit(MATCH + state * 16 + ps)) {
        const prev = pos ? out[n - 1] : 0, at = LIT + 768 * (((pos & (1 << lp) - 1) << lc) + (prev >> 8 - lc)); let m = 1; if (state >= 7) { if (r0 >= pos) throw new Error('damaged'); let mb = out[n - r0 - 1]; do { const x = mb >> 7 & 1; mb <<= 1; const y = bit(at + ((1 + x) << 8) + m); m = m << 1 | y; if (x !== y) break; } while (m < 256); } while (m < 256) m = m << 1 | bit(at + m);
        out[n++] = m; state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6; continue;
      }
      let len: number;
      if (bit(REP + state)) {
        if (!bit(REP0 + state)) { if (!bit(LONG + state * 16 + ps)) { if (r0 >= pos) throw new Error('damaged'); state = state < 7 ? 9 : 11; out[n] = out[n - r0 - 1]; n++; continue; } }
        else { let d; if (!bit(REP1 + state)) d = r1; else { if (!bit(REP2 + state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = d; }
        len = length(RLEN, ps); state = state < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0; len = length(LEN, ps); state = state < 7 ? 7 : 10; const slot = tree(SLOT + Math.min(len, 3) * 64, 6);
        if (slot < 4) r0 = slot; else { const k = (slot >> 1) - 1; r0 = (2 | slot & 1) * 2 ** k; r0 += slot < 14 ? back(SPEC + (2 | slot & 1) * (1 << k) - slot, k) : direct(k - 4) * 16 + back(ALIGN, 4); }
      }
      len += 2; if (r0 >= pos || n + len > until) throw new Error('damaged'); for (let i = 0; i < len; i++, n++) out[n] = out[n - r0 - 1];
    }
  };
  while (p < b.length && b[p]) {
    const size = (b[p] + 1) * 4, flags = b[p + 1]; let h = p + 2; const vli = () => { while (b[h++] & 128); }; if (flags & 3) throw new Error('filters'); if (flags & 64) vli(); if (flags & 128) vli(); if (b[h] !== 0x21) throw new Error('filters'); const start = p + size; p = start;
    for (;;) {
      if (p >= b.length) return out.slice(0, n); const c = b[p++]; if (!c) break; if (c === 1 || c >= 0xe0) base = n;
      if (c < 128) { if (c > 2) throw new Error('damaged'); const k = (b[p] << 8 | b[p + 1]) + 1; p += 2; room(k); out.set(b.subarray(p, p + k), n); n += k; p += k; continue; }
      const un = ((c & 31) << 16 | b[p] << 8 | b[p + 1]) + 1, pk = (b[p + 2] << 8 | b[p + 3]) + 1; p += 4; if (c >= 0xc0) { let d = b[p++]; if (d >= 225) throw new Error('damaged'); lc = d % 9; d = d / 9 | 0; lp = d % 5; pb = d / 5 | 0; if (lc + lp > 4) throw new Error('damaged'); } if (c >= 0xa0) reset(); room(un); lzma(p, p + pk, n + un); p += pk;
    }
    p = start + Math.ceil((p - start) / 4) * 4 + check;
  }
  return out.slice(0, n);
}
