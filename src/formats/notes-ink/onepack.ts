// Sections as OneDrive and SharePoint hand them out: the same objects, wrapped in the file sync protocol's data elements.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { props, type Obj, type Space, type Store } from './onestore.ts';

const DEFAULT = 'b9fade84a3aa0d4aa3a8520c77ac7073', gid = (r: Reader) => { let s = ''; for (const x of r.bytes(16)) s += x.toString(16).padStart(2, '0'); return s; };
const int = (r: Reader): number => { const a = r.u8(); if (!a) return 0; if (a === 128) return r.u64(); let n = 0; while (!(a >> n & 1)) n++; let v = a >> n + 1, k = 2 ** (7 - n); for (let i = 0; i < n; i++) { v += r.u8() * k; k *= 256; } return v; };
const xid = (r: Reader): string => { const a = r.u8(); if (!a) return ''; if ((a & 7) === 4) return at(gid(r), a >> 3); if ((a & 63) === 32) { const v = a >> 6 | r.u8() << 2; return at(gid(r), v); } if ((a & 127) === 64) { const v = a >> 7 | r.u16() << 1; return at(gid(r), v); } if (a === 128) { const v = r.u32(); return at(gid(r), v); } throw new Error('bad id'); }, at = (g: string, v: number) => `${g}:${v}`, many = <T>(r: Reader, f: (r: Reader) => T) => { const n = int(r); if (n > r.left) throw new Error('cut'); return Array.from({ length: n }, () => f(r)); }, cell = (r: Reader): [string, string] => [xid(r), xid(r)];
interface Group { decl: { id: string; part: number }[]; data: { refs: string[]; cells: [string, string][]; b?: Bytes; blob?: string }[] }

export function pack(b: Bytes): Store {
  const r = new Reader(b, true, 68), cells: { id: [string, string]; to: string }[] = [], revs = new Map<string, string>(), current = new Map<string, string>(), manifest = new Map<string, { base: string; roots: [string, string][]; groups: string[] }>(), groups = new Map<string, Group>(), blobs = new Map<string, Bytes>(); let el = '';
  while (r.left > 1) {
    const h = r.b[r.pos], low = h & 3; if (low === 1) { r.skip(1); continue; } if (low === 3) { r.skip(2); continue; } let type: number, len: number; if (low === 0) { const v = r.u16(); type = v >> 3 & 63; len = v >> 9; } else { const v = r.u32(); type = v >>> 3 & 0x3fff; len = v >>> 17; if (len === 32767) len = int(r); }
    if (!type || len > r.left) break; const q = new Reader(r.bytes(len)), g = () => groups.get(el) ?? groups.set(el, { decl: [], data: [] }).get(el)!, m = () => manifest.get(el);
    if (type === 1) el = xid(q); else if (type === 0x0e) { const id = cell(q); cells.push({ id, to: xid(q) }); } else if (type === 0x0d) { const id = xid(q); revs.set(id, xid(q)); } else if (type === 0x0b) current.set(el, xid(q)); else if (type === 0x1a) { xid(q); manifest.set(el, { base: xid(q), roots: [], groups: [] }); } else if (type === 0x0a) { const role = xid(q); m()?.roots.push([role, xid(q)]); } else if (type === 0x19) m()?.groups.push(xid(q));
    else if (type === 0x18) { const id = xid(q); g().decl.push({ id, part: int(q) }); } else if (type === 5) { const id = xid(q); xid(q); g().decl.push({ id, part: int(q) }); } else if (type === 0x16) { const refs = many(q, xid), cs = many(q, cell), n = int(q); g().data.push({ refs, cells: cs, b: q.bytes(Math.min(n, q.left)) }); } else if (type === 0x1c) { const refs = many(q, xid), cs = many(q, cell); g().data.push({ refs, cells: cs, blob: xid(q) }); } else if (type === 2) { const n = int(q); blobs.set(el, q.bytes(Math.min(n, q.left))); }
  }
  const spaces = new Map<string, Space>();
  for (const c of cells) { if (!c.id[0].startsWith(DEFAULT) || spaces.has(c.id[1])) continue; const chain = [], been = new Set<string>(); for (let id = revs.get(current.get(c.to) ?? ''); id && !been.has(id);) { been.add(id); const m = manifest.get(id); if (!m) break; chain.unshift(m); id = revs.get(m.base); }
    const objs = new Map<string, Obj>(), roots = new Map<number, string>();
    for (const m of chain) { for (const [k, v] of m.roots) roots.set(+k.split(':')[1], v); for (const id of m.groups) { const g = groups.get(id); if (!g) continue; const fresh = new Map<string, Obj>(); g.decl.forEach((d, i) => { const x = g.data[i]; if (!x) return; const o: Obj = fresh.get(d.id) ?? { id: d.id, type: 0, p: new Map() }; fresh.set(d.id, o); if (d.part === 4 && x.b && x.b.length >= 4) o.type = new Reader(x.b).u32(); else if (d.part === 1 && x.b) { let i = 0, j = 0; try { o.p = props(x.b, (_, s) => s ? x.cells[j++]?.[1] ?? '' : x.refs[i++] ?? ''); } catch { /* one broken object */ } } else if (x.blob) o.data = blobs.get(x.blob); else if (d.part === 2) o.data = x.b; }); for (const [k, o] of fresh) objs.set(k, o); } }
    spaces.set(c.id[1], { get: k => objs.get(k), root: k => objs.get(roots.get(k) ?? '') }); }
  return { spaces, files: new Map() };
}
