// GiD Customization Manual, Postprocess data files (ASCII).
import type { Bytes, Open, View } from '../../core/types.ts';
import { Grid, HEX, LINE, PYR, QUAD, TET, TRI, VERTEX, WEDGE } from '../meshes-science/grid.ts';
import { show } from '../meshes-science/show.ts';

function lines(bytes: Bytes) {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('This GiD file is too large.');
  const raw = new TextDecoder().decode(bytes).split(/\r\n?|\n/, 300001);
  if (raw.length > 300000 || raw.some(s => s.length > 4096)) throw new Error('Too many or overly long GiD records.');
  return raw.map(s => s.trim()).filter(s => s && !s.startsWith('#'));
}

function number(s: string) {
  const v = Number(s);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !(Math.abs(v) <= 1e30)) throw new Error('Invalid GiD number.');
  return v;
}

function id(s: string) {
  if (!/^\d+$/.test(s) || +s < 1 || +s > 2147483647) throw new Error('Invalid GiD identifier.');
  return +s;
}

// Linear elements have the same corner order as the scientific mesh viewer.
// Curved elements list their corners first and the points between them after, which the flat drawing leaves out.
const types = new Map([
  ['point1', VERTEX], ['line2', LINE], ['linear2', LINE], ['triangle3', TRI], ['quadrilateral4', QUAD],
  ['tetrahedra4', TET], ['hexahedra8', HEX], ['prism6', WEDGE], ['pyramid5', PYR],
]);

const corner = new Map(Object.entries({ point: 1, line: 2, linear: 2, triangle: 3, quadrilateral: 4, tetrahedra: 4, hexahedra: 8, prism: 6, pyramid: 5 }));

function mesh(src: string[], start = 0) {
  const grid = new Grid(), nodes = new Map<number, number>(), xyz: number[] = [], materials: number[] = [];
  let i = start;
  while (i < src.length && /^mesh\s/i.test(src[i])) {
    const header = /^mesh\s+(?:"[^"]*"\s+)?dimension\s+([23])\s+elemtype\s+([a-z]+)\s+nnode\s+(\d+)$/i.exec(src[i++]);
    if (!header) throw new Error('Invalid GiD mesh header.');
    const dim = +header[1], n = +header[3], name = header[2].toLowerCase();
    const flat = corner.get(name) ?? n, type = types.get(name + flat);
    if (!type || n < flat) throw new Error('This GiD element is not supported.');
    if (/^unit\s/i.test(src[i])) i++;
    // Later blocks can use the coordinates of the first mesh.
    if (/^coordinates$/i.test(src[i])) {
      i++;
      while (i < src.length && !/^end\s+coordinates$/i.test(src[i])) {
        const row = src[i++].split(/\s+/), key = id(row[0]);
        if (row.length < dim + 1 || row.length > 4 || nodes.has(key) || nodes.size >= 100000) throw new Error('Invalid or excessive GiD coordinates.');
        nodes.set(key, nodes.size);
        xyz.push(number(row[1]), number(row[2]), dim === 3 ? number(row[3]) : 0);
      }
      i++;
    }
    if (!/^elements$/i.test(src[i++])) throw new Error('Missing GiD elements.');
    while (i < src.length && !/^end\s+elements$/i.test(src[i])) {
      const row = src[i++].split(/\s+/);
      if (grid.cells >= 50000 || (row.length !== n + 1 && row.length !== n + 2)) throw new Error('Invalid or excessive GiD elements.');
      id(row[0]);
      const corners = row.slice(1, flat + 1).map(s => {
        const index = nodes.get(id(s));
        if (index === undefined) throw new Error('GiD element references an unknown node.');
        return index;
      });
      grid.add(type, corners);
      materials.push(row.length === n + 2 ? number(row[n + 1]) : NaN);
    }
    if (i === src.length) throw new Error('Missing End Elements.');
    i++;
  }
  // Students' solvers add their own sections (supports, loads) after the mesh.
  if (!grid.cells) throw new Error('Expected a GiD mesh.');
  grid.pts = Float64Array.from(xyz);
  if (materials.every(Number.isInteger)) grid.cd.push({ name: 'Materials', n: 1, a: materials, cat: true });
  return { grid, nodes, next: i };
}

type Field = { name: string; columns: string[]; rows: number[][] };

function results(src: string[], start: number) {
  const fields: Field[] = [];
  let skipped = 0, count = 0, i = start;
  while (i < src.length) {
    const line = src[i++];
    const header = /^result\s+"([^"]+)"\s+"([^"]*)"\s+(\S+)\s+(scalar|vector)\s+onnodes$/i.exec(line);
    if (!header) {
      if (/^(?:mesh|ongroup|group)\b/i.test(line)) throw new Error('Changing GiD meshes are not supported.');
      if (/^(?:result|resultgroup)\s/i.test(line)) skipped++;
      continue;
    }
    if (fields.length >= 128) throw new Error('Too many GiD result sets.');
    const vector = header[4].toLowerCase() === 'vector', step = number(header[3]);
    let unit = '', labels: string[] = [];
    while (i < src.length && !/^values$/i.test(src[i])) {
      const prop = src[i++];
      if (/^componentnames\s/i.test(prop)) labels = Array.from(prop.matchAll(/"([^"]*)"/g), m => m[1]);
      else if (/^unit\s/i.test(prop)) unit = prop.match(/"([^"]+)"/)?.[1] ?? '';
      else if (!/^resultrangestable\s/i.test(prop)) throw new Error('Unknown GiD result property.');
    }
    i++;
    const rows: number[][] = [], seen = new Set<number>();
    let width = 0;
    while (i < src.length && !/^end\s+values$/i.test(src[i])) {
      const row = src[i++].split(/\s+/), node = id(row[0]);
      width ||= row.length - 1;
      if (++count > 150000 || seen.has(node) || row.length !== width + 1 || (vector ? width < 2 || width > 4 : width !== 1))
        throw new Error('Invalid or excessive GiD nodal values.');
      seen.add(node);
      const values = row.slice(1).map(number);
      // A fourth component is the solver's signed modulus. Preserve it as supplied.
      if (vector && width < 4) values.push(Math.hypot(...values));
      rows.push([node, ...values]);
    }
    if (i >= src.length || !rows.length) throw new Error('Incomplete GiD results.');
    i++;
    const names = vector ? ['X', 'Y', 'Z'].slice(0, Math.min(width, 3)) : [header[1]];
    const columns = ['Node', ...names.map((name, j) => labels[j] || name)];
    if (vector) columns.push(width === 4 ? labels[3] || 'Signed modulus' : 'Magnitude');
    const name = [header[1], unit && '(' + unit + ')', header[2], 'step ' + step].filter(Boolean).join(' ');
    fields.push({ name, columns, rows });
  }
  if (!fields.length) throw new Error('No GiD scalar or vector results on nodes.');
  return { fields, skipped };
}

const open: Open = async (format, input) => {
  const src = lines(input.bytes);
  if (format === 'gidmesh') return show([mesh(src).grid]);
  if (!/^gid\s+post\s+results\s+file\s+1\.\d+$/i.test(src[0])) throw new Error('Expected GiD postprocess results.');
  let model = /^mesh\s/i.test(src[1]) ? mesh(src, 1) : undefined;
  const { fields, skipped } = results(src, model?.next ?? 1);
  const table: View = { kind: 'table', sheets: fields.map(f => ({ name: f.name, header: true, rows: [f.columns, ...f.rows] })) };
  const facts = { 'Nodal results': fields.length, 'Unsupported results': skipped || undefined };
  let note: string | undefined;
  if (!model && /^[^/\\:]+\.post\.res$/i.test(input.name)) {
    try {
      const bytes = await input.sibling(input.name.slice(0, -3) + 'msh');
      if (bytes) model = mesh(lines(bytes));
    } catch { note = 'The companion mesh could not be read.'; }
  }
  if (model) {
    const { grid, nodes } = model;
    // Only paint full fields on matching node IDs. All steps remain in the table.
    for (const f of fields) {
      if (f.rows.length !== nodes.size || f.rows.some(row => !nodes.has(row[0]))) continue;
      const a = new Float64Array(nodes.size);
      for (const row of f.rows) a[nodes.get(row[0])!] = row[row.length - 1];
      const name = f.name + (f.columns.length > 2 ? ' · ' + f.columns.at(-1) : '');
      if (!a.some(v => v !== a[0]) || grid.pd.some(field => field.name === name)) continue;
      grid.pd.push({ name, n: 1, a });
      if (grid.pd.length === 3) break;
    }
    if (grid.pd.length) {
      try {
        const out = show([grid], { first: grid.pd[0].name, facts });
        out.also = [{ name: 'Nodal values', view: table }, ...(out.also ?? [])];
        return out;
      } catch { note = 'The mesh could not be rendered.'; }
    } else note = 'No varying field covers the mesh nodes.';
  }
  return { view: table, facts: { ...facts, Mesh: note } };
};
export default open;
