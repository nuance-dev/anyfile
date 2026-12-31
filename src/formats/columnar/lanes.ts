import type { Bytes } from '../../core/types.ts';
const ORDER = [0, 4, 2, 6, 1, 5, 3, 7], norm = (x: bigint): number | bigint => { const n = Number(x); return Number.isSafeInteger(n) ? n : x; };
/** FastLanes: 1024 values at a time, laid out so that a processor can unpack many side by side. type and w are in bits. */
export function lanes(b: Bytes, type: number, w: number, n: number, skip = 0): (number | bigint)[] {
  const out: (number | bigint)[] = new Array(n), across = 1024 / type, wb = type / 8, chunk = 128 * w; if (w > type || Math.ceil((n + skip) / 1024) * chunk > b.length) throw new RangeError('values past the end'); if (!w) return out.fill(0); const big = w > 52;
  for (let c = 0, base = 0; base < n + skip; c++, base += 1024) for (let r = 0; r < type; r++) { const row = ORDER[r >> 3] * 16 + (r & 7) * 128, bit = r * w; for (let l = 0; l < across; l++) {
    const i = base + row + l - skip; if (i < 0 || i >= n) continue; let got = 0, x = 0, y = 0n, at = bit;
    while (got < w) { const k = at >> 3, o = at & 7, m = Math.min(8 - o, w - got), v = b[c * chunk + (across * Math.floor(k / wb) + l) * wb + k % wb] >> o & (1 << m) - 1; if (big) y |= BigInt(v) << BigInt(got); else x += v * 2 ** got; got += m; at += m; } out[i] = big ? norm(y) : x;
  } }
  return out;
}
