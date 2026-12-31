// From a boundary model to what people see.
import type { Mesh } from '../../core/types.ts';
import { cross, dot, sub, type Body, type Curve, type Edge, type Surface, type V3 } from './model.ts';
import { onCurve, trace } from './curves.ts';
import { drawn, ink, solid } from './occt.ts';
import { step } from './step.ts';

/** An edge as pairs of points. */
export function wire(b: Body, e: Edge): Float32Array {
  const c = e.curve!, A = b.vertices[e.a], Z = b.vertices[e.b]; let p: V3[];
  if (c.t === 'line') p = [A, Z]; else if (c.t === 'spline') p = trace(c);
  else { const y = cross(c.at.z, c.at.x), w = (q: V3) => { const v = sub(q, c.at.o); return Math.atan2(dot(v, y) / (c.t === 'circle' ? c.r : c.b), dot(v, c.at.x) / (c.t === 'circle' ? c.r : c.a)); }; let a = w(e.same ? A : Z), z = w(e.same ? Z : A); if (z <= a + 1e-9) z += 2 * Math.PI; p = Array.from({ length: 49 }, (_, i) => onCurve(c, a + (z - a) * i / 48)); }
  const o = new Float32Array((p.length - 1) * 6); for (let i = 0; i + 1 < p.length; i++) { o.set(p[i], i * 6); o.set(p[i + 1], i * 6 + 3); } return o;
}

/** The outermost a list of points reaches along any axis. */
const reach = (l: V3[]) => Math.max(0, ...[0, 1, 2].map(k => { let a = Infinity, z = -Infinity; for (const p of l) { a = Math.min(a, p[k]); z = Math.max(z, p[k]); } return z - a; }));
/** Damaged numbers can keep the triangle maker busy for ever, so a face with one is left out. In millimetres: 100 km. */
const sane = (x: unknown): boolean => typeof x === 'number' ? Math.abs(x) < 1e8 : Array.isArray(x) || ArrayBuffer.isView(x) ? (x as unknown[]).every(sane) : typeof x === 'object' && x ? Object.values(x).every(sane) : true;
/** How far a point is from where its curve or surface says it should be; only for the simple kinds. */
const off = (q: V3, s: Curve | Surface): number => {
  if (s.t === 'line') { const c = cross(sub(q, s.o), s.d); return Math.hypot(...c) / (Math.hypot(...s.d) || 1); } if (s.t !== 'circle' && s.t !== 'plane' && s.t !== 'cylinder' && s.t !== 'sphere') return 0;
  const v = sub(q, s.at.o), h = dot(v, s.at.z); if (s.t === 'plane') return Math.abs(h); if (s.t === 'sphere') return Math.abs(Math.hypot(...v) - s.r); const r = Math.abs(Math.sqrt(Math.max(0, dot(v, v) - h * h)) - s.r); return s.t === 'circle' ? Math.max(r, Math.abs(h)) : r;
};
const sound = (b: Body): Body['faces'] => {
  const v = b.vertices.map(sane), good = b.vertices.filter((_, i) => v[i]), size = reach(good), slack = Math.max(.02, 2e-3 * size), near = (x?: Curve | Surface) => !size || !x || !('poles' in x) || reach([...good.slice(0, 1), ...x.poles]) < (x.t === 'spline' ? 2 : 6) * size;
  const e = b.edges.map(e => v[e.a] && v[e.b] && sane(e.curve) && near(e.curve) && (!e.curve || off(b.vertices[e.a], e.curve) < slack && off(b.vertices[e.b], e.curve) < slack));
  const at = (x: { edge: number; fwd: boolean }, last: boolean) => { const g = b.edges[x.edge]; return b.vertices[x.fwd === last ? g.b : g.a]; };
  const f = b.faces.filter(f => sane(f.surface) && near(f.surface) && f.loops.every(l => l.every(x => e[x.edge] && off(b.vertices[b.edges[x.edge].a], f.surface) < slack) && l.every((x, i) => Math.hypot(...sub(at(x, true), at(l[(i + 1) % l.length], false))) < 5 * slack))); return f.length === b.faces.length ? b.faces : f;
};

/** Exact shapes to a picture; shared by the readers that only know the exact shape. */
export async function shown(bodies: Body[], wires: Float32Array[], tolerance?: number): Promise<{ meshes: Mesh[]; faces: number }> {
  const good = new Map<Body['faces'], Body['faces']>(); bodies = bodies.map(b => { let f = good.get(b.faces); if (!f) good.set(b.faces, f = sound(b)); return { ...b, faces: f }; });
  const meshes: Mesh[] = []; let faces = 0; const kinds = [...new Set(bodies.map(b => b.faces))].filter(f => f.length), one = kinds.map((f, i) => ({ ...bodies.find(b => b.faces === f)!, name: `p${i}`, matrix: undefined }));
  if (one.length) { const s = await solid('Step', new TextEncoder().encode(step(one, tolerance))); faces = s.faces; if (!bodies.some(b => b.matrix)) meshes.push(...drawn(s)); else for (const b of bodies) for (const p of s.parts) if (p.mesh.name === `p${kinds.indexOf(b.faces)}`) { meshes.push({ ...p.mesh, matrix: b.matrix }); if (p.lines.length) meshes.push({ ...ink(p.lines), matrix: b.matrix }); } for (const m of meshes) m.name = undefined; }
  if (wires.length) { const o = new Float32Array(wires.reduce((a, w) => a + w.length, 0)); let n = 0; for (const w of wires) { o.set(w, n); n += w.length; } meshes.push({ positions: o, mode: 'lines', size: 1.5 }); }
  if (!meshes.length) throw new Error('There is no shape in this file.'); return { meshes, faces };
}
