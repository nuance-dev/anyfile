import type { Xml } from '../../core/bytes.ts';
import { ball, box, mul, move, polygon, spin, type Mat, type Shape } from '../mesh-print/geo.ts';

// The solids of the GDML manual, as Geant4 reads them. Cut-outs are left whole, which the caller says.
export const lengthUnit = new Map(Object.entries({ nm: 1e-6, um: .001, mm: 1, cm: 10, m: 1000, km: 1e6 }));
export const angleUnit = new Map(Object.entries({ rad: 1, radian: 1, mrad: .001, deg: Math.PI / 180, degree: Math.PI / 180 }));
export const bounded = (x: number) => Math.abs(x) <= 1e10 ? x : NaN;
export type Value = (s: string) => number;
type Plane = [z: number, inner: number, outer: number];
const TURN = 2 * Math.PI;

const shape = (points: number[], faces: number[]): Shape | null => points.every(Number.isFinite)
  ? { positions: Float32Array.from(points), indices: Uint32Array.from(faces) } : null;

// Sweep the inner and outer edges together. Keep the bore open and close both cuts of a sector.
function revolve(planes: Plane[], start: number, sweep: number, sides: number, cut?: (x: number, y: number, z: number, first: boolean) => number) {
  if (planes.length < 2 || !Number.isFinite(start) || !(sweep > 0 && sweep <= TURN + 1e-6)) return null;
  if (planes.some(([z, i, o]) => !Number.isFinite(z) || !(i >= 0 && o >= i)) || planes.every(([, i, o]) => i === o)) return null;
  const last = planes.length - 1, full = sweep >= TURN - 1e-6;
  const edge = (side: 1 | 2) => planes.map((p, k) => ({ z: p[0], r: p[side], first: k < last / 2 }));
  const [start0, ...rest] = edge(1), ring = [start0, ...edge(2), ...rest.reverse()];
  const m = ring.length, points: number[] = [], faces: number[] = [];
  for (let k = 0; k <= sides; k++) {
    const phi = full && k === sides ? start : start + k * sweep / sides, c = Math.cos(phi), s = Math.sin(phi);
    for (const { z, r, first } of ring) points.push(r * c, r * s, cut ? cut(r * c, r * s, z, first) : z);
    if (!k) continue;
    for (let h = 0; h < m; h++) {
      const next = (h + 1) % m, b = (k - 1) * m, u = b + h, v = b + next;
      if (ring[h].r) faces.push(u, u + m, v);
      if (ring[next].r) faces.push(v, u + m, v + m);
    }
  }
  if (!full) polygon(m, i => [ring[i].r, 0, ring[i].z], (a, b, c) => { faces.push(a, b, c, sides * m + a, sides * m + c, sides * m + b); });
  return shape(points, faces);
}

// Two outlines with the same corners, one above the other.
function prism(rings: number[][][]) {
  const n = rings[0].length, points = rings.flat(2), faces: number[] = [], top = (rings.length - 1) * n;
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n;
    faces.push(a, b, b + n, a, b + n, a + n);
  }
  polygon(n, i => rings[0][i], (a, b, c) => { faces.push(a, c, b); });
  polygon(n, i => rings[rings.length - 1][i], (a, b, c) => { faces.push(top + a, top + b, top + c); });
  return shape(points, faces);
}

export function turned(node: Xml, tag: 'position' | 'rotation', defs: Map<string, Xml>, value: Value) {
  const ref = node.one(tag + 'ref'), inline = node.one(tag);
  if (!ref && !inline) return [0, 0, 0];
  const v = ref ? defs.get(ref.attr.ref) : inline;
  if (!v?.is(tag)) return [NaN];
  const factor = tag === 'position' ? lengthUnit.get(v.attr.unit || 'mm') : angleUnit.get(v.attr.unit || 'radian');
  return ['x', 'y', 'z'].map(k => bounded(value(v.attr[k] || '0') * (factor ?? NaN)));
}

export function solid(node: Xml, value: Value, defs: Map<string, Xml>, solids: Map<string, Xml>, round: number, cuts: () => void, depth = 0): Shape | null {
  const a = node.attr, tag = node.tag, unit = lengthUnit.get(a.lunit || 'mm') ?? NaN, turn = angleUnit.get(a.aunit || 'radian') ?? NaN;
  const mm = (key: string, fallback?: string) => bounded(unit * value(a[key] || fallback || ''));
  const angle = (key: string, fallback = '') => bounded(turn * value(a[key] || fallback));
  const z = mm('z', '0'), start = angle('startphi', '0'), sweep = angle('deltaphi');
  const sides = (s: number) => s >= TURN - 1e-6 ? round : Math.max(2, Math.ceil(round * s / TURN));

  if (node.is('box')) return z > 0 && mm('x') > 0 && mm('y') > 0 ? box(mm('x'), mm('y'), z) : null;
  if (node.is('orb')) return mm('r') > 0 ? ball(mm('r')) : null;
  if (node.is('tube') || node.is('cutTube')) {
    if (!(z > 0)) return null;
    const planes: Plane[] = [[-z / 2, mm('rmin', '0'), mm('rmax')], [z / 2, mm('rmin', '0'), mm('rmax')]];
    if (node.is('tube')) return revolve(planes, start, sweep, sides(sweep));
    const [low, high] = ['low', 'high'].map(k => ['X', 'Y', 'Z'].map(c => value(a[k + c] || '0')));
    return revolve(planes, start, sweep, sides(sweep), (x, y, at, first) => { const n = first ? low : high; return at - (n[0] * x + n[1] * y) / n[2]; });
  }
  if (node.is('cone')) return z > 0 ? revolve([[-z / 2, mm('rmin1', '0'), mm('rmax1')], [z / 2, mm('rmin2', '0'), mm('rmax2')]], start, sweep, sides(sweep)) : null;
  if (node.is('polycone') || node.is('polyhedra')) {
    const n = node.is('polyhedra') ? value(a.numsides ?? '') : sides(sweep);
    if (!Number.isInteger(n) || n < 1 || n > 512) return null;
    const grow = node.is('polyhedra') ? 1 / Math.cos(sweep / n / 2) : 1;   // radii reach the middle of each flat side
    const planes = node.of('zplane').slice(0, 512).map((p): Plane => [bounded(unit * value(p.attr.z ?? '')), bounded(unit * value(p.attr.rmin || '0')) * grow, bounded(unit * value(p.attr.rmax ?? '')) * grow]);
    return revolve(planes, start, sweep, n);
  }
  if (node.is('torus') || node.is('sphere')) {
    const inner = mm('rmin', '0'), outer = mm('rmax'), ring = node.is('torus') ? mm('rtor') : 0;
    const from = ring ? 0 : angle('starttheta', '0'), span = ring ? TURN : angle('deltatheta'), k = ring ? 12 : Math.max(2, Math.ceil(round / 2 * span / Math.PI));
    if (!(outer > inner && inner >= 0) || !(span > 0) || (ring && ring < outer)) return null;
    if (ring) {
      // One closed outline, walked round its tube.
      const n = sides(sweep), full = sweep >= TURN - 1e-6, points: number[] = [], faces: number[] = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) {
        const phi = start + sweep * (full && i === n ? 0 : i / n), t = TURN * j / k, r = ring + outer * Math.cos(t);
        points.push(r * Math.cos(phi), r * Math.sin(phi), outer * Math.sin(t));
        if (i < n && j < k) { const p = i * (k + 1) + j, q = p + k + 1; faces.push(p, q, p + 1, p + 1, q, q + 1); }
      }
      return shape(points, faces);
    }
    // A hollow ball looks the same from outside.
    const planes = Array.from({ length: k + 1 }, (_, j): Plane => { const t = from + span * (1 - j / k); return [outer * Math.cos(t), 0, Math.max(0, outer * Math.sin(t))]; });
    return revolve(planes, start, sweep, sides(sweep));
  }
  if (node.is('eltube') || node.is('ellipsoid')) {
    const [x, y, h] = node.is('eltube') ? [mm('dx'), mm('dy'), mm('dz')] : [mm('ax'), mm('by'), mm('cz')];
    if (!(x > 0 && y > 0 && h > 0)) return null;
    if (node.is('ellipsoid')) { const s = ball(1); return { ...s, positions: s.positions.map((v, i) => v * [x, y, h][i % 3]) }; }
    return prism([-h, h].map(at => Array.from({ length: round }, (_, i) => [x * Math.cos(TURN * i / round), y * Math.sin(TURN * i / round), at])));
  }
  if (node.is('trd') || node.is('trap') || node.is('para')) {
    if (!(z > 0)) return null;
    const para = node.is('para'), trap = node.is('trap'), theta = trap || para ? angle('theta', '0') : 0, phi = trap || para ? angle('phi', '0') : 0;
    const [x1, x2, x3, x4] = para ? Array(4).fill(mm('x')) : trap ? ['x1', 'x2', 'x3', 'x4'].map(k => mm(k)) : [mm('x1'), mm('x1'), mm('x2'), mm('x2')];
    const [y1, y2] = para ? [mm('y'), mm('y')] : [mm('y1'), mm('y2')], lean = Math.tan(theta) * z / 2;
    const face = (side: number, low: number, high: number, y: number, slant: number) => {
      const cx = side * lean * Math.cos(phi), cy = side * lean * Math.sin(phi), s = Math.tan(slant) * y / 2;
      return [[cx - s - low / 2, cy - y / 2], [cx - s + low / 2, cy - y / 2], [cx + s + high / 2, cy + y / 2], [cx + s - high / 2, cy + y / 2]].map(p => [...p, side * z / 2]);
    };
    return prism([face(-1, x1, x2, y1, trap ? angle('alpha1', '0') : para ? angle('alpha', '0') : 0), face(1, x3, x4, y2, trap ? angle('alpha2', '0') : para ? angle('alpha', '0') : 0)]);
  }
  if (node.is('arb8')) {
    const h = mm('dz'), at = (i: number) => [mm(`v${i}x`), mm(`v${i}y`)];
    return h > 0 ? prism([[1, 2, 3, 4].map(i => [...at(i), -h]), [5, 6, 7, 8].map(i => [...at(i), h])].map(r => r.reverse())) : null;
  }
  if (node.is('xtru')) {
    let outline = node.of('twoDimVertex').slice(0, 2000).map(v => [unit * value(v.attr.x ?? ''), unit * value(v.attr.y ?? '')]);
    const area = outline.reduce((s, [x, y], i) => { const [u, v] = outline[(i + 1) % outline.length]; return s + x * v - u * y; }, 0);
    if (area < 0) outline = outline.reverse();
    const sections = node.of('section').slice(0, 200).sort((p, q) => value(p.attr.zOrder || '0') - value(q.attr.zOrder || '0'));
    if (outline.length < 3 || sections.length < 2) return null;
    return prism(sections.map(({ attr: s }) => outline.map(([x, y]) => [x * value(s.scalingFactor || '1') + unit * value(s.xOffset || '0'), y * value(s.scalingFactor || '1') + unit * value(s.yOffset || '0'), unit * value(s.zPosition ?? '')])));
  }
  if (tag === 'union' || tag === 'subtraction' || tag === 'intersection' || tag === 'multiUnion') {
    if (depth > 24) return null;
    const part = (ref?: string) => { const n = solids.get(ref ?? ''); return n ? solid(n, value, defs, solids, round, cuts, depth + 1) : null; };
    const place = (x: Xml): Mat | null => {
      const [p, r] = [turned(x, 'position', defs, value), turned(x, 'rotation', defs, value)];
      return [...p, ...r].every(Number.isFinite) ? mul(move(p[0], p[1], p[2]), mul(spin(0, 0, 1, r[2]), mul(spin(0, 1, 0, r[1]), spin(1, 0, 0, r[0])))) : null;
    };
    if (tag === 'multiUnion') return add(node.of('multiUnionNode').slice(0, 2000).map(n => [part(n.one('solid')?.attr.ref), place(n)]));
    const first = part(node.one('first')?.attr.ref);
    if (tag !== 'union') { cuts(); return first; }
    return first && add([[first, move(0, 0, 0)], [part(node.one('second')?.attr.ref), place(node)]]);
  }
  return null;
}

function add(parts: [Shape | null, Mat | null][]): Shape | null {
  const points: number[] = [], faces: number[] = [];
  for (const [s, m] of parts) {
    if (!s || !m) continue;
    const at = points.length / 3, p = s.positions;
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) points.push(m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k]);
    for (const f of s.indices) faces.push(at + f);
  }
  return points.length ? shape(points, faces) : null;
}
