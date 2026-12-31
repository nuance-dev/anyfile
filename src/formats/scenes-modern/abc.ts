// Alembic, as written since 2013 (the Ogawa container): groups of groups, with shapes and their motion. The first moment is shown.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Mesh } from '../../core/types.ts';
import { grow, move, mul, ONE, quat, toShown, turn, type M4 } from './math.ts';
import { build, curves, type Channel } from './surface.ts';

type Ref = { at: number; data: boolean } | null;
interface Prop { name: string; kind: number; pod: number; extent: number; meta: string; at: Ref; next: number; from: number; to: number }
interface Obj { name: string; meta: string; group: Ref[]; up: Obj | null }
const WIDE = [1, 1, 1, 2, 2, 4, 4, 8, 8, 2, 4, 8];

class Archive {
  r: Reader; words: string[] = ['']; private seen = 0;
  constructor(b: Bytes) { this.r = new Reader(b); }
  group(x: Ref): Ref[] { if (!x || x.data || !x.at) return []; if (++this.seen > 4e6) throw new Error('damaged'); const n = this.r.seek(x.at).u64(); if (n * 8 > this.r.left) throw new Error('The file is cut short.'); return Array.from({ length: n }, () => { const lo = this.r.u32(), hi = this.r.u32(), at = lo + (hi & 0x7fffffff) * 2 ** 32; return { at, data: hi >>> 31 === 1 }; }); }
  data(x: Ref): Bytes { if (!x || !x.data || !x.at) return new Uint8Array(); const n = this.r.seek(x.at).u64(); if (n > this.r.left) throw new Error('The file is cut short.'); return this.r.bytes(n); }
  meta(i: number, r: Reader, size: () => number) { return i === 255 ? r.str(size()) : this.words[i] ?? ''; }
  heads(x: Ref): { name: string; meta: string }[] { const b = this.data(x), r = new Reader(b), o: { name: string; meta: string }[] = []; while (r.pos + 5 <= b.length - 32) { const name = r.text(r.u32()); o.push({ name, meta: this.meta(r.u8(), r, () => r.u32()) }); } return o; }
  props(x: Ref): Map<string, Prop> {
    const g = this.group(x), o = new Map<string, Prop>(); if (!g.length) return o; const r = new Reader(this.data(g[g.length - 1]));
    for (let i = 0; r.left >= 4 && i < g.length - 1; i++) { const f = r.u32(), kind = f & 3, h = f >> 2 & 3, size = () => h === 0 ? r.u8() : h === 1 ? r.u16() : r.u32(); let next = 0, from = 1, to = 0; if (kind) { next = size(); to = next - 1; if (f & 0x200) { from = size(); to = size(); } else if (f & 0x800) from = to = 0; if (f & 0x100) size(); } const name = r.text(size()), meta = this.meta(f >>> 20 & 255, r, size); o.set(name, { name, kind, pod: f >> 4 & 15, extent: f >> 12 & 255, meta, at: g[i], next, from, to }); } return o;
  }
  /** Files keep a sample only when it differs from the one before. */
  private kept(p: Prop, i: number) { i = Math.min(i, p.next - 1); const k = i < p.from || !p.to ? 0 : i > p.to ? p.to - p.from + 1 : i - p.from + 1, g = this.group(p.at); return g[p.kind === 1 ? k : k * 2] ?? null; }
  /** One sample of a property as numbers. */
  nums(p: Prop | undefined, i = 0): Float64Array | Float32Array | undefined {
    if (!p || !p.kind || p.pod > 11) return; const b = this.data(this.kept(p, i)); if (b.length <= 16) return; const w = WIDE[p.pod], n = (b.length - 16) / w | 0, r = new Reader(b, true, 16); if (p.pod === 10) return new Float32Array(b.slice(16, 16 + n * 4).buffer);
    const f = [() => r.u8(), () => r.u8(), () => r.i8(), () => r.u16(), () => r.i16(), () => r.u32(), () => r.i32(), () => r.u64(), () => r.i64(), () => r.f16(), () => r.f32(), () => r.f64()][p.pod], o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = f(); return o;
  }
  text(p: Prop | undefined) { if (!p || p.pod !== 12) return; const b = this.data(this.group(p.at)[0] ?? null); return b.length > 16 ? new Reader(b, true, 16).cstr() : undefined; }
}
const SCOPE: Record<string, Channel['per']> = { con: 'all', uni: 'face', var: 'point', vtx: 'point', fvr: 'corner' }, word = (m: string, k: string) => m.split(';').find(x => x.startsWith(`${k}=`))?.slice(k.length + 1);

export function abc(b: Bytes): { meshes: Mesh[]; made?: string; moves: boolean } {
  if (b[0] === 0x89) throw new Error('This Alembic file is of the kind used before 2013, which is not supported yet.'); const a = new Archive(b); if (b[5] !== 255) throw new Error('This Alembic file was never finished.'); const top = a.group({ at: a.r.seek(8).u64(), data: false }); if (top.length < 6) throw new Error('The file is damaged.');
  { const r = new Reader(a.data(top[5])); while (r.left > 0) a.words.push(r.str(r.u8())); } const meta = new TextDecoder().decode(a.data(top[3])), out: Mesh[] = []; let moves = false, budget = 2e5; const byPath = new Map<string, { x: Ref; m: string }>();
  let when = 0; const channel = (p: Prop | undefined, k: number): Channel | undefined => { if (!p) return; let v = p, ix: ReturnType<typeof a.nums>; if (!p.kind) { const c = a.props(p.at); v = c.get('.vals')!; ix = a.nums(c.get('.indices'), when); } const d = a.nums(v, when); return d?.length ? { data: d, index: ix?.length ? ix : undefined, k, per: SCOPE[word(p.meta, 'geoScope') ?? word(v.meta, 'geoScope') ?? ''] ?? 'corner' } : undefined; };
  const index = (x: Ref, path: string, depth: number) => { const g = a.group(x); if (g.length < 2 || depth > 100) return; a.heads(g[g.length - 1]).forEach((h, i) => { const p = `${path}/${h.name}`, c = g[i + 1]; if (c && byPath.size < 1e5) { byPath.set(p, { x: c, m: h.meta }); index(c, p, depth + 1); } }); }; index(top[2], '', 0);
  const draw = (x: Ref, name: string, m: string, up: M4, depth: number) => {
    const g = a.group(x); if (!g.length || depth > 100 || budget-- < 0) return; let P = a.props(g[0]), kind = word(m, 'schema') ?? ''; const source = a.text(P.get('.instanceSource')), real = source && byPath.get(source); if (real && depth < 90) { draw(real.x, name, real.m, up, depth + 10); return; }
    const vis = a.nums(P.get('visible')); if (vis && vis[0] === 0) return; let M = up;
    if (kind.startsWith('AbcGeom_Xform')) { const q = a.props(P.get('.xform')?.at ?? null), ops = a.nums(q.get('.ops')), v = a.nums(q.get('.vals')), inh = a.nums(q.get('.inherits')); if ((q.get('.vals')?.next ?? 0) > 1) moves = true; if (inh && inh[0] === 0) M = ONE; if (ops && v) { let i = 0; for (const o of ops) { const t = o >> 4; let k: M4 = ONE; if (t === 0) { k = grow(v[i], v[i + 1], v[i + 2]); i += 3; } else if (t === 1) { k = move(v[i], v[i + 1], v[i + 2]); i += 3; } else if (t === 2) { const h = v[i + 3] * Math.PI / 360, l = Math.hypot(v[i], v[i + 1], v[i + 2]) || 1, s = Math.sin(h) / l; k = quat(v[i] * s, v[i + 1] * s, v[i + 2] * s, Math.cos(h)); i += 4; } else if (t === 3) { k = Array.from(v.subarray(i, i + 16)); i += 16; } else if (t <= 6) k = turn(t - 4, v[i++]); if (i > v.length || k.length !== 16) break; M = mul(M, k); } } }
    const geo = P.get('.geom'); if (geo && !geo.kind) try {
      P = a.props(geo.at); const pp = P.get('P'); let p = a.nums(pp); when = 0; if (!p?.length && (pp?.next ?? 0) > 1) p = a.nums(pp, when = pp!.next - 1);   // a simulation may start with nothing
      if ((pp?.next ?? 0) > 1) moves = true; const arb = P.get('.arbGeomParams'), extra = arb ? a.props(arb.at) : new Map<string, Prop>(), paint = [...extra.values()].find(q => /^(rgb|rgba)$/.test(word(q.meta, 'interpretation') ?? '')), k = word(paint?.meta ?? '', 'interpretation') === 'rgba' ? 4 : 3, raw = channel(paint, k), color: Channel | undefined = raw && k === 4 ? { ...raw, k: 3, data: raw.data.length ? Float32Array.from({ length: raw.data.length / 4 * 3 }, (_, i) => raw.data[(i / 3 | 0) * 4 + i % 3]) : [] } : raw; if (!p?.length) throw new Error('empty'); const points = Float32Array.from(p);
      if (kind.startsWith('AbcGeom_PolyMesh') || kind.startsWith('AbcGeom_SubD')) {
        const counts = a.nums(P.get('.faceCounts'), when), ix = a.nums(P.get('.faceIndices'), when); if (counts && ix) { const sub = kind.startsWith('AbcGeom_SubD'), cl = a.nums(P.get('.creaseLengths')), ci = a.nums(P.get('.creaseIndices')), cs = a.nums(P.get('.creaseSharpnesses')), creases: [number, number, number][] = []; if (cl && ci && cs) for (let i = 0, s = 0; i < cl.length; s += cl[i++]) for (let j = 0; j + 1 < cl[i]; j++) creases.push([ci[s + j], ci[s + j + 1], cs[i] ?? 0]);
          for (const { mesh } of build({ points, counts, index: ix, normal: sub ? undefined : channel(P.get('N'), 3), color: color?.per === 'all' ? undefined : color, flip: true, smooth: sub, creases })) { if (mesh.colors) mesh.colors = toShown(mesh.colors); out.push({ ...mesh, matrix: M, name }); } }
      } else if (kind.startsWith('AbcGeom_Curve')) { const n = a.nums(P.get('nVertices'), when), t = a.nums(P.get('curveBasisAndType')) ?? [1, 0, 0]; if (n) { const l = curves(points, n, t[0] === 1 ? 'linear' : t[2] === 1 ? 'bezier' : t[2] === 3 ? 'catmullRom' : 'bspline', t[1] === 1); if (l.length) out.push({ positions: l, mode: 'lines', matrix: M, name }); } }
      else if (kind.startsWith('AbcGeom_Points')) out.push({ positions: points, mode: 'points', colors: color?.per === 'point' || color?.per === 'corner' ? toShown(Float32Array.from(color.data)) : undefined, matrix: M, name });
    } catch { /* one shape less */ }
    a.heads(g[g.length - 1]).forEach((h, i) => { if (i + 1 < g.length - 1) draw(g[i + 1], h.name, h.meta, M, depth + 1); });
  };
  draw(top[2], '', '', ONE, 0); return { meshes: out, made: word(meta, '_ai_Application') ?? word(meta, 'application'), moves };
}
