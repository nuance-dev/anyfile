import type { Mesh, Open, View } from '../../core/types.ts';

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function value(s: string) {
  if (s.length > 48 || !decimal.test(s) || Math.abs(+s) > 1e12) throw new Error('Invalid channel value');
  if (+s === 0 && /[1-9]/.test(s.split(/e/i)[0])) throw new Error('Channel value too small');
  return +s;
}

// Keep the original axes. The file does not specify Euler order, sensor size or frame rate.
const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Channel file exceeds 16 MiB');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r\n?|\n/, 120001);
  if (lines.length > 120000) throw new Error('Too many channel lines');

  const rows: number[][] = [];
  let gaps = 0;
  for (const line of lines) {
    if (line.length > 1024) throw new Error('Channel line too long');
    const text = line.trim();
    if (!text || text.startsWith('#')) continue;
    if (rows.length >= 100000) throw new Error('Too many channel samples');
    const fields = text.split(/[ \t]+/, 9);
    if (rows.length ? fields.length !== rows[0].length : fields.length !== 7 && fields.length !== 8)
      throw new Error('Expected frame, XYZ position, XYZ rotation and optional vertical field of view');
    const row = fields.map(value), frame = row[0], last = rows.at(-1)?.[0];
    if (!/^[+-]?\d+(?:\.0+)?$/.test(fields[0]) || !Number.isInteger(frame) || Math.abs(frame) > 1e9 || (last !== undefined && frame <= last))
      throw new Error('Frame numbers must be increasing integers');
    if (row.length === 8 && !(row[7] > 0 && row[7] < 180)) throw new Error('Invalid vertical field of view');
    if (last !== undefined && frame !== last + 1) gaps++;
    rows.push(row);
  }
  if (!rows.length) throw new Error('No animation samples');

  // Break each trace once per gap, even if the next sample is millions of frames away.
  const first = rows[0], x = new Float64Array(rows.length + gaps);
  const channels = first.slice(1).map(() => new Float64Array(x.length));
  let at = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (i && row[0] !== rows[i - 1][0] + 1) {
      x[at] = rows[i - 1][0] + 1;
      for (const y of channels) y[at] = NaN;
      at++;
    }
    x[at] = row[0];
    for (let j = 0; j < channels.length; j++) channels[j][at] = row[j + 1];
    at++;
  }

  const views: { name: string; view: View }[] = [];
  const labels = ['Frame', 'X', 'Y', 'Z', 'RX (°)', 'RY (°)', 'RZ (°)', 'Vertical FOV (°)'];
  const omitted: string[] = [];
  function curves(name: string, title: string, start: number, count: number) {
    const group = channels.slice(start, start + count);
    if (!group.some(y => y.some(v => Number.isFinite(v) && v !== y[0]))) return;
    let lo = Infinity, hi = -Infinity;
    for (const y of group) for (const v of y) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    // At extreme offsets a tick step could be smaller than the precision of the axis.
    if (hi - lo < Math.max(1e-100, Math.abs(hi) * 1e-12)) { omitted.push(name); return; }
    const series = group.map((y, j) => ({ name: labels[start + j + 1], x, y }));
    views.push({ name, view: { kind: 'chart', series, x: 'Frame', y: title } });
  }
  curves('Position', 'Position', 0, 3);
  curves('Rotation', 'Euler rotation (°)', 3, 3);
  if (first.length === 8) curves('FOV', 'Vertical field of view (°)', 6, 1);

  if (rows.some(row => row[1] !== first[1] || row[2] !== first[2] || row[3] !== first[3])) {
    const positions = new Float32Array(rows.length * 3), links: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      // Rebase before converting to single precision so small moves survive a large world offset.
      for (let j = 0; j < 3; j++) positions[3 * i + j] = rows[i][j + 1] - first[j + 1];
      if (i && rows[i][0] === rows[i - 1][0] + 1) links.push(i - 1, i);
    }
    const meshes: Mesh[] = [{ mode: 'points', positions, color: [.12, .48, .9], size: rows.length > 150 ? 3 : 6 }];
    if (links.length) meshes.push({ mode: 'lines', positions, indices: Uint32Array.from(links), color: [.12, .48, .9] });
    if (positions.some(v => v !== 0)) views.push({ name: 'Path', view: { kind: 'mesh', meshes } });
    else omitted.push('Path');
  }
  const table: View = { kind: 'table', sheets: [{ name: 'Channels', header: true, rows: [labels.slice(0, first.length), ...rows] }] };
  // With isolated samples the chart has no connected segments and can look empty at fit zoom.
  const view = gaps === rows.length - 1 ? undefined : views.shift()?.view;
  if (view) views.push({ name: 'Frames', view: table });
  return {
    view: view ?? table, also: views,
    facts: {
      Samples: rows.length, 'First frame': first[0], 'Last frame': rows.at(-1)![0],
      'Unsampled frames': rows.at(-1)![0] - first[0] + 1 - rows.length || undefined,
      'Vertical FOV': first.length === 8 && rows.every(row => row[7] === first[7]) ? first[7] + '°' : undefined,
      'Rotation order': 'Not stored', 'Frame rate': 'Not stored',
      'Too little range to plot': omitted.join(', ') || undefined,
    },
  };
};
export default open;
