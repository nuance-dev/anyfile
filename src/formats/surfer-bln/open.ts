import type { Cell, Open, View } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';

type Feature = Extract<View, { kind: 'map' }>['features'][number];
const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];

// A compound area closes each ring, then repeats the outer start after each island.
// Those extra coordinates are separators, not edges across the polygon.
function rings(points: number[][]) {
  const parts: number[][][] = [];
  let start = 0;
  while (start < points.length) {
    let end = start + 1;
    while (end < points.length && !same(points[start], points[end])) end++;
    if (end === points.length || end - start < 3) throw new Error('Invalid BLN polygon ring.');
    parts.push(points.slice(start, end + 1));
    start = end + 1;
    if (parts.length > 1) {
      if (start === points.length || !same(points[0], points[start])) throw new Error('Missing BLN island separator.');
      start++;
    }
  }
  return parts;
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
function vertex(line: string) {
  const fields = line.split(/\s*,\s*|\s+/);
  // Leave room to subtract opposite coordinates when the map computes its extent.
  if (fields.length < 2 || fields.length > 3 || fields.some(v => !decimal.test(v) || Math.abs(+v) > Number.MAX_VALUE / 2))
    throw new Error('Invalid BLN coordinate.');
  return fields.map(Number);
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('BLN file too large.');
  const lines = decodeText(bytes).matchAll(/[^\r\n]+/g);
  function next() {
    for (let m = lines.next(); !m.done; m = lines.next()) {
      if (m.value[0].length > 4096) throw new Error('BLN line too long.');
      const s = m.value[0].trim();
      if (s) return s;
    }
  }
  const features: Feature[] = [];
  const rows: Cell[][] = [['Object', 'Vertex', 'X', 'Y', 'Z']];
  let total = 0, hasZ = false;
  for (let line = next(); line; line = next()) {
    // Split off the quoted primary ID before interpreting commas or spaces.
    const id = /(?:,\s*|\s)"([^"]*)"$/.exec(line);
    const header = (id ? line.slice(0, id.index) : line).trim().split(/\s*,\s*|\s+/);
    const count = +header[0], flag = header[1] || undefined, name = id?.[1];
    if (!/^\d+$/.test(header[0]) || count < 1 || header.length > 2 || (flag && !/^[01]$/.test(flag)))
      throw new Error('Invalid BLN object header.');
    total += count;
    if (total > 250_000 || features.length >= 25_000) throw new Error('Too many BLN vertices or objects.');
    const points: number[][] = [];
    for (let i = 0; i < count; i++) {
      const s = next();
      if (!s) throw new Error('Truncated BLN object.');
      const p = vertex(s);
      points.push(p);
      if (p.length === 3) hasZ = true;
      rows.push([features.length + 1, i + 1, p[0], p[1], p[2] ?? null]);
    }
    const type = count === 1 ? 'point' : same(points[0], points[count - 1]) ? 'polygon' : 'line';
    const props: Record<string, Cell> = { Object: features.length + 1 };
    if (flag !== undefined) {
      props['BLN flag'] = +flag;
      if (type === 'polygon') props.NoData = flag === '1' ? 'Inside' : 'Outside';
    }
    features.push({ type, name, props, coords: type === 'polygon' ? rings(points) : [points] });
  }
  if (!features.length) throw new Error('Empty BLN file.');
  if (!hasZ) for (const row of rows) row.pop();
  // BLN specifies grid coordinates without a CRS, even when they fit within lon/lat ranges.
  return {
    view: { kind: 'map', features, projected: true },
    facts: { Objects: features.length, Vertices: total },
    also: [{ name: 'Coordinates', view: { kind: 'table', sheets: [{ name: 'Coordinates', rows, header: true }] } }],
  };
};
export default open;
