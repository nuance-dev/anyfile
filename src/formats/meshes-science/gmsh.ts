// Gmsh meshes, versions 1 to 4.1, as text and as bytes, and its result views.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { Deck, ORDER } from './deck.ts';
import { fail, Grid, Scan, type Field } from './grid.ts';

// [type here, points, order]
const T: Record<number, [number, number, number[]?]> = { 1: [3, 2], 2: [5, 3], 3: [9, 4], 4: [10, 4], 5: [12, 8], 6: [13, 6], 7: [14, 5], 8: [21, 3], 9: [22, 6], 10: [28, 9], 11: [24, 10, ORDER.tet10gmsh], 12: [25, 27, ORDER.hex20gmsh], 13: [26, 18, ORDER.wedge15gmsh], 14: [27, 14, ORDER.pyr13gmsh], 15: [1, 1], 16: [23, 8], 17: [25, 20, ORDER.hex20gmsh], 18: [26, 15, ORDER.wedge15gmsh], 19: [27, 13, ORDER.pyr13gmsh], 20: [5, 9], 21: [5, 10], 22: [5, 12], 23: [5, 15], 24: [5, 15], 25: [5, 21], 26: [3, 4], 27: [3, 5], 28: [3, 6], 29: [10, 20], 30: [10, 35], 31: [10, 56], 36: [9, 16], 37: [9, 25], 38: [9, 36], 39: [9, 12], 40: [9, 16], 90: [13, 40], 91: [13, 75], 92: [12, 64], 93: [12, 125], 118: [14, 30], 119: [14, 55] };
const dimOf = (t: number) => t === 1 ? 0 : t === 3 || t === 21 ? 1 : t === 5 || t === 9 || t === 22 || t === 28 || t === 23 ? 2 : 3;

export function gmsh(b: Bytes): { grid: Grid; facts: Record<string, string | number | undefined> } {
  const s = new Scan(b), d = new Deck(), names = new Map<string, string>(), group = new Map<string, number>(), dims: number[] = [], geo: number[] = [], phys: number[] = []; let ver = 1, bin = false, le = true, D = 8, stage = 0; const later: (() => Field | null)[] = [];
  const cell = (type: number, ids: number[], p: number, e: number, id: number) => { const t = T[type]; if (!t) return; const n = d.g.cells; d.cell(t[0], ids, 0, id, t[2]); if (d.g.cells > n) { dims.push(dimOf(t[0])); phys.push(p); geo.push(e); } };
  const has = (r: Reader, n: number) => n >= 0 && n <= r.left ? n : fail('Part of this file is damaged.');
  while (!s.end) {
    if (!s.find('$')) break; const w = s.line().trim(); if (/^End|^END/.test(w)) continue; const r = new Reader(b, le, s.p);
    if (w === 'MeshFormat') { ver = s.num(); bin = s.int() === 1; D = s.int(); s.line(); if (bin) { le = b[s.p] === 1; s.p += 4; } }
    else if (w === 'PhysicalNames') { let n = s.count(); while (n--) { const dim = s.int(), id = s.int(), l = s.line(); names.set(`${dim},${id}`, l.replace(/^[^"]*"|"[^"]*$/g, '')); } }
    else if (w === 'Entities') {
      if (bin) { const n = [0, 0, 0, 0].map(() => r.u64()); n.forEach((k, dim) => { has(r, k); for (let i = 0; i < k; i++) { const tag = r.i32(); r.skip(dim === 0 && ver > 4.05 ? 24 : 48); const m = has(r, r.u64()); for (let j = 0; j < m; j++) { const p = r.i32(); if (!j) group.set(`${dim},${tag}`, Math.abs(p)); } if (dim) r.skip(4 * has(r, r.u64())); } }); s.p = r.pos; }
      else { const n = [0, 0, 0, 0].map(() => s.count()); n.forEach((k, dim) => { for (let i = 0; i < k; i++) { const tag = s.int(); s.nums(dim === 0 && ver > 4.05 ? 3 : 6); const m = s.count(); for (let j = 0; j < m; j++) { const p = s.int(); if (!j) group.set(`${dim},${tag}`, Math.abs(p)); } if (dim) s.nums(s.count()); } }); }
    } else if (w === 'Nodes' || w === 'NOD' || w === 'ParametricNodes') {
      stage |= 1;
      if (ver < 4) { let n = s.count(); if (bin) { s.line(); r.seek(s.p); has(r, n * 28); while (n--) d.point(r.i32(), r.f64(), r.f64(), r.f64()); s.p = r.pos; } else while (n--) d.point(s.int(), s.num(), s.num(), s.num()); }
      else if (bin) { const z = () => D === 4 ? r.u32() : r.u64(); let k = has(r, z()); z(); if (ver > 4.05) { z(); z(); } while (k--) { const dim = r.i32(), par = (r.i32(), r.i32()), n = has(r, z() * 24); if (ver > 4.05) { const ids = Array.from({ length: n / 24 }, z); for (const id of ids) { d.point(id, r.f64(), r.f64(), r.f64()); if (par) r.skip(8 * dim); } } else for (let i = 0; i < n / 24; i++) { d.point(r.i32(), r.f64(), r.f64(), r.f64()); if (par) r.skip(8 * dim); } } s.p = r.pos; }
      else { let k = s.count(); s.int(); if (ver > 4.05) { s.int(); s.int(); } while (k--) { const dim = s.int(); s.int(); const par = s.int(), n = s.count(); if (ver > 4.05) { const ids = s.nums(n); for (const id of ids) { d.point(id, s.num(), s.num(), s.num()); if (par) s.nums(dim); } } else for (let i = 0; i < n; i++) { d.point(s.int(), s.num(), s.num(), s.num()); if (par) s.nums(dim); } } }
    } else if (w === 'Elements' || w === 'ELM') {
      stage |= 2;
      if (ver < 4) {
        let n = s.count(); if (!bin) while (n--) { const id = s.int(), t = s.int(); let p = 0, e = 0, k = 0; if (w === 'ELM') { p = s.int(); e = s.int(); k = s.count(); } else { const q = s.nums(s.count()); p = q[0] ?? 0; e = q[1] ?? 0; k = T[t]?.[1] ?? fail('This mesh uses cells that cannot be read.'); } cell(t, [...s.nums(k)], p, e, id); }
        else { s.line(); r.seek(s.p); while (n > 0) { const t = r.i32(), m = r.i32(), q = has(r, r.i32()), k = T[t]?.[1] ?? fail('This mesh uses cells that cannot be read.'); has(r, m * (1 + q + k) * 4); if (m < 1) break; for (let i = 0; i < m; i++) { const id = r.i32(), tags = Array.from({ length: q }, () => r.i32()); cell(t, Array.from({ length: k }, () => r.i32()), tags[0] ?? 0, tags[1] ?? 0, id); } n -= m; } s.p = r.pos; }
      } else if (bin) { const z = () => D === 4 ? r.u32() : r.u64(); let k = has(r, z()); z(); if (ver > 4.05) { z(); z(); } while (k--) { const a = r.i32(), c = r.i32(), dim = ver > 4.05 ? a : c, tag = ver > 4.05 ? c : a, t = r.i32(), q = T[t]?.[1] ?? fail('This mesh uses cells that cannot be read.'), n = r.u64(), g = group.get(`${dim},${tag}`) ?? 0, one = ver > 4.05 ? z : () => r.i32(); has(r, n * (q + 1) * 4); for (let i = 0; i < n; i++) { const id = one(); cell(t, Array.from({ length: q }, one), g, tag, id); } } s.p = r.pos; }
      else { let k = s.count(); s.int(); if (ver > 4.05) { s.int(); s.int(); } while (k--) { const a = s.int(), c = s.int(), dim = ver > 4.05 ? a : c, tag = ver > 4.05 ? c : a, t = s.int(), q = T[t]?.[1] ?? fail('This mesh uses cells that cannot be read.'), n = s.count(q), g = group.get(`${dim},${tag}`) ?? 0; for (let i = 0; i < n; i++) { const id = s.int(); cell(t, [...s.nums(q)], g, tag, id); } } }
    } else if (/^(Node|Element|ElementNode)Data$/.test(w)) {
      const title = Array.from({ length: s.count() }, () => s.text('').replace(/"/g, '').trim())[0] ?? 'Values'; s.nums(s.count()); const h = s.nums(s.count()), n = h[1] || 1, k = h[2] ?? 0, node = w === 'NodeData'; if (!(k >= 0 && k * 2 <= b.length && n <= 9)) fail('Part of this file is damaged.'); const ids: number[] = [], v: number[] = [];
      if (bin) { s.line(); r.seek(s.p); } for (let i = 0; i < k; i++) { ids.push(bin ? r.i32() : s.int()); const m = w === 'ElementNodeData' ? bin ? r.i32() : s.int() : 1, o = Array.from({ length: n }, () => 0); if (!(m >= 1 && m < 1000)) fail('Part of this file is damaged.'); for (let j = 0; j < m; j++) for (let q = 0; q < n; q++) o[q] += (bin ? r.f64() : s.num()) / m; v.push(...o); } if (bin) s.p = r.pos;
      later.push(() => { const f = d.values(title, n, ids, v, !node); (node ? d.g.pd : d.g.cd).push(f); return f; });
    }
  }
  if (!(stage & 1)) fail('There is no mesh in this file.'); for (const f of later) f(); const cd = d.g.cd.length > 0, max = dims.reduce((a, x) => Math.max(a, x), 0);
  // Gmsh paints the surfaces it was given. With one solid and several named surfaces, those say more than the solid.
  const useP = new Set(phys.filter((_, i) => dims[i] === max)).size > 1 || new Set(phys).size > 2, key = useP ? phys : geo, kinds = (dim: number) => new Set(key.filter((_, i) => dims[i] === dim)).size; let g = d.g; d.done(); g.cd = g.cd.filter(f => f.name !== 'Parts'); let show = max;
  const flat = !cd && max === 3 && kinds(3) < 2 && kinds(2) > 1; if (flat) show = 2; const n = new Grid(); n.pts = g.pts; n.pd = g.pd; const keep: number[] = [];
  for (let i = 0; i < g.cells; i++) { if (dims[i] !== show && (flat || dims[i] !== 1 && dims[i] < show - 1 || dims[i] === 0 && max > 0 || dims[i] < show && cd)) continue; keep.push(i); n.add(g.type.a[i], g.conn.a, g.at.a[i], g.end(i) - g.at.a[i]); }
  n.cd = g.cd.map(f => { const a = new Float64Array(keep.length * f.n); keep.forEach((c, i) => { for (let j = 0; j < f.n; j++) a[i * f.n + j] = f.a[c * f.n + j]; }); return { ...f, a }; }); n.cd.push({ name: useP ? 'Groups' : 'Surfaces', n: 1, a: Float64Array.from(keep, c => dims[c] === show ? key[c] : NaN), cat: true }); if (flat) { const w = g.made(); w.delete('triangles'); w.delete('quads'); w.delete('lines'); w.delete('points'); const top = [...w].sort((a, b) => b[1] - a[1])[0]; if (top) n.whole = top; }
  g = n; const l = [...new Set(names.values())]; return { grid: g, facts: { Groups: l.length > 6 ? l.length : l.join(', ') || undefined } };
}

/** Result views written out cell by cell: ST(x, y, z, ...){value, ...}; */
export function pos(b: Bytes): Grid[] {
  const t = new TextDecoder('latin1').decode(b), KIND: Record<string, [number, number]> = { P: [1, 1], L: [3, 2], T: [5, 3], Q: [9, 4], S: [10, 4], H: [12, 8], I: [13, 6], Y: [14, 5] }, out: Grid[] = []; let g: Grid | null = null, p: number[] = [], v: number[] = [], n = 1, left = 2e6;
  const flush = () => { if (g && p.length) { g.pts = Float64Array.from(p); g.pd = [{ name: g.name ?? 'Values', n, a: Float64Array.from(v) }]; out.push(g); } p = []; v = []; };
  for (const m of t.matchAll(/View\s*"([^"]*)"\s*\{|\b([SVT])([PLTQSHIY])(2?)\s*\(([^)]*)\)\s*\{([^}]*)\}/g)) {
    if (m[1] !== undefined) { flush(); g = new Grid(m[1]); n = 1; continue; } if (!g || left-- < 0) continue; const [type, k] = KIND[m[3]], x = m[5].split(',').map(Number), y = m[6].split(',').map(Number), c = m[2] === 'S' ? 1 : m[2] === 'V' ? 3 : 9; if (x.length < k * 3 || p.length && c !== n) continue; n = c;
    const at = p.length / 3; for (let i = 0; i < k; i++) { p.push(x[i * 3], x[i * 3 + 1], x[i * 3 + 2]); for (let j = 0; j < c; j++) v.push(y[i * c + j] ?? NaN); } g.add(type, Array.from({ length: k }, (_, i) => at + i));
  }
  flush(); return out.map(weld);
}
/** Joins points that are in the same place and say the same, so the outside can be told from the inside. */
export function weld(g: Grid): Grid {
  const seen = new Map<string, number>(), to = new Int32Array(g.points), keep: number[] = [], f = g.pd[0]; for (let i = 0; i < g.points; i++) { const k = `${g.pts[i * 3]},${g.pts[i * 3 + 1]},${g.pts[i * 3 + 2]}`; let j = seen.get(k); if (j === undefined) { j = keep.length; seen.set(k, j); keep.push(i); } to[i] = j; }
  const pts = new Float64Array(keep.length * 3), a = f && new Float64Array(keep.length * f.n); keep.forEach((s, i) => { for (let j = 0; j < 3; j++) pts[i * 3 + j] = g.pts[s * 3 + j]; if (f) for (let j = 0; j < f.n; j++) a![i * f.n + j] = f.a[s * f.n + j]; }); g.pts = pts; if (f) g.pd = [{ ...f, a: a! }]; for (let i = 0; i < g.conn.n; i++) g.conn.a[i] = to[g.conn.a[i]]; return g;
}
