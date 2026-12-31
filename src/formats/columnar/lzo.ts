import type { Bytes } from '../../core/types.ts';
/** LZO1X, from the published description of its byte stream. The low bits of each match say how many literals follow it. */
export function lzo(b: Bytes, out: Uint8Array): number {
  let p = 0, d = 0, state = 0; const u8 = () => { if (p >= b.length) throw new RangeError('damaged LZO data'); return b[p++]; }, long = (base: number) => { let n = base, c; while (!(c = u8())) n += 255; return n + c; };
  const lit = (n: number) => { if (p + n > b.length || d + n > out.length) throw new RangeError('damaged LZO data'); out.set(b.subarray(p, p + n), d); p += n; d += n; }, copy = (back: number, n: number) => { if (back > d || d + n > out.length) throw new RangeError('damaged LZO data'); for (; n > 0; n--, d++) out[d] = out[d - back]; };
  if (b[0] > 17) { const n = u8() - 17; lit(n); state = n < 4 ? n : 4; }
  for (;;) {
    const t = u8(); let low: number;
    if (t < 16) { if (!state) { lit(t ? t + 3 : long(18)); state = 4; continue; } low = t; const h = u8(); if (state === 4) copy((h << 2) + (t >> 2) + 2049, 3); else copy((h << 2) + (t >> 2) + 1, 2); }
    else if (t >= 64) { low = t; const h = u8(); if (t >= 128) copy((h << 3) + (t >> 2 & 7) + 1, 5 + (t >> 5 & 3)); else copy((h << 3) + (t >> 2 & 7) + 1, 3 + (t >> 5 & 1)); }
    else if (t >= 32) { const n = (t & 31 || long(31)) + 2; low = u8(); copy((u8() << 6) + (low >> 2) + 1, n); }
    else { const n = (t & 7 || long(7)) + 2; low = u8(); const back = ((t & 8) << 11) + (u8() << 6) + (low >> 2); if (!back) return d; copy(back + 16384, n); }
    state = low & 3; if (state) lit(state);
  }
}
