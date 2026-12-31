// The oldest MATLAB layout: named matrices, one after another.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { BYTES, nums, type Kind, type Nums } from './kit.ts';
export function mat4(b: Bytes) {
  const r = new Reader(b), v = new Map<string, { k: Kind; at: number; n: number }>(); while (r.left > 20) { const t = r.i32(), rows = r.i32(), cols = r.i32(); r.skip(4); const nl = r.i32(); if (nl < 1 || nl > 256 || rows < 0 || cols < 0 || t < 0 || t > 100) break; const name = r.text(nl), k = (['f64', 'f32', 'i32', 'i16', 'u16', 'u8'] as Kind[])[Math.floor(t / 10) % 10]; if (!k) break; const n = rows * cols; v.set(name, { k, at: r.pos, n }); r.skip(n * BYTES[k]); }
  return { v, get: (k: string): Nums | undefined => { const e = v.get(k); return e && nums(b, e.at, e.k, e.n); } };
}
