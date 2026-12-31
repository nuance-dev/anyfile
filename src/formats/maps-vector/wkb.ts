import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bent, type Geom, type Pt } from './kit.ts';

/** Well-known binary in all its dialects: OGC, ISO with Z and M, PostGIS with its flags. */
export function wkb(b: Bytes, r = new Reader(b), depth = 0): { geoms: Geom[]; srid?: number } {
  if (depth > 12) throw new Error('This geometry is damaged.'); const o = r.u8(); if (o > 1) throw new Error('This is not a geometry.'); r.le = o === 1; let t = r.u32(), srid: number | undefined, z = !!(t & 0x80000000), m = !!(t & 0x40000000); if (t & 0x20000000) srid = r.u32(); t &= 0x1fffffff; if (t >= 1000 && t < 4000) { z ||= t < 2000 || t >= 3000; m ||= t >= 2000; t %= 1000; }
  const dim = 2 + +z + +m, le = r.le, pts = (): Pt[] => { const n = r.u32(le); if (n * dim * 8 > r.left) throw new Error('This geometry is cut short.'); const p: Pt[] = new Array(n); for (let i = 0; i < n; i++) { p[i] = [r.f64(le), r.f64(le)]; r.skip((dim - 2) * 8); } return p; }, count = () => { const n = r.u32(le); if (n * 4 > r.left) throw new Error('This geometry is cut short.'); return n; }, subs = () => { const g: Geom[] = []; for (let n = count(); n > 0; n--) g.push(...wkb(b, r, depth + 1).geoms); return g; };
  if (t === 1) { const x = r.f64(le), y = r.f64(le); r.skip((dim - 2) * 8); return { srid, geoms: Number.isNaN(x) ? [] : [{ type: 'point', coords: [[[x, y]]] }] }; }
  if (t === 2) return { srid, geoms: [{ type: 'line', coords: [pts()] }] }; if (t === 8) return { srid, geoms: [{ type: 'line', coords: [bent(pts())] }] };
  if (t === 3 || t === 17) { const c: Pt[][] = []; for (let n = count(); n > 0; n--) c.push(pts()); return { srid, geoms: c.length ? [{ type: 'polygon', coords: c }] : [] }; }
  if (t === 9) { const p: Pt[] = []; for (const g of subs()) for (const c of g.coords) p.push(...p.length ? c.slice(1) : c); return { srid, geoms: [{ type: 'line', coords: [p] }] }; }
  if (t === 10) return { srid, geoms: [{ type: 'polygon', coords: subs().flatMap(g => g.coords) }] };
  if (t >= 4 && t <= 7 || t === 11 || t === 12 || t === 15 || t === 16) return { srid, geoms: merge(subs()) }; throw new Error('This is not a geometry.');
}
/** Neighbours of one kind become one. */
export function merge(g: Geom[]): Geom[] { const by = new Map<string, Geom>(); for (const x of g) { const o = by.get(x.type); if (o) for (const c of x.coords) o.coords.push(c); else by.set(x.type, { type: x.type, coords: [...x.coords] }); } return [...by.values()]; }
/** GeoPackage puts its own header before the geometry. */
export function gpkgGeom(b: Bytes) { if (b[0] !== 0x47 || b[1] !== 0x50) return wkb(b).geoms; const f = b[3], e = [0, 32, 48, 48, 64][f >> 1 & 7] ?? 0; return f & 16 && !(b.length > 8 + e + 5) ? [] : wkb(b.subarray(8 + e)).geoms; }

/** SpatiaLite: the same idea with marks between the parts and an optional short form where later points are small steps. */
export function spatialite(b: Bytes): { geoms: Geom[]; srid: number } {
  if (b[0] !== 0 || b[b.length - 1] !== 0xfe) throw new Error('This is not a geometry.'); const r = new Reader(b, b[1] === 1, 2), srid = r.i32();
  if (b[1] > 1) { r.le = b[1] === 0x81; r.seek(6); if (b[1] >= 0x80) { return { srid, geoms: [{ type: 'point', coords: [[[r.f64(), r.f64()]]] }] }; } }
  r.seek(39); const one = (t: number): Geom[] => {
    const zip = t >= 1e6; t %= 1e6; const k = Math.floor(t / 1000), base = t % 1000, dim = k === 0 ? 2 : k === 3 ? 4 : 3, m = k >= 2 ? 1 : 0;
    const pts = () => { const n = r.u32(), p: Pt[] = []; if (n * 8 > r.left + 16) throw new Error('This geometry is cut short.'); let x = 0, y = 0; for (let i = 0; i < n; i++) { if (!zip || i === 0 || i === n - 1) { x = r.f64(); y = r.f64(); r.skip((dim - 2) * 8); } else { x += r.f32(); y += r.f32(); r.skip((dim - 2 - m) * 4 + m * 8); } p.push([x, y]); } return p; };
    if (base === 1) { const p = [r.f64(), r.f64()]; r.skip((dim - 2) * 8); return [{ type: 'point', coords: [[p]] }]; } if (base === 2) return [{ type: 'line', coords: [pts()] }];
    if (base === 3) { const c: Pt[][] = []; for (let n = r.u32(); n > 0 && r.left > 4; n--) c.push(pts()); return [{ type: 'polygon', coords: c }]; }
    if (base >= 4 && base <= 7) { const g: Geom[] = []; for (let n = r.u32(); n > 0 && r.left > 5; n--) { if (r.u8() !== 0x69) throw new Error('This geometry is damaged.'); g.push(...one(r.u32())); } return merge(g); } throw new Error('This is not a geometry.');
  };
  return { srid, geoms: one(r.u32()) };
}

/** Well-known text. Reads as many geometries as there are and hands each over with its SRID. */
export function wkt(s: string): { geoms: Geom[]; srid?: number; text: string }[] {
  const out: { geoms: Geom[]; srid?: number; text: string }[] = [], T = /\s*(SRID\s*=\s*(\d+)\s*;|[A-Za-z]+|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[(),;]|#[^\n]*|--[^\n]*)/y; let p = 0, tok = '', srid: number | undefined;
  const next = () => { do { T.lastIndex = p; const m = T.exec(s); if (!m) { tok = ''; if (s.slice(p, p + 200).trim()) throw new Error('This is not well-known text.'); return; } tok = m[1]; p = T.lastIndex; if (m[2]) { srid = +m[2]; } } while (tok[0] === '#' || tok.startsWith('--') || /^srid/i.test(tok)); };
  const need = (c: string) => { if (tok !== c) throw new Error('This is not well-known text.'); next(); }, num = () => /^[-+.\d]/.test(tok) || /^nan$/i.test(tok);
  const pt = (): Pt => { const q: Pt = []; while (num()) { q.push(+tok); next(); } if (q.length < 2) throw new Error('This is not well-known text.'); return [q[0], q[1]]; };
  const list = <V>(f: () => V): V[] => { if (/^empty$/i.test(tok)) { next(); return []; } need('('); const o: V[] = []; for (;;) { o.push(f()); if (tok === ',') { next(); continue; } need(')'); return o; } };
  const loose = () => { if (tok === '(') { next(); const q = pt(); need(')'); return q; } return pt(); };
  const geom = (kind?: string): Geom[] => {
    let k = kind ?? tok.toUpperCase(); if (!kind) { next(); if (/^(Z|M|ZM)$/i.test(tok)) next(); k = k.replace(/(ZM|Z|M)$/, ''); } const sub = (d: string) => () => tok === '(' || /^empty$/i.test(tok) ? geom(d) : geom();
    if (k === 'POINT') { const q = list(pt); return q.length ? [{ type: 'point', coords: [q] }] : []; } if (k === 'MULTIPOINT') { const q = list(loose); return q.length ? [{ type: 'point', coords: [q] }] : []; }
    if (k === 'LINESTRING' || k === 'LINEARRING') { const q = list(pt); return q.length ? [{ type: 'line', coords: [q] }] : []; } if (k === 'CIRCULARSTRING') return [{ type: 'line', coords: [bent(list(pt))] }];
    if (k === 'POLYGON' || k === 'TRIANGLE') { const c = list(() => list(pt)); return c.length ? [{ type: 'polygon', coords: c }] : []; } if (k === 'MULTILINESTRING') return [{ type: 'line', coords: list(() => list(pt)) }];
    if (k === 'MULTIPOLYGON' || k === 'POLYHEDRALSURFACE' || k === 'TIN') return [{ type: 'polygon', coords: list(() => list(() => list(pt))).flat() }];
    if (k === 'COMPOUNDCURVE') { const q: Pt[] = []; for (const g of list(sub('LINESTRING')).flat()) for (const c of g.coords) q.push(...q.length ? c.slice(1) : c); return [{ type: 'line', coords: [q] }]; }
    if (k === 'CURVEPOLYGON') return [{ type: 'polygon', coords: list(sub('LINESTRING')).flat().flatMap(g => g.coords) }]; if (k === 'MULTICURVE') return merge(list(sub('LINESTRING')).flat()); if (k === 'MULTISURFACE') return merge(list(sub('POLYGON')).flat()); if (k === 'GEOMETRYCOLLECTION') return merge(list(() => geom()).flat());
    if (k === 'BOX' || k === 'ENVELOPE' || k === 'BBOX') { const q = list(pt); const [a, b] = q; return [{ type: 'polygon', coords: [[a, [b[0], a[1]], b, [a[0], b[1]], a]] }]; } throw new Error('This is not well-known text.');
  };
  next(); while (tok) { if (tok === ';' || tok === ',') { next(); continue; } const at = p - tok.length, geoms = geom(); out.push({ geoms, srid, text: s.slice(at, tok ? p - tok.length : p).trim().replace(/[;,]$/, '') }); } return out;
}
