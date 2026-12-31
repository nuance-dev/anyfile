// FOLD 1.2, https://github.com/edemaine/fold/blob/main/doc/spec.md
import type { Mesh, Open, View } from '../../core/types.ts';

const styles = {
  B: ['Boundary', '#233448', ''], M: ['Mountain', '#c33836', '16 5 3 5'],
  V: ['Valley', '#1669b4', '10 7'], C: ['Cut', '#983ba6', ''],
  F: ['Flat', '#547478', '4 4'], J: ['Join', '#9faebd', '2 6'], U: ['Unassigned', '#626572', ''],
};
type Code = keyof typeof styles;
type Frame = Record<string, unknown>;
type Point = [number, number, number];
type Lines = Map<Code, number[]>;

function list(value: unknown, max: number): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new Error('Invalid or oversized FOLD array');
  return value;
}

function geometry(f: Frame) {
  const points = list(f.vertices_coords, 30000).map((p): Point => {
    if (!Array.isArray(p) || (p.length !== 2 && p.length !== 3) ||
        !p.every(x => Number.isFinite(x) && Math.abs(x) <= 1e12)) throw new Error('Invalid FOLD coordinate');
    return [p[0], p[1], p[2] ?? 0];
  });
  const edges = list(f.edges_vertices, 50000);
  const codes = list(f.edges_assignment, edges.length);
  const angles = list(f.edges_foldAngle ?? f.edges_foldAngles, edges.length);
  const valid = (i: unknown) => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < points.length;
  const lines: Lines = new Map();
  function line(code: Code, a: number, b: number) {
    if (!lines.has(code)) lines.set(code, []);
    lines.get(code)!.push(a, b);
  }
  edges.forEach((pair, i) => {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(valid) || pair[0] === pair[1])
      throw new Error('Invalid FOLD edge');
    const angle = angles[i];
    if (angle != null && (typeof angle !== 'number' || !Number.isFinite(angle) || Math.abs(angle) > 180))
      throw new Error('Invalid fold angle');
    // A zero angle alone cannot distinguish a flat crease from a boundary.
    const code = codes[i] ?? (angle ? angle < 0 ? 'M' : 'V' : 'U');
    if (typeof code !== 'string' || !Object.hasOwn(styles, code)) throw new Error('Invalid fold assignment');
    line(code as Code, pair[0], pair[1]);
  });
  let corners = 0;
  const faces = list(f.faces_vertices, 15000).map(face => {
    if (!Array.isArray(face) || face.length < 3 || face.length > 512 ||
        (corners += face.length) > 60000 || !face.every(valid)) throw new Error('Invalid FOLD face');
    if (!edges.length) face.forEach((a, i) => line('U', a, face[(i + 1) % face.length]));
    return face as number[];
  });
  if (!lines.size) throw new Error('No FOLD edges or faces');
  // Fit the referenced vertices only. Translate before converting to float or projecting.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const used = new Set<number>();
  for (const ids of [...lines.values(), ...faces]) for (const i of ids) used.add(i);
  for (const i of used) points[i].forEach((x, k) => { lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); });
  const span = hi.map((x, k) => x - lo[k]), scale = Math.max(...span);
  if (!scale) throw new Error('Collapsed FOLD geometry');
  for (const i of used) for (let k = 0; k < 3; k++) points[i][k] = (points[i][k] - lo[k]) / scale;
  return { points, lines, faces, span: span.map(x => x / scale), edges: edges.length };
}
type Geometry = ReturnType<typeof geometry>;

function pattern({ points, lines, faces, span }: Geometry): View {
  const w = 1000, h = 96 + Math.round(900 * span[1]) + 48 * Math.ceil(lines.size / 4);
  const xy = points.map(([x, y]) => `${+(500 + 900 * (x - span[0] / 2)).toFixed(3)},${+(40 + 900 * (span[1] - y)).toFixed(3)}`);
  const body = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="white"/>`];
  // Overlapping panels in a flat-folded model may have opposite winding.
  for (const face of faces) body.push(`<path fill="#edf3fa" d="M${face.map(i => xy[i]).join(' ')}Z"/>`);
  let index = 0;
  for (const [code, ids] of lines) {
    const [name, color, dash] = styles[code];
    const stroke = `stroke="${color}" stroke-width="${code === 'B' ? 4 : 3}"${dash ? ` stroke-dasharray="${dash}"` : ''}`;
    const paths = [];
    for (let i = 0; i < ids.length; i += 2) paths.push(`M${xy[ids[i]]}L${xy[ids[i + 1]]}`);
    body.push(`<path ${stroke} fill="none" d="${paths.join('')}"/>`);
    const row = Math.floor(index / 4), cols = Math.min(4, lines.size - 4 * row);
    const x = (w - 230 * cols) / 2 + 230 * (index % 4) + 16, y = h - 42 - 48 * (Math.ceil(lines.size / 4) - 1 - row);
    body.push(`<path ${stroke} d="M${x},${y}h58"/><text x="${x + 72}" y="${y + 8}" fill="#233448" font-family="sans-serif" font-size="23">${name}</text>`);
    index++;
  }
  return { kind: 'boards', boards: [{ x: 0, y: 0, w, h, svg: body.join('') + '</svg>' }] };
}

async function folded({ points, faces, lines }: Geometry): Promise<View> {
  const meshes: Mesh[] = [];
  if (faces.length) {
    const { default: earcut, deviation } = await import('earcut');
    const paper: number[] = [];
    for (const face of faces) {
      // Project each panel onto its widest coordinate plane, including vertical panels.
      const normal = [0, 0, 0];
      face.forEach((id, i) => {
        const a = points[id], b = points[face[(i + 1) % face.length]];
        for (let k = 0; k < 3; k++) {
          const u = (k + 1) % 3, v = (k + 2) % 3;
          normal[k] += a[u] * b[v] - b[u] * a[v];
        }
      });
      const area = normal.map(Math.abs), drop = area.indexOf(Math.max(...area));
      const flat = face.flatMap(id => [points[id][(drop + 1) % 3], points[id][(drop + 2) % 3]]);
      const triangles = earcut(flat);
      if (!triangles.length || !(deviation(flat, null, 2, triangles) < 1e-6)) throw new Error('Invalid FOLD panel');
      // Earcut outputs counterclockwise triangles. Retain the paper's original front.
      if (normal[drop] < 0) triangles.reverse();
      for (const i of triangles) paper.push(...points[face[i]]);
    }
    meshes.push({ name: 'Paper', positions: new Float32Array(paper), color: [.88, .92, .98] });
  }
  for (const [code, ids] of lines) {
    const [name, hex] = styles[code], rgb = parseInt(hex.slice(1), 16);
    meshes.push({ mode: 'lines', name, positions: new Float32Array(ids.flatMap(id => points[id])),
      color: [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255], size: 2 });
  }
  return { kind: 'mesh', up: 'z', meshes };
}

const render = (g: Geometry) => g.span[2] ? folded(g) : pattern(g);
function frame(value: unknown): Frame {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid FOLD frame');
  return value as Frame;
}

const open: Open = async (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('FOLD file too large');
  const root = frame(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  const g = geometry(root), view = await render(g);
  const facts: Record<string, string | number> = { Vertices: g.points.length, Edges: g.edges, Faces: g.faces.length };
  if (root.faceOrders || root.edgeOrders) facts.Layering = 'Stacking order not shown';
  // Limit the preview to three alternate views and inherit only from earlier frames.
  const frames = list(root.file_frames, 10000), parents = new Map([[0, root]]);
  const also = [];
  for (let i = 0; i < Math.min(3, frames.length); i++) {
    try {
      let child = frame(frames[i]);
      if (child.frame_inherit === true) {
        if (typeof child.frame_parent !== 'number') continue;
        const parent = parents.get(child.frame_parent);
        if (!parent) continue;
        child = { ...parent, ...child };
      }
      parents.set(i + 1, child);
      also.push({ name: 'Frame ' + (i + 1), view: await render(geometry(child)) });
    } catch { /* Keep the key frame when an optional frame is damaged. */ }
  }
  if (frames.length > also.length) facts['Frames omitted'] = frames.length - also.length;
  return { view, facts, also };
};
export default open;
