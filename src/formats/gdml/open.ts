import { decodeText, Xml } from '../../core/bytes.ts';
import type { Json, Mesh, Open, View } from '../../core/types.ts';
import { move, mul, ONE, spin, type Mat, type Shape } from '../mesh-print/geo.ts';
import { angleUnit, lengthUnit, solid, turned, type Value } from './solids.ts';

const palette: [number, number, number][] = [[.2, .58, .74], [.65, .7, .77], [.94, .55, .24], [.31, .74, .58], [.67, .48, .8]];
const decimal = (s: string) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) ? Number(s) : NaN;

// Sizes may be sums of named constants: "2*PMT_R + 3*mm".
function calculator(defs: Map<string, Xml>): Value {
  const known = new Map<string, number>(Object.entries({ pi: Math.PI, twopi: 2 * Math.PI, halfpi: Math.PI / 2, ...Object.fromEntries(lengthUnit), ...Object.fromEntries(angleUnit) }));
  const call: Record<string, (...x: number[]) => number> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
    sqrt: Math.sqrt, exp: Math.exp, log: Math.log, log10: Math.log10, abs: Math.abs, pow: Math.pow, min: Math.min, max: Math.max };
  const open = new Set<string>();
  function named(name: string): number {
    const old = known.get(name), d = defs.get(name);
    if (!d || !['constant', 'quantity', 'variable', 'expression'].some(t => d.is(t))) return old ?? NaN;
    if (open.has(name) || open.size > 64) return NaN;
    open.add(name);
    const v = read(d.attr.value ?? d.text) * (d.attr.unit ? lengthUnit.get(d.attr.unit) ?? angleUnit.get(d.attr.unit) ?? 1 : 1);
    open.delete(name);
    return v;
  }
  const read: Value = raw => {
    const s = raw.trim(), plain = decimal(s);
    if (!Number.isNaN(plain) || !s || s.length > 512) return plain;
    const t = s.match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|\S/g) ?? [];
    let i = 0, depth = 0;
    const sum = (): number => { let v = product(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + product() : v - product(); return v; };
    const product = (): number => { let v = power(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * power() : v / power(); return v; };
    const power = (): number => { const v = atom(); return t[i] === '^' ? (i++, v ** power()) : v; };
    function atom(): number {
      if (++depth > 400) return NaN;
      const w = t[i++];
      if (w === '-') return -power();
      if (w === '+') return power();
      if (w === '(') { const v = sum(); return t[i++] === ')' ? v : NaN; }
      if (w && /^[\d.]/.test(w)) return Number(w);
      if (!w || !/^[A-Za-z_]/.test(w)) return NaN;
      if (t[i] !== '(') return named(w);
      i++;
      const args = [sum()];
      while (t[i] === ',') { i++; args.push(sum()); }
      return t[i++] === ')' && Object.hasOwn(call, w) ? call[w](...args) : NaN;
    }
    const v = sum();
    return i === t.length ? v : NaN;
  };
  return read;
}

function placement(node: Xml, defs: Map<string, Xml>, value: Value) {
  if (node.nodes.some(n => !['volumeref', 'position', 'positionref', 'rotation', 'rotationref'].includes(n.tag))
      || node.of('volumeref').length !== 1 || node.of('position').length + node.of('positionref').length > 1
      || node.of('rotation').length + node.of('rotationref').length > 1) return null;
  const [x, y, z] = turned(node, 'position', defs, value), [a, b, c] = turned(node, 'rotation', defs, value);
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

// A detector's file can hold half a kilometre of beam pipe. Frame the middle nine tenths of the parts
// and leave out what sticks far out of them, or everything else is a dot.
function core(meshes: Mesh[]): number {
  if (meshes.length < 200) return 0;
  const spans = meshes.map(({ positions: p, matrix: m = ONE }) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
      const v = m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
    return { lo, hi };
  });
  const at = (k: number, side: 'lo' | 'hi', q: number) => spans.map(s => s[side][k]).sort((a, b) => a - b)[Math.floor(q * (spans.length - 1))];
  const box = [0, 1, 2].map(k => [at(k, 'lo', .05), at(k, 'hi', .95)]), room = Math.max(...box.map(([a, b]) => b - a)) * .6;
  const keep = spans.map(s => box.every(([a, b], k) => s.lo[k] >= a - room && s.hi[k] <= b + room));
  const kept = meshes.filter((_, i) => keep[i]), gone = meshes.length - kept.length;
  const long = Math.max(...[0, 1, 2].map(k => Math.max(...spans.map(s => s.hi[k])) - Math.min(...spans.map(s => s.lo[k]))));
  if (!gone || long < room * 8) return 0;
  meshes.splice(0, meshes.length, ...kept);
  return gone;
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
  const value = calculator(defs);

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
  const cache = new Map<string, Shape | null>(), cut = new Set<string>();
  let round = 64;
  function form(name?: string): Shape | null {
    const node = name ? solids.get(name) : undefined;
    if (!name || !node) return null;
    if (!cache.has(name)) cache.set(name, solid(node, value, defs, solids, round, () => cut.add(name)));
    return cache.get(name)!;
  }

  // A whole detector repeats its smallest parts millions of times. Go inside the largest volumes
  // first, until 12,000 parts are placed, and draw the rest as closed boxes.
  interface Placed { ref: string; name: string; copy?: string; matrix: Mat; up?: Placed; depth: number; kids?: (Placed | string)[] }
  const top: Placed = { ref: world, name: world, matrix: ONE, depth: 0 }, waiting = new Map<number, Placed[]>(), sizes = new Map<string, number>();
  let instances = 1, closed = 0;
  const small = [...parts.values()].reduce((n, p) => n + p.children.length, 0) < 4000;
  function size({ ref }: Placed): number {
    if (small) return 0;
    if (!sizes.has(ref)) {
      const p = form(parts.get(ref)!.shape)?.positions;
      let v = p ? 1 : 1e12;   // an assembly has no walls of its own
      if (p) for (let k = 0; k < 3; k++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = k; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
        v *= hi - lo;
      }
      sizes.set(ref, v);
    }
    return sizes.get(ref)!;
  }
  const wait = (p: Placed) => {
    if (!parts.get(p.ref)!.children.length) return;
    const n = size(p), list = waiting.get(n);
    if (list) list.push(p); else waiting.set(n, [p]);
  };
  wait(top);
  while (waiting.size) {
    const key = Math.max(...waiting.keys()), list = waiting.get(key)!, p = list.pop()!, n = parts.get(p.ref)!.children.length;
    if (!list.length) waiting.delete(key);
    if (p !== top && (instances + n > 12000 || p.depth > 60)) { closed++; continue; }
    for (let q = p.up; q; q = q.up) if (q.ref === p.ref) throw new Error('Invalid GDML volume hierarchy');
    instances += n;
    if (instances > 200000) throw new Error('GDML placement limit exceeded');
    p.kids = parts.get(p.ref)!.children.map(c => {
      if (!c.matrix || !parts.has(c.ref)) {
        issues.add('external, unresolved or unsupported placements');
        return c.name || c.ref || 'Placement';
      }
      const kid: Placed = { ref: c.ref, name: c.name || c.ref || 'Placement', copy: c.copy, matrix: mul(p.matrix, c.matrix), up: p, depth: p.depth + 1 };
      if (c.ref === p.ref) throw new Error('Invalid GDML volume hierarchy');
      wait(kid);
      return kid;
    });
  }
  if (closed) issues.add(`the inside of ${closed.toLocaleString('en')} volumes`);

  const materials = new Map<string, number>(), meshes: Mesh[] = [];
  cache.clear();
  round = instances > 3000 ? 24 : instances > 800 ? 40 : 64;
  let triangles = 0, assemblies = 0;
  function draw(p: Placed): Record<string, Json> {
    const { assembly, material, shape, children } = parts.get(p.ref)!, outer = p === top && children.length > 0;
    const tree: Record<string, Json> = assembly ? { Assembly: p.ref } : { Volume: p.ref };
    if (assembly) assemblies++;
    if (material) tree.Material = material;
    if (shape) tree.Solid = shape;
    if (p !== top) tree['Centre (mm)'] = p.matrix.slice(12, 15).map(x => +x.toPrecision(10));
    if (!assembly && !outer) {
      const node = shape && solids.get(shape);
      const geo = form(shape);
      if (shape && cut.has(shape)) issues.add('cut-outs');
      if (geo && triangles + geo.indices.length / 3 > 3000000) {
        tree.Geometry = 'Not drawn';
        issues.add('parts after the first 3 million triangles');
      } else if (geo) {
        triangles += geo.indices.length / 3;
        if (material && !materials.has(material)) materials.set(material, materials.size);
        const color = material ? palette[materials.get(material)! % palette.length] : undefined;
        meshes.push({ ...geo, matrix: p.matrix, name: p.name, color, opacity: p.kids ? .18 : 1 });
      } else {
        tree.Geometry = 'Not drawn';
        issues.add(node ? 'unsupported or invalid solids' : 'missing solids');
      }
    }
    if (children.length && !p.kids) tree.Inside = `${children.length} parts, not drawn`;
    for (const [i, kid] of (p.kids ?? []).entries()) {
      if (typeof kid === 'string') { tree[i + 1 + ' · ' + kid] = { Reference: children[i].ref, Geometry: 'Not drawn' }; continue; }
      const placed = draw(kid);
      if (kid.copy !== undefined) placed.Copy = kid.copy;
      tree[i + 1 + ' · ' + kid.name] = placed;
    }
    return tree;
  }

  const tree: View = { kind: 'tree', root: draw(top) };
  const far = core(meshes);
  if (far) issues.add(`${far.toLocaleString('en')} parts far from the rest`);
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
