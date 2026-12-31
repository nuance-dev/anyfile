// Enough of HDF5 to walk its folders and read plain, chunked and zipped arrays of numbers.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { count, nums, room, type Kind, type Nums } from './kit.ts';

type Msg = { t: number; at: number; n: number };
interface Type { cls: number; size: number; le: boolean; signed: boolean }
export type Val = number[] | string;
export class H5 {
  private r: Reader; private root: number; private O = 8; private L = 8; readonly b: Bytes;
  constructor(b: Bytes) {
    this.b = b; const r = this.r = new Reader(b), v = r.seek(8).u8(); if (v < 2) { this.O = r.seek(13).u8(); this.L = r.u8(); r.seek(v ? 28 : 24); const base = this.off(); if (base) throw new Error('not read'); this.off(); this.off(); this.off(); this.off(); this.root = this.off(); } else { this.O = r.seek(9).u8(); this.L = r.u8(); r.skip(1); this.off(); this.off(); this.off(); this.root = this.off(); } if (this.O !== 8 && this.O !== 4) throw new Error('damaged');
  }
  private off() { return this.O === 8 ? this.r.u64() : this.r.u32(); } private len() { return this.L === 8 ? this.r.u64() : this.r.u32(); }
  private msgs(at: number): Msg[] {
    const r = this.r.seek(at), out: Msg[] = []; if (r.str(4) === 'OHDR') {
      r.skip(1); const f = r.u8(); if (f & 32) r.skip(16); if (f & 16) r.skip(4); const n = [r.u8.bind(r), r.u16.bind(r), r.u32.bind(r), r.u64.bind(r)][f & 3](), run = [[r.pos, r.pos + n]]; for (let k = 0; k < run.length && k < 200; k++) { r.seek(run[k][0]); while (r.pos + 4 <= run[k][1]) { const t = r.u8(), s = r.u16(); r.skip(1); if (f & 4) r.skip(2); const p = r.pos; if (t === 16) { const o = this.off(), l = this.len(); run.push([o + 4, o + l - 4]); } else if (t) out.push({ t, at: p, n: s }); r.seek(p + s); } } return out;
    }
    r.seek(at + 8); const n = r.u32(), run = [[at + 16, at + 16 + n]]; for (let k = 0; k < run.length && k < 200; k++) { r.seek(run[k][0]); while (r.pos + 8 <= run[k][1]) { const t = r.u16(), s = r.u16(); r.skip(4); const p = r.pos; if (t === 16) { const o = this.off(), l = this.len(); run.push([o, o + l]); } else if (t) out.push({ t, at: p, n: s }); r.seek(p + s); } } return out;
  }
  private kids(at: number): Map<string, number> {
    const o = new Map<string, number>(), r = this.r; for (const m of this.msgs(at)) {
      if (m.t === 17) { r.seek(m.at); const tree = this.off(), heap = this.off(); r.seek(heap + 8 + 2 * this.L); const names = this.off(); const walk = (p: number, d: number) => { if (d > 8) return; r.seek(p); const sig = r.str(4); if (sig === 'TREE') { r.skip(2); const n = r.u16(); r.skip(2 * this.O); const go: number[] = []; for (let i = 0; i < n; i++) { this.len(); go.push(this.off()); } go.forEach(g => walk(g, d + 1)); } else if (sig === 'SNOD') { r.skip(2); const n = r.u16(), at = r.pos; for (let i = 0; i < n; i++) { r.seek(at + i * (2 * this.O + 24)); const nm = this.off(), hd = this.off(); r.seek(names + nm); o.set(r.cstr(), hd); } } }; walk(tree, 0); }
      if (m.t === 6) { r.seek(m.at + 1); const f = r.u8(), type = f & 8 ? r.u8() : 0; if (f & 4) r.skip(8); if (f & 16) r.skip(1); const n = [r.u8.bind(r), r.u16.bind(r), r.u32.bind(r), r.u64.bind(r)][f & 3](), name = r.text(n); if (!type) o.set(name, this.off()); }
    } return o;
  }
  /** Where an object lives, by path. */
  find(path: string): number | null { let at = this.root; for (const p of path.split('/').filter(Boolean)) { const n = this.kids(at).get(p); if (n === undefined) return null; at = n; } return at; }
  names(path: string) { const at = this.find(path); return at === null ? [] : [...this.kids(at).keys()]; }
  private type(at: number): Type { const r = this.r.seek(at), c = r.u8() & 15, f = r.u8(); r.skip(2); return { cls: c, size: r.u32(), le: !(f & 1), signed: !!(f & 8) }; }
  private space(at: number) { const r = this.r.seek(at), v = r.u8(), n = r.u8(); r.skip(v === 1 ? 6 : 2); return Array.from({ length: n }, () => this.len()); }
  private kind(t: Type): Kind { const k = t.cls === 1 ? `f${t.size * 8}` : t.cls === 0 ? `${t.signed ? 'i' : 'u'}${t.size * 8}` : ''; if (!/^([iu](8|16|32|64)|f(32|64))$/.test(k)) throw new Error('its numbers are stored in a way that cannot be read'); return k as Kind; }
  attrs(at: number): Map<string, Val> {
    const out = new Map<string, Val>(), r = this.r; for (const m of this.msgs(at)) if (m.t === 12) try {
      r.seek(m.at); const v = r.u8(); r.skip(1); const nn = r.u16(), nt = r.u16(), ns = r.u16(); if (v === 3) r.skip(1); const pad = (n: number) => v === 1 ? Math.ceil(n / 8) * 8 : n, p = r.pos, name = r.text(nn), t = this.type(p + pad(nn)), d = this.space(p + pad(nn) + pad(nt)), q = p + pad(nn) + pad(nt) + pad(ns), n = count(d); if (n > 1e5) continue;
      out.set(name, t.cls === 3 ? r.seek(q).text(t.size) : [...nums(this.b, q, this.kind(t), n, t.le)]);
    } catch { /* an attribute that cannot be read is only missing */ } return out;
  }
  async data(at: number): Promise<{ dims: number[]; a: Nums }> {
    const r = this.r, ms = this.msgs(at), g = (t: number) => { const m = ms.find(m => m.t === t); if (!m) throw new Error('damaged'); return m.at; }, dims = this.space(g(1)), t = this.type(g(3)), kind = this.kind(t), lay = g(8); if (dims.length) room(dims); const n = count(dims), v = r.seek(lay).u8(); if (v !== 3) throw new Error('its arrays are laid out in a way that cannot be read'); const cls = r.u8();
    if (cls === 0) { const s = r.u16(); return { dims, a: nums(this.b, r.pos, kind, Math.min(n, s / t.size), t.le) }; } if (cls === 1) { const o = this.off(); return { dims, a: o > this.b.length ? new Float32Array(n) : nums(this.b, o, kind, n, t.le) }; } if (cls !== 2) throw new Error('its arrays are laid out in a way that cannot be read');
    const nd = r.u8(), tree = this.off(), ch = Array.from({ length: nd - 1 }, () => r.u32()), fm = ms.find(m => m.t === 11), filters: { id: number }[] = []; room(ch); if (fm) { r.seek(fm.at); const fv = r.u8(), c = r.u8(); if (fv === 1) r.skip(6); for (let i = 0; i < c; i++) { const id = r.u16(), nl = fv === 1 || id > 255 ? r.u16() : 0; r.skip(2); const nv = r.u16(); r.skip(nl + (fv === 1 ? (8 - nl % 8) % 8 : 0) + nv * 4 + (fv === 1 && nv & 1 ? 4 : 0)); filters.push({ id }); } }
    const out = new Uint8Array(n * t.size), s = t.size, dst = dims.map((_, i) => count(dims.slice(i + 1))), src = ch.map((_, i) => count(ch.slice(i + 1))), full = count(ch) * s, list: { o: number[]; at: number; n: number; mask: number }[] = [];
    const walk = (p: number, d: number) => { if (d > 8 || p > this.b.length || list.length > 1e6) return; r.seek(p); if (r.str(4) !== 'TREE') throw new Error('damaged'); r.skip(1); const lv = r.u8(), k = r.u16(); r.skip(2 * this.O); const down: number[] = []; for (let i = 0; i < k; i++) { const sz = r.u32(), mask = r.u32(), o = Array.from({ length: nd }, () => r.u64()), at = this.off(); if (lv) down.push(at); else list.push({ o, at, n: sz, mask }); } down.forEach(x => walk(x, d + 1)); }; walk(tree, 0);
    for (const c of list) {
      let d: Bytes = this.b.subarray(c.at, c.at + c.n); for (let i = filters.length - 1; i >= 0; i--) { if (c.mask >> i & 1) continue; const id = filters[i].id; if (id === 1) d = await inflate(d, 'deflate', full + 1024); else if (id === 2) { const o = new Uint8Array(d.length), m = Math.floor(d.length / s); for (let j = 0; j < s; j++) for (let e = 0; e < m; e++) o[e * s + j] = d[j * m + e]; d = o; } else if (id === 3) d = d.subarray(0, d.length - 4); else throw new Error('it is packed in a way that cannot be read'); } if (d.length < full) throw new Error('the file is cut short');
      const nx = ch.length, row = (ax: number, sp: number, dp: number) => { const m = Math.min(ch[ax], dims[ax] - c.o[ax]); if (m <= 0) return; if (ax === nx - 1) { out.set(d.subarray(sp * s, (sp + m) * s), (dp + c.o[ax]) * s); return; } for (let i = 0; i < m; i++) row(ax + 1, sp + i * src[ax], dp + (c.o[ax] + i) * dst[ax]); }; row(0, 0, 0);
    } return { dims, a: nums(out, 0, kind, n, t.le) };
  }
}
