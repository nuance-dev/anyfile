import { decodeText, Xml } from '../../core/bytes.ts';
import type { Json, Mesh, Open, View } from '../../core/types.ts';
import { ball, box, move, mul, ONE, spin, type Mat, type Shape } from '../mesh-print/geo.ts';

const lengthUnit = new Map(Object.entries({ nm: 1e-6, um: .001, mm: 1, cm: 10, m: 1000, km: 1e6 }));
const angleUnit = new Map(Object.entries({ rad: 1, radian: 1, mrad: .001, deg: Math.PI / 180, degree: Math.PI / 180 }));
const palette: [number, number, number][] = [[.2, .58, .74], [.65, .7, .77], [.94, .55, .24], [.31, .74, .58], [.67, .48, .8]];
const decimal = (s: string) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) ? Number(s) : NaN;
const bounded = (x: number) => Math.abs(x) <= 1e10 ? x : NaN;
type Value = (s: string) => number;

// Sweep the inner and outer edges together. Keep the bore open and close both cuts of a sector.
function solid(node: Xml, value: Value): Shape | null {
  const a = node.attr, unit = lengthUnit.get(a.lunit ?? 'mm') ?? NaN;
  const mm = (key: string, fallback?: string) => bounded(unit * value(a[key] ?? fallback ?? ''));
  if (node.is('orb')) return mm('r') > 0 ? ball(mm('r')) : null;
  const z = mm('z');
  if (!(z > 0)) return null;
  if (node.is('box')) return mm('x') > 0 && mm('y') > 0 ? box(mm('x'), mm('y'), z) : null;
  if (!node.is('tube') && !node.is('cone')) return null;
  const rad = angleUnit.get(a.aunit ?? 'radian') ?? NaN, turn = 2 * Math.PI;
  const start = bounded(value(a.startphi ?? '0') * rad), sweep = value(a.deltaphi ?? '') * rad;
  if (!Number.isFinite(start) || !(sweep > 0 && sweep <= turn + 1e-9)) return null;
  const [i, o, p, j] = node.is('tube') ? [mm('rmin', '0'), mm('rmax'), mm('rmax'), mm('rmin', '0')]
    : [mm('rmin1', '0'), mm('rmax1'), mm('rmax2'), mm('rmin2', '0')];
  if (!(i >= 0 && o >= i && j >= 0 && p >= j && (o > i || p > j))) return null;
  const radii = [i, o, p, j], full = sweep >= turn - 1e-9, n = full ? 64 : Math.ceil(64 * sweep / turn);
  const points: number[] = [], faces: number[] = [];
  for (let k = 0; k <= n; k++) {
    const phi = full && k === n ? start : start + k * sweep / n;
    radii.forEach((r, h) => points.push(r * Math.cos(phi), r * Math.sin(phi), h < 2 ? -z / 2 : z / 2));
    if (!k) continue;
    for (let h = 0; h < 4; h++) {
      const next = (h + 1) % 4, b = (k - 1) * 4, u = b + h, v = b + next;
      if (radii[h]) faces.push(u, u + 4, v);
      if (radii[next]) faces.push(v, u + 4, v + 4);
    }
  }
  const e = n * 4;
  if (!full) faces.push(0, 1, 2, 0, 2, 3, e, e + 2, e + 1, e, e + 3, e + 2);
  return { positions: Float32Array.from(points), indices: Uint32Array.from(faces) };
}

function placement(node: Xml, defs: Map<string, Xml>, value: Value) {
  const vector = (key: 'position' | 'rotation') => {
    const ref = node.one(key + 'ref'), inline = node.one(key);
    if (!ref && !inline) return [0, 0, 0];
    const v = ref ? defs.get(ref.attr.ref) : inline;
    if (!v?.is(key)) return [NaN];
    const factor = key === 'position' ? lengthUnit.get(v.attr.unit ?? 'mm') : angleUnit.get(v.attr.unit ?? 'radian');
    return ['x', 'y', 'z'].map(k => bounded(value(v.attr[k] ?? '0') * (factor ?? NaN)));
  };
  if (node.nodes.some(n => !['volumeref', 'position', 'positionref', 'rotation', 'rotationref'].includes(n.tag))
      || node.of('volumeref').length !== 1 || node.of('position').length + node.of('positionref').length > 1
      || node.of('rotation').length + node.of('rotationref').length > 1) return null;
  const [x, y, z] = vector('position'), [a, b, c] = vector('rotation');
  if (![x, y, z, a, b, c].every(Number.isFinite)) return null;
  // Geant4 PhysvolRead inverts the X, Y, Z frame rotations for placement.
  const r = mul(spin(1, 0, 0, -a), mul(spin(0, 1, 0, -b), spin(0, 0, 1, -c)));
  return mul(move(x, y, z), r);
}

function index(nodes: Xml[]) {
  const map = new Map<string, Xml>();
  for (const n of nodes) {
    const name = n.attr.name;
    if (!name) continue;
    if (map.has(name)) throw new Error('Ambiguous GDML name');
    map.set(name, n);
  }
  return map;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > (32 << 20)) throw new Error('GDML file too large');
  const text = decodeText(bytes);
  let tokens = 0;
  for (const c of text) if ((c === '<' || c === '=') && ++tokens > 4000000) throw new Error('Too much GDML markup');
  const roots = Xml.parse(text).nodes, root = roots[0];
  if (roots.length !== 1 || !root.is('gdml')) throw new Error('Expected GDML');
  const pending = [root];
  while (pending.length) {
    const n = pending.pop()!;
    if (n.tag.length > 128 || Object.values(n.attr).some(s => s.length > 512)) throw new Error('GDML field too long');
    for (const child of n.nodes) pending.push(child);
  }
  const defs = index(root.one('define')?.nodes ?? []), solids = index(root.one('solids')?.nodes ?? []);
  const structure = root.one('structure'), setups = root.of('setup'), setup = setups.find(s => s.attr.name === 'Default') ?? setups[0];
  const world = setup?.one('world')?.attr.ref;
  const volumes = index(structure?.nodes.filter(n => n.is('volume') || n.is('assembly')) ?? []);
  if (!world || !volumes.get(world)?.is('volume')) throw new Error('Missing GDML world volume');
  const value: Value = s => {
    const d = defs.get(s);
    return decimal((d?.is('constant') ? d.attr.value ?? '' : s).trim());
  };

  // Resolve each definition once. A small graph can describe exponentially many placements.
  const issues = new Set<string>(), parts = new Map<string, {
    assembly: boolean; material?: string; shape?: string;
    children: { ref: string; name?: string; copy?: string; matrix: Mat | null }[];
  }>();
  for (const [name, v] of volumes) {
    if (v.nodes.some(n => ['replicavol', 'divisionvol', 'paramvol', 'loop'].includes(n.tag))) issues.add('repeated placements');
    const children = v.of('physvol').map(p => ({
      ref: p.one('volumeref')?.attr.ref ?? '', name: p.attr.name, copy: p.attr.copynumber,
      matrix: placement(p, defs, value),
    }));
    parts.set(name, { assembly: v.is('assembly'), material: v.one('materialref')?.attr.ref, shape: v.one('solidref')?.attr.ref, children });
  }
  if (structure?.one('loop')) issues.add('loops');
  if (setups.length > 1) issues.add('other setups');
  const cache = new Map<string, Shape | null>(), materials = new Map<string, number>(), meshes: Mesh[] = [];
  const active = new Set<string>();
  let instances = 0, triangles = 0, assemblies = 0;
  // A whole detector repeats its smallest parts millions of times. Draw it down to the level that still fits.
  const counted = new Map<string, number>();
  function count(ref: string, depth: number): number {
    const key = depth + ' ' + ref, known = counted.get(key);
    if (known !== undefined) return known;
    let n = 1;
    if (depth) for (const child of parts.get(ref)?.children ?? []) n = Math.min(1e9, n + count(child.ref, depth - 1));
    counted.set(key, n);
    return n;
  }
  let deepest = 1;
  while (deepest < 62 && count(world, deepest + 1) <= 12000) deepest++;
  const whole = count(world, 62) === count(world, deepest);
  if (!whole) issues.add(`parts more than ${deepest} levels deep`);
  function countPlacement() {
    if (++instances > 200000 || active.size >= 64) throw new Error('GDML placement limit exceeded');
  }
  function visit(ref: string, matrix: Mat, name: string): Record<string, Json> {
    countPlacement();
    const part = parts.get(ref);
    if (!part || active.has(ref)) throw new Error('Invalid GDML volume hierarchy');
    const { assembly, material, shape, children } = part, outer = !active.size && children.length > 0;
    const tree: Record<string, Json> = assembly ? { Assembly: ref } : { Volume: ref };
    if (assembly) assemblies++;
    if (material) tree.Material = material;
    if (shape) tree.Solid = shape;
    if (active.size) tree['Centre (mm)'] = matrix.slice(12, 15).map(x => +x.toPrecision(10));
    if (!assembly && !outer) {
      const node = shape && solids.get(shape);
      if (shape && node && !cache.has(shape)) cache.set(shape, solid(node, value));
      const geo = shape && cache.get(shape);
      if (geo) {
        triangles += geo.indices.length / 3;
        if (triangles > 1000000) throw new Error('Too many GDML triangles');
        if (material && !materials.has(material)) materials.set(material, materials.size);
        const color = material ? palette[materials.get(material)! % palette.length] : undefined;
        meshes.push({ ...geo, matrix, name, color, opacity: children.length ? .18 : 1 });
      } else {
        tree.Geometry = 'Not drawn';
        issues.add(node ? 'unsupported or invalid solids' : 'missing solids');
      }
    }
    active.add(ref);
    if (active.size <= deepest) for (const [i, child] of children.entries()) {
      const label = child.name || child.ref || 'Placement', key = (i + 1) + ' · ' + label;
      if (!child.matrix || !parts.has(child.ref)) {
        issues.add('external, unresolved or unsupported placements');
        tree[key] = { Reference: child.ref, Geometry: 'Not drawn' };
        countPlacement();
        continue;
      }
      const placed = visit(child.ref, mul(matrix, child.matrix), label);
      if (child.copy !== undefined) placed.Copy = child.copy;
      tree[key] = placed;
    }
    active.delete(ref);
    return tree;
  }

  const tree: View = { kind: 'tree', root: visit(world, ONE, world) };
  const facts = {
    Setup: setup.attr.name, World: world, 'Assembly instances': assemblies, 'Parts drawn': meshes.length,
    '3D view': meshes.length ? 'Millimetres · colours by material' + (parts.get(world)!.children.length ? ' · world envelope hidden' : '') : undefined,
    Omitted: issues.size ? [...issues].join(', ') : undefined,
  };
  if (!meshes.length) {
    if (instances === 1 && !solids.has(parts.get(world)!.shape ?? '')) throw new Error('Empty GDML world');
    return { view: tree, facts };
  }
  return { view: { kind: 'mesh', meshes, up: 'z' }, also: [{ name: 'Assembly tree', view: tree }], facts };
};
export default open;
