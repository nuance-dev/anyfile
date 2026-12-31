import { Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { bound, count, json, NAMES, nums, type Arr, type Attrs, type Data, type Tree } from './model.ts';

const T = ['', 'i1', 'c1', 'i2', 'i4', 'f4', 'f8', 'u1', 'u2', 'u4', 'i8', 'u8'];
/** The classic layout: a list of dimensions, a list of variables, then the numbers, all big-endian. */
export function netcdf(b: Bytes): Tree {
  const r = new Reader(b, false, 3), v = r.u8(), big = v === 5, n = () => big ? r.u64() : r.u32(), off = () => v === 1 ? r.u32() : r.u64(); if (![1, 2, 5].includes(v)) throw new Error('not netCDF');
  const name = () => { const k = n(), s = r.text(k); r.align(4); return s; }, list = <X,>(tag: number, f: () => X): X[] => { const t = r.u32(), k = n(); if (!t && !k) return []; if (t !== tag || k > r.left) throw new Error('damaged'); return Array.from({ length: k }, f); };
  const value = (t: string, k: number): Data => { if (t === 'c1') return { k: 'text', a: [r.text(k)] }; return { k: 'num', a: nums(r.bytes(k * +t[1]), t, false) }; };
  const attrs = (): Attrs => Object.fromEntries(list(12, () => { const s = name(), t = T[r.u32()], k = n(); if (!t) throw new Error('damaged'); const d = value(t, k); r.align(4); return [s, json(d, 500)] as [string, Json]; }));
  let recs = n(); const dims = list(10, () => ({ name: name(), n: n() })), head = attrs();
  const vars = list(11, () => { const s = name(), k = n(); if (k > 1024) throw new Error('damaged'); const ids = Array.from({ length: k }, () => n()), a = attrs(), t = T[r.u32()]; n(); return { name: s, ids, a, t, at: off() }; });
  for (const x of vars) if (!x.t || x.ids.some(i => !dims[i])) throw new Error('damaged');
  const rec = vars.filter(x => x.ids.length && dims[x.ids[0]].n === 0), one = (x: typeof vars[0]) => count(x.ids.map(i => dims[i].n || 1)) * +x.t[1], pad = (k: number) => Math.ceil(k / 4) * 4, step = rec.length === 1 ? one(rec[0]) : rec.reduce((a, x) => a + pad(one(x)), 0);
  const most = rec.length && step ? Math.floor((b.length - Math.min(...rec.map(x => x.at)) + step - 1) / step) : 0; if (recs > most) recs = Math.max(0, most);
  return { attrs: head, arrays: vars.map(x => {
    const shape = x.ids.map(i => dims[i].n || recs), r0 = rec.includes(x), w = +x.t[1], per = r0 ? one(x) / w : count(shape.slice(1)), char = x.t === 'c1', wide = char ? shape[shape.length - 1] ?? 1 : 1;
    const load = (a: number, e: number): Data => {
      const k = bound((shape.length ? e - a : 1) * per * w); let d: Bytes;
      if (r0) { d = new Uint8Array(k); for (let i = a; i < e; i++) { const p = x.at + i * step; (d as Uint8Array).set(b.subarray(p, p + per * w), (i - a) * per * w); } } else d = b.subarray(x.at + a * per * w, x.at + a * per * w + k);
      if (!char) return { k: 'num', a: nums(d, x.t, false) }; if (shape.length < 2) return { k: 'text', a: [new Reader(d).text(d.length)] }; const rr = new Reader(d); return { k: 'text', a: Array.from({ length: Math.floor(d.length / Math.max(1, wide)) }, () => rr.text(wide).trimEnd()) };
    };
    return { path: x.name, shape: char ? shape.slice(0, -1) : shape, dims: x.ids.map(i => dims[i].name), type: char ? 'text' : NAMES[x.t], size: count(shape) * w, attrs: x.a, load } satisfies Arr;
  }) };
}
