// LandXML: ground as triangles, and the lines that surveyors and road builders draw on it. Coordinates are north, east, height.
import type { Input, Mesh, Opened, View } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { hex, Model, num, type V3 } from './build.ts';

type P2 = [number, number]; type Features = Extract<View, { kind: 'map' }>['features'];
const nums = (s: string | undefined) => (s ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
const BANDS = ['7d9a6b', '9fb07c', 'c6c290', 'd6bf94', 'c7a27c', 'b08d74', 'cfc6bd'].map(hex);
const tint = (t: number): V3 => { const x = Math.min(.9999, Math.max(0, t)) * (BANDS.length - 1), i = Math.floor(x), f = x - i; return [0, 1, 2].map(k => BANDS[i][k] * (1 - f) + BANDS[i + 1][k] * f) as V3; };

export function land(input: Input): Opened {
  const x = Xml.parse(decodeText(input.bytes)), root = x.find('LandXML'); if (!root) throw new Error('There is no survey in this file.');
  const named = new Map<string, V3>(), points = root.all('CgPoint').filter(p => p.text.trim()); for (const p of points) { const v = nums(p.text); if (v.length > 1 && v.every(Number.isFinite)) named.set(p.attr.name ?? p.attr.oID ?? '', [v[1], v[0], v[2] ?? 0]); }
  const spot = (p: Xml | undefined): P2 | undefined => { if (!p) return; const r = p.attr.pntRef && named.get(p.attr.pntRef); if (r) return [r[0], r[1]]; const v = nums(p.text); return v.length > 1 && Number.isFinite(v[0] + v[1]) ? [v[1], v[0]] : undefined; };
  /* Ground */
  const grounds: { name: string; pts: V3[]; faces: number[] }[] = []; let total = 0;
  for (const s of root.all('Surface')) {
    const d = s.one('Definition'); if (!d) continue; const at = new Map<string, number>(), pts: V3[] = [], faces: number[] = []; for (const l of d.of('Pnts')) for (const p of l.of('P')) { const v = nums(p.text); if (v.length < 3 || !v.every(Number.isFinite)) continue; at.set(p.attr.id ?? String(pts.length + 1), pts.length); pts.push([v[1], v[0], v[2]]); }
    for (const l of d.of('Faces')) for (const f of l.of('F')) { if (f.attr.i === '1') continue; const q = nums(f.text).map(i => at.get(String(i))); if (q.length < 3 || q.some(i => i === undefined)) continue; for (let i = 2; i < q.length; i++) faces.push(q[0]!, q[i - 1]!, q[i]!); } if ((total += faces.length) > 1.2e7) throw new Error('This model is too large to show.'); if (faces.length) grounds.push({ name: s.attr.name ?? '', pts, faces });
  }
  /* Lines in plan */
  const roads = root.all('Alignment').map(a => { const g = a.one('CoordGeom'); return { name: a.attr.name ?? '', pts: g ? course(g, spot) : [], up: rise(a) }; }).filter(a => a.pts.length > 1), parcels = root.all('Parcel').map(p => { const g = p.one('CoordGeom'); return { name: p.attr.name ?? '', area: num(p.attr.area), pts: g ? course(g, spot) : [] }; }).filter(p => p.pts.length > 2);
  const extras = root.all('PlanFeature').map(p => { const g = p.one('CoordGeom'); return { name: p.attr.name ?? '', pts: g ? course(g, spot) : [] }; }).filter(p => p.pts.length > 1);
  const structs = new Map<string, V3>(); for (const s of root.all('Struct')) { const c = spot(s.one('Center')); if (c) structs.set(s.attr.name ?? '', [c[0], c[1], num(s.attr.elevRim) || num(s.one('Invert')?.attr.elev)]); } const pipes = root.all('Pipe').map(p => [structs.get(p.attr.refStart ?? ''), structs.get(p.attr.refEnd ?? '')]).filter((p): p is [V3, V3] => !!p[0] && !!p[1]);
  const features: Features = [...parcels.map(p => ({ type: 'polygon' as const, coords: [[...p.pts, p.pts[0]]], name: p.name || undefined, color: '#c8a46a', props: p.area ? { Area: Math.round(p.area * 100) / 100 } : undefined })), ...extras.map(p => ({ type: 'line' as const, coords: [p.pts], name: p.name || undefined, color: '#8a9099' })), ...pipes.map(p => ({ type: 'line' as const, coords: [p.map(q => [q[0], q[1]])], color: '#3f7fb5' })), ...roads.map(r => ({ type: 'line' as const, coords: [r.pts], name: r.name || undefined, color: '#d1493f' })), ...[...named].map(([name, p]) => ({ type: 'point' as const, coords: [[[p[0], p[1]]]], name: name || undefined, color: '#4b5563', props: p[2] ? { Height: p[2] } : undefined }))];
  const unit = root.one('Units')?.nodes[0]?.attr.linearUnit ?? '', by = root.one('Application')?.attr.name, facts = { 'Made with': by || undefined, Surfaces: grounds.length || undefined, Roads: roads.length || undefined, Parcels: parcels.length || undefined, Points: named.size || undefined, Units: /foot|feet/i.test(unit) ? 'feet' : /met(er|re)/i.test(unit) ? 'metres' : undefined };
  if (!grounds.length) { if (!features.length) throw new Error('There is nothing to draw in this survey.'); return { view: { kind: 'map', features, projected: true }, facts }; }

  const o = grounds[0].pts[grounds[0].faces[0]].map(Math.round) as V3, meshes: Mesh[] = []; let lo = Infinity, hi = -Infinity; for (const g of grounds) for (const i of g.faces) { const z = g.pts[i][2]; if (z < lo) lo = z; if (z > hi) hi = z; } const span = hi - lo || 1, m = new Model(); m.origin = o;
  const step = [1, 2, 5].flatMap(k => [-2, -1, 0, 1, 2, 3].map(e => k * 10 ** e)).sort((a, b) => a - b).find(s => span / s <= 24) ?? span / 20, thin: number[] = [], thick: number[] = [];
  for (const g of grounds) {
    const pos = new Float32Array(g.pts.length * 3), colors = new Float32Array(g.pts.length * 3); g.pts.forEach((p, i) => { pos.set([p[0] - o[0], p[1] - o[1], p[2] - o[2]], i * 3); colors.set(tint((p[2] - lo) / span), i * 3); });
    const ix = Uint32Array.from(g.faces); for (let i = 0; i < ix.length; i += 3) { const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]].map(k => g.pts[k]); if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } meshes.push({ positions: pos, colors, indices: ix, rough: .95, name: g.name });
    // Contour lines, straight across every triangle
    if (grounds.length === 1 || g === grounds[0]) for (let i = 0; i < g.faces.length && thin.length < 6e6; i += 3) { const t = [0, 1, 2].map(k => g.pts[g.faces[i + k]]), z = t.map(p => p[2]), a = Math.min(...z), b = Math.max(...z); for (let n = Math.ceil(a / step); n * step <= b; n++) { const h = n * step, cut: number[] = []; for (let k = 0; k < 3; k++) { const p = t[k], q = t[(k + 1) % 3]; if ((p[2] < h) === (q[2] < h)) continue; const f = (h - p[2]) / (q[2] - p[2]); cut.push(p[0] + (q[0] - p[0]) * f - o[0], p[1] + (q[1] - p[1]) * f - o[1], h - o[2] + span * .0015); } if (cut.length === 6) (n % 5 ? thin : thick).push(...cut); } }
  }
  if (thin.length) meshes.push({ positions: Float32Array.from(thin), mode: 'lines', color: [.42, .36, .28], size: .7 }); if (thick.length) meshes.push({ positions: Float32Array.from(thick), mode: 'lines', color: [.3, .25, .19], size: 1.4 });
  const over = drape(grounds), lift = (l: P2[], up?: (d: number) => number | undefined): V3[] => { let d = 0; const out: V3[] = []; for (let i = 0; i < l.length; i++) { if (i) d += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); const z = up?.(d) ?? over(l[i]); if (z !== undefined) out.push([l[i][0], l[i][1], z + span * .004]); } return out; }, dense = (l: P2[]) => l.flatMap((p, i) => { if (!i) return [p]; const q = l[i - 1], w = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.min(60, Math.ceil(w / over.cell)); return Array.from({ length: n }, (_, k) => [q[0] + (p[0] - q[0]) * (k + 1) / n, q[1] + (p[1] - q[1]) * (k + 1) / n] as P2); });
  for (const r of roads) m.line(lift(dense(r.pts), r.up), hex('d1493f'), 3); for (const p of parcels) m.line(lift(dense([...p.pts, p.pts[0]])), hex('f3efe6'), 1.6); for (const p of pipes) m.line(p, hex('3f7fb5'), 3); for (const e of extras) m.line(lift(dense(e.pts)), hex('5f6b78'), 1.4);
  if (m.lines.size) meshes.push(...m.done()); return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { ...facts, Height: `${Math.round(lo * 10) / 10} to ${Math.round(hi * 10) / 10}` }, also: features.length ? [{ name: 'Plan', view: { kind: 'map', features, projected: true } }] : undefined };
}

/** Straight, round and easing pieces as short straight ones. */
function course(g: Xml, spot: (p: Xml | undefined) => P2 | undefined): P2[] {
  const out: P2[] = [], push = (p: P2) => { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > 1e-6) out.push(p); };
  for (const e of g.nodes) {
    const a = spot(e.one('Start')), b = spot(e.one('End')); if (e.is('IrregularLine')) { const l = e.one('PntList2D') ?? e.one('PntList3D'), v = nums(l?.text), d = l?.is('PntList3D') ? 3 : 2; if (a) push(a); for (let i = 0; i + d <= v.length; i += d) push([v[i + 1], v[i]]); if (b) push(b); continue; }
    if (!a || !b) continue; push(a); const c = spot(e.one('Center')), cw = e.attr.rot === 'cw';
    if (e.is('Curve') && c) { const r = Math.hypot(a[0] - c[0], a[1] - c[1]), s = Math.atan2(a[1] - c[1], a[0] - c[0]); let t = Math.atan2(b[1] - c[1], b[0] - c[0]) - s; if (cw) while (t > 0) t -= 2 * Math.PI; else while (t < 0) t += 2 * Math.PI; const n = Math.min(400, Math.max(2, Math.ceil(Math.abs(t) / .03))); for (let i = 1; i < n; i++) push([c[0] + r * Math.cos(s + t * i / n), c[1] + r * Math.sin(s + t * i / n)]); }
    else if (e.is('Spiral')) { // a curve whose bend grows evenly from one radius to the other
      const inv = (s: string | undefined) => { const v = Number(s); return Number.isFinite(v) && v ? 1 / v : 0; }, k0 = inv(e.attr.radiusStart), k1 = inv(e.attr.radiusEnd), len = num(e.attr.length), n = 40, q: P2[] = [[0, 0]], sg = cw ? -1 : 1; let h = 0; for (let i = 0; i < n; i++) { const m = (i + .5) / n, ds = len / n, k = (k0 + (k1 - k0) * m) * sg, mid = h + k * ds / 2; q.push([q[i][0] + Math.cos(mid) * ds, q[i][1] + Math.sin(mid) * ds]); h += k * ds; }
      const z = q[n], l = Math.hypot(...z), w = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len && l && Math.abs(l / w - 1) < .05) { const t = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(z[1], z[0]), f = w / l; for (let i = 1; i < n; i++) push([a[0] + f * (q[i][0] * Math.cos(t) - q[i][1] * Math.sin(t)), a[1] + f * (q[i][0] * Math.sin(t) + q[i][1] * Math.cos(t))]); } }
    push(b);
  } return out;
}
/** Height along a road, from its long profile. */
function rise(a: Xml): ((d: number) => number | undefined) | undefined {
  const p = a.find('ProfAlign'); if (!p) return; const from = num(a.attr.staStart), v = p.nodes.filter(n => n.is('PVI') || n.is('ParaCurve') || n.is('CircCurve')).map(n => ({ v: nums(n.text), l: n.is('ParaCurve') ? num(n.attr.length) : 0 })).filter(q => q.v.length > 1); if (v.length < 2) return;
  return d => { const s = d + from; for (let i = 1; i < v.length; i++) { const [a0, z0] = v[i - 1].v, [a1, z1] = v[i].v; if (s < a0 - 1e-6 || s > a1 + 1e-6 || a1 === a0) continue; let z = z0 + (z1 - z0) * (s - a0) / (a1 - a0); for (const k of [i - 1, i]) { const c = v[k], pr = v[k - 1], nx = v[k + 1]; if (!c.l || !pr || !nx) continue; const x = s - (c.v[0] - c.l / 2); if (x < 0 || x > c.l) continue; const g0 = (c.v[1] - pr.v[1]) / (c.v[0] - pr.v[0]), g1 = (nx.v[1] - c.v[1]) / (nx.v[0] - c.v[0]); z = c.v[1] - g0 * c.l / 2 + g0 * x + (g1 - g0) / (2 * c.l) * x * x; } return z; } return undefined; };
}
/** The height of the ground under a place. */
function drape(grounds: { pts: V3[]; faces: number[] }[]) {
  const g = grounds.reduce((a, b) => b.faces.length > a.faces.length ? b : a), used = g.faces.map(i => g.pts[i]); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of used) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const cell = Math.max(x1 - x0, y1 - y0) / 128 || 1, grid = new Map<number, number[]>(), key = (x: number, y: number) => x * 4096 + y; for (let f = 0; f < g.faces.length; f += 3) { const t = [0, 1, 2].map(k => g.pts[g.faces[f + k]]), a = Math.floor((Math.min(...t.map(p => p[0])) - x0) / cell), b = Math.floor((Math.max(...t.map(p => p[0])) - x0) / cell), c = Math.floor((Math.min(...t.map(p => p[1])) - y0) / cell), d = Math.floor((Math.max(...t.map(p => p[1])) - y0) / cell); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const k = key(i, j), l = grid.get(k); if (l) l.push(f); else grid.set(k, [f]); } }
  return Object.assign((p: P2): number | undefined => { for (const f of grid.get(key(Math.floor((p[0] - x0) / cell), Math.floor((p[1] - y0) / cell))) ?? []) { const [a, b, c] = [0, 1, 2].map(k => g.pts[g.faces[f + k]]), d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (!d) continue; const u = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / d, v = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / d; if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return u * a[2] + v * b[2] + (1 - u - v) * c[2]; } }, { cell });
}
