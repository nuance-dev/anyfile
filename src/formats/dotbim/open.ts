import type { Cell, Mesh, Open } from '../../core/types.ts';

interface Shape { mesh_id: number; coordinates: number[]; indices: number[]; colors?: number[] }
interface Placement {
  mesh_id: number; type: string; guid: string; info: Record<string, string>;
  vector: { x: number; y: number; z: number };
  rotation?: { qx: number; qy: number; qz: number; qw: number };
  color?: { r: number; g: number; b: number; a: number }; face_colors?: number[];
}
interface Model { schema_version: string; meshes: Shape[]; elements: Placement[]; info: Record<string, string> }

const coordinate = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1e9;
// Exporters write 1.38 and 255.0 where the format asks for a whole number.
const byte = (n: number) => Math.min(255, Math.max(0, Math.round(n)));

function rotation(q: Placement['rotation']) {
  q ??= { qx: 0, qy: 0, qz: 0, qw: 1 };
  if ( ![q.qx, q.qy, q.qz, q.qw].every(Number.isFinite)) throw new Error('Invalid dotbim rotation.');
  const length = Math.hypot(q.qx, q.qy, q.qz, q.qw);
  if (!length || !Number.isFinite(length)) throw new Error('Invalid dotbim rotation.');
  const x = q.qx / length, y = q.qy / length, z = q.qz / length, w = q.qw / length;
  return [
    1 - 2 * (y*y + z*z), 2 * (x*y - z*w), 2 * (x*z + y*w),
    2 * (x*y + z*w), 1 - 2 * (x*x + z*z), 2 * (y*z - x*w),
    2 * (x*z - y*w), 2 * (y*z + x*w), 1 - 2 * (x*x + y*y),
  ];
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('This dotbim file is too large.');
  // Decline PLINK variant tables before decoding the entire file.
  if (!/^\s*\{/.test(new TextDecoder().decode(bytes.subarray(0, 8192)))) throw new Error('Expected a dotbim model.');
  const model: Model = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!model || !['1.0.0', '1.1.0'].includes(model.schema_version) || !Array.isArray(model.meshes)
    || !Array.isArray(model.elements) || !model.elements.length) throw new Error('Expected a dotbim 1.0 or 1.1 model.');
  if (model.meshes.length > 100000 || model.elements.length > 100000) throw new Error('Too many dotbim objects.');

  const shapes = new Map<number, Shape>();
  for (const shape of model.meshes) {
    if (!shape) throw new Error('Invalid dotbim mesh.');
    const { mesh_id: id, coordinates: p, indices: ix } = shape;
    if (!Number.isSafeInteger(id) || id < 0 || shapes.has(id) || !Array.isArray(p) || p.length % 3 || !p.every(coordinate)
      || !Array.isArray(ix) || !ix.length || ix.length % 3 || !ix.every(i => Number.isInteger(i) && i >= 0 && i < p.length / 3))
      throw new Error('Invalid dotbim mesh.');
    shapes.set(id, shape);
  }

  // Count placed faces, including repeated uses of a single shape, before allocating.
  // RGB can vary per corner in the viewer, but each buffer needs a single opacity.
  const counts = new Uint32Array(256);
  let triangles = 0;
  const instances = model.elements.map(e => {
    if (!e) throw new Error('Invalid dotbim placement.');
    const shape = shapes.get(e.mesh_id), v = e.vector;
    if (!shape || !v || ![v.x, v.y, v.z].every(coordinate)) throw new Error('Invalid dotbim placement.');
    const faces = shape.indices.length / 3;
    triangles += faces;
    if (triangles > 1000000) throw new Error('Too many triangles in this dotbim model.');
    // Colours belong to the faces, or to the element, or (from some tools) to the mesh. Without any, a plain grey.
    const c = e.color, own = [e.face_colors, shape.colors].find(x => Array.isArray(x) && x.length === faces * 4), perFace = !!own;
    const rgba = (own ?? (c ? [c.r, c.g, c.b, c.a ?? 255] : [190, 196, 204, 255])).map(byte);
    if (!rgba.every(Number.isFinite)) throw new Error('Invalid dotbim colours.');
    if (perFace) for (let i = 3; i < rgba.length; i += 4) counts[rgba[i]]++;
    else counts[rgba[3]] += faces;
    return { shape, v, r: rotation(e.rotation), rgba, perFace };
  });

  const groups = new Map<number, { positions: Float32Array; colors: Float32Array; at: number }>();
  for (let a = 0; a < counts.length; a++) if (counts[a]) {
    const n = counts[a] * 9;
    groups.set(a, { positions: new Float32Array(n), colors: new Float32Array(n), at: 0 });
  }
  let origin: number[] | undefined;
  for (const { shape: { coordinates: p, indices }, v, r, rgba, perFace } of instances) {
    for (let i = 0; i < indices.length; i += 3) {
      const c = perFace ? i / 3 * 4 : 0, group = groups.get(rgba[c + 3])!;
      for (let k = i; k < i + 3; k++) {
        const j = indices[k] * 3, x = p[j], y = p[j + 1], z = p[j + 2];
        const X = r[0]*x + r[1]*y + r[2]*z + v.x, Y = r[3]*x + r[4]*y + r[5]*z + v.y, Z = r[6]*x + r[7]*y + r[8]*z + v.z;
        // Keep local details even when the site uses large survey coordinates.
        origin ??= [X, Y, Z];
        const n = group.at;
        group.positions[n] = X - origin[0]; group.positions[n + 1] = Y - origin[1]; group.positions[n + 2] = Z - origin[2];
        for (let channel = 0; channel < 3; channel++) group.colors[n + channel] = rgba[c + channel] / 255;
        group.at += 3;
      }
    }
  }
  const meshes: Mesh[] = Array.from(groups, ([alpha, { positions, colors }]) => ({ positions, colors, opacity: alpha / 255 }));
  const rows: Cell[][] = [['Element', 'Type', 'GUID', 'Mesh', 'X (m)', 'Y (m)', 'Z (m)']];
  const properties: Cell[][] = [['Element', 'Property', 'Value']];
  function addInfo(id: Cell, info: Model['info']) {
    if (!info || typeof info !== 'object' || Array.isArray(info)) return;
    for (const key in info) {
      if (properties.length > 250000) throw new Error('Too many dotbim properties.');
      if (typeof info[key] === 'string') properties.push([id, key, info[key]]);
    }
  }
  addInfo('Model', model.info);
  model.elements.forEach((e, i) => {
    rows.push([i + 1, typeof e.type === 'string' ? e.type : null, typeof e.guid === 'string' ? e.guid : null,
      e.mesh_id, e.vector.x, e.vector.y, e.vector.z]);
    addInfo(i + 1, e.info);
  });
  const sheets = [{ name: 'Elements', header: true, rows }];
  if (properties.length > 1) sheets.push({ name: 'Properties', header: true, rows: properties });
  return {
    view: { kind: 'mesh', meshes, up: 'z' },
    also: [{ name: 'Elements', view: { kind: 'table', sheets } }],
    facts: { Schema: model.schema_version, Elements: instances.length, Meshes: shapes.size, Triangles: triangles },
  };
};
export default open;
