import type { Bytes } from '../../core/types.ts';
/** A Protocol Buffers message: field number to everything found under it. */
export type Msg = Map<number, (number | Bytes)[]>;
export function proto(b: Bytes): Msg {
  const m: Msg = new Map(), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 0; const int = () => { let r = 0, k = 1, c, n = 0; do { if (p >= b.length || n++ > 9) throw new RangeError('This file is cut short.'); c = b[p++]; r += (c & 127) * k; k *= 128; } while (c & 128); return r; };
  while (p < b.length) { const t = int(), f = Math.floor(t / 8), w = t % 8; let x: number | Bytes; if (!t) break; if (!f) throw new Error('This file is damaged.'); if (w === 0) x = int(); else if (w === 1) { x = v.getFloat64(p, true); p += 8; } else if (w === 5) { x = v.getFloat32(p, true); p += 4; } else if (w === 2) { const n = int(); if (p + n > b.length) throw new RangeError('This file is cut short.'); x = b.subarray(p, p + n); p += n; } else throw new Error('This file is damaged.'); const a = m.get(f); if (a) a.push(x); else m.set(f, [x]); }
  return m;
}
const utf = new TextDecoder();
export const num = (m: Msg, f: number, d = 0) => { const x = m.get(f)?.at(-1); return typeof x === 'number' ? x : d; };
export const bytes = (m: Msg, f: number) => (m.get(f) ?? []).filter((x): x is Bytes => typeof x !== 'number');
export const str = (m: Msg, f: number) => { const x = m.get(f)?.at(-1); return x && typeof x !== 'number' ? utf.decode(x) : ''; };
export const strs = (m: Msg, f: number) => bytes(m, f).map(x => utf.decode(x));
export const subs = (m: Msg, f: number) => bytes(m, f).map(proto);
/** Whole numbers in a row, packed or not. */
export function nums(m: Msg, f: number): number[] { const o: number[] = []; for (const x of m.get(f) ?? []) if (typeof x === 'number') o.push(x); else { let r = 0, k = 1; for (let i = 0; i < x.length; i++) { const c = x[i]; r += (c & 127) * k; if (c & 128) k *= 128; else { o.push(r); r = 0; k = 1; } } } return o; }
/** Signed numbers written as zigzag. A 64-bit value loses nothing below 2^53. */
export const zig = (n: number) => n % 2 ? -(n + 1) / 2 : n / 2;
