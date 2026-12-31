// Parasolid parts as exact shapes. Metres become millimetres.
import type { Opened } from '../../core/types.ts';
import { add, across, cross, dot, len, sub, type Body, type Curve, type Face, type Surface, type V3 } from './model.ts';
import { onCurve, onSpline, onSurface, span, through, trace, tube } from './curves.ts';
import { shown, wire } from './show.ts';
import { nodes, type Node, type Value } from './xt-read.ts';

const K = 1000, mm = (v: Value | undefined): V3 => { if (!Array.isArray(v)) throw new Error('damaged point'); return [+(v[0] as number) * K, +(v[1] as number) * K, +(v[2] as number) * K]; }, vec = (v: Value | undefined): V3 => { if (!Array.isArray(v)) throw new Error('damaged direction'); return v.slice(0, 3).map(Number) as V3; };

export interface Shape { bodies: Body[]; wires: Float32Array[]; missed: number; version: string }

export function shape(bytes: Uint8Array): Shape {
  const { all, version } = nodes(bytes), at = (v: Value | undefined): Node | undefined => typeof v === 'number' && v > 0 ? all.get(v) : undefined, curves = new Map<number, Curve | null>(), surfaces = new Map<number, Surface | null>(); let missed = 0;

  const knots = (set: Node | undefined, mult: Node | undefined) => { const k: number[] = [], v = (set?.knots ?? []) as number[], m = (mult?.mult ?? []) as number[]; v.forEach((x, i) => { for (let j = 0; j < Math.min(m[i] ?? 1, 64); j++) k.push(x); }); return k; };
  const poles = (n: Node | undefined, dim: number, rational: boolean, scale = K) => { const v = (n?.vertices ?? []) as number[], p: V3[] = [], w: number[] = [], own = rational ? dim - 1 : dim; if (dim < 2 || dim > 4) throw new Error('damaged spline'); for (let i = 0; i + dim <= v.length; i += dim) { const q = rational ? v[i + dim - 1] : 1; p.push([v[i] / q * scale, v[i + 1] / q * scale, own > 2 ? v[i + 2] / q * scale : 0]); w.push(q); } return { p, w: rational ? w : undefined }; };
  const spline = (n: Node | undefined, scale = K): Curve => { const c = at(n?.nurbs); if (!c) throw new Error('damaged spline'); const { p, w } = poles(at(c.bspline_vertices), c.vertex_dim as number, !!c.rational, scale), k = knots(at(c.knots), at(c.knot_mult)), deg = c.degree as number; if (deg < 1 || k.length !== p.length + deg + 1) throw new Error('damaged spline'); return { t: 'spline', deg, poles: p, w, knots: k }; };

  const curve = (n: Node | undefined, depth = 0): Curve | null => {
    if (!n || depth > 8) return null; const old = curves.get(n.id); if (old !== undefined) return old; curves.set(n.id, null); let c: Curve | null = null;
    switch (n.kind) {
      case 30: c = { t: 'line', o: mm(n.pvec), d: vec(n.direction) }; break;
      case 31: c = { t: 'circle', at: { o: mm(n.centre), z: vec(n.normal), x: vec(n.x_axis) }, r: n.radius as number * K }; break;
      case 32: c = { t: 'ellipse', at: { o: mm(n.centre), z: vec(n.normal), x: vec(n.x_axis) }, a: n.major_radius as number * K, b: n.minor_radius as number * K }; break;
      case 133: c = curve(at(n.basis_curve), depth + 1); break; case 134: c = spline(n); break;
      case 38: { const h = ((at(n.chart)?.hvec ?? []) as Value[]).filter(Array.isArray).map(mm), end = (l: Node | undefined) => l?.type === 'T' && Array.isArray((l.hvec as Value[])[0]) ? [mm((l.hvec as Value[])[0])] : []; c = through([...end(at(n.start)), ...h, ...end(at(n.end))]); break; }
      case 137: { const s = surface(at(n.surface), depth + 1), flat = s && spline(at(n.b_curve), 1), way = at(n.surface); if (flat?.t === 'spline' && s && way) { const [a, b] = span(flat), m = Math.min(300, Math.max(12, flat.poles.length * 3)), p: V3[] = []; for (let i = 0; i <= m; i++) { const [u, v] = onSpline(flat, a + (b - a) * i / m), q = point(way, s, u, v); if (q) p.push(q); } c = through(p); } c ??= curve(at(n.original), depth + 1); break; }
    }
    curves.set(n.id, c); return c;
  };
  /** Where (u, v) is on a surface, the way Parasolid measures. */
  const point = (n: Node, s: Surface, u: number, v: number): V3 | null => {
    if (s.t === 'plane') return onSurface(s, u * K, v * K); if (s.t === 'cylinder' || s.t === 'cone') return onSurface(s, u, v * K);
    if (s.t === 'swept') return add(onCurve(s.curve, s.curve.t === 'line' ? u * K : u), s.d, v * K);
    if (s.t === 'spun') { const c = onCurve(s.curve, s.curve.t === 'line' ? u * K : u), z = add(s.o, s.z, dot(sub(c, s.o), s.z)), r = sub(c, z); return add(add(z, r, Math.cos(v)), cross(s.z, r), Math.sin(v)); }
    return s.t === 'net' && n.kind === 56 ? null : onSurface(s, u, v);
  };
  /** The normal of what comes out points the way of the natural normal in Parasolid. */
  const surface = (n: Node | undefined, depth = 0, near: V3[] = []): Surface | null => {
    if (!n || depth > 8) return null; const old = surfaces.get(n.id); if (old !== undefined) return old; surfaces.set(n.id, null); let s: Surface | null = null; const axes = (o: string, z: string) => ({ o: mm(n[o]), z: vec(n[z]), x: Array.isArray(n.x_axis) ? vec(n.x_axis) : across(vec(n[z])) });
    switch (n.kind) {
      case 50: s = { t: 'plane', at: axes('pvec', 'normal') }; break; case 51: s = { t: 'cylinder', at: axes('pvec', 'axis'), r: n.radius as number * K }; break;
      case 52: s = { t: 'cone', at: axes('pvec', 'axis'), r: n.radius as number * K, angle: Math.atan2(n.sin_half_angle as number, n.cos_half_angle as number) }; break;
      case 53: s = { t: 'sphere', at: axes('centre', 'axis'), r: n.radius as number * K }; break; case 54: s = { t: 'torus', at: axes('centre', 'axis'), R: n.major_radius as number * K, r: n.minor_radius as number * K }; break;
      case 60: { const b = surface(at(n.surface), depth + 1); if (b) s = { t: 'offset', base: b, by: n.offset as number * K * (at(n.surface)!.sense === '-' ? -1 : 1) }; break; }
      case 67: { const c = curve(at(n.section)); if (c) s = { t: 'swept', curve: c, d: vec(n.sweep) }; break; } case 68: { const c = curve(at(n.profile)); if (c) s = { t: 'spun', curve: c, o: mm(n.base), z: vec(n.axis) }; break; }
      case 124: { const q = at(n.nurbs); if (!q) break; const { p, w } = poles(at(q.bspline_vertices), q.vertex_dim as number, !!q.rational), ku = knots(at(q.u_knots), at(q.u_knot_mult)), kv = knots(at(q.v_knots), at(q.v_knot_mult)), nu = q.n_u_vertices as number, nv = q.n_v_vertices as number, du = q.u_degree as number, dv = q.v_degree as number; if (nu * nv !== p.length || ku.length !== nu + du + 1 || kv.length !== nv + dv + 1) break; s = { t: 'net', du, dv, nu, nv, poles: p, w, ku, kv }; break; }
      case 56: { const c = curve(at(n.spine)), r = Math.abs((n.range as number[])[0]) * K; if (!c || !(r > 1e-6)) break; if (c.t === 'line') s = { t: 'cylinder', at: { o: c.o, z: c.d, x: across(c.d) }, r }; else if (c.t === 'circle' && c.r > r) s = { t: 'torus', at: c.at, R: c.r, r }; else s = tube(trace(c, 72), r, near); break; }
    }
    surfaces.set(n.id, s); return s;
  };

  const colors = new Map<number, V3>(); for (const n of all.values()) if (n.kind === 81) { const d = at(n.definition); if (d && (d.type_id === 8001 || /TYSA_COLOUR/.test(String(at(d.identifier)?.string ?? '')))) for (const f of n.fields as number[]) { const v = at(f)?.values as number[] | undefined; if (v?.length === 3 && v.every(x => x >= 0 && x <= 1)) colors.set(n.owner as number, v as V3); } }
  const bodies = new Map<number, Body>(), wires: Float32Array[] = [], owner = (sh: Node | undefined) => sh?.body as number || at(sh?.region)?.body as number || 0;
  const verts = new Map<string, number>(), edges = new Map<string, number>();
  const body = (id: number) => { let b = bodies.get(id); if (!b) bodies.set(id, b = { vertices: [], edges: [], faces: [], color: colors.get(id) }); return b; };
  const vertex = (id: number, b: Body, bid: number, v: Node | undefined) => { if (!v) return -1; const k = `${bid} ${v.id}`; let i = verts.get(k); if (i === undefined) { const p = at(v.point); if (!p) return -1; i = b.vertices.push(mm(p.pvec)) - 1; verts.set(k, i); } return i; };
  const edge = (e: Node, fin: Node, b: Body, bid: number): number => {
    const key = `${bid} ${e.id}`, old = edges.get(key); if (old !== undefined) return old; edges.set(key, -1);
    const other = at(fin.other), plus = fin.sense === '+' ? fin : other, less = fin.sense === '+' ? other : fin, cn = at(e.curve) ?? at(fin.curve) ?? at(other?.curve), c = curve(cn); if (!c || !cn) return -1;
    let z = vertex(0, b, bid, at(plus?.vertex)), a = vertex(0, b, bid, at(less?.vertex) ?? (plus ? at(at(plus.backward)?.vertex) : undefined)), same = cn.sense !== '-'; if (cn.kind === 133) same = at(cn.basis_curve)?.sense !== '-'; if (!e.curve && fin.sense === '-') same = !same;
    if (a < 0 || z < 0) { const p = c.t === 'spline' ? onCurve(c, span(c)[0]) : onCurve(c, 0); a = z = b.vertices.push(p) - 1; }
    else if (c.t === 'spline' && a !== z) { const [t0, t1] = span(c), p = onSpline(c, t0), q = onSpline(c, t1), A = b.vertices[a], Z = b.vertices[z], f = len(sub(p, A)) + len(sub(q, Z)), g = len(sub(p, Z)) + len(sub(q, A)); if (Math.min(f, g) < .02 * len(sub(A, Z))) same = f <= g; }
    const i = b.edges.push({ curve: c, a, b: z, same }) - 1; edges.set(key, i); return i;
  };
  for (const f of all.values()) if (f.kind === 14) {
    const bid = owner(at(f.shell)) || owner(at(f.front_shell)), b = body(bid), loops: Face['loops'] = [], sn = at(f.surface); let bad = false;
    try {
      let l = at(f.loop); for (const been = new Set<unknown>(); l && !been.has(l); l = at(l.next)) { been.add(l); const out: Face['loops'][0] = [], first = at(l.fin); let x = first; for (const seen = new Set<unknown>(); x; ) { if (seen.has(x)) throw new Error('ring'); seen.add(x); const e = at(x.edge); if (e) { const n = edge(e, x, b, bid); if (n < 0) bad = true; else out.push({ edge: n, fwd: x.sense === '+' }); } x = at(x.forward); if (x === first) break; } if (out.length) loops.push(out); }
      const near = sn?.kind === 56 ? loops.flat().flatMap(l => { const e = b.edges[l.edge]; return e.curve?.t === 'spline' ? trace(e.curve, 6) : [b.vertices[e.a], b.vertices[e.b]]; }) : [], s = surface(sn, 0, near); if (!s || !sn || bad) { missed++; continue; }
      let same = (f.sense === '+') === (sn.sense === '+'); if (sn.kind === 68) same = !same;   // measured the other way round there
      b.faces.push({ surface: s, same, loops, color: colors.get(f.id) });
    } catch { missed++; }
  }
  for (const e of all.values()) if (e.kind === 16) { const fin = at(e.fin); if (!fin || at(fin.loop) || at(at(fin.other)?.loop)) continue; try { const b: Body = { vertices: [], edges: [], faces: [] }, n = edge(e, fin, b, -e.id); if (n >= 0) wires.push(wire(b, b.edges[n])); } catch { missed++; } }

  // An assembly says where its parts go.
  const placed: Body[] = [], inst = [...all.values()].filter(n => n.kind === 11), mat = (t: Node | undefined): number[] => { const r = (t?.rotation_matrix ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]) as number[], v = (t?.translation_vector ?? [0, 0, 0]) as number[], k = (t?.scale as number) || 1; return [r[0] * k, r[3] * k, r[6] * k, 0, r[1] * k, r[4] * k, r[7] * k, 0, r[2] * k, r[5] * k, r[8] * k, 0, v[0] * K * k, v[1] * K * k, v[2] * K * k, 1]; };
  const by = new Map<number, Node[]>(), used = new Set(inst.map(n => n.part as number)), mul = (a: number[], b: number[]) => Array.from({ length: 16 }, (_, i) => { const c = i >> 2, r = i & 3; return a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; });
  for (const n of inst) by.set(n.assembly as number, [...by.get(n.assembly as number) ?? [], n]);
  const walk = (id: number, m: number[] | undefined, d: number) => { const b = bodies.get(id); if (b) placed.push({ ...b, matrix: m }); if (d < 20 && placed.length < 1e5) for (const n of by.get(id) ?? []) { const t = mat(at(n.transform)); walk(n.part as number, m ? mul(m, t) : t, d + 1); } };
  for (const id of new Set([...bodies.keys(), ...by.keys()])) if (!used.has(id)) walk(id, undefined, 0);
  return { bodies: placed, wires, missed, version };
}

export async function parasolid(bytes: Uint8Array): Promise<Opened> {
  const s = shape(bytes), r = await shown(s.bodies, s.wires); const want = [...new Set(s.bodies.map(b => b.faces))].reduce((a, f) => a + f.length, 0), lost = s.missed + Math.max(0, want - r.faces);
  return { view: { kind: 'mesh', meshes: r.meshes, up: 'z' }, facts: { Bodies: s.bodies.length || undefined, Faces: r.faces || undefined, 'Parasolid version': s.version || undefined, 'Faces not drawn': lost || undefined } };
}
