import type { Cell, Open, View } from '../../core/types.ts';

type Feature = Extract<View, { kind: 'map' }>['features'][number];
const palette = ['#137968', '#b47921', '#447dc2', '#7f9930', '#9259a5', '#b75742'];
const statusNames = ['Felled', 'Standing', 'Stump', 'Log'];
const rectangle = (x: number, y: number, u: number, v: number) => [[x, y], [u, y], [u, v], [x, v], [x, y]];

// Join the four measured radii with quarter ellipses. SVS azimuth starts at +Y.
function crown(x: number, y: number, north: number, east: number, south: number, west: number) {
  const ring: number[][] = [];
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24;
    const dx = i % 24 === 0 ? 0 : Math.sin(a) * (i < 24 ? east : west);
    const dy = i % 24 === 12 ? 0 : Math.cos(a) * (i < 12 || i > 36 ? north : south);
    ring.push([x + dx, y + dy]);
  }
  ring.push(ring[0]);
  return ring;
}

function decimal(s: string) {
  if (s.length > 32 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !(Math.abs(+s) <= 1e9))
    throw new Error('Invalid SVS measurement');
  return +s;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('SVS tree list is too large');
  const text = new TextDecoder().decode(bytes);
  if (/[^\t\r\n -~]/.test(text)) throw new Error('Expected an ASCII tree list');
  const features: Feature[] = [], rows: Cell[][] = [], species = new Map<string, string>();
  const omitted = new Set<string>();
  let length = '', diameter = '', title: string | undefined, units = '', extended = false, drawings = 0, crowns = 0;
  let origin: number[] | undefined, size: number[] | undefined, specialPlot = false;
  let lines = 0;
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    if (++lines > 50000) throw new Error('Too many SVS lines');
    if (line.length > 2048) throw new Error('SVS line is too long');
    if (line[0] === ';' || !line.trim()) continue;
    if (line[0] === '#') {
      const [key, ...args] = line.trim().split(/\s+/);
      const command = key.toUpperCase();
      const values = (n: number, style = false) => {
        if (args.length < n || args.length > n + (style ? 3 : 0)) throw new Error('Invalid SVS drawing or plot');
        if (args.length > n) omitted.add('line styles');
        return args.map(decimal);
      };
      switch (command) {
        case '#TREELISTINDEX': throw new Error('SVS index, not a tree list');
        case '#TITLE': title = args.join(' '); break;
        case '#FORMAT':
          if (rows.length || args.length !== 1 || !/^[12]$/.test(args[0])) throw new Error('Invalid SVS format');
          extended = args[0] === '2';
          break;
        case '#UNITS':
          units = args.join(' ').toUpperCase();
          if (rows.length || !['ENGLISH', 'METRIC'].includes(units)) throw new Error('Invalid SVS units');
          length = units === 'METRIC' ? ' (m)' : ' (ft)';
          diameter = units === 'METRIC' ? ' (cm)' : ' (in)';
          break;
        case '#PLOTORIGIN': origin = values(2); break;
        case '#PLOTSIZE':
          size = values(2);
          if (size.some(v => v <= 0)) throw new Error('Invalid SVS plot size');
          break;
        case '#CIRCLE': case '#LINE': case '#RECTANGLE': {
          if (++drawings > 512) throw new Error('Too many SVS drawings');
          const [x, y, u, v] = values(command === '#CIRCLE' ? 3 : 4, true);
          if (command === '#CIRCLE' && u <= 0) throw new Error('Invalid SVS circle');
          const path = command === '#CIRCLE' ? crown(x, y, u, u, u, u) :
            command === '#LINE' ? [[x, y], [u, v]] : rectangle(x, y, u, v);
          features.push({ type: 'line', coords: [path], color: '#958978' });
          break;
        }
        case '#ROUNDPLOT': case '#R6CVSPLOT': specialPlot = true; omitted.add('special plot boundary'); break;
        case '#TREEFORM': case '#GROUNDFILE': case '#PALETTE': omitted.add('external resources'); break;
        default: omitted.add('other commands');
      }
      continue;
    }

    if (rows.length >= 12000) throw new Error('Too many SVS plants');
    const code = line.slice(0, 15).trimEnd(), fields = line.slice(15).trim().split(/\s+/);
    if (!/^[\w.-]+$/.test(code) || fields.length !== (extended ? 22 : 20)) throw new Error('Invalid SVS plant record');
    const id = extended ? fields.shift()! : null;
    if (id !== null && !/^[\w.-]{1,15}$/.test(id)) throw new Error('Invalid SVS plant identifier');
    const numbers = fields.map(decimal);
    const lean = extended ? numbers.splice(5, 1)[0] : null;
    const [plant, cls, status, dbh, height, angle, tip, n, nr, e, er, s, sr, w, wr, expansion, mark, x, y, z] = numbers;
    if (![plant, cls, status, mark].every(Number.isInteger) || plant < 0 || plant > 32768 || cls < 0 || cls > 32768 ||
        ![0, 1, 2, 3, 10, 11, 12, 13].includes(status) || mark < 0 || mark > 255 ||
        Math.min(dbh, height, tip, n, e, s, w, expansion) < 0 || [nr, er, sr, wr].some(v => v < 0 || v > 1) ||
        angle < 0 || angle > 360 || (lean !== null && (lean < 0 || lean > 180))) throw new Error('Invalid SVS plant dimensions or codes');

    const state = status % 10, name = id === null ? code : code + ' · ' + id;
    if (!species.has(code)) species.set(code, palette[species.size % palette.length]);
    const color = state === 1 ? species.get(code) : '#946147';
    const props = { Status: statusNames[state], ['Height' + length]: height, ['DBH' + diameter]: dbh,
      Species: code, ID: id, X: x, Y: y, Elevation: z, 'Marking bits': mark };
    features.push({ type: 'point', name, props, color, coords: [[[x, y]]] });
    if (state === 1 && n + s > 0 && e + w > 0) {
      if (lean) omitted.add('crowns of leaning trees');
      else {
        features.push({ type: 'polygon', color, props: { ...props, Plant: name }, coords: [crown(x, y, n, e, s, w)] });
        crowns++;
      }
    } else if ((state === 0 || state === 3) && height > 0) {
      const a = angle * Math.PI / 180;
      features.push({ type: 'line', color, props: { ...props, Plant: name },
        coords: [[[x, y], [x + height * Math.sin(a), y + height * Math.cos(a)]]] });
    }
    rows.push([code, id, statusNames[state], x, y, z, height, dbh, n, e, s, w, nr, er, sr, wr,
      lean, angle, tip, plant, cls, status, expansion, mark]);
  }
  if (!rows.length) throw new Error('No SVS plant records');
  if (size && !specialPlot) {
    if (!origin) omitted.add('boundary without a plot origin');
    else {
      const [x, y] = origin;
      features.push({ type: 'line', color: '#687381', coords: [rectangle(x, y, x + size[0], y + size[1])] });
    }
  }
  const labels = ['Species', 'ID', 'State', ...['X', 'Y', 'Elevation', 'Height'].map(k => k + length), 'DBH' + diameter,
    ...['N', 'E', 'S', 'W'].map(k => 'Radius ' + k + length), 'Ratio N', 'Ratio E', 'Ratio S', 'Ratio W',
    'Lean (°)', 'Felling (°)', 'End diameter' + diameter, 'Plant class', 'Crown class', 'Status', 'Expansion', 'Marking bits'];
  return {
    view: { kind: 'map', projected: true, features },
    also: [{ name: 'Tree list', view: { kind: 'table', sheets: [{ name: 'Plants', header: true, rows: [labels, ...rows] }] } }],
    facts: { Title: title, Format: extended ? 'Extended SVS' : 'Original SVS', Units: units || 'Unspecified',
      Plants: rows.length, Species: species.size, Crowns: crowns, 'Crown outlines': crowns ? 'Interpolated from four radii' : undefined,
      Omitted: omitted.size ? [...omitted].join(', ') : undefined },
  };
};
export default open;
