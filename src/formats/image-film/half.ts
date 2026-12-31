// 16 bit floats, by table.
const f = new Float32Array(1), u = new Uint32Array(f.buffer);
export const fromHalf = (h: number) => { const s = h & 0x8000 ? -1 : 1, e = h >> 10 & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };
let table: Float32Array | undefined;
export const halves = () => { if (!table) { table = new Float32Array(65536); for (let i = 0; i < 65536; i++) table[i] = fromHalf(i); } return table; };
/** Rounds to the nearest even, as Imath does. */
export function toHalf(x: number) {
  f[0] = x; const b = u[0], s = b >>> 16 & 0x8000, a = b & 0x7fffffff;
  if (a >= 0x47800000) return s | (a > 0x7f800000 ? 0x7e00 : 0x7c00);
  if (a < 0x38800000) { f[0] = Math.abs(x) + 0.5; return s | (u[0] - 0x3f000000); }
  return s | (a + 0xfff + (a >>> 13 & 1) - 0x38000000) >>> 13;
}
