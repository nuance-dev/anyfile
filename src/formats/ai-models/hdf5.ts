// As much of HDF5 as Keras writes: groups, attributes, and arrays kept in one piece.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { raw, total, type Tensor } from './tensors.ts';

interface Kind { cls: number; size: number; type: string; text?: 'fixed' | 'var'; big?: boolean }
export interface H5 { attrs: Record<string, any>; kids: Map<string, H5>; kind?: Kind; shape?: number[]; data?: Bytes }
const utf8 = new TextDecoder(), NONE = 0xffffffffffffffff;

export function hdf5(b: Bytes): H5 {
  let base = 0; while (base < b.length && !(b[base] === 0x89 && b[base + 1] === 0x48 && b[base + 2] === 0x44 && b[base + 3] === 0x46)) base = base ? base * 2 : 512; if (base >= b.length) throw new Error('This is not an HDF5 file');
  const ver = b[base + 8]; let O = 8, L = 8, root = 0, made = 0; const r = new Reader(b), num = (n: number, q = r) => n === 8 ? q.u64() : n === 4 ? q.u32() : q.u16();
  if (ver < 2) { O = b[base + 13]; L = b[base + 14]; r.seek(base + 24 + (ver ? 4 : 0) + 4 * O); r.skip(O); root = num(O); } else { O = b[base + 9]; L = b[base + 10]; r.seek(base + 12 + 3 * O); root = num(O); }
  const kind = (q: Reader): Kind => { const at = q.u8(), f = q.u24(), size = q.u32(), cls = at & 15; if (cls === 0) return { cls, size, type: `${f & 8 ? 'int' : 'uint'}${size * 8}`, big: !!(f & 1) }; if (cls === 1) return { cls, size, type: `float${size * 8}`, big: !!(f & 1) }; if (cls === 3) return { cls, size, type: 'text', text: 'fixed' }; if (cls === 9) return { cls, size, type: (f & 15) === 1 ? 'text' : 'list', text: (f & 15) === 1 ? 'var' : undefined }; if (cls === 8) return { cls, size, type: size === 1 ? 'bool' : 'choice' }; return { cls, size, type: 'other' }; };
  const space = (q: Reader): number[] => { const v = q.u8(), n = q.u8(); q.skip(v === 1 ? 6 : 2); if (n > 32) throw new Error('This file is damaged'); return Array.from({ length: n }, () => num(L, q)); };
  const heap = (at: number, i: number): Bytes => { const q = new Reader(b, true, at + 8), end = at + num(L, q); while (q.pos + 8 + L <= end) { const id = q.u16(); q.skip(6); const n = num(L, q); if (!id) break; if (id === i) return q.bytes(n); q.skip(Math.ceil(n / 8) * 8); } return new Uint8Array(); };
  const value = (k: Kind, shape: number[], d: Bytes): any => {
    const n = total(shape); if (n > 1e6) return `${n} values`; if (k.text) { const q = new Reader(d), out: string[] = []; for (let i = 0; i < n; i++) { if (k.text === 'fixed') out.push(q.text(k.size)); else { const len = q.u32(), at = num(O, q), id = q.u32(); out.push(len ? utf8.decode(heap(at, id).subarray(0, len)) : ''); } } return shape.length ? out : out[0]; }
    const v = raw(k.type, shape.length ? shape : [1], d, k.big)(1e6); return v ? shape.length ? Array.from(v) : k.type === 'bool' ? !!v[0] : v[0] : null;
  };
  const attribute = (d: Bytes, out: Record<string, any>) => { const q = new Reader(d), v = q.u8(); q.skip(1); const a = q.u16(), t = q.u16(), s = q.u16(); if (v === 3) q.skip(1); const pad = (n: number) => v === 1 ? Math.ceil(n / 8) * 8 : n; const name = new Reader(q.bytes(pad(a))).text(a), k = kind(new Reader(q.bytes(pad(t)))), sh = space(new Reader(q.bytes(pad(s)))); out[name] = value(k, sh, d.subarray(q.pos)); };
  const node = (at: number, depth: number): H5 => {
    const me: H5 = { attrs: {}, kids: new Map() }, blocks: [number, number][] = [], v2 = b[at] === 0x4f && b[at + 1] === 0x48; if (depth > 30 || ++made > 2e5) throw new Error('This file is damaged'); let flags = 0, links: [string, number][] = [];
    if (v2) { r.seek(at + 5); flags = r.u8(); if (flags & 32) r.skip(16); if (flags & 16) r.skip(4); const w = 1 << (flags & 3), n = w === 1 ? r.u8() : num(w); blocks.push([r.pos, n]); } else { r.seek(at + 8); const n = r.u32(); blocks.push([at + 16, n]); }
    for (let i = 0; i < blocks.length && i < 1000; i++) {
      let [p, n] = blocks[i]; const end = Math.min(b.length, p + n), lead = v2 ? 4 + (flags & 4 ? 2 : 0) : 8;
      while (p + lead <= end) {
        r.seek(p); const t = v2 ? r.u8() : r.u16(), size = r.u16(), d = b.subarray(p + lead, p + lead + size); p += lead + size; const q = new Reader(d);
        try {
          if (t === 0x10) { const a = num(O, q), l = num(L, q); blocks.push(v2 ? [a + 4, l - 8] : [a, l]); } else if (t === 1) me.shape = space(q); else if (t === 3) me.kind = kind(q); else if (t === 12) attribute(d, me.attrs);
          else if (t === 8) { const v = q.u8(); if (v === 3) { const c = q.u8(); if (c === 0) { const n = q.u16(); me.data = q.bytes(n); } else if (c === 1) { const a = num(O, q), l = num(L, q); if (a < NONE && a + l <= b.length) me.data = b.subarray(a, a + l); } } }
          else if (t === 17) links = table(num(O, q), num(O, q)); else if (t === 6) { q.skip(1); const f = q.u8(), lt = f & 8 ? q.u8() : 0; if (f & 4) q.skip(8); if (f & 16) q.skip(1); const w = 1 << (f & 3), n = w === 1 ? q.u8() : num(w, q), name = utf8.decode(q.bytes(n)); if (!lt) links.push([name, num(O, q)]); }
        } catch (e) { if (t === 17) throw e; }
      }
    }
    for (const [name, a] of links) if (a > 0 && a < b.length) me.kids.set(name, node(a, depth + 1)); return me;
  };
  const table = (tree: number, names: number): [string, number][] => {
    const q = new Reader(b, true, names + 8 + 2 * L), text = num(O, q), out: [string, number][] = [], walk = (at: number, d: number) => { if (d > 20 || out.length > 1e5) return; const q = new Reader(b, true, at), sig = q.str(4); if (sig === 'TREE') { q.skip(2); const n = q.u16(); q.skip(2 * O + L); for (let i = 0; i < n; i++) { const c = num(O, q); q.skip(L); walk(c, d + 1); } } else if (sig === 'SNOD') { q.skip(2); const n = q.u16(); for (let i = 0; i < n; i++) { const nm = num(O, q), a = num(O, q); q.skip(24); out.push([new Reader(b, true, text + nm).cstr(), a]); } } }; walk(tree, 0); return out;
  };
  return node(root, 0);
}
/** Every array below a group, under its full name. */
export function arrays(n: H5, path = '', out: Tensor[] = []): Tensor[] { for (const [k, c] of n.kids) { const p = path ? `${path}/${k}` : k; if (c.shape && c.kind && c.kind.cls < 2) out.push({ name: p, type: c.kind.type, shape: c.shape, size: total(c.shape) * c.kind.size, axes: 'hwio', data: c.data ? raw(c.kind.type, c.shape, c.data, c.kind.big) : undefined }); arrays(c, p, out); } return out; }
