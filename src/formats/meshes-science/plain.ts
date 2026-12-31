// Small mesh formats made of counts and numbers, each as its own program describes it.
import { Reader, Xml, decodeText } from '../../core/bytes.ts';
import type { Bytes, Input } from '../../core/types.ts';
import { Deck, ORDER } from './deck.ts';
import { fail, Grid, plate, Scan, solid } from './grid.ts';

type Sib = Input['sibling'];
const T3 = (d: Deck) => d.xyz.n ? d : fail('There is no mesh in this file.');
const stem = (n: string) => n.replace(/\.[^.]*$/, ''), get = (s: Sib, n: string) => s(n).catch(() => null);

export function su2(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b); let dim = 3, zone = 0, base = 0;
  while (s.p < s.e) {
    const l = s.line().trim(), m = l.match(/^(\w+)\s*=\s*(.*)$/); if (!m) continue; const n = parseInt(m[2]);
    if (m[1] === 'NDIME') dim = n; else if (m[1] === 'IZONE') { zone = n; base = d.xyz.n / 3; } else if (m[1] === 'NELEM') for (let i = 0; i < n; i++) { const v = s.text('%').split(/\s+/).map(Number), k = ({ 3: 2, 5: 3, 9: 4, 10: 4, 12: 8, 13: 6, 14: 5 } as Record<number, number>)[v[0]]; if (!k) fail('Part of this file is damaged.'); d.cell(v[0], v.slice(1, k + 1).map(x => x + base), zone); }
    else if (m[1] === 'NPOIN') for (let i = 0; i < n; i++) { const v = s.text('%').split(/\s+/).map(Number); d.point(base + i, v[0], v[1], dim === 3 ? v[2] : 0); }
    else if (m[1] === 'MARKER_TAG') { const name = m[2].trim(); const c = parseInt(s.text('%').split('=')[1]); const k = 1000 + d.named(name); d.names.set(k, name); for (let i = 0; i < c; i++) { const v = s.text('%').split(/\s+/).map(Number); if (v[0] === 1) continue; const q = ({ 3: 2, 5: 3, 9: 4 } as Record<number, number>)[v[0]] ?? 0; d.cell(v[0], v.slice(1, q + 1).map(x => x + base), k); } }
  }
  return T3(d);
}
/** TetGen and Triangle keep points, triangles and solids in files with the same name. */
export async function tetgen(b: Bytes, name: string, ext: string, sibling: Sib): Promise<Deck> {
  const d = new Deck(), base = stem(name), text = (x: Bytes) => new Scan(x), body = (x: Bytes) => { const t = decodeText(x).replace(/#[^\n]*/g, ''); return new Scan(new TextEncoder().encode(t)); }; let part = new Map<string, Bytes | null>([[ext, b]]); void text;
  const file = async (e: string) => { if (!part.has(e)) part.set(e, await get(sibling, `${base}.${e}`)); return part.get(e) ?? null; }; let first = 0, dim = 3;
  const points = (s: Scan) => { const n = s.count(); dim = s.int(); const a = s.int(), m = s.int(); if (dim !== 2 && dim !== 3 || a > 100) fail('Part of this file is damaged.'); const v: number[][] = Array.from({ length: Math.min(a, 3) }, () => []); for (let i = 0; i < n; i++) { const id = s.int(); if (!i) first = id; const p = s.nums(dim + a + (m ? 1 : 0)); d.point(id, p[0], p[1], dim === 3 ? p[2] : 0); v.forEach((l, j) => l.push(p[dim + j])); } v.forEach((l, j) => d.g.pd.push({ name: `Value ${j + 1}`, n: 1, a: l })); return n; };
  if (ext === 'poly' || ext === 'smesh') {
    const s = body(b); if (!points(s)) { const n = await file('node'); if (!n) fail('This file needs the .node file with the same name next to it.'); points(body(n!)); } const f = s.count(), m = s.int();
    if (dim === 2) { for (let i = 0; i < f; i++) { const p = s.nums(3 + (m ? 1 : 0)); d.cell(3, [p[1], p[2]], p[3] ?? 0); } }
    else if (ext === 'smesh') for (let i = 0; i < f; i++) { const n = s.count(), p = [...s.nums(n)]; d.cell(n === 3 ? 5 : n === 4 ? 9 : n === 2 ? 3 : 7, p, m ? s.int() : 0); }
    else for (let i = 0; i < f; i++) { const h = s.line().trim() ? s.p : s.p; s.p = h; const l = s.text().split(/\s+/).map(Number); for (let k = 0; k < l[0]; k++) { const n = s.count(), p = [...s.nums(n)]; d.cell(n === 3 ? 5 : n === 4 ? 9 : n === 2 ? 3 : 7, p, m ? l[2] ?? 0 : 0); } s.nums((l[1] || 0) * 4); }
    return T3(d);
  }
  const node = await file('node'); if (!node) fail('This file needs the .node file with the same name next to it.'); points(body(node!));
  const ele = await file('ele'); if (ele) { const s = body(ele), n = s.count(), k = s.int(), a = s.int(); if (k < 3 || k > 10 || a > 100) fail('Part of this file is damaged.'); for (let i = 0; i < n; i++) { const p = s.nums(1 + k + a), l = [...p.subarray(1, 1 + k)]; d.cell(k === 3 ? 5 : k === 6 ? 22 : k === 10 ? 24 : 10, l, a ? p[1 + k] : 0, NaN, k === 6 ? [0, 1, 2, 5, 3, 4] : k === 10 ? [0, 1, 2, 3, 6, 7, 9, 5, 8, 4] : undefined); } }
  const face = !ele || ext === 'face' ? await file('face') : null; if (face) { const s = body(face), n = s.count(), m = s.int(); if (ext === 'face') d.g = new Grid(), d.part.n = 0; for (let i = 0; i < n; i++) { const p = s.nums(4 + (m ? 1 : 0)); d.cell(5, [p[1], p[2], p[3]], p[4] ?? 0); } } void first; part = new Map(); return T3(d);
}

const MEDIT: Record<string, [number, number]> = { Edges: [3, 2], Triangles: [5, 3], Quadrilaterals: [9, 4], Tetrahedra: [10, 4], Hexahedra: [12, 8], Prisms: [13, 6], Pyramids: [14, 5], TrianglesP2: [22, 6], TetrahedraP2: [24, 10] };
export async function medit(b: Bytes, name: string, sibling: Sib): Promise<Deck> {
  const d = new Deck(); const add = (k: string, id: number[], ref: number) => { const dim = d.g.dim(MEDIT[k][0]); d.cell(MEDIT[k][0], id, dim === 3 ? ref : ref + 1e6 * (3 - dim)); };
  let dim = 3; if (b[0] === 1 && b[1] === 0 || b[3] === 1 && b[2] === 0) {
    const CODE: Record<number, string> = { 5: 'Edges', 6: 'Triangles', 7: 'Quadrilaterals', 8: 'Tetrahedra', 9: 'Prisms', 10: 'Hexahedra', 49: 'Pyramids', 24: 'TrianglesP2', 30: 'TetrahedraP2' }, r = new Reader(b, b[0] === 1, 4), v = r.i32(), pos = () => v >= 3 ? r.i64() : r.i32(), num = () => v >= 4 ? r.i64() : r.i32(), f = () => v === 1 ? r.f32() : r.f64(); if (v < 1 || v > 4) fail('Part of this file is damaged.'); let hops = 0;
    while (r.left >= 4 && hops++ < 200) { const k = r.i32(), next = pos(); if (k === 54) break; if (k === 3) dim = r.i32(); else if (k === 4) { const n = num(); if (n < 0 || n * dim * 4 > r.left) fail('Part of this file is damaged.'); for (let i = 1; i <= n; i++) { d.point(i, f(), f(), dim === 3 ? f() : 0); num(); } } else if (CODE[k]) { const n = num(), c = MEDIT[CODE[k]][1]; if (n < 0 || n * c * 4 > r.left) fail('Part of this file is damaged.'); for (let i = 0; i < n; i++) { const id = Array.from({ length: c }, num); add(CODE[k], id, num()); } } if (!next || next <= 8 || next >= b.length) break; r.seek(next); }
  } else {
    const t = decodeText(b).replace(/#[^\n]*/g, ''), s = new Scan(new TextEncoder().encode(t));
    while (!s.end) { const w = s.word(); if (w === 'Dimension') dim = s.int(); else if (w === 'Vertices') { const n = s.count(dim); for (let i = 1; i <= n; i++) { d.point(i, s.num(), s.num(), dim === 3 ? s.num() : 0); s.num(); } } else if (MEDIT[w]) { const n = s.count(2); for (let i = 0; i < n; i++) { const p = [...s.nums(MEDIT[w][1])]; add(w, p, s.num()); } } else if (w === 'End') break; }
  }
  const sol = name && await get(sibling, `${stem(name)}.sol`); if (sol && sol[0] > 32) { try { const s = new Scan(new TextEncoder().encode(decodeText(sol).replace(/#[^\n]*/g, ''))); let sd = 3; while (!s.end) { const w = s.word(); if (w === 'Dimension') sd = s.int(); else if (w === 'SolAtVertices') { const n = s.count(), k = s.int(), t = [...s.nums(k)], w = t.map(x => x === 1 ? 1 : x === 2 ? sd : sd * (sd + 1) / 2), all = w.reduce((a, c) => a + c, 0), v = s.nums(n * all); let o = 0; w.forEach((c, i) => { const a = new Float64Array(n * c); for (let q = 0; q < n; q++) for (let j = 0; j < c; j++) a[q * c + j] = v[q * all + o + j]; o += c; d.g.pd.push({ name: k > 1 ? `Solution ${i + 1}` : 'Solution', n: c, a }); }); } } } catch { /* the mesh alone */ } }
  return T3(d);
}

export function netgen(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b); s.text(); let dim = 3; const mats = new Map<number, string>(), faces = new Map<number, string>();
  while (s.p < s.e) {
    const w = s.line().trim(); if (!w || w[0] === '#') continue; if (w === 'endmesh') break; if (w === 'dimension') dim = s.int();
    else if (/^surfaceelements(gi|uv)?$/.test(w)) { const n = s.count(5); s.line(); for (let i = 0; i < n; i++) { const v = s.text().split(/\s+/).map(Number), k = v[4], p = v.slice(5, 5 + k); d.cell(plate(k), p, v[0] + (dim === 3 ? 1000 : 0), NaN, k === 6 ? [0, 1, 2, 5, 3, 4] : undefined); } }
    else if (w === 'volumeelements') { const n = s.count(5); s.line(); for (let i = 0; i < n; i++) { const v = s.text().split(/\s+/).map(Number), k = v[1], p = v.slice(2, 2 + k); d.cell(solid(k), k === 10 ? p.slice(0, 4) : p, v[0]); } }
    else if (w === 'points') { const n = s.count(3); for (let i = 1; i <= n; i++) d.point(i, s.num(), s.num(), s.num()); } else if (w === 'materials') { let n = s.count(); s.line(); while (n--) { const l = s.text().match(/^(\d+)\s+(.*)$/); if (l) mats.set(+l[1], l[2]); } } else if (w === 'bcnames') { let n = s.count(); s.line(); while (n--) { const l = s.text().match(/^(\d+)\s+(.*)$/); if (l) faces.set(+l[1], l[2]); } }
  }
  d.names = mats; for (let i = 0; i < d.part.n; i++) if (d.part.a[i] >= 1000 && dim === 3) d.names.set(d.part.a[i], faces.get(d.part.a[i] - 1000) ?? `Surface ${d.part.a[i] - 1000}`); return T3(d);
}

export function freefem(b: Bytes): Deck { const d = new Deck(), s = new Scan(b), l = s.text().split(/\s+/).map(Number); if (l.length !== 3 || l.some(x => !Number.isInteger(x) || x < 0)) fail('This is not a mesh.'); const [nv, nt, ne] = l; if ((nv + nt + ne) * 4 > b.length) fail('Part of this file is damaged.'); for (let i = 1; i <= nv; i++) { const v = s.nums(3); d.point(i, v[0], v[1], 0); } for (let i = 0; i < nt; i++) { const v = s.nums(4); d.cell(5, [v[0], v[1], v[2]], v[3]); } for (let i = 0; i < ne && !s.end; i++) { const v = s.nums(3); d.cell(3, [v[0], v[1]], 1e6); } return T3(d); }

export async function elmer(b: Bytes, name: string, sibling: Sib): Promise<Deck> {
  const d = new Deck(), base = name.replace(/\.(header|nodes|elements|boundary|names)$/i, ''), file = async (e: string) => name.toLowerCase().endsWith('.' + e) ? b : await get(sibling, `${base}.${e}`), n = await file('nodes'), e = await file('elements') ?? await file('boundary'); if (!n || !e) fail('This file needs mesh.nodes and mesh.elements next to it.');
  const s = new Scan(n!); while (!s.end) { const v = s.nums(5); d.point(v[0], v[2], v[3], v[4]); } const K: Record<number, [number, number[]?]> = { 202: [3], 203: [21], 303: [5], 306: [22], 404: [9], 408: [23], 409: [28], 504: [10], 510: [24], 605: [14], 613: [27, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], 706: [13], 715: [26, ORDER.wedge15up], 808: [12], 820: [25, ORDER.hex20up], 827: [29, ORDER.hex20up] };
  const q = new Scan(e!); while (!q.end) { const h = q.nums(3), k = h[2] % 100; if (!(k >= 1 && k <= 27)) fail('Part of this file is damaged.'); const p = [...q.nums(k)], t = K[h[2]]; if (t) d.cell(t[0], p, h[1], h[0], t[1]); }
  const nm = await file('names'); if (nm) for (const m of decodeText(nm).matchAll(/^\s*\$\s*(\S.*?)\s*=\s*(\d+)/gm)) if (!d.names.has(+m[2])) d.names.set(+m[2], m[1]); return T3(d);
}

export function comsol(b: Bytes): Deck {
  const s = new Scan(new TextEncoder().encode(decodeText(b).replace(/#[^\n]*/g, ''))), d = new Deck(), str = () => { s.int(); return s.word(); }; s.int(); s.int(); let n = s.count(); while (n--) str(); n = s.count(); const kinds: string[] = []; while (n--) kinds.push(str());
  const T: Record<string, [number, number[]?]> = { edg: [3], tri: [5], quad: [9, [0, 1, 3, 2]], tet: [10], hex: [12, [0, 1, 3, 2, 4, 5, 7, 6]], prism: [13], pyr: [14, [0, 1, 3, 2, 4]], tri2: [5], quad2: [9, [0, 1, 3, 2]], tet2: [10], hex2: [12, [0, 1, 3, 2, 4, 5, 7, 6]], prism2: [13], pyr2: [14, [0, 1, 3, 2, 4]], edg2: [3] }; let base = 0;
  for (let o = 0; o < kinds.length; o++) {
    s.nums(3); const cls = str(); if (cls !== 'Mesh') { if (d.xyz.n) break; fail('There is no mesh in this file.'); } const ver = s.int(), dim = s.int(), k = s.count(dim), low = s.int(); if (ver > 9 || dim < 1 || dim > 3) fail('Part of this file is damaged.'); for (let i = 0; i < k; i++) { const p = s.nums(dim); d.point(base + low + i, p[0], p[1] ?? 0, p[2] ?? 0); }
    const types = s.count(); for (let t = 0; t < types; t++) { const w = str(), per = s.int(), m = s.count(per), all = s.nums(m * per); let par = 0; if (ver < 4) { par = s.int(); s.nums(s.count() * 1 * (par > 0 ? par : 1)); } const g = s.nums(s.count()); if (ver < 4) { const u = s.count(); s.nums(u * 2); } const q = T[w]; if (q) { const nd = d.g.dim(q[0]); for (let i = 0; i < m; i++) d.cell(q[0], [...all.subarray(i * per, i * per + per)].map(v => v + base), (g[i] ?? 0) + (3 - nd) * 1e6, NaN, q[1]); } } base += k + low;
  }
  return T3(d);
}

export function flac(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b), T: Record<string, [number, number[]?]> = { B8: [12, [0, 1, 4, 2, 3, 6, 7, 5]], W6: [13, [0, 1, 3, 2, 4, 5]], P5: [14, [0, 1, 4, 2, 3]], T4: [10], T3: [5], Q4: [9] }; let into = 0, zone = true; if (b[0] === 0xa3 || b.subarray(0, 64).indexOf(0) >= 0) fail('Only the text kind of this file can be shown.');
  while (s.p < s.e) {
    const l = s.line(), w = l.trim().split(/\s+/); if (w[0] === 'G' && w.length >= 5) d.point(+w[1], +w[2], +w[3], +w[4]); else if (w[0] === 'Z' || w[0] === 'F') { const t = T[w[1]]; if (t) d.cell(t[0], w.slice(3).map(Number), 0, +w[2] + (w[0] === 'F' ? 1e9 : 0), t[1]); else if (w[1] === 'B7') d.cell(12, [w[3], w[4], w[7], w[5], w[6], w[9], w[9], w[8]].map(Number), 0, +w[2]); }
    else if (w[0] === 'ZGROUP' || w[0] === 'FGROUP') { zone = w[0] === 'ZGROUP'; into = d.named(l.match(/"([^"]*)"/)?.[1] ?? w[1]); } else if (/^\d+$/.test(w[0]) && into) for (const x of w) { const c = d.cells.get(+x + (zone ? 0 : 1e9)); if (c >= 0) d.part.a[c] = into; }
  }
  return T3(d);
}

export function dolfin(b: Bytes): Deck { const d = new Deck(), x = Xml.parse(decodeText(b)), m = x.find('mesh') ?? fail('There is no mesh in this file.'); for (const v of m.all('vertex')) d.point(+v.attr.index, +v.attr.x, +(v.attr.y ?? 0), +(v.attr.z ?? 0)); for (const [t, k] of [['tetrahedron', 10], ['triangle', 5], ['interval', 3], ['quadrilateral', 9], ['hexahedron', 12]] as const) for (const c of m.all(t)) { const n = ({ 10: 4, 5: 3, 3: 2, 9: 4, 12: 8 })[k], p = Array.from({ length: n }, (_, i) => +c.attr[`v${i}`]); d.cell(k, k === 9 ? [p[0], p[1], p[3], p[2]] : p, 0); } return T3(d); }

export function ugrid(b: Bytes, name: string): Deck {
  const d = new Deck(), m = name.toLowerCase().match(/\.(l?)([br])(4|8)(l?)\.ugrid$/); let h: number[], num: () => number, int: () => number; if (b.subarray(0, 64).every(c => c >= 9 && c < 127)) { const s = new Scan(b); h = [...s.nums(7)]; num = () => s.num(); int = () => s.int(); }
  else { const le = m ? !!(m[1] || m[4]) : b[0] !== 0 && b[3] === 0; const r = new Reader(b, le); let rec = m?.[2] === 'r' || !m && r.v.getInt32(0, le) === 28; if (rec) r.skip(4); h = Array.from({ length: 7 }, () => r.i32()); if (rec) { r.skip(8); } const wide = m ? m[3] === '8' : true; num = () => wide ? r.f64() : r.f32(); int = () => r.i32(); rec = false; }
  if (h.some(v => v < 0) || h.reduce((a, v) => a + v, 0) > b.length) fail('Part of this file is damaged.'); const [nn, t3, q4, t4, p5, p6, h8] = h; for (let i = 1; i <= nn; i++) d.point(i, num(), num(), num()); const read = (n: number, k: number) => Array.from({ length: n }, () => Array.from({ length: k }, int)), a = read(t3, 3), c = read(q4, 4), id = Array.from({ length: t3 + q4 }, int);
  a.forEach((p, i) => d.cell(5, p, id[i])); c.forEach((p, i) => d.cell(9, p, id[t3 + i])); if (!a.length && !c.length) { for (const p of read(t4, 4)) d.cell(10, p); for (const p of read(p5, 5)) d.cell(14, p, 0, NaN, [0, 3, 4, 1, 2]); for (const p of read(p6, 6)) d.cell(13, p); for (const p of read(h8, 8)) d.cell(12, p); } else if (t4 + p5 + p6 + h8) d.g.whole = ['solid cells', t4 + p5 + p6 + h8]; return T3(d);
}

export function ucd(b: Bytes): Deck {
  const s = new Scan(b), d = new Deck(), h = s.text().split(/\s+/).map(Number); if (h.length < 5 || h.slice(0, 4).some(v => !Number.isInteger(v) || v < 0)) fail('This is not a mesh.'); const [nn, nc, kn, kc] = h, T: Record<string, [number, number]> = { pt: [1, 1], line: [3, 2], tri: [5, 3], quad: [9, 4], tet: [10, 4], pyr: [14, 5], prism: [13, 6], hex: [12, 8] }; const ids: number[] = [], cid: number[] = [];
  for (let i = 0; i < nn; i++) { const id = s.int(); ids.push(id); d.point(id, s.num(), s.num(), s.num()); } for (let i = 0; i < nc; i++) { const id = s.int(), mat = Number(s.word()) || 0, t = T[s.word().toLowerCase()] ?? fail('Part of this file is damaged.'); cid.push(id); d.cell(t[0], [...s.nums(t[1])], mat, id, t[0] === 14 ? [1, 2, 3, 4, 0] : undefined); }
  const data = (n: number, list: number[], cell: boolean) => { if (!n || s.end) return; const c = s.int(), w = [...s.nums(c)]; s.line(); const nm = w.map(() => s.text().split(',')[0].trim()), at = new Float64Array(list.length * n); const got: number[] = []; for (let i = 0; i < list.length; i++) { got.push(s.int()); for (let j = 0; j < n; j++) at[i * n + j] = s.num(); } let o = 0; w.forEach((k, q) => { const a = new Float64Array(list.length * k); for (let i = 0; i < list.length; i++) for (let j = 0; j < k; j++) a[i * k + j] = at[i * n + o + j]; o += k; (cell ? d.g.cd : d.g.pd).push(d.values(nm[q] || 'Values', k, got, a, cell)); }); };
  try { data(kn, ids, false); data(kc, cid, true); } catch { /* the mesh is there, its numbers are cut off */ } return T3(d);
}

export function gambit(b: Bytes): Deck {
  const s = new Scan(b), d = new Deck(); let h: number[] = []; while (s.p < s.e) { const l = s.line(); if (/NUMNP\s+NELEM/.test(l)) h = s.line().trim().split(/\s+/).map(Number); else if (/NODAL COORDINATES/.test(l)) { for (let i = 0; i < h[0]; i++) { const id = s.int(), p = s.nums(h[4]); d.point(id, p[0], p[1], p[2] ?? 0); } }
    else if (/ELEMENTS\/CELLS/.test(l)) for (let i = 0; i < h[1]; i++) { const id = s.int(), t = s.int(), k = s.int(); if (!(k > 0 && k < 28)) fail('Part of this file is damaged.'); const p = [...s.nums(k)], q: [number, number[]?] = t === 1 ? [3] : t === 2 ? [9] : t === 3 ? [5] : t === 4 ? [12, [0, 1, 3, 2, 4, 5, 7, 6]] : t === 5 ? [13] : t === 6 ? [10] : [14, [0, 1, 3, 2, 4]], n = { 3: 2, 9: 4, 5: 3, 12: 8, 13: 6, 10: 4, 14: 5 }[q[0]]!; if (k === n) d.cell(q[0], p, 0, id, q[1]); else if (t === 3 && k === 6) d.cell(5, [p[0], p[2], p[4]], 0, id); else if (t === 6 && k === 10) d.cell(10, [p[0], p[2], p[5], p[9]], 0, id); else if (t === 2 && k >= 8) d.cell(9, [p[0], p[2], p[4], p[6]], 0, id); }
    else if (/ELEMENT GROUP/.test(l)) { const m = s.line().match(/GROUP:\s*(\d+)\s+ELEMENTS:\s*(\d+).*?NFLAGS:\s*(\d+)/); if (!m) continue; const name = s.line().trim(), g = d.named(name || `Group ${m[1]}`); s.nums(+m[3]); for (let i = 0; i < +m[2]; i++) { const c = d.cells.get(s.int()); if (c >= 0) d.part.a[c] = g; } } } return T3(d);
}

/** Water: SMS 2dm and ADCIRC grids, triangles with a height or depth at each corner. */
export function water(b: Bytes, id: string): Deck {
  const d = new Deck(), s = new Scan(b), z: number[] = [], ids: number[] = []; if (id === 'sms-2dm') { while (s.p < s.e) { const w = s.line().trim().split(/\s+/); if (w[0] === 'ND') { d.point(+w[1], +w[2], +w[3], 0); ids.push(+w[1]); z.push(+w[4]); } else if (w[0] === 'E3T') d.cell(5, w.slice(2, 5).map(Number), +w[5]); else if (w[0] === 'E4Q') d.cell(9, w.slice(2, 6).map(Number), +w[6]); else if (w[0] === 'E6T') d.cell(22, w.slice(2, 8).map(Number), +w[8], NaN, ORDER.tri6turn); else if (w[0] === 'E8Q') d.cell(23, w.slice(2, 10).map(Number), +w[10], NaN, ORDER.quad8turn); } d.g.pd.push({ name: 'Elevation', n: 1, a: z }); }
  else { s.line(); const h = s.text('').split(/\s+/).map(Number), [ne, np] = h; if (!(ne > 0 && np > 0) || (ne + np) * 4 > b.length) fail('This is not a mesh.'); for (let i = 0; i < np; i++) { const v = s.text('').split(/\s+/).map(Number); if (!(v.length >= 4)) fail('Part of this file is damaged.'); d.point(v[0], v[1], v[2], 0); z.push(v[3]); } for (let i = 0; i < ne; i++) { const v = s.text('').split(/\s+/).map(Number); if (v[1] !== 3 && v[1] !== 4) fail('Part of this file is damaged.'); d.cell(v[1] === 3 ? 5 : 9, v.slice(2, 2 + v[1]), 0); } d.g.pd.push({ name: 'Depth', n: 1, a: z }); }
  T3(d); relief(d, z, id === 'sms-2dm' ? 1 : -1); return d;
}
/** Lays the heights out as a landscape, steep enough to read. */
export function relief(d: { xyz: { a: Float64Array; n: number } }, z: ArrayLike<number>, sign: number) { const a = d.xyz.a, n = d.xyz.n / 3; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < n; i++) { x0 = Math.min(x0, a[i * 3]); x1 = Math.max(x1, a[i * 3]); y0 = Math.min(y0, a[i * 3 + 1]); y1 = Math.max(y1, a[i * 3 + 1]); if (Number.isFinite(z[i])) { z0 = Math.min(z0, z[i]); z1 = Math.max(z1, z[i]); } } if (!(z1 > z0)) return; const k = Math.max(x1 - x0, y1 - y0) * .09 / (z1 - z0) * sign; for (let i = 0; i < n; i++) a[i * 3 + 2] = Number.isFinite(z[i]) ? (z[i] - (sign > 0 ? z0 : z1)) * k : 0; }

/** River and sea results of Telemac: records with their length before and after. The last moment is shown. */
export function selafin(b: Bytes): Deck {
  const r = new Reader(b, false), d = new Deck(), rec = () => { const n = r.u32(), p = r.pos; if (n > r.left) fail('The file ends too early.'); r.skip(n); if (r.u32() !== n) fail('Part of this file is damaged.'); return { p, n }; }, title = rec(); if (title.n !== 80) fail('This is not a mesh.'); const wide = /SERAFIND/.test(new TextDecoder('latin1').decode(b.subarray(title.p, title.p + 80))), W = wide ? 8 : 4, val = (p: number, i: number) => wide ? r.v.getFloat64(p + i * 8) : r.v.getFloat32(p + i * 4), int = (p: number, i: number) => r.v.getInt32(p + i * 4);
  const nv = int(rec().p, 0), names = Array.from({ length: Math.min(200, nv) }, () => { const q = rec(); return new TextDecoder('latin1').decode(b.subarray(q.p, q.p + 16)).trim(); }), par = rec(); if (int(par.p, 9) === 1) rec(); const h = rec().p, ne = int(h, 0), np = int(h, 1), k = int(h, 2), con = rec(); if (k !== 3 && k !== 4 && k !== 6 || con.n !== ne * k * 4) fail('Part of this file is damaged.'); rec(); const X = rec(), Y = rec(); if (X.n !== np * W) fail('Part of this file is damaged.'); const ox = int(par.p, 2), oy = int(par.p, 3);
  for (let i = 0; i < np; i++) d.point(i + 1, val(X.p, i) + ox, val(Y.p, i) + oy, 0); for (let i = 0; i < ne; i++) d.cell(k === 3 ? 5 : k === 4 ? 9 : 13, Array.from({ length: k }, (_, j) => int(con.p, i * k + j)), 0);
  const step = 8 + W + names.length * (np * W + 8), n = Math.floor(r.left / step); if (n > 0) { const at = r.pos + (n - 1) * step + 8 + W; names.forEach((nm, j) => { const p = at + j * (np * W + 8) + 4; d.g.pd.push({ name: nm[0] + nm.slice(1).toLowerCase(), n: 1, a: Float64Array.from({ length: np }, (_, i) => val(p, i)) }); }); } const bed = d.g.pd.find(f => /bottom|fond|bed/i.test(f.name)); if (bed && k !== 6) relief(d, bed.a, 1); if (k === 6) { const z = d.g.pd.find(f => /elevation|cote z/i.test(f.name)); if (z) relief(d, z.a, 1); } return T3(d);
}

/** Curved quads. Their inner points sit where the Gauss-Lobatto rule puts them; edges are numbered as the cells first use them. */
function bend(d: Deck, cells: { p: number[]; a: number }[], o: number, at: (i: number, k: number) => number, n: number) {
  const X = [[], [], [0, .5, 1], [0, (1 - Math.sqrt(1 / 5)) / 2, (1 + Math.sqrt(1 / 5)) / 2, 1], [0, (1 - Math.sqrt(3 / 7)) / 2, .5, (1 + Math.sqrt(3 / 7)) / 2, 1]][o], R = 8, m = o - 1, base = (t: number) => X.map((x, i) => X.reduce((a, y, j) => i === j ? a : a * (t - y) / (x - y), 1)), B = Array.from({ length: R + 1 }, (_, i) => base(i / R));
  let nv = 0; for (const c of cells) for (const v of c.p) nv = Math.max(nv, v + 1); const edges = new Map<string, number>(), wires: number[] = []; for (const c of cells) for (let e = 0; e < 4; e++) { const a = c.p[e], b = c.p[(e + 1) % 4], k = a < b ? `${a},${b}` : `${b},${a}`; if (!edges.has(k)) edges.set(k, edges.size); } if (nv + edges.size * m + cells.length * m * m !== n) throw new Error('This curved mesh cannot be shown yet.');
  cells.forEach((c, q) => {
    const id = Array.from({ length: (o + 1) ** 2 }, () => 0), put = (i: number, j: number, v: number) => { id[j * (o + 1) + i] = v; }; put(0, 0, c.p[0]); put(o, 0, c.p[1]); put(o, o, c.p[2]); put(0, o, c.p[3]);
    for (let e = 0; e < 4; e++) { const a = c.p[e], b = c.p[(e + 1) % 4], k = nv + edges.get(a < b ? `${a},${b}` : `${b},${a}`)! * m; for (let i = 0; i < m; i++) { const t = (a < b ? i : m - 1 - i) + k, s = i + 1; e === 0 ? put(s, 0, t) : e === 1 ? put(o, s, t) : e === 2 ? put(o - s, o, t) : put(0, o - s, t); } } for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) put(i + 1, j + 1, nv + edges.size * m + q * m * m + j * m + i);
    const p = q * (R + 1) ** 2, W = R + 1; for (let j = 0; j <= R; j++) for (let i = 0; i <= R; i++) { const x = [0, 0, 0]; for (let b = 0; b <= o; b++) for (let a = 0; a <= o; a++) { const w = B[i][a] * B[j][b]; for (let k = 0; k < 3; k++) x[k] += w * at(id[b * (o + 1) + a], k); } d.point(p + j * W + i, x[0], x[1], x[2]); }
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) { const s = p + j * W + i; d.cell(9, [s, s + 1, s + W + 1, s + W], c.a); } for (let i = 0; i < R; i++) wires.push(p + i, p + i + 1, p + R * W + i, p + R * W + i + 1, p + i * W, p + i * W + W, p + i * W + R, p + i * W + W + R);
  }); d.g.wires = wires; d.g.whole = ['curved quads', cells.length];
}
export function mfem(b: Bytes): Deck {
  const s = new Scan(b), d = new Deck(), T: Record<number, [number, number]> = { 0: [1, 1], 1: [3, 2], 2: [5, 3], 3: [9, 4], 4: [10, 4], 5: [12, 8], 6: [13, 6], 7: [14, 5] }; if (/NURBS/.test(s.line())) fail('Meshes made of NURBS cannot be shown yet.'); let sdim = 0, dim = 3; const cells: { t: number; a: number; p: number[] }[] = [], sides: typeof cells = [];
  while (!s.end) {
    const w = s.word(); if (w[0] === '#') { s.line(); continue; } if (w === 'dimension') dim = s.int(); else if (w === 'elements' || w === 'boundary') { const n = s.count(3); for (let i = 0; i < n; i++) { const a = s.int(), t = s.int(), q = T[t] ?? fail('This mesh uses cells that cannot be read.'); (w === 'elements' ? cells : sides).push({ t, a, p: [...s.nums(q[1])] }); } }
    else if (w === 'vertices') { const n = s.count(), p = s.peek(); if (p === 'nodes') continue; sdim = s.int(); if (sdim < 1 || sdim > 3) fail('Part of this file is damaged.'); for (let i = 0; i < n; i++) { const v = s.nums(sdim); d.point(i, v[0], v[1] ?? 0, v[2] ?? 0); } if (n) break; }
    else if (w === 'nodes') {   // curved: corners come first in a continuous space, cell by cell in a broken one
      s.text(); const fec = s.text().split(/\s+/)[1] ?? '', vd = +(s.text().split(/\s+/)[1]), by = +(s.text().split(/\s+/)[1]); const v: number[] = []; while (!s.end) v.push(s.num()); const n = v.length / vd, at = (i: number, k: number) => k >= vd ? 0 : by ? v[i * vd + k] : v[k * n + i]; if (!Number.isInteger(n)) fail('Part of this file is damaged.');
      const L2 = /^(L2|Lin.*Discont|DG|.*Discontinuous)/i.test(fec); const o = +(fec.match(/P(\d+)$/)?.[1] ?? 1); if (!L2 && o > 1 && o < 5 && cells.every(c => c.t === 3)) { bend(d, cells, o, at, n); return T3(d); } if (!L2) { for (let i = 0; i < n; i++) d.point(i, at(i, 0), at(i, 1), at(i, 2)); break; }
      const N = o + 1; let k = 0; for (const c of cells) { if (c.t !== 3 && c.t !== 5 && c.t !== 2 && c.t !== 1) fail('This curved mesh cannot be shown yet.'); if (c.t === 2) { const m = N * (N + 1) / 2; for (let i = 0; i < m; i++) d.point(k + i, at(k + i, 0), at(k + i, 1), at(k + i, 2)); const id = (i: number, j: number) => k + j * N - j * (j - 1) / 2 + i; for (let j = 0; j < o; j++) for (let i = 0; i + j < o; i++) { d.cell(5, [id(i, j), id(i + 1, j), id(i, j + 1)], c.a); if (i + j + 1 < o) d.cell(5, [id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)], c.a); } k += m; continue; }
        const m = N ** (c.t === 1 ? 1 : c.t === 3 ? 2 : 3); for (let i = 0; i < m; i++) d.point(k + i, at(k + i, 0), at(k + i, 1), at(k + i, 2)); if (c.t === 1) for (let i = 0; i < o; i++) d.cell(3, [k + i, k + i + 1], c.a); else for (let z = 0; z < (c.t === 5 ? o : 1); z++) for (let j = 0; j < o; j++) for (let i = 0; i < o; i++) { const q = k + (z * N + j) * N + i, f = [q, q + 1, q + N + 1, q + N]; d.cell(c.t === 5 ? 12 : 9, c.t === 5 ? [...f, ...f.map(x => x + N * N)] : f, c.a); } k += m; }
      d.g.name = undefined; return T3(d);
    }
  }
  for (const c of cells) d.cell(T[c.t][0], c.p, c.a); if (dim === 3 && cells.length) for (const c of sides) d.cell(T[c.t][0], c.p, 1000 + c.a); return T3(d);
}

/** Earth layers as triangles, from GOCAD. Several can live in one file. */
export function gocad(b: Bytes): Grid[] {
  const s = new Scan(b), out: Grid[] = []; let d: Deck | null = null, name = '', props: string[] = [], vals: number[][] = [], ids: number[] = [], none = -99999, chain = false, last = -1, color: number[] | null = null, down = false; const colors: (number[] | null)[] = [];
  const flush = () => { if (d?.xyz.n) { const g = d; props.forEach((p, i) => { if (vals.length === ids.length && ids.length) g.g.pd.push(g.values(p, 1, ids, vals.map(v => v[i] === none ? NaN : v[i] ?? NaN))); }); const x = g.done(); x.cd = []; x.name = name; if (down) { const c = x.pts; for (let i = 2; i < c.length; i += 3) c[i] = -c[i]; } out.push(x); colors.push(color); } };
  while (s.p < s.e) { const l = s.line().trim(), w = l.split(/\s+/); if (/^GOCAD$/i.test(w[0])) { flush(); d = new Deck(); name = ''; props = []; vals = []; ids = []; chain = /pline/i.test(w[1]); last = -1; color = null; down = false; continue; } if (!d) continue;
    if (/^name:/i.test(l)) name = l.slice(5).trim().replace(/^"|"$/g, ''); else if (/^\*(solid|line)\*color:/i.test(l)) { const c = l.slice(l.indexOf(':') + 1).trim(), v = c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) : c.split(/\s+/).slice(0, 3).map(Number); if (v.every(x => x >= 0 && x <= 1)) color = v; } else if (w[0] === 'ZPOSITIVE') down = /depth/i.test(w[1]); else if (w[0] === 'PROPERTIES') props = w.slice(1); else if (w[0] === 'NO_DATA_VALUES') none = +w[1];
    else if (w[0] === 'VRTX' || w[0] === 'PVRTX') { d.point(+w[1], +w[2], +w[3], +w[4]); if (props.length) { ids.push(+w[1]); vals.push(w.slice(5).map(Number)); } } else if (w[0] === 'ATOM' || w[0] === 'PATOM') { const q = d.ids.get(+w[2]); if (q >= 0) d.point(+w[1], d.xyz.a[q * 3], d.xyz.a[q * 3 + 1], d.xyz.a[q * 3 + 2]); } else if (w[0] === 'TRGL') d.cell(5, w.slice(1, 4).map(Number)); else if (w[0] === 'TETRA') d.cell(10, w.slice(1, 5).map(Number)); else if (w[0] === 'SEG') { d.cell(3, w.slice(1, 3).map(Number)); chain = false; } else if (w[0] === 'ILINE') last = -1; void last; void chain; }
  flush(); if (!out.length) fail('There is no surface in this file.'); if (out.some(g => g.pd.length)) return out; out.forEach((g, i) => { const c = colors[i]; g.cd = c && out.length > 0 ? [{ name: 'Colours', n: 3, a: Float32Array.from({ length: g.cells * 3 }, (_, k) => c[k % 3]), rgb: true }] : [{ name: 'Surfaces', n: 1, a: new Float64Array(g.cells).fill(i), cat: true }]; }); return out;
}

/** FEBio: soft tissue models in XML. */
export function febio(b: Bytes): Deck {
  const x = Xml.parse(decodeText(b)), d = new Deck(), m = x.find('Mesh') ?? x.find('Geometry') ?? fail('There is no mesh in this file.'); for (const ns of m.of('Nodes')) for (const n of ns.of('node')) { const p = n.text.split(',').map(Number); d.point(+n.attr.id, p[0], p[1], p[2]); }
  const T: Record<string, number> = { hex8: 12, hex20: 25, hex27: 29, penta6: 13, penta15: 26, tet4: 10, tet10: 24, tet15: 24, quad4: 9, quad8: 23, quad9: 28, tri3: 5, tri6: 22, tri7: 34, pyra5: 14, line2: 3, truss2: 3, q4ans: 9, q4eas: 9 }; for (const es of m.of('Elements')) { const t = T[(es.attr.type ?? '').toLowerCase()], p = d.named(es.attr.name ?? es.attr.elset ?? es.attr.mat ?? 'Part'); if (t) for (const e of es.nodes) d.cell(t, e.text.split(',').map(Number), p, +e.attr.id); else for (const e of es.nodes) { const n = e.text.split(',').map(Number); d.cell(T[e.tag] ?? solid(n.length), n, d.named(`Material ${e.attr.mat ?? 1}`), +e.attr.id); } } return T3(d);
}

/** Results of CalculiX: fixed columns, blocks that end with -3. */
export function frd(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b), T: Record<number, [number, number, number[]?]> = { 1: [12, 8], 2: [13, 6], 3: [10, 4], 4: [25, 20, ORDER.hex20up], 5: [26, 15, ORDER.wedge15up], 6: [24, 10], 7: [5, 3], 8: [22, 6], 9: [9, 4], 10: [23, 8], 11: [3, 2], 12: [21, 3] }, fields = new Map<string, { n: number; ids: number[]; v: number[] }>(); const num = (l: string, k: number, f = 13, w = 12) => +l.slice(f + k * w, f + (k + 1) * w);
  while (s.p < s.e) {
    const l = s.line(); if (/^ {4}2C/.test(l)) { if (+l.slice(73, 75) === 2) fail('Only the text kind of this file can be shown.'); const w = +l.slice(73, 75) === 0 ? 5 : 10; for (let q = s.line(); /^ -1/.test(q); q = s.line()) d.point(+q.slice(3, 3 + w), num(q, 0, 3 + w), num(q, 1, 3 + w), num(q, 2, 3 + w)); }
    else if (/^ {4}3C/.test(l)) { const w = +l.slice(73, 75) === 0 ? 5 : 10; for (let q = s.line(); /^ -1/.test(q);) { const h = q.slice(3 + w).trim().split(/\s+/).map(Number), t = T[h[0]], id = +q.slice(3, 3 + w); const n: number[] = []; for (q = s.line(); /^ -2/.test(q); q = s.line()) n.push(...cut(q.slice(3), w)); if (t && n.length >= t[1]) d.cell(t[0], t[0] === 21 ? [n[0], n[2], n[1]] : n, h[2] ?? 0, id, t[2]); } }
    else if (/^ {2}100C/.test(l)) { const f = +l.slice(73, 75), w = f === 0 ? 5 : 10; if (f === 2) break; let q = s.line(); const name = q.slice(5, 13).trim(); let n = 0; for (q = s.line(); /^ -5/.test(q); q = s.line()) if (!/ALL\s/.test(q.slice(5, 13))) n++; const r = { n, ids: [] as number[], v: [] as number[] }; for (; /^ -[12]/.test(q); q = s.line()) { if (q[2] === '1') r.ids.push(+q.slice(3, 3 + w)); for (let k = 0; k < 6 && r.v.length < r.ids.length * n && q.length > 3 + w + k * 12; k++) r.v.push(num(q, k, 3 + w)); while (q[2] === '1' && r.v.length < (r.ids.length - 1) * n) r.v.push(NaN); } if (n) fields.set(name, r); }
    else if (/^ 9999/.test(l)) break;
  }
  const WORD: Record<string, string> = { DISP: 'Displacement', STRESS: 'Stress', TOSTRAIN: 'Strain', MESTRAIN: 'Mechanical strain', NDTEMP: 'Temperature', FLUX: 'Heat flux', FORC: 'Force', PE: 'Plastic strain', ERROR: 'Error estimate', HERROR: 'Heat error estimate', VELO: 'Velocity' }; for (const [k, r] of fields) d.g.pd.push(d.values(WORD[k] ?? k, r.n, r.ids, r.v)); return T3(d);
}
const cut = (l: string, w: number) => { const o: number[] = []; for (let i = 0; i + 1 < l.length; i += w) { const v = +l.slice(i, i + w); if (v > 0) o.push(v); } return o; };

/** Kratos and Code_Aster, both words and blocks. */
export function kratos(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b), text = new Map<string, { ids: number[]; v: number[]; n: number }>(); while (s.p < s.e) { const w = s.line().replace(/\/\/.*/, '').trim().split(/\s+/); if (w[0] !== 'Begin') continue; const until = function* () { while (s.p < s.e) { const l = s.line().replace(/\/\/.*/, '').trim(); if (/^End\b/.test(l)) return; if (l) yield l; } };
    if (w[1] === 'Nodes') for (const l of until()) { const v = l.split(/\s+/).map(Number); d.point(v[0], v[1], v[2], v[3]); } else if (w[1] === 'Elements' || w[1] === 'Conditions' && !d.g.cells) { const m = w[2]?.match(/(\d)D(\d+)N/), n = m ? +m[2] : 0; for (const l of until()) { const v = l.split(/\s+/).map(Number), p = v.slice(2), k = n || p.length; d.cell(k === 2 ? 3 : k === 3 ? 5 : m?.[1] === '2' || /shell|surface|membrane/i.test(w[2]) ? plate(k) : solid(k), p, v[1], v[0]); } }
    else if (w[1] === 'NodalData') { const r = { ids: [] as number[], v: [] as number[], n: 1 }; for (const l of until()) { const v = l.replace(/^\S+/, m => m).replace(/\[\d+\]\s*\(|[(),]/g, ' ').trim().split(/\s+/).map(Number); r.n = Math.max(1, v.length - 2); r.ids.push(v[0]); r.v.push(...v.slice(2)); } if (r.v.length === r.ids.length * r.n && r.ids.length) text.set(w[2], r); } }
  for (const [k, r] of text) d.g.pd.push(d.values(k, r.n, r.ids, r.v)); return T3(d);
}
export function aster(b: Bytes): Deck {
  const d = new Deck(), at = new Map<string, number>(), T: Record<string, [number, number, number[]?]> = { POI1: [1, 1], SEG2: [3, 2], SEG3: [21, 3], TRIA3: [5, 3], TRIA6: [22, 6], TRIA7: [34, 7], QUAD4: [9, 4], QUAD8: [23, 8], QUAD9: [28, 9], TETRA4: [10, 4], TETRA10: [24, 10], PENTA6: [13, 6], PENTA15: [26, 15, ORDER.wedge15up], PYRAM5: [14, 5], PYRAM13: [27, 13], HEXA8: [12, 8], HEXA20: [25, 20, ORDER.hex20up], HEXA27: [29, 27, ORDER.hex20up] }, s = new Scan(b), id = (n: string) => { let k = at.get(n); if (k === undefined) at.set(n, k = at.size + 1); return k; }, cells = new Map<string, number>();
  while (s.p < s.e) { const k = s.line().replace(/%.*/, '').trim().split(/\s+/)[0].toUpperCase(), words: string[] = []; if (k !== 'COOR_3D' && k !== 'COOR_2D' && !T[k] && k !== 'GROUP_MA') continue; for (let l = s.line(); s.p <= s.e; l = s.line()) { l = l.replace(/%.*/, ''); if (/^\s*FINSF/i.test(l) || s.p >= s.e) break; words.push(...l.trim().split(/\s+/).filter(Boolean)); }
    if (k.startsWith('COOR')) { const n = k === 'COOR_3D' ? 3 : 2; while (words[0] && /=/.test(words[0])) words.shift(); for (let i = 0; i + n < words.length; i += n + 1) d.point(id(words[i]), +words[i + 1].replace(/D/i, 'e'), +words[i + 2].replace(/D/i, 'e'), n === 3 ? +words[i + 3].replace(/D/i, 'e') : 0); } else if (T[k]) { const [t, n, o] = T[k]; for (let i = 0; i + n < words.length; i += n + 1) { cells.set(words[i], d.g.cells); d.cell(t, words.slice(i + 1, i + 1 + n).map(id), 0, NaN, o); } }
    else { const m = words[0]?.match(/^NOM$/i) ? words.splice(0, 3)[2] : words.shift(); const g = d.named(m ?? 'Group'); for (const c of words) { const i = cells.get(c); if (i !== undefined && !d.part.a[i]) d.part.a[i] = g; } } } return T3(d);
}
export function patran(b: Bytes): Deck {
  const d = new Deck(), s = new Scan(b), f = (l: string, k: number, w = 16) => +l.slice(k * w, (k + 1) * w).replace(/D/i, 'e'); while (s.p < s.e) { const l = s.line(), p = parseInt(l.slice(0, 2)), id = parseInt(l.slice(2, 10)), iv = parseInt(l.slice(10, 18)), kc = parseInt(l.slice(18, 26)); if (p === 99) break; if (!(kc >= 0 && kc < 1e5)) fail('Part of this file is damaged.'); if (p === 1) { const q = s.line(); d.point(id, f(q, 0), f(q, 1), f(q, 2)); for (let i = 1; i < kc; i++) s.line(); }
    else if (p === 2) { const q = s.line(), n = parseInt(q.slice(0, 8)), prop = parseInt(q.slice(16, 24)); const v: number[] = []; for (let i = 1; i < kc; i++) { const r = s.line(); if (v.length < n) for (let j = 0; j < 80 && r.slice(j, j + 8).trim(); j += 8) v.push(parseInt(r.slice(j, j + 8))); } v.length = Math.min(v.length, n); if (iv === 2) d.cell(3, v.slice(0, 2), prop, id); else if (iv === 3) d.cell(v.length >= 6 ? 22 : 5, v, prop, id); else if (iv === 4) d.cell(v.length >= 8 ? 23 : 9, v, prop, id); else if (iv === 5) d.cell(v.length === 10 ? 24 : 10, v, prop, id); else if (iv === 7) d.cell(13, v.slice(0, 6), prop, id); else if (iv === 8) d.cell(v.length === 20 ? 25 : 12, v, prop, id, v.length === 20 ? ORDER.hex20up : undefined); } else for (let i = 0; i < kc; i++) s.line(); } return T3(d);
}
