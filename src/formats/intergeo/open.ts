// Intergeo Common File Format, D3.10, sections 3–4 and appendix A.
import { Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';
import { Plane, type P } from '../notebooks-maths/plane.ts';

const path = 'construction/intergeo.xml', limit = 2 << 20;
async function construction(bytes: Bytes) {
  if (bytes[0] === 80 && bytes[1] === 75) {
    if (bytes.length > 32 << 20) throw new Error('Intergeo package too large.');
    const zip = new Zip(bytes), item = zip.entries.get(path);
    if (!item || !item.size || item.size > limit || item.packed > limit ||
        zip.start(path) + item.packed > bytes.length) throw new Error('Missing or invalid Intergeo member.');
    bytes = await zip.read(path, item.size);
    if (bytes.length !== item.size) throw new Error('Incorrect Intergeo member size.');
  }
  if (bytes.length > limit) throw new Error('Intergeo XML too large.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(text) || !/<\/(?:[\w.-]+:)?construction\s*>/.test(text))
    throw new Error('Invalid Intergeo construction.');
  let tags = 0;
  for (const c of text) if (c === '<' && ++tags > 80000) throw new Error('Too many Intergeo tags.');
  const roots = Xml.parse(text).nodes, root = roots[0];
  if (roots.length !== 1 || !root.is('construction') || !root.one('elements') || !root.one('constraints'))
    throw new Error('Missing Intergeo construction.');
  return root;
}

type Point = { kind: 'point'; p: P };
type Edge = { kind: 'line_segment' | 'ray' | 'line'; a: P; b: P };
type Shape = Point | Edge | { kind: 'circle'; center: P; r: number };
const valid = (p: P) => p.every(v => Math.abs(v) <= 1e9);
const point = (p: P): Point | undefined => valid(p) ? { kind: 'point', p } : undefined;
const distance = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const midpoint = (a: P, b: P) => point([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
function edge(kind: Edge['kind'], a: P, b: P): Edge | undefined {
  if (valid(a) && valid(b) && distance(a, b) > 1e-12) return { kind, a, b };
}
function circle(center: P, r: number): Shape | undefined {
  if (valid(center) && r > 1e-12 && r <= 1e9) return { kind: 'circle', center, r };
}

// Only inspect direct children, including for text. Untrusted XML can be deeply nested.
const leaf = (x?: Xml) => x && !x.nodes.length ? x.text.trim() : '';
function number(x: Xml) {
  const s = leaf(x);
  return x.is('double') && s.length <= 64 && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
}
function values(x: Xml, n: number) {
  const children = x.nodes;
  if (children.length !== n) return [];
  const a = children.map(v => {
    if (!v.is('complex')) return number(v);
    const parts = v.nodes;
    return parts.length === 2 && number(parts[1]) === 0 ? number(parts[0]) : NaN;
  });
  return a.every(Number.isFinite) ? a : [];
}
function position(x: Xml): P | undefined {
  if (x.is('euclidean_coordinates')) {
    const [a, b] = values(x, 2);
    if (a !== undefined) return [a, b];
  } else if (x.is('homogeneous_coordinates')) {
    const [a, b, w] = values(x, 3);
    if (w) return [a / w, b / w];
  }
}

function stored(x: Xml): Shape | undefined {
  const nodes = x.nodes, first = nodes[0];
  if (!first) return;
  if (x.is('point')) {
    const p = position(first);
    return p && point(p);
  }
  if (x.is('line') && first.is('homogeneous_coordinates')) {
    // ax + by + c = 0. Anchor on the better conditioned intercept.
    const [a, b, c] = values(first, 3), d = Math.hypot(a, b);
    if (!d) return;
    const p: P = Math.abs(a) > Math.abs(b) ? [-c / a, 0] : [0, -c / b];
    return edge('line', p, [p[0] - b / d, p[1] + a / d]);
  }
  if ((x.is('line_segment') || x.is('ray')) && nodes.length === 2) {
    const a = position(first), b = position(nodes[1]);
    if (a && b) return edge(x.is('ray') ? 'ray' : 'line_segment', a, b);
  }
  if (x.is('circle') && first.is('matrix')) {
    // [x y 1] M [x y 1]^T = 0
    const [a, b, c, d, e, f, g, h, i] = values(first, 9);
    if (!a || a !== e || b + d !== 0) return;
    const u = -(c + g) / (2 * a), v = -(f + h) / (2 * a);
    return circle([u, v], Math.sqrt(u * u + v * v - i / a));
  }
}

const supported = new Set([
  'midpoint_of_line_segment', 'carrying_line_of_line_segment', 'line_segment_by_points',
  'line_through_two_points', 'ray_from_point_through_point', 'midpoint_of_two_points',
  'circle_by_three_points', 'circle_by_center_and_point', 'circle_by_center_and_radius', 'line_parallel_to_line_through_point',
  'line_perpendicular_to_line_through_point', 'point_intersection_of_two_lines',
]);
const isEdge = (s: Shape): s is Edge => 'a' in s;
function derive(rule: Xml, args: Shape[]): Shape | undefined {
  const [a, b, c] = args;
  if (args.length === 3 && rule.is('circle_by_three_points') &&
      a.kind === 'point' && b.kind === 'point' && c.kind === 'point') {
    // Work relative to A to avoid subtracting large squared coordinates.
    const [x, y] = a.p, u = b.p[0] - x, v = b.p[1] - y, w = c.p[0] - x, z = c.p[1] - y;
    const det = 2 * (u * z - w * v), ab = u * u + v * v, ac = w * w + z * z;
    if (Math.abs(det) <= 1e-12 * Math.sqrt(ab * ac)) return;
    const center: P = [x + (ab * z - ac * v) / det, y + (ac * u - ab * w) / det];
    return circle(center, distance(center, a.p));
  }
  if (args.length === 1 && a.kind === 'line_segment') {
    if (rule.is('midpoint_of_line_segment')) return midpoint(a.a, a.b);
    if (rule.is('carrying_line_of_line_segment')) return edge('line', a.a, a.b);
  }
  if (args.length !== 2) return;
  if (a.kind === 'point' && b.kind === 'point') {
    if (rule.is('line_segment_by_points')) return edge('line_segment', a.p, b.p);
    if (rule.is('line_through_two_points')) return edge('line', a.p, b.p);
    if (rule.is('ray_from_point_through_point')) return edge('ray', a.p, b.p);
    if (rule.is('midpoint_of_two_points')) return midpoint(a.p, b.p);
    if (rule.is('circle_by_center_and_point')) return circle(a.p, distance(a.p, b.p));
  }
  if (a.kind === 'point' && b.kind === 'line_segment' && rule.is('circle_by_center_and_radius'))
    return circle(a.p, distance(b.a, b.b));
  if (!isEdge(a)) return;
  const dx = a.b[0] - a.a[0], dy = a.b[1] - a.a[1];
  if (b.kind === 'point') {
    const [x, y] = b.p;
    if (rule.is('line_parallel_to_line_through_point')) return edge('line', b.p, [x + dx, y + dy]);
    if (rule.is('line_perpendicular_to_line_through_point')) return edge('line', b.p, [x - dy, y + dx]);
  }
  if (isEdge(b) && rule.is('point_intersection_of_two_lines')) {
    const ex = b.b[0] - b.a[0], ey = b.b[1] - b.a[1], det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-12 * Math.hypot(dx, dy) * Math.hypot(ex, ey)) return;
    const t = ((b.a[0] - a.a[0]) * ey - (b.a[1] - a.a[1]) * ex) / det;
    return point([a.a[0] + t * dx, a.a[1] + t * dy]);
  }
}

function resolve(root: Xml) {
  const objects = new Map<string, Xml>(), rules = new Map<string, Xml>();
  const elements = root.one('elements')!.nodes, constraints = root.one('constraints')!.nodes;
  if (elements.length > 4096 || constraints.length > 8192) throw new Error('Intergeo construction too large.');
  for (const element of elements) {
    const id = element.attr.id;
    if (!id || id.length > 256 || objects.has(id)) throw new Error('Missing or duplicate Intergeo identifier.');
    objects.set(id, element);
  }
  let skipped = 0, computed = 0;
  for (const rule of constraints) {
    if (rule.is('free_point') || rule.is('free_line')) continue;
    const [out, ...refs] = rule.nodes, id = leaf(out);
    // For underdetermined or unsupported constructions retain the saved initial positions.
    if (!out || out.attr.out === 'false' || refs.some(r => r.attr.out === 'true') ||
        refs.length > (rule.is('circle_by_three_points') ? 3 : 2) ||
        !objects.get(id)?.is(out.tag.split(':').pop()!) ||
        !supported.has(rule.tag.split(':').pop()!)) {
      skipped++;
      continue;
    }
    if (rules.has(id)) throw new Error('Duplicate Intergeo output.');
    rules.set(id, rule);
  }

  // References need not be in evaluation order. Mark pending values before following edges.
  const cache = new Map<string, Shape | undefined>();
  function get(id: string, depth = 0): Shape | undefined {
    const element = objects.get(id);
    if (!element || depth > 64) return;
    if (cache.has(id)) return cache.get(id);
    cache.set(id, undefined);
    const rule = rules.get(id);
    let shape: Shape | undefined;
    if (!rule) shape = stored(element);
    else {
      const args: Shape[] = [];
      for (const ref of rule.nodes.slice(1)) {
        const input = get(leaf(ref), depth + 1);
        if (!input || !(ref.is(input.kind) || (ref.is('line_family') && isEdge(input)))) return;
        args.push(input);
      }
      shape = derive(rule, args);
      if (!shape || !element.is(shape.kind)) return;
      computed++;
    }
    cache.set(id, shape);
    return shape;
  }

  const styles = new Map<string, Xml>();
  for (const style of root.one('display')?.of('style') ?? []) styles.set(style.attr.ref, style);
  const visible: { shape: Shape; style?: Xml }[] = [];
  let missing = 0, hidden = 0;
  for (const id of objects.keys()) {
    const style = styles.get(id);
    if (leaf(style?.one('visible')) === 'false') { hidden++; continue; }
    const shape = get(id);
    if (shape) visible.push({ shape, style });
    else missing++;
  }
  if (!visible.length) throw new Error('No drawable Intergeo geometry.');
  return { visible, facts: {
    Objects: objects.size, 'Computed objects': computed, Hidden: hidden || undefined,
    'Objects not drawn': missing || undefined, 'Constraints not evaluated': skipped || undefined,
    'Additional displays omitted': root.of('display').length > 1 ? root.of('display').length - 1 : undefined,
  } };
}

function color(s: string, fallback: string) {
  return /^#[\da-f]{6}$/i.test(s) ? s : fallback;
}
function length(s: string, fallback: number) {
  return +s > 0 && +s <= 24 ? +s : fallback;
}

const open: Open = async (_, input) => {
  const { visible, facts } = resolve(await construction(input.bytes));
  const bounds: P[] = [];
  for (const { shape: s } of visible) {
    if (s.kind === 'point') bounds.push(s.p);
    else if (s.kind === 'circle') {
      const [x, y] = s.center;
      bounds.push([x - s.r, y - s.r], [x + s.r, y + s.r]);
    } else if (s.kind === 'line_segment') bounds.push(s.a, s.b);
    else bounds.push(s.a);
  }
  const pl = Plane.around(bounds, { equal: true, room: .12 });
  if (!Number.isFinite(pl.sx + pl.sy) || pl.sx > 1e15) throw new Error('Invalid Intergeo drawing scale.');
  const span = 2 * Math.hypot(pl.x1 - pl.x0, pl.y1 - pl.y0);
  const labels: (() => void)[] = [];
  // Draw filled disks first, then edges, points and labels.
  const layer = (s: Shape) => s.kind === 'point' ? 2 : s.kind === 'circle' ? 0 : 1;
  visible.sort((a, b) => layer(a.shape) - layer(b.shape));
  for (const { shape: s, style } of visible) {
    const prop = (key: string) => leaf(style?.one(key));
    const stroke = color(prop('stroke'), s.kind === 'circle' ? '#167e80' : '#33496c');
    const width = length(prop('stroke-width'), 2);
    if (s.kind === 'point') {
      const [x, y] = s.p, r = length(prop('point-size'), 5);
      pl.dot(x, y, r, color(prop('fill'), '#3265b4'), stroke, width);
      const label = prop('label').slice(0, 64);
      if (label) {
        const left = pl.X(x) < pl.w / 2 && pl.X(x) > 12 * label.length + r + 8;
        const dy = pl.Y(y) > pl.h / 2 ? r + 17 : -r - 6;
        labels.push(() => pl.text(x, y, label, { dx: (left ? -1 : 1) * (r + 5), dy,
          anchor: left ? 'end' : 'start', size: 17, halo: true, color: stroke }));
      }
    } else if (s.kind === 'circle') {
      pl.dot(...s.center, s.r * pl.sx, color(prop('fill'), 'none'), stroke, width);
    } else if (s.kind === 'line_segment') pl.line([s.a, s.b], stroke, width);
    else {
      const k = span / distance(s.a, s.b), dx = (s.b[0] - s.a[0]) * k, dy = (s.b[1] - s.a[1]) * k;
      const [x, y] = s.a;
      pl.line([s.kind === 'ray' ? s.a : [x - dx, y - dy], [x + dx, y + dy]], stroke, width);
    }
  }
  for (const label of labels) label();
  return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w: pl.w, h: pl.h, svg: pl.svg() }], background: '#ffffff' }, facts };
};
export default open;
