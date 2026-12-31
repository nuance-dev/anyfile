import { Reader } from '../../core/bytes.ts';
import type { Open, View } from '../../core/types.ts';
import { nums, room, solid, type Facts } from '../medical-volumes/kit.ts';

// File names can be full paths. Skip them without displaying or resolving them.
function skipName(r: Reader) {
  const end = r.b.subarray(r.pos, r.pos + 4096).indexOf(0);
  if (end < 0) throw new Error('Unterminated BrainVoyager name');
  r.skip(end + 1);
}

function gradients(r: Reader, volumes: number, facts: Facts): View | undefined {
  const te = r.i32(), verified = r.u8();
  const axes = ['', 'L→R', 'R→L', 'A→P', 'P→A', 'I→S', 'S→I'];
  const directions = [r.u8(), r.u8(), r.u8()], available = r.u8();
  if (te < 0 || verified > 1 || available > 1) throw new Error('Invalid diffusion header');
  facts['Echo time'] = te + ' ms';
  let table: View | undefined;
  if (available) {
    if (directions.some(d => !axes[d]) || r.left < volumes * 16 + 1) throw new Error('Invalid gradient table');
    facts['Directions verified'] = verified ? 'Yes' : 'No';
    const rows: (string | number)[][] = [['Volume', ...directions.map((d, i) => 'XYZ'[i] + ' ' + axes[d]), 'B']];
    for (let i = 0; i < volumes; i++) {
      const row = [i + 1, r.f32(), r.f32(), r.f32(), r.f32()];
      if (!row.every(Number.isFinite)) throw new Error('Invalid gradient');
      rows.push(row);
    }
    table = { kind: 'table', sheets: [{ name: 'Stored gradients', header: true, rows }] };
  }
  if (r.u8()) throw new Error('VDW spatial transformations are unsupported');
  return table;
}

const open: Open = (id, { bytes }) => {
  const r = new Reader(bytes), diffusion = id === 'vdw', version = r.u16();
  if (version !== (diffusion ? 2 : 3)) throw new Error('Unsupported BrainVoyager series version');
  skipName(r);
  const protocols = r.u16();
  if (protocols > 256) throw new Error('Too many protocols');
  for (let i = 0; i < protocols; i++) skipName(r);
  r.skip(2); // current protocol
  const type = r.u16(), t = r.u16(), step = r.u16();
  if ((type !== 1 && type !== 2) || !t || t > 16384 || !step) throw new Error('Invalid series header');
  const extent = () => {
    const start = r.i16(), end = r.i16(), n = (end - start) / step;
    if (!Number.isInteger(n) || n < 1 || n > 1024) throw new Error('Invalid voxel extent');
    return n;
  };
  const x = extent(), y = extent(), z = extent(), n = x * y * z;
  const convention = r.u8(), space = r.u8(), tr = r.f32();
  if (convention > 2 || !Number.isFinite(tr) || tr < 0) throw new Error('Invalid scan parameters');
  const facts: Facts = {
    Version: version, 'Repetition time': tr ? tr + ' ms' : undefined,
    'Left/right convention': ['Unknown (stored order)', 'Radiological', 'Neurological'][convention],
    Space: ['Unknown', 'Native', 'ACPC', 'Talairach'][space] ?? 'Unrecognised',
    'Voxel size': step + ' × reference voxel size',
    Shown: t > 1 ? 'First volume and a central slice across volumes' : 'Single volume',
    Use: 'Preview only, not for diagnosis',
  };
  // Time runs fastest, then BV X (front to back), Y (top to bottom), Z (across).
  const dims = [x, y, z, t], steps = [t, t * x, t * x * y, 1];
  room([n], 16_777_216);
  room(dims, 67_108_864);
  const table = diffusion ? gradients(r, t, facts) : undefined;
  if (r.left !== n * t * (type === 1 ? 2 : 4)) throw new Error('Wrong series data length');
  const a = nums(bytes, r.pos, type === 1 ? 'u16' : 'f32', n * t);
  const mean = !diffusion && t > 1 ? new Float64Array(t) : undefined;
  if (mean || type === 2) {
    for (let p = 0; p < a.length; p++) {
      const value = a[p];
      if (!Number.isFinite(value)) throw new Error('Invalid voxel intensity');
      if (mean) mean[p % t] += value;
    }
  }
  // Use unit spacing. Physical spacing depends on the absent VMR reference grid.
  const out = solid({ a, dims, steps, m: [[0, 1, 0], [0, 0, -1], [convention === 2 ? -1 : 1, 0, 0]] }, facts);
  const also = (out.also ??= []);
  if (table) also.push({ name: 'Gradients', view: table });
  if (mean) {
    const time = new Float64Array(t);
    for (let i = 0; i < t; i++) { time[i] = tr ? i * tr / 1000 : i + 1; mean[i] /= n; }
    also.push({ name: 'Mean signal', view: { kind: 'chart', x: tr ? 'Time (s)' : 'Volume', y: 'Mean intensity', series: [{ x: time, y: mean }] } });
  }
  return out;
};
export default open;
