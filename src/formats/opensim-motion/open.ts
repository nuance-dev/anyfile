import type { Mesh, Open, Opened, View } from '../../core/types.ts';

function number(s: string) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || Math.abs(+s) > 1e12) throw new Error('Invalid motion value');
  return +s;
}
function dimensions(rows: number, cols: number) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 ||
      rows > 200000 || cols > 1024 || rows * cols > 3000000) throw new Error('Invalid motion dimensions');
}
const words = (s: string) => s.trim().split(/\s+/);
const tabs = (s: string) => s.split('\t').map(x => x.trim());
const missing = (s: string) => !s || /^[-+]?nan$/i.test(s);
const table = (labels: string[], rows: (number | null)[][]): View => ({
  kind: 'table', sheets: [{ name: 'Samples', header: true, rows: [labels, ...rows] }],
});

function markers(lines: string[]): Opened {
  if (!/^PathFileType\s+4\s+\(X\/Y\/Z\)/i.test(lines[0]) ||
      !/^DataRate\s+CameraRate\s+NumFrames\s+NumMarkers\s+Units\b/i.test(lines[1])) throw new Error('Invalid TRC header');
  const info = words(lines[2]), rate = number(info[0]), frames = number(info[2]), count = number(info[3]), units = info[4];
  dimensions(frames, 2 + 3 * count);
  if (rate <= 0 || !units || units.length > 32 || !Number.isInteger(count) || count < 1) throw new Error('Invalid marker count, rate or units');
  // Cortex lists its virtual markers after the measured ones it counts. They have no coordinates here.
  const names = tabs(lines[3]), axes = words(lines[4]), extra = names.slice(2 + count * 3).filter(Boolean).length, labels = ['Frame', 'Time (s)'];
  if (names[0] !== 'Frame#' || names[1] !== 'Time' || axes.length < count * 3) throw new Error('Invalid TRC columns');
  for (let m = 0; m < count; m++) {
    const c = m * 3, name = names[c + 2];
    if (!name || name.length > 256 || names[c + 3] || names[c + 4]) throw new Error('Invalid marker name layout');
    for (let k = 0; k < 3; k++) {
      const axis = 'XYZ'[k];
      if (axes[c + k] !== axis + (m + 1)) throw new Error('Unexpected marker axis');
      labels.push(`${name} ${axis} (${units})`);
    }
  }
  const rows: (number | null)[][] = [];
  let lastFrame = -Infinity, lastTime = -Infinity;
  for (const line of lines.slice(5)) {
    if (!line.trim()) continue;
    // Empty tab fields describe lost markers. Never slide another marker into their place.
    let fields = tabs(line); if (fields.length !== labels.length || fields.some(s => /\s/.test(s))) { const w = words(line); if (w.length === labels.length) fields = w; }
    const frame = number(fields[0]), time = number(fields[1]);
    if (rows.length >= frames || fields.length < labels.length || fields.slice(labels.length).some(Boolean) ||
        !Number.isInteger(frame) || frame <= lastFrame || time <= lastTime) throw new Error('Invalid TRC frame');
    const row: (number | null)[] = [frame, time];
    for (let i = 2; i < labels.length; i++) row.push(missing(fields[i]) ? null : number(fields[i]));
    rows.push(row);
    lastFrame = frame;
    lastTime = time;
  }
  if (!rows.length) throw new Error('No TRC frames');

  const palette: NonNullable<Mesh['color']>[] = [[.12, .49, .9], [.92, .39, .1], [0, .66, .5], [.57, .35, .85], [.85, .23, .45]];
  const meshes: Mesh[] = [];
  let gaps = 0;
  for (let m = 0; m < count; m++) {
    const c = 2 + 3 * m, points: number[] = [], links: number[] = [];
    let previous = -Infinity;
    for (const row of rows) {
      const x = row[c], y = row[c + 1], z = row[c + 2];
      if (x === null || y === null || z === null) { gaps++; continue; }
      const index = points.length / 3;
      if (row[0] === previous + 1) links.push(index - 1, index);
      points.push(x, y, z);
      previous = row[0]!;
    }
    if (!points.length) continue;
    const path = { name: names[c], positions: Float32Array.from(points), color: palette[m % palette.length] };
    meshes.push({ ...path, mode: 'points', size: frames > 150 ? 3 : 6 });
    if (links.length) meshes.push({ ...path, mode: 'lines', indices: Uint32Array.from(links) });
  }
  if (!meshes.length) throw new Error('No complete marker positions');
  return {
    view: { kind: 'mesh', meshes, up: 'y' },
    facts: { Markers: count, 'Names without coordinates': extra || undefined, Frames: rows.length, 'Frames announced': rows.length === frames ? undefined : frames, Rate: rate + ' Hz', Units: units, 'Missing or incomplete positions': gaps || undefined },
    also: [{ name: 'Coordinates', view: table(labels, rows) }],
  };
}

function motion(lines: string[]): Opened {
  const end = lines.findIndex(s => s.trim().toLowerCase() === 'endheader');
  if (end < 1 || end > 256) throw new Error('Missing motion header');
  const header = lines.slice(0, end).map(s => s.trim()).join('\n');
  const said = Number(/^(?:nRows[ \t]*=[ \t]*|datarows[ \t]+)(\d+)$/im.exec(header)?.[1]);
  const cols = Number(/^(?:nColumns[ \t]*=[ \t]*|datacolumns[ \t]+)(\d+)$/im.exec(header)?.[1]);
  const data = lines.slice(end + 1).filter(s => s.trim()), n = data.length - 1;   // the header's count is often left as it was when rows were cut
  dimensions(n, cols);
  const names = words(data[0]);
  if (names.length !== cols || names.some(s => s.length > 1024) || new Set(names).size !== cols) throw new Error('Invalid motion labels');
  const explicit = /^time$/i.test(names[0]);
  // Older SIMM files omit the time column and specify its inclusive range instead.
  const range = /^range[ \t]+(\S+)[ \t]+(\S+)$/im.exec(header);
  if (explicit) names.shift();
  if (!names.length || (!explicit && !range)) throw new Error('Missing motion channels or time');
  const first = !explicit ? number(range![1]) : 0, last = !explicit ? number(range![2]) : 0;
  const x = new Float64Array(n), series = names.map(name => ({ name, x, y: new Float64Array(n) }));
  let gaps = 0;
  for (let i = 0; i < n; i++) {
    const fields = words(data[i + 1]);
    if (fields.length !== cols) throw new Error('Motion column count mismatch');
    x[i] = explicit ? number(fields[0]) : first + (last - first) * i / Math.max(1, n - 1);
    if (i && x[i] <= x[i - 1]) throw new Error('Motion times must increase');
    for (let j = 0; j < names.length; j++) {
      const s = fields[j + Number(explicit)];
      if (missing(s)) { gaps++; series[j].y[i] = NaN; }
      else series[j].y[i] = number(s);
    }
  }
  if (gaps === n * series.length) throw new Error('No motion values');
  const degrees = /^inDegrees[ \t]*=[ \t]*(yes|no)$/im.exec(header)?.[1];
  return {
    view: { kind: 'chart', series, x: 'Time (s)', y: names.length === 1 ? names[0] : undefined },
    facts: { Channels: names.length, Samples: n, 'Samples announced': n === said ? undefined : said, 'Angles in degrees': degrees, 'Missing values': gaps || undefined, Time: explicit ? undefined : 'From SIMM range' },
  };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 48 * 1024 * 1024) throw new Error('Motion file too large');
  const lines = new TextDecoder().decode(bytes).split(/\r\n?|\n/, 201001);
  if (lines.length > 201000 || lines.some(s => s.length > 65536)) throw new Error('Motion file too large');
  return id === 'opensim-trc' ? markers(lines) : motion(lines);
};
export default open;
