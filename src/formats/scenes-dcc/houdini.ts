// Houdini geometry: the classic kind, as text or binary, and the newer kind when it is written as JSON text.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import { ID, build, count, done, faces, sphere, type Poly } from './scene.ts';

interface Attr { name: string; size: number; at: number }
interface Geo { p: number[]; f: number[][]; open: number[][]; cd?: number[]; uv?: number[]; vuv?: number[]; balls: { at: number; m: number[] }[]; other: Set<string>; how: string }

/** The same fields in both kinds: numbers come from the reader or from the words. */
function classic(input: Input): Geo {
  const b = input.bytes, bin = ascii(b, 0, 5) === 'BgeoV', r = new Reader(b, false, bin ? 5 : 0), w = bin ? [] : decodeText(b).match(/"[^"]*"|[()[\]<]|[^\s()[\]<"]+/g) ?? []; let i = 0; const word = () => { if (i >= w.length) throw new Error('This Houdini file ends too early.'); return w[i++]; }, eat = (s: string) => { if (!bin && w[i] === s) i++; };
  const g: Geo = { p: [], f: [], open: [], balls: [], other: new Set(), how: bin ? 'binary' : 'text' }, int = () => bin ? r.i32() : +word(); if (!bin) { i = 2; } else int(); const say = () => { if (!bin) i++; return int(); }, [np, nr, , , npa, nva, nra] = Array.from({ length: 8 }, say); if (!(np >= 0 && np <= b.length && nr >= 0 && nr <= b.length)) throw new Error('This Houdini file is damaged.');
  const wide = np > 65535, index = () => bin ? wide ? r.i32() : r.u16() : +word();
  const attrs = (n: number, title: string) => { if (n && !bin) { while (word() !== title); } const l: Attr[] = []; let at = 0; for (let k = 0; k < n; k++) { const name = bin ? r.str(r.u16()) : word(), size = bin ? r.u16() : +word(), type = bin ? r.i32() : word(); if (type === 4 || type === 'index') { let c = int(); while (c-- > 0) bin ? r.skip(r.u16()) : word(); } else if (type === 'string') word(); else for (let j = 0; j < size; j++) bin ? r.skip(4) : word(); l.push({ name, size, at }); at += size; if (at > 1e5) throw new Error('This Houdini file is damaged.'); if (bin) (l[k] as Attr & { t: unknown }).t = type; } return { l, n: at }; };
  const values = (a: { l: Attr[]; n: number }, open: string, close: string): number[] => { if (!a.n) return []; eat(open); const o: number[] = []; if (bin) for (const x of a.l) { const t = (x as Attr & { t: unknown }).t; for (let j = 0; j < x.size; j++) o.push(t === 1 || t === 4 ? r.i32() : r.f32()); } else for (let j = 0; j < a.n; j++) o.push(+word()); eat(close); return o; };
  const pa = attrs(npa, 'PointAttrib'), cd = pa.l.find(a => a.name === 'Cd' && a.size >= 3), uv = pa.l.find(a => a.name === 'uv' && a.size >= 2); if (cd) g.cd = []; if (uv) g.uv = [];
  for (let k = 0; k < np; k++) { const x = bin ? r.f32() : +word(), y = bin ? r.f32() : +word(), z = bin ? r.f32() : +word(); bin ? r.skip(4) : i++; g.p.push(x, y, z); const v = values(pa, '(', ')'); if (cd) g.cd!.push(v[cd.at], v[cd.at + 1], v[cd.at + 2]); if (uv) g.uv!.push(v[uv.at], v[uv.at + 1]); }
  const va = attrs(nva, 'VertexAttrib'), ra = attrs(nra, 'PrimitiveAttrib'), vu = va.l.find(a => a.name === 'uv' && a.size >= 2); if (vu) g.vuv = [];
  const vertex = (keep: boolean) => { const q = index(), v = values(va, '(', ')'); if (keep && vu) g.vuv!.push(v[vu.at], v[vu.at + 1]); return q; };
  const KIND: Record<number, string> = { 1: 'Poly', 0x8000: 'Part', 2: 'Sphere', 0x100: 'Sphere', 0x20: 'NURBMesh' };
  const prim = (kind: string) => {
    if (kind === 'Poly') { const n = int(); if (n > b.length) throw new Error('This Houdini file is damaged.'); const closed = bin ? r.u8() === 60 : word() === '<'; const l: number[] = []; for (let k = 0; k < n; k++) l.push(vertex(closed)); (closed ? g.f : g.open).push(l); }
    else if (kind === 'Part') { const n = int(); if (n > b.length) throw new Error('This Houdini file is damaged.'); for (let k = 0; k < n; k++) vertex(false); g.other.add('particles'); }
    else if (kind === 'Sphere') { const at = vertex(false), m = Array.from({ length: 9 }, () => bin ? r.f32() : +word()); g.balls.push({ at, m }); } else return false;
    values(ra, '[', ']'); return true;
  };
  for (let left = nr; left > 0;) { const key = bin ? r.u32() : word(); if (key === 0xffffffff || key === 'Run') { let n = bin ? r.u16() : +word(); const kind = bin ? KIND[r.u32()] : word(); left -= n; if (!kind || !n) break; let ok = true; while (n-- > 0 && ok) ok = prim(kind); if (!ok) { g.other.add('other shapes'); break; } } else { left--; const kind = bin ? KIND[key as number] : key as string; if (!kind || !prim(kind)) { g.other.add('other shapes'); break; } } }
  return g;
}

type J = null | boolean | number | string | J[] | { [k: string]: J };
/** Newer files write each map as a list: name, value, name, value. */
const map = (l: J): Map<string, J> => { const m = new Map<string, J>(); if (Array.isArray(l)) for (let i = 0; i + 1 < l.length; i += 2) m.set(String(l[i]), l[i + 1]); else if (l && typeof l === 'object') for (const k of Object.keys(l)) m.set(k, l[k]); return m; };
function json(s: string): Geo {
  const top = map(JSON.parse(s) as J), g: Geo = { p: [], f: [], open: [], balls: [], other: new Set(), how: 'JSON' }, np = Number(top.get('pointcount') ?? 0), ref = (map(map(top.get('topology') ?? null).get('pointref') ?? null).get('indices') ?? []) as number[], at = map(top.get('attributes') ?? null);
  const attr = (where: string, name: string, w: number): number[] | undefined => {
    for (const a of (at.get(where) ?? []) as J[]) { const [h, d] = a as [J, J]; if (map(h).get('name') !== name) continue; const v = map(map(d).get('values') ?? null), size = Number(v.get('size') ?? 1), t = v.get('tuples') as number[][] | undefined, ar = v.get('arrays') as number[][] | undefined, raw = v.get('rawpagedata') as number[] | undefined, o: number[] = [];
      if (t) for (const x of t) for (let j = 0; j < w; j++) o.push(x[j] ?? 0); else if (ar) { const n = ar[0]?.length ?? 0; for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) o.push(ar[j]?.[i] ?? 0); }
      else if (raw) { const page = Number(v.get('pagesize') ?? 1024), pack = (v.get('packing') ?? [size]) as number[], flags = v.get('constantpageflags') as (number | boolean)[][] | undefined, n = where === 'pointattributes' ? np : ref.length; let q = 0; for (let b = 0; b < n; b += page) { const c = Math.min(page, n - b); let off = 0; pack.forEach((k, pi) => { const same = !!flags?.[pi]?.[b / page]; for (let i = 0; i < c; i++) for (let j = 0; j < k; j++) if (off + j < w) o[(b + i) * w + off + j] = raw[q + (same ? 0 : i * k) + j] ?? 0; q += same ? k : c * k; off += k; }); } } return o; }
  };
  g.p = attr('pointattributes', 'P', 3) ?? []; g.cd = attr('pointattributes', 'Cd', 3); g.uv = attr('pointattributes', 'uv', 2); const vuv = attr('vertexattributes', 'uv', 2); if (vuv) g.vuv = []; if (!g.p.length) throw new Error('There is nothing to draw in this Houdini file.');
  const face = (v: number[], open = false) => { const l = v.map(x => ref[x]); if (open) { g.open.push(l); return; } g.f.push(l); if (vuv) for (const x of v) g.vuv!.push(vuv[x * 2], vuv[x * 2 + 1]); }, span = (a: number, n: number) => Array.from({ length: Math.min(n, 1e6) }, (_, i) => a + i);
  for (const pr of (top.get('primitives') ?? []) as J[]) {
    const [h, d] = pr as [J, J], hm = map(h), kind = String(hm.get('type')), v = map(d);
    if (kind === 'Polygon_run' || kind === 'p_r' || kind === 'PolygonCurve_run' || kind === 'c_r') { const open = kind[0] === 'c' || kind.startsWith('PolygonC'); let s = Number(v.get('startvertex') ?? v.get('s_v') ?? 0); const rle = (v.get('nvertices_rle') ?? v.get('r_v')) as number[] | undefined; if (rle) for (let i = 0; i + 1 < rle.length; i += 2) for (let k = 0; k < rle[i + 1] && s < ref.length; k++) { face(span(s, rle[i]), open); s += rle[i]; } else for (const n of (v.get('nvertices') ?? v.get('n_v') ?? []) as number[]) { face(span(s, n), open); s += n; } }
    else if (kind === 'run' && hm.get('runtype') === 'Poly') { const u = map(hm.get('uniformfields') ?? null), names = (hm.get('varyingfields') ?? []) as string[], vi = names.indexOf('vertex'); if (vi >= 0) for (const x of d as J[][]) face(x[vi] as number[], u.get('closed') === false); }
    else if (kind === 'Poly') face((v.get('vertex') ?? []) as number[], v.get('closed') === false); else if (kind === 'Part') g.other.add('particles'); else g.other.add('other shapes');
  }
  return g;
}

export function houdini(input: Input): Opened {
  const b = input.bytes, h = ascii(b, 0, 40); let g: Geo; if (/^BgeoV|^PGEOMETRY/.test(h)) g = classic(input); else if (/^\s*\[\s*"fileversion"/.test(h)) g = json(decodeText(b)); else if (b[0] === 0x7f && ascii(b, 1, 4) === 'NSJb') throw new Error('This newer binary Houdini file cannot be read here yet. Saved as .geo it can.'); else throw new Error('not Houdini geometry');
  const { v, at } = faces(g.f), P = g.p.length / 3, corner = (src: number[] | undefined, w: number) => { if (!src) return; const o = new Float32Array(v.length * w); for (let i = 0; i < v.length; i++) for (let j = 0; j < w; j++) o[i * w + j] = src[v[i] * w + j] ?? 0; return o; }, uv = g.vuv ? Float32Array.from(g.vuv) : corner(g.uv, 2); if (uv) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
  const poly: Poly = { p: g.p, v, at, uv, col: corner(g.cd, 3) }, meshes: Mesh[] = build(poly, [{ color: [.8, .8, .8], rough: .6 }], ID), seg: number[] = []; for (const l of g.open) for (let i = 1; i < l.length; i++) for (const k of [l[i - 1], l[i]]) seg.push(g.p[k * 3] ?? 0, g.p[k * 3 + 1] ?? 0, g.p[k * 3 + 2] ?? 0); if (seg.length) meshes.push({ positions: Float32Array.from(seg), mode: 'lines', size: 1.5 });
  const ball = g.balls.length ? sphere(1, 16) : null; if (ball) for (const s of g.balls.slice(0, 20000)) meshes.push(...build(ball, [{ color: [.8, .8, .8], rough: .6 }], [s.m[0], s.m[1], s.m[2], 0, s.m[3], s.m[4], s.m[5], 0, s.m[6], s.m[7], s.m[8], 0, g.p[s.at * 3], g.p[s.at * 3 + 1], g.p[s.at * 3 + 2], 1]));
  if (!meshes.length && P) meshes.push({ positions: Float32Array.from(g.p), colors: g.cd ? Float32Array.from(g.cd) : undefined, mode: 'points', size: 7 }); done(meshes, 'There is nothing to draw in this Houdini file.');
  return { view: { kind: 'mesh', meshes, up: 'y' }, facts: { Points: P, Faces: g.f.length || undefined, Triangles: g.f.length ? count(meshes) : undefined, 'Not shown': g.other.has('other shapes') ? 'some shapes of other kinds' : undefined } };
}
