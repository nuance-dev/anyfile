// One way to ask for numbers in HDF5 and in classic netCDF files.
import type { Bytes, Json } from '../../core/types.ts';
import { Hdf5 } from '../arrays/hdf5.ts';
import { bound, count, plain, type Attrs, type Data } from '../arrays/model.ts';
import { netcdf } from '../arrays/netcdf.ts';
import type { Nums } from './grid.ts';

interface Item { shape?: number[]; attrs: Attrs; load?: (a: number, b: number) => Data | Promise<Data>; el?: number }
export class Store {
  private items = new Map<string, Item>(); private h?: Hdf5; private sub = new Map<string, string[]>();
  static async open(b: Bytes) {
    const s = new Store();
    if (b[0] === 0x43 && b[1] === 0x44 && b[2] === 0x46) { const t = netcdf(b); s.items.set('', { attrs: t.attrs ?? {} }); for (const a of t.arrays) s.items.set(a.path, { shape: a.shape, attrs: a.attrs ?? {}, load: a.load }); }
    else { const h = s.h = new Hdf5(b); h.decode = (d, t, n) => { if (!(t.w > 0)) throw new Error('Part of this file is damaged.'); return Hdf5.prototype.decode.call(h, d, t, n); }; await h.open(); for (const [p, n] of h.nodes) { const inner = n.type?.c === 10 ? n.type.dims! : []; s.items.set(p.replace(/^\//, ''), { shape: n.group ? undefined : [...n.dims!, ...inner], attrs: n.attrs, load: n.load, el: count(inner) }); } }
    for (const p of [...s.items.keys(), ...(s.h ? [...s.h.links.keys()].map(k => k.replace(/^\//, '')) : [])]) { if (!p) continue; const i = p.lastIndexOf('/'), d = i < 0 ? '' : p.slice(0, i), l = s.sub.get(d); if (l) l.push(p.slice(i + 1)); else s.sub.set(d, [p.slice(i + 1)]); }
    return s;
  }
  private at(p: string): Item | undefined {
    p = p.replace(/^\/|\/$/g, ''); const i = this.items.get(p); if (i || !this.h) return i;
    const parts = p.split('/'); let q = ''; for (const x of parts) { q = this.h.follow(`${q}/${x}`); } return this.items.get(q.replace(/^\//, ''));
  }
  has(p: string) { return !!this.at(p); }
  kids(p: string) { return this.sub.get(p.replace(/^\/|\/$/g, '')) ?? []; }
  shape(p: string) { return this.at(p)?.shape; }
  attr(p: string, n: string): Json | undefined { return this.at(p)?.attrs[n]; }
  all() { return [...this.items.keys()]; }
  nums(p: string, a = 0, b?: number): Nums {
    const i = this.at(p); if (!i?.shape || !i.load) throw new Error('Part of this file is missing.'); bound(count(i.shape)); const d = i.load(a, b ?? i.shape[0] ?? 1) as Data; if (d instanceof Promise || d.k !== 'num') throw new Error('Part of this file cannot be read.'); return plain(d.a);
  }
  text(p: string): string[] { const i = this.at(p); if (!i?.load || !i.shape) return []; const d = i.load(0, i.shape[0] ?? 1) as Data; return d.k === 'text' ? d.a : d.k === 'any' ? d.a.map(String) : d.k === 'num' ? [new TextDecoder().decode(Uint8Array.from(plain(d.a))).replace(/\0.*$/s, '')] : []; }
}
