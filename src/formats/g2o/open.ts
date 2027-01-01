import type { Bytes, Mesh, Open, View } from '../../core/types.ts';

type Graph = {
  spatial: boolean;
  poses: Map<number, number[]>;
  edges: number[][];
  fixed: Set<number>;
  marks: Map<number, number[]>;
  worked: number; loose: number; other: number;
};

/** Where b is, seen from a, in the same form as a pose. */
function compose(p: number[], d: number[], back: boolean, spatial: boolean): number[] {
  if (!spatial) {
    const yaw = back ? p[2] - d[2] : p[2], c = Math.cos(yaw), s = Math.sin(yaw), k = back ? -1 : 1;
    return [p[0] + k * (c * d[0] - s * d[1]), p[1] + k * (s * d[0] + c * d[1]), back ? yaw : yaw + d[2]];
  }
  const times = ([ax, ay, az, aw]: number[], [bx, by, bz, bw]: number[]) => [aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx, aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz];
  const flip = ([x, y, z, w]: number[]) => [-x, -y, -z, w], q = p.slice(3, 7), e = d.slice(3, 7), turn = back ? times(q, flip(e)) : q;
  const v = times(times(turn, [d[0], d[1], d[2], 0]), flip(turn)), k = back ? -1 : 1, r = back ? turn : times(q, e), n = Math.hypot(...r) || 1;
  return [p[0] + k * v[0], p[1] + k * v[1], p[2] + k * v[2], ...r.map(x => x / n)];
}

/** Many data sets hold only the measurements. The robot's path follows from them: each pose is placed from a neighbour, in file order, as solvers do to begin. */
function place(poses: Map<number, number[]>, edges: number[][], spatial: boolean) {
  const before = poses.size, near = new Map<number, number[]>(), size = spatial ? 7 : 3;
  if (!before) poses.set(edges[0][0], spatial ? [0, 0, 0, 0, 0, 0, 1] : [0, 0, 0]);
  const step = (i: number) => {
    const [a, b, ...d] = edges[i], pa = poses.get(a), pb = poses.get(b); if (!pa === !pb) return;
    const p = compose((pa ?? pb)!, d.slice(0, size), !pa, spatial); if (!p.every(Number.isFinite)) return;
    poses.set(pa ? b : a, p); return pa ? b : a;
  };
  edges.forEach((_, i) => step(i));
  edges.forEach(([a, b], i) => { for (const k of [a, b]) { const l = near.get(k); if (l) l.push(i); else near.set(k, [i]); } });
  const queue = [...poses.keys()];
  for (let q = 0; q < queue.length; q++) for (const i of near.get(queue[q]) ?? []) { const k = step(i); if (k !== undefined) queue.push(k); }
  return poses.size - before;
}

function id(s: string) {
  if (!/^\d+$/.test(s) || +s > 2147483647) throw new Error('Invalid g2o vertex ID');
  return +s;
}

function scalar(s: string) {
  if (s.length > 64 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !Number.isFinite(+s))
    throw new Error('Invalid g2o number');
  return +s;
}

// Each edge stores a relative pose, then the upper triangle of its information matrix.
function read(bytes: Bytes): Graph {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('g2o file exceeds 16 MiB');
  const poses = new Map<number, number[]>(), edges: number[][] = [], fixed = new Set<number>();
  const marks = new Map<number, number[]>();
  let spatial: boolean | undefined, records = 0, other = 0;
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  for (let start = 0; start < text.length;) {
    const next = text.indexOf('\n', start), end = next < 0 ? text.length : next;
    if (end - start > 4096) throw new Error('g2o line too long');
    const row = text.slice(start, end).split('#', 1)[0].trim();
    start = end + 1;
    if (!row) continue;
    if (++records > 100000) throw new Error('Too many g2o records');
    const [tag, ...fields] = row.split(/\s+/);
    if (tag === 'FIX') {
      if (!fields.length) throw new Error('Missing g2o FIX vertex');
      for (const field of fields) {
        fixed.add(id(field));
        if (fixed.size > 50000) throw new Error('Too many fixed poses');
      }
      continue;
    }
    const kind = /^(VERTEX|EDGE)_(SE2|SE3:QUAT)$/.exec(tag);
    if (tag === 'VERTEX_XY' && fields.length === 3) { marks.set(id(fields[0]), fields.slice(1).map(scalar)); continue; }
    if (!kind) { if (!/^[A-Z][A-Z0-9_]*(:[A-Z0-9_]+)?$/.test(tag)) throw new Error('Unsupported g2o record'); other++; continue; }   // cameras, landmarks: left out and counted
    const is3D = kind[2] === 'SE3:QUAT', vertex = kind[1] === 'VERTEX';
    if (spatial !== undefined && spatial !== is3D) throw new Error('Mixed g2o dimensions');
    spatial = is3D;
    const count = vertex ? (spatial ? 8 : 4) : (spatial ? 30 : 11);
    if (fields.length !== count) throw new Error('Wrong g2o field count');
    const a = id(fields[0]), values = fields.slice(vertex ? 1 : 2).map(scalar);
    if (values.slice(0, spatial ? 3 : 2).some(v => Math.abs(v) > 1e12)) throw new Error('g2o coordinate out of range');
    if (spatial && Math.abs(Math.hypot(...values.slice(3, 7)) - 1) > 0.01) throw new Error('Invalid g2o quaternion');
    if (vertex) {
      if (poses.has(a)) throw new Error('Duplicate g2o vertex');
      if (poses.size >= 50000) throw new Error('Too many g2o poses');
      poses.set(a, values);
    } else edges.push([a, id(fields[1]), ...values]);
  }
  if (spatial === undefined) throw new Error('No g2o poses');
  const worked = edges.length ? place(poses, edges, spatial) : 0;
  if (poses.size > 50000) throw new Error('Too many g2o poses');
  const joined = edges.filter(([a, b]) => poses.has(a) && poses.has(b));
  return { poses, edges: joined, fixed, spatial, marks, worked, loose: edges.length - joined.length, other };
}

function planar({ poses, fixed, edges, marks }: Graph): View {
  const features: Extract<View, { kind: 'map' }>['features'] = [];
  for (const [a, b, dx, dy, yaw] of edges) {
    features.push({
      type: 'line', coords: [[poses.get(a)!.slice(0, 2), poses.get(b)!.slice(0, 2)]], color: '#337cb5',
      props: { From: a, To: b, 'Local X (m)': dx, 'Local Y (m)': dy, 'Relative yaw (rad)': yaw },
    });
  }
  for (const [key, [x, y, yaw]] of poses) {
    features.push({
      type: 'point', coords: [[[x, y]]], name: 'Pose ' + key, color: fixed.has(key) ? '#d65e20' : '#00857c',
      props: { 'X (m)': x, 'Y (m)': y, 'Yaw (rad)': yaw, Fixed: fixed.has(key) },
    });
  }
  for (const [key, p] of marks) features.push({ type: 'point', coords: [[p.slice(0, 2)]], name: 'Landmark ' + key, color: '#8a5cc2', props: { 'X (m)': p[0], 'Y (m)': p[1] } });
  return { kind: 'map', projected: true, features };
}

function space({ poses, fixed, edges }: Graph): View {
  // Shift in double precision before converting large world coordinates to mesh buffers.
  const origin = poses.values().next().value!;
  const local = (p: number[]) => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  const links: number[] = [], points: number[] = [], colors: number[] = [], axes = [[], [], []] as number[][];
  let radius = 0;
  for (const [a, b] of edges) links.push(...local(poses.get(a)!), ...local(poses.get(b)!));
  for (const [key, pose] of poses) {
    const p = local(pose);
    radius = Math.max(radius, Math.hypot(...p));
    points.push(...p);
    colors.push(...(fixed.has(key) ? [1, .45, .1] : [.1, .65, .6]));
  }
  const size = (radius || 1) * Math.min(.08, .7 / Math.sqrt(poses.size));
  for (const pose of poses.values()) {
    const p = local(pose), q = pose.slice(3), norm = Math.hypot(...q);
    const [x, y, z, w] = q.map(v => v / norm);
    // Columns of the local-to-world rotation, in g2o's x,y,z,w quaternion order.
    const basis = [
      [1 - 2*(y*y + z*z), 2*(x*y + w*z), 2*(x*z - w*y)],
      [2*(x*y - w*z), 1 - 2*(x*x + z*z), 2*(y*z + w*x)],
      [2*(x*z + w*y), 2*(y*z - w*x), 1 - 2*(x*x + y*y)],
    ];
    basis.forEach((axis, i) => axes[i].push(...p, ...axis.map((v, j) => p[j] + size * v)));
  }
  const meshes: Mesh[] = [{ mode: 'points', positions: Float32Array.from(points), colors: Float32Array.from(colors), size: 6 }];
  if (links.length) meshes.push({ mode: 'lines', positions: Float32Array.from(links), color: [.43, .55, .68] });
  const rgb: [number, number, number][] = [[.95, .23, .17], [.16, .7, .3], [.2, .46, .98]];
  axes.forEach((axis, i) => meshes.push({ mode: 'lines', positions: Float32Array.from(axis), color: rgb[i] }));
  return { kind: 'mesh', up: 'z', meshes };
}

const open: Open = (_, { bytes }) => {
  const graph = read(bytes), { poses, edges, fixed, spatial, marks, worked, loose, other } = graph;
  const fields = spatial ? ['X', 'Y', 'Z', 'qx', 'qy', 'qz', 'qw'] : ['X (m)', 'Y (m)', 'Yaw (rad)'];
  const info: string[] = [];
  for (let i = 1; i <= (spatial ? 6 : 3); i++) for (let j = i; j <= (spatial ? 6 : 3); j++) info.push('I' + i + j);
  const table: Extract<View, { kind: 'table' }> = { kind: 'table', sheets: [
    { name: 'Poses', header: true, rows: [['ID', ...fields, 'Fixed'], ...Array.from(poses, ([key, p]) => [key, ...p, fixed.has(key)])] },
  ] };
  if (edges.length) table.sheets.push({
    name: 'Constraints', header: true, rows: [['From', 'To', ...fields.map(f => 'Relative ' + f), ...info], ...edges],
  });
  return {
    view: spatial ? space(graph) : planar(graph),
    facts: { Model: spatial ? 'SE(3) · RGB axes show local X, Y, Z' : 'SE(2)', Poses: poses.size, Constraints: edges.length, 'Fixed poses': fixed.size,
      Landmarks: marks.size || undefined, Positions: worked ? worked === poses.size ? 'Worked out from the constraints, the file has none' : `${worked} worked out from the constraints` : undefined,
      'Constraints without a pose': loose || undefined, 'Other records left out': other || undefined },
    also: [{ name: 'Measurements', view: table }],
  };
};
export default open;
