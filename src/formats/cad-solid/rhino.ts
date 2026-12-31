// Rhino models, read by openNURBS. Shapes that were saved without their display mesh are meshed here from the exact surfaces.
import type { Mesh, Opened } from '../../core/types.ts';
import type { Body, Curve, Face, Surface, V3 } from './model.ts';
import { ink, joined, solid, type Part } from './occt.ts';
import { step } from './step.ts';
import { bytesOf, once } from './wasm.ts';
import type * as R from 'rhino3dm';

type P = { X: number; Y: number; Z: number }; type RGB = { r: number; g: number; b: number };
const rhino = once(async () => { const make = (await import('rhino3dm')).default as unknown as (o: object) => Promise<R.RhinoModule>; return make({ wasmBinary: await bytesOf(new URL('../../../node_modules/rhino3dm/rhino3dm.wasm', import.meta.url)), print() {}, printErr() {} }); });
const v3 = (p: P): V3 => [p.X, p.Y, p.Z], rgb = (c: RGB): V3 => [c.r / 255, c.g / 255, c.b / 255], dark = (c: V3) => c[0] + c[1] + c[2] < .06;
const UNIT: Record<number, string> = { 1: 'microns', 2: 'millimetres', 3: 'centimetres', 4: 'metres', 5: 'kilometres', 7: 'mils', 8: 'inches', 9: 'feet', 10: 'miles', 14: 'decimetres', 19: 'yards' };

const knots = (k: { count: number; get(i: number): number }) => { const o: number[] = []; for (let i = 0; i < k.count; i++) o.push(k.get(i)); return [o[0], ...o, o[o.length - 1]]; };   // openNURBS leaves out the first and last
function spline(c: R.Curve): Curve | null {
  const n = c.toNurbsCurve(); if (!n) return null; const poles: V3[] = [], w: number[] = [], pts = n.points; if (pts.count > 1e5) return null;
  for (let i = 0; i < pts.count; i++) { const [, p] = pts.getPoint(i); poles.push(v3(p as P)); w.push(pts.getWeight(i)); }
  return { t: 'spline', deg: n.degree, poles, w: n.isRational ? w : undefined, knots: knots(n.knots) };
}
function net(s: R.Surface): Surface | null {
  const [flat, at] = s.tryGetPlane(1e-6); if (flat) { const q = at as unknown as { Origin: P; ZAxis: P; XAxis: P }; if (q.Origin && q.ZAxis && q.XAxis) return { t: 'plane', at: { o: v3(q.Origin), z: v3(q.ZAxis), x: v3(q.XAxis) } }; }
  const n = s.toNurbsSurface(); if (!n) return null; const p = n.points, poles: V3[] = [], w: number[] = [], nu = p.countU, nv = p.countV; if (nu * nv > 4e5) return null;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const [, q] = p.getPoint(i, j); poles.push(v3(q as P)); w.push(p.getWeight(i, j)); }
  return { t: 'net', du: n.orderU - 1, dv: n.orderV - 1, nu, nv, poles, w: n.isRational ? w : undefined, ku: knots(n.knotsU), kv: knots(n.knotsV) };
}
function body(b: R.Brep, name: string, color?: V3): Body | null {
  const out: Body = { name, color, vertices: [], edges: [], faces: [] }, map = new Map<number, number>();
  for (let i = 0; i < b.vertices.count; i++) out.vertices.push(v3(b.vertices.get(i).location as P));
  for (let i = 0; i < b.edges.count; i++) { const e = b.edges.get(i), c = spline(e); if (!c) continue; map.set(e.edgeIndex, out.edges.length); out.edges.push({ curve: c, a: e.startVertex.vertexIndex, b: e.endVertex.vertexIndex, same: true }); }
  for (let i = 0; i < b.faces.count; i++) {
    const f = b.faces.get(i), s = net(f.underlyingSurface()), back = f.orientationIsReversed; if (!s) continue; const loops: Face['loops'] = [];
    for (let j = 0; j < f.loops.count; j++) { const l: Face['loops'][0] = [], tr = f.loops.get(j).trims; for (let k = 0; k < tr.count; k++) { const t = tr.get(k), e = t.edge ? map.get(t.edge.edgeIndex) : undefined; if (e !== undefined) l.push({ edge: e, fwd: t.isReversed() === back }); } if (back) l.reverse(); loops.push(l); }
    out.faces.push({ surface: s, same: !back, loops });
  }
  return out.faces.length ? out : null;
}

function trace(c: R.Curve): number[] {
  const n = c.toNurbsCurve(); if (!n) return []; const k = [...new Set(knots(n.knots))], each = n.degree === 1 ? 1 : Math.max(4, Math.min(24, Math.ceil(64 / k.length) + 3)), o: number[] = []; let last: P | null = null; const d = n.domain as unknown as { T0?: number; T1?: number; Min?: number; Max?: number }, t0 = d.T0 ?? d.Min ?? k[0], t1 = d.T1 ?? d.Max ?? k[k.length - 1];
  for (let i = 0; i + 1 < k.length && o.length < 6e5; i++) { if (k[i] < t0 - 1e-12 || k[i + 1] > t1 + 1e-12) continue; for (let j = last ? 1 : 0; j <= each; j++) { const p = n.pointAt(k[i] + (k[i + 1] - k[i]) * j / each) as P; if (last) o.push(last.X, last.Y, last.Z, p.X, p.Y, p.Z); last = p; } }
  return o;
}

interface Piece { mesh?: Mesh; lines?: Float32Array; ink?: V3; wait?: number; color?: V3; opacity?: number }

export async function rhino3dm(bytes: Uint8Array): Promise<Opened> {
  const rh = await rhino(), doc = rh.File3dm.fromByteArray(bytes); if (!doc) throw new Error('This Rhino file is damaged.');
  const layers = doc.layers, seen = new Map<number, boolean>(), missing: Body[] = [], made = new Map<string, Piece[]>(); let texts = 0, skipped = 0, count = 0;
  const layerOf = (i: number) => { try { return layers.findIndex(i) ?? null; } catch { return null; } };
  const shown = (i: number): boolean => { let v = seen.get(i); if (v === undefined) { v = true; let l = layerOf(i); for (let d = 0; l && d < 40; d++) { if (!l.isVisible) { v = false; break; } if (!l.parentLayerId || /^[0-]+$/.test(l.parentLayerId)) break; try { l = layers.findId(l.parentLayerId); } catch { break; } } seen.set(i, v); } return v; };
  const look = (a: R.ObjectAttributes): { color?: V3; line?: V3; opacity?: number } => {
    const layer = layerOf(a.layerIndex), src = Number(a.colorSource), own: V3 | undefined = src === 1 ? rgb(a.objectColor) : layer ? rgb(layer.color) : undefined, mi = Number(a.materialSource) === 1 ? a.materialIndex : layer?.renderMaterialIndex ?? -1; let color = own && !dark(own) ? own : undefined, opacity: number | undefined;
    if (mi >= 0) try { const m = doc.materials.findIndex(mi); if (m) { color = rgb(m.diffuseColor); if (m.transparency > .02) opacity = Math.max(.12, 1 - m.transparency); } } catch { /* the material is not in the file */ }
    return { color, line: own && !dark(own) ? own : undefined, opacity };
  };
  const shape = (m: R.Mesh, l: { color?: V3; opacity?: number }): Mesh | undefined => { const t = m.toThreejsBuffers(false); return t.position.length ? { positions: t.position, indices: t.index, normals: t.normal?.length === t.position.length ? t.normal : undefined, colors: t.color?.length === t.position.length ? t.color : undefined, color: l.color, opacity: l.opacity } : undefined; };
  const kind = (g: R.GeometryBase) => Number((g.objectType as unknown as { value?: number })?.value ?? g.objectType);

  const pieces = (id: string, g: R.GeometryBase, a: R.ObjectAttributes): Piece[] => {
    const old = made.get(id); if (old) return old; const out: Piece[] = [], l = look(a), k = kind(g); made.set(id, out);
    const exact = (b: R.Brep) => {
      const edges: number[] = [], got: R.Mesh[] = []; for (let i = 0; i < b.faces.count; i++) { let m: R.Mesh | null = null; try { m = b.faces.get(i).getMesh(rh.MeshType.Any); } catch { /* none was saved */ } if (m) got.push(m); }
      if (got.length < b.faces.count) { const x = body(b, `p${missing.length}`, l.color); if (x) { out.push({ wait: missing.length, color: l.color, opacity: l.opacity }); missing.push(x); return; } if (!got.length) { skipped++; return; } }
      for (const m of got) { const s = shape(m, l); if (s) out.push({ mesh: s }); } if (b.edges.count < 2e4) for (let i = 0; i < b.edges.count; i++) for (const v of trace(b.edges.get(i))) edges.push(v); if (edges.length) out.push({ lines: Float32Array.from(edges) });
    };
    if (k === 32) { const s = shape(g as R.Mesh, l); if (s) out.push({ mesh: s }); }
    else if (k === 16) exact(g as R.Brep);
    else if (k === 8 || k === 1073741824) { const e = g as R.Extrusion; let m: R.Mesh | null = null; try { m = e.getMesh?.(rh.MeshType.Any); } catch { /* none was saved */ } const b = (e as R.Surface).toBrep(); if (m) { const s = shape(m, l); if (s) out.push({ mesh: s }); if (b) { const o: number[] = []; for (let i = 0; i < b.edges.count; i++) o.push(...trace(b.edges.get(i))); out.push({ lines: Float32Array.from(o) }); } } else if (b) exact(b); else skipped++; }
    else if (k === 4) out.push({ lines: Float32Array.from(trace(g as R.Curve)), ink: l.line ?? [-1, 0, 0] });
    else if (k === 262144) { const s = (g as R.SubD).duplicate() as R.SubD; for (let i = 0; i < 3 && s.faces.count < 3e4; i++) s.subdivide(1); const m = rh.Mesh.createFromSubDControlNet(s), x = m && shape(m, l); if (x) { x.normals = undefined; out.push({ mesh: x }); } }
    else if (k === 2) { const t = (g as R.PointCloud).toThreejsBuffers(false); out.push({ mesh: { positions: t.position, colors: t.color?.length === t.position.length ? t.color : undefined, color: l.line, mode: 'points', size: 3 } }); }
    else if (k === 1) out.push({ mesh: { positions: Float32Array.from(v3((g as R.Point).location as P)), mode: 'points', size: 5, color: l.line } });
    else if (k === 65536) { const b = (g as R.Hatch).toBrep(); if (b) { const o: number[] = []; for (let i = 0; i < b.edges.count; i++) o.push(...trace(b.edges.get(i))); out.push({ lines: Float32Array.from(o), ink: l.line ?? [-1, 0, 0] }); } }
    else if (k === 512 || k === 8192) texts++;
    return out;
  };

  const all = new Map<string, R.File3dmObject>(), placed: { id: string; at?: number[] }[] = [], objects = doc.objects; for (const o of objects) all.set(o.id, o);
  const place = (o: R.File3dmObject, at: number[] | undefined, depth: number) => {
    const a = o.attributes; if (Number(a.mode) === 1 || !shown(a.layerIndex) || placed.length > 2e5) return; const g = o.geometry; if (!g) return;
    if (kind(g) === 4096) { if (depth > 12) return; const ref = g as R.InstanceReferenceGeometry, x = ref.xform as unknown as Record<string, number>, m = [0, 1, 2, 3].flatMap(c => [0, 1, 2, 3].map(r => x[`M${r}${c}`])); let def; try { def = doc.instanceDefinitions.findId(ref.parentIdefId); } catch { return; } if (def) for (const id of def.getObjectIds()) { const c = all.get(id); if (c) place(c, at ? mul(at, m) : m, depth + 1); } return; }
    if (pieces(o.id, g, a).length) { placed.push({ id: o.id, at }); count++; }
  };
  for (const o of all.values()) if (!o.attributes.isInstanceDefinitionObject) place(o, undefined, 0);

  const solved = new Map<number, Part[]>(); if (missing.length) { const got = await solid('Step', new TextEncoder().encode(step(missing))).catch(() => null); for (const p of got?.parts ?? []) { const i = +(p.mesh.name ?? '').slice(1); solved.set(i, [...solved.get(i) ?? [], p]); } }
  const meshes: Mesh[] = [], lines = new Map<string, Float32Array[]>(), wire = (l: Float32Array, at?: number[], c?: V3) => { const k = c ? c.join() : 'edge', x = at ? moved(l, at) : l; lines.set(k, [...lines.get(k) ?? [], x]); };
  for (const { id, at } of placed) for (const p of made.get(id)!) {
    if (p.mesh) meshes.push(at ? { ...p.mesh, matrix: at } : p.mesh); if (p.lines?.length) wire(p.lines, at, p.ink);
    if (p.wait !== undefined) { const s = solved.get(p.wait); if (!s) skipped++; else for (const q of s) { meshes.push({ ...q.mesh, name: undefined, color: p.color, opacity: p.opacity, matrix: at }); if (q.lines.length) wire(q.lines, at); } }
  }
  for (const [k, l] of lines) { const c = k.split(',').map(Number) as V3; meshes.push(k === 'edge' ? ink(joined(l)) : { positions: joined(l), mode: 'lines', size: 1.5, color: c[0] < 0 ? undefined : c }); }
  if (!meshes.length) throw new Error('There is nothing to see in this Rhino file.');
  return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Objects: count, Units: UNIT[Number((doc.settings.modelUnitSystem as unknown as { value?: number })?.value ?? doc.settings.modelUnitSystem)], 'Texts not drawn': texts || undefined, 'Shapes not drawn': skipped || undefined } };
}
const mul = (a: number[], b: number[]) => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const moved = (p: Float32Array, m: number[]) => { const o = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) o[i + k] = m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k]; return o; };
