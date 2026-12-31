import type { Cell, Open, View } from '../../core/types.ts';

const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
function number(s: string) {
  if (!decimal.test(s) || !Number.isFinite(+s)) throw new Error('Invalid Vaa3D number.');
  return +s;
}
function integer(s: string) {
  const n = number(s);
  if (!Number.isSafeInteger(n)) throw new Error('Invalid Vaa3D integer.');
  return n;
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Vaa3D annotations exceed 16 MiB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error('Invalid Vaa3D text.');
  const apo = id === 'vaa3d-apo', rgb = apo ? 15 : 7;
  const features: Extract<View, { kind: 'map' }>['features'] = [];
  const rows: Cell[][] = [['Name', 'X', 'Y', 'Z', 'Comment', ...apo
    ? ['ID', 'Order', 'Peak', 'Intensity', 'Std dev', 'Volume', 'Mass']
    : ['Radius', 'Shape'], 'Colour']];
  const xyz: number[] = [], colors: number[] = [], palette = new Set<string>();
  let named = 0;
  // Bound each record before splitting. Empty optional columns must keep their position.
  for (let start = 0; start < text.length;) {
    let end = start;
    while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
    if (end - start > 10000) throw new Error('Vaa3D annotation line too long.');
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line || line.startsWith('#') || !apo && /^x\s*,\s*y\s*,\s*z\s*,\s*radius,/i.test(line)) continue;
    if (features.length >= 60000) throw new Error('More than 60,000 Vaa3D points.');
    const f = line.split(',', rgb + 4).map(s => s.trim());
    if (f.length < (apo ? 7 : 3) || f.length > rgb && f.length !== rgb + 3 || apo && f.slice(12, 15).some(Boolean))
      throw new Error('Invalid Vaa3D annotation columns.');

    // APO stores Z before X and Y. Marker files give X, Y, Z in that order.
    const [x, y, z] = (apo ? [f[5], f[6], f[4]] : f.slice(0, 3)).map(number);
    if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1e12) throw new Error('Vaa3D point out of range.');
    const name = f[apo ? 2 : 5] || '', comment = f[apo ? 3 : 6] || '';
    const optional = (i: number) => f[i] ? number(f[i]) : null;
    const details: Record<string, Cell> = apo
      ? { ID: integer(f[0]), Order: f[1], Peak: optional(7), Intensity: optional(8), 'Std dev': optional(9), Volume: optional(10), Mass: optional(11) }
      : { Radius: optional(3), Shape: f[4] ? integer(f[4]) : null };
    const channels = f.slice(rgb);
    const triplet = channels.some(Boolean) ? channels.map(integer) : null;
    if (triplet?.some(c => c < 0 || c > 255)) throw new Error('Invalid Vaa3D colour.');
    const color = triplet ? '#' + triplet.map(c => c.toString(16).padStart(2, '0')).join('') : undefined;
    if (color) palette.add(color);
    if (name) named++;
    features.push({ type: 'point', coords: [[[x, y]]], name: name || (apo ? '#' + details.ID : undefined),
      color, props: { X: x, Y: y, Z: z, Comment: comment, ...details } });
    rows.push([name, x, y, z, comment, ...Object.values(details), color ?? null]);
    xyz.push(x, y, z);
    colors.push(...(triplet ? triplet.map(c => c / 255) : [.18, .48, .76]));
  }
  if (!features.length) throw new Error('No Vaa3D points.');
  // The 2D viewer caches a canvas per colour. Keep full precision in 3D and the table.
  if (palette.size > 1024) for (const point of features) delete point.color;
  const positions = Float32Array.from(xyz, (v, i) => v - xyz[i % 3]);
  return {
    view: { kind: 'map', projected: true, features },
    also: [
      { name: '3D', view: { kind: 'mesh', up: 'z', meshes: [{ mode: 'points', positions, colors: Float32Array.from(colors), size: features.length > 3000 ? 3 : 8 }] } },
      { name: 'Table', view: { kind: 'table', sheets: [{ name: apo ? 'Points' : 'Landmarks', header: true, rows }] } },
    ],
    facts: { Points: features.length, Named: named, Projection: 'XY (Y up)', '3D origin': xyz.slice(0, 3).join(', '),
      Colour: palette.size > 1024 ? 'Individual colours shown in 3D and the table only' : undefined },
  };
};
export default open;
