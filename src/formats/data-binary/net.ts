// .NET's BinaryFormatter: what C# programs and many games made with it leave on disk.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { loose, Obj, sane, type Val } from './value.ts';

class Ref { id: number; constructor(id: number) { this.id = id; } }
class Nulls { n: number; constructor(n: number) { this.n = n; } }
interface Shape { name: string; keys: string[]; kinds: number[]; extra: (number | null)[] }
export function nrbf(b: Bytes) {
  const r = new Reader(b), objs = new Map<number, Val>(), shapes = new Map<number, Shape>(), fix: (() => void)[] = []; let root = 0;
  const str = () => { let n = 0; for (let i = 0; i < 5; i++) { const c = r.u8(); n |= (c & 127) << i * 7; if (!(c & 128)) break; } return loose(r.bytes(sane(n, r.left))); };
  const ticks = (n: bigint) => { const t = n & 0x3fffffffffffffffn; return new Date(Number((t - 621355968000000000n) / 10000n)); }, span = (n: bigint) => { const s = Number(n) / 1e7, a = Math.abs(s), p = (x: number) => String(Math.floor(x)).padStart(2, '0'); return `${s < 0 ? '-' : ''}${a >= 86400 ? `${Math.floor(a / 86400)} d ` : ''}${p(a / 3600 % 24)}:${p(a / 60 % 60)}:${p(a % 60)}`; };
  const prim = (t: number): Val => { switch (t) { case 1: return !!r.u8(); case 2: return r.u8(); case 3: { const c = r.b[r.pos], n = c < 0x80 ? 1 : c < 0xe0 ? 2 : 3; return loose(r.bytes(n)); } case 5: return str(); case 6: return r.f64(); case 7: return r.i16(); case 8: return r.i32(); case 9: return r.v.getBigInt64((r.pos += 8) - 8, true); case 10: return r.i8(); case 11: return +r.f32().toPrecision(7); case 12: return span(r.v.getBigInt64((r.pos += 8) - 8, true)); case 13: return ticks(r.v.getBigInt64((r.pos += 8) - 8, true)); case 14: return r.u16(); case 15: return r.u32(); case 16: return r.v.getBigUint64((r.pos += 8) - 8, true); case 17: return null; case 18: return str(); } throw new Error('not .NET'); };
  const typeInfo = (n: number) => { const kinds = [...r.bytes(n)]; return { kinds, extra: kinds.map(k => k === 0 || k === 7 ? r.u8() : k === 3 ? (str(), null) : k === 4 ? (str(), r.skip(4), null) : null) }; };
  const shape = (types: boolean): [number, Shape] => { const id = r.i32(), name = str(), n = sane(r.i32(), r.left), keys = Array.from({ length: n }, str); return [id, { name, keys, ...types ? typeInfo(n) : { kinds: keys.map(() => 2), extra: keys.map(() => null) } }]; };
  const fill = (id: number, s: Shape) => { const o = new Obj(tidy(s.name)); objs.set(id, o); shapes.set(id, s); s.keys.forEach((k, i) => { const f: [string, Val] = [k.replace(/^<(.+)>k__BackingField$/, '$1').replace(/^_(?=[a-z])/, ''), null], v = s.kinds[i] === 0 ? prim(s.extra[i]!) : value(); o.f.push(f); later(v, x => { f[1] = x; }); }); fix.push(() => known(o, s.name)); return o; };
  const later = (v: Val | Ref | Nulls, f: (x: Val) => void) => { if (v instanceof Ref) fix.unshift(() => f(objs.get(v.id))); else f(v instanceof Nulls ? null : v); };
  const seq = (n: number): Val[] => { const a: Val[] = []; while (a.length < n) { const v = value(); if (v instanceof Nulls) { for (let i = 0; i < Math.min(v.n, 1e6) && a.length < n; i++) a.push(null); continue; } const i = a.push(null) - 1; later(v, x => { a[i] = x; }); } return a; };
  const value = (): Val | Ref | Nulls => {
    const t = r.u8();
    switch (t) {
      case 1: { const id = r.i32(), s = shapes.get(r.i32()); if (!s) throw new Error('not .NET'); return fill(id, s); } case 2: { const [id, s] = shape(false); return fill(id, s); } case 3: { const [id, s] = shape(false); r.skip(4); return fill(id, s); } case 4: { const [id, s] = shape(true); return fill(id, s); } case 5: { const [id, s] = shape(true); r.skip(4); return fill(id, s); }
      case 6: { const id = r.i32(), s = str(); objs.set(id, s); return s; } case 8: return prim(r.u8()); case 9: return new Ref(r.i32()); case 10: return new Nulls(1); case 12: r.skip(4); str(); return value(); case 13: return new Nulls(r.u8()); case 14: return new Nulls(sane(r.i32(), 1e8));
      case 7: { const id = r.i32(), k = r.u8(), rank = r.i32(); if (rank < 1 || rank > 32) throw new Error('not .NET'); const dims = Array.from({ length: rank }, () => r.i32()); if (k > 2) r.skip(rank * 4); const { kinds, extra } = typeInfo(1), n = dims.reduce((a, x) => a * x, 1); if (kinds[0] === 0) sane(n, r.left); const flat = kinds[0] === 0 ? Array.from({ length: n }, () => prim(extra[0]!)) : seq(sane(n, 1e7)); objs.set(id, flat); if (rank > 1) fix.push(() => { let a: Val[] = flat.slice(); for (const d of dims.slice(1).reverse()) { if (!d) return; const up: Val[] = []; for (let i = 0; i < a.length; i += d) up.push(a.slice(i, i + d)); a = up; } flat.splice(0, flat.length, ...a.slice(0, 1e5)); }); return flat; }
      case 15: { const id = r.i32(), n = sane(r.i32(), r.left), k = r.u8(), a: Val = k === 2 ? r.bytes(n) : Array.from({ length: n }, () => prim(k)); objs.set(id, a); return a; } case 16: case 17: { const id = r.i32(), a = seq(sane(r.i32(), 1e8)); objs.set(id, a); return a; }
    }
    throw new Error('not .NET');
  };
  if (r.u8() !== 0) throw new Error('not .NET'); root = r.i32(); r.skip(12); let cut = false; try { while (!r.end && r.b[r.pos] !== 11) value(); if (r.end) cut = true; } catch (e) { if (!objs.has(root)) throw e; cut = true; }
  for (const f of fix) f(); return { v: objs.get(root), cut };
}
const tidy = (n: string): string => { const m = /^([^[]+?)`\d+\[(.*)\]$/.exec(n); return (m ? `${m[1]}<${[...m[2].matchAll(/\[([^,[\]]+(?:`\d+\[.*?\]\])?)[^\]]*\]/g)].map(x => tidy(x[1]).replace(/^System\./, '')).join(', ')}>` : n).replace(/\+/g, '.').replace(/^System\.Collections\.Generic\./, ''); };
function known(o: Obj, n: string) {
  if (/^System\.Collections\.Generic\.List`1/.test(n)) { const a = o.get('items'), k = Number(o.get('size')); if (Array.isArray(a)) o.is = { v: a.slice(0, k) }; else if (a instanceof Uint8Array) o.is = { v: a.subarray(0, k) }; } else if (n === 'System.Collections.ArrayList') { const a = o.get('items'); if (Array.isArray(a)) o.is = { v: a.slice(0, Number(o.get('size'))) }; }
  else if (/^System\.Collections\.Generic\.(Dictionary|SortedDictionary|SortedList)`2/.test(n)) { const a = o.get('KeyValuePairs'), m = new Map<Val, Val>(); if (Array.isArray(a)) for (const p of a) if (p instanceof Obj) m.set(p.get('key'), p.get('value')); if (Array.isArray(a) || !o.get('HashSize')) o.is = { v: m }; } else if (n === 'System.Collections.Hashtable') { const k = o.get('Keys'), v = o.get('Values'); if (Array.isArray(k) && Array.isArray(v)) o.is = { v: new Map(k.map((x, i) => [x, v[i]] as [Val, Val])) }; }
  else if (/^System\.Collections\.Generic\.HashSet`1/.test(n)) { const a = o.get('Elements'); if (Array.isArray(a)) o.is = { v: a }; } else if (n === 'System.Version') o.is = { v: ['Major', 'Minor', 'Build', 'Revision'].map(k => Number(o.get(k) ?? o.get(k.toLowerCase()))).filter(x => x >= 0).join('.') };
  else if (n === 'System.Guid') { const h = (k: string, w: number) => (Number(o.get(k)) >>> 0).toString(16).padStart(8, '0').slice(-w); o.is = { v: `${h('a', 8)}-${h('b', 4)}-${h('c', 4)}-${h('d', 2)}${h('e', 2)}-${['f', 'g', 'h', 'i', 'j', 'k'].map(k => h(k, 2)).join('')}` }; } else if (o.f.length === 1 && o.f[0][0] === 'value__') o.is = { v: o.f[0][1] };
}
