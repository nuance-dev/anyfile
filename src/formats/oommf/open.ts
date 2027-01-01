import type { Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

// NIST OOMMF User's Guide, Vector Field File Format. OVF 1 stores triples
// in network order. OVF 2 changes both the dimension and the byte order.
function number(s: string) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) || !Number.isFinite(+s))
    throw new Error('Invalid OVF number.');
  return +s;
}

const fmt = (n: number) => String(+n.toPrecision(5));
const label = (s: string) => esc(s.length > 48 ? s.slice(0, 47) + '…' : s);

// An irregular mesh lists every point with its place. Those that turn out to sit on a grid draw like one.
function regular(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('OVF file too large.');
  const rows: number[][] = [], head: string[] = [];
  for (const [raw] of new TextDecoder().decode(bytes).matchAll(/[^\r\n]+/g)) {
    const s = raw.split('##', 1)[0].trim();
    if (/^#\s*(title|meshunit|valueunit)\s*:/i.test(s)) head.push(s);
    if (!s || s[0] === '#') continue;
    const row = s.split(/\s+/).map(number);
    if (row.length !== 6 || rows.length >= 400_000) throw new Error('Invalid OVF points.');
    rows.push(row);
  }
  const at = [0, 1, 2].map(a => [...new Set(rows.map(r => r[a]))].sort((p, q) => p - q));
  const step = at.map(v => v.length > 1 ? (v[v.length - 1] - v[0]) / (v.length - 1) : 1);
  const even = at.every((v, a) => v.every((x, i) => Math.abs(x - v[0] - i * step[a]) <= Math.abs(step[a]) * 1e-3));
  if (!rows.length || !even || at[0].length * at[1].length * at[2].length !== rows.length) throw new Error('These OVF points are not on a grid.');
  const values: string[] = Array(rows.length);
  for (const r of rows) {
    const [i, j, k] = [0, 1, 2].map(a => Math.round((r[a] - at[a][0]) / step[a]));
    values[(k * at[1].length + j) * at[0].length + i] = r.slice(3).join(' ');
  }
  for (const v of ['valuemultiplier', 'valueunit', 'meshunit']) if (!head.some(h => h.toLowerCase().includes(v))) head.push(`# ${v}: ${v === 'valuemultiplier' ? 1 : '-'}`);
  const grid = ['x', 'y', 'z'].flatMap((a, i) => [`# ${a}nodes: ${at[i].length}`, `# ${a}base: ${at[i][0]}`, `# ${a}stepsize: ${step[i]}`]);
  return new TextEncoder().encode(['# OOMMF: rectangular mesh v1.0', '# Segment count: 1', '# Begin: Segment', '# Begin: Header', ...head, ...grid,
    '# End: Header', '# Begin: Data Text', ...values, '# End: Data Text', '# End: Segment', ''].join('\n'));
}

const open: Open = (id, input) => {
  const { bytes } = input;
  if (/^# oommf: irregular mesh v\d/i.test(new TextDecoder().decode(bytes.subarray(0, 64)))) return open(id, { ...input, bytes: regular(bytes) });
  if (bytes.length > 128 * 1024 * 1024) throw new Error('OVF file too large.');
  let pos = 0, lines = 0;
  const decoder = new TextDecoder();
  function line() {
    if (++lines > 8_100_000) throw new Error('Too many OVF lines.');
    if (pos >= bytes.length) throw new Error('Incomplete OVF file.');
    let end = bytes.indexOf(10, pos);
    if (end < 0) end = bytes.length;
    if (end - pos > 1024 * 1024) throw new Error('OVF line too long.');
    const s = decoder.decode(bytes.subarray(pos, end));
    pos = end + 1;
    return s.split('##', 1)[0].trim();
  }
  const signature = line().toLowerCase(), v2 = signature === '# oommf ovf 2.0';
  if (!v2 && !/^# oommf: rectangular mesh v(0\.99|1\.0)$/.test(signature)) throw new Error('Expected a rectangular OVF field.');
  function record() {
    let s;
    do { s = line(); } while (!s || s === '#' || s[0] === '#' && !s.includes(':'));   // a line with no field is a remark
    const i = s.indexOf(':');
    if (s[0] !== '#' || i < 2 || s.length > 65536) throw new Error('Invalid OVF record.');
    return [s.slice(1, i).replace(/\s/g, '').toLowerCase(), s.slice(i + 1).trim()];
  }
  function expect(key: string, value: string) {
    const [k, v] = record();
    if (k !== key || v.toLowerCase().replace(/\s+/g, ' ') !== value) throw new Error(`Expected OVF ${key} ${value}.`);
  }
  const [first, segments] = record();
  if (first !== 'segmentcount' || !/^0*[1-9]\d*$/.test(segments)) throw new Error('Expected OVF segment count.');
  expect('begin', 'segment');
  expect('begin', 'header');
  const header = new Map<string, string>();
  for (;;) {
    if (pos > 1024 * 1024) throw new Error('OVF header too large.');
    const [key, value] = record();
    if (key === 'end' && value.toLowerCase() === 'header') break;
    if (key === 'desc') continue;
    if (header.has(key)) throw new Error('Repeated OVF header field.');
    header.set(key, value);
  }
  const get = (key: string) => header.get(key) ?? '';
  // Version 1 says it in the first line, and files often leave it out here.
  if ((get('meshtype') || (v2 ? '' : 'rectangular')).toLowerCase() !== 'rectangular') throw new Error('Only rectangular OVF grids are supported.');
  const axes = ['x', 'y', 'z'];
  const [nx, ny, nz] = axes.map(a => number(get(a + 'nodes')));
  const [dx, dy, dz] = axes.map(a => number(get(a + 'stepsize')));
  const [x0, y0, z0] = axes.map(a => number(get(a + 'base')));
  const dim = v2 ? number(get('valuedim')) : 3, vector = dim === 3;
  if (!vector && dim !== 1) throw new Error('Only scalar and three-component OVF fields are supported.');
  const scale = v2 ? 1 : number(get('valuemultiplier')), count = nx * ny * nz * dim;
  if (![nx, ny, nz].every(n => Number.isSafeInteger(n) && n > 0) || nz > 4096 || count > 8_000_000 ||
      ![dx, dy, dz].every(d => d !== 0) || ![x0 + nx * dx, y0 + ny * dy, z0 + nz * dz].every(Number.isFinite))
    throw new Error('Invalid or oversized OVF grid.');

  const [key, data] = record(), mode = data.toLowerCase().replace(/\s+/g, ' ');
  if (key !== 'begin' || !/^data (text|binary [48])$/.test(mode)) throw new Error('Expected OVF data.');
  const width = mode === 'data text' ? 0 : mode.endsWith('4') ? 4 : 8;
  if (bytes.length - pos < (width ? (count + 1) * width : count * 2 - 1)) throw new Error('Truncated OVF data.');
  const values = new Float64Array(count);
  let used = 0, low = Infinity, high = -Infinity, peak = 0;
  function add(raw: number) {
    const value = raw * scale;
    if (!Number.isFinite(value) || used >= count) throw new Error('Invalid OVF data.');
    values[used++] = value;
    if (used % dim === 0) {
      low = Math.min(low, value); high = Math.max(high, value);
      if (vector) peak = Math.max(peak, Math.hypot(values[used - 3], values[used - 2]));
    }
  }
  if (width) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const read = () => {
      const n = width === 4 ? view.getFloat32(pos, v2) : view.getFloat64(pos, v2);
      pos += width;
      return n;
    };
    if (read() !== (width === 4 ? 1234567 : 123456789012345)) throw new Error('Invalid OVF binary check value.');
    while (used < count) add(read());
    if (bytes[pos] === 13) pos++;
    if (bytes[pos++] !== 10) throw new Error('Missing OVF binary terminator.');
  } else {
    while (used < count) {
      const s = line();
      if (!s || s === '#') continue;
      for (const token of s.matchAll(/\S+/g)) add(number(token[0]));
    }
  }
  expect('end', mode);
  expect('end', 'segment');
  if (!Number.isFinite(high - low) || !Number.isFinite(peak)) throw new Error('OVF values out of range.');

  const units = v2 ? get('valueunits').split(/\s+/) : [get('valueunit')];
  const names = get('valuelabels').split(/\s+/);
  const components = names.length === 3 && names.every(s => /^[\w.-]{1,10}$/.test(s)) ? names : ['1', '2', '3'];
  if (units.length > 1 && (units.length !== dim || units.some(u => u !== units[0])))
    throw new Error('The field components need common units.');
  const unit = units[0] === '{}' ? '' : units[0], mesh = get('meshunit');
  const title = get('title') || 'OOMMF field';
  // A single row of points is a line, and reads better as one.
  const line1 = [nx, ny, nz].findIndex(n => n > 1);
  if (line1 >= 0 && [nx, ny, nz].filter(n => n > 1).length === 1) {
    const n = [nx, ny, nz][line1], x = Float64Array.from({ length: n }, (_, i) => [x0, y0, z0][line1] + i * [dx, dy, dz][line1]);
    const series = Array.from({ length: dim }, (_, c) => ({ name: vector ? components[c].replace(/^[123]$/, k => axes[+k - 1]) : get('valuelabels') || 'Value', x, y: Float64Array.from(x, (_, i) => values[i * dim + c]) }));
    return { view: { kind: 'chart', series, x: [axes[line1], mesh && mesh !== '-' ? `(${mesh})` : ''].filter(Boolean).join(' '), y: unit === '-' ? '' : unit }, facts: { Title: title, Points: n } };
  }
  // Draw in physical coordinates, looking down the z axis. Share the scale
  // across slices so equal values stay the same colour as the page changes.
  const aspect = Math.abs((nx * dx) / (ny * dy));
  if (aspect < 1 / 1000 || aspect > 1000) throw new Error('OVF plane too narrow to display.');
  const w = 840, h = 600, pw = Math.min(750, 420 * aspect), ph = pw / aspect, left = (w - pw) / 2, top = 290 - ph / 2;
  const cols = Math.min(nx, 192), rows = Math.min(ny, 192);
  const ax = Math.min(nx, Math.ceil(nx * 22 / pw)), ay = Math.min(ny, Math.ceil(ny * 22 / ph));
  const length = 0.82 * Math.min(ax * pw / nx, ay * ph / ny, 56);
  function colour(i: number) {
    const a = i < 64 ? [29, 76, 150] : [255, 241, 188], b = i < 64 ? [255, 241, 188] : [188, 39, 36];
    return 'rgb(' + a.map((n, k) => Math.round(n + (b[k] - n) * (i < 64 ? i : i - 64) / 64)).join(',') + ')';
  }

  return {
    facts: {
      Version: v2 ? 'OVF 2.0' : 'OVF 1.0', Title: title, Grid: `${nx} × ${ny} × ${nz}`,
      Components: v2 ? get('valuelabels') : 'x y z', Units: unit,
      'First node': `${x0}, ${y0}, ${z0} ${mesh}`, 'Grid steps': `${dx}, ${dy}, ${dz} ${mesh}`,
      'Colour range': `${fmt(low)} to ${fmt(high)} ${unit}`,
      Sampling: nx > cols || ny > rows ? `Colour sampled at ${cols} × ${rows} nodes per layer` : undefined,
      'Arrow stride': vector && (ax > 1 || ay > 1) ? `${ax} × ${ay} nodes` : undefined,
    },
    view: { kind: 'pages', count: nz, size: [w, h] },
    page(z) {
      if (!Number.isInteger(z) || z < 0 || z >= nz) throw new Error('Invalid OVF layer.');
      const index = (x: number, y: number) => dim * ((z * ny + (dy > 0 ? ny - 1 - y : y)) * nx + (dx > 0 ? x : nx - 1 - x));
      // Group cells by colour so a dense grid still makes a small DOM.
      const bins = Array<string>(129).fill('');
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const k = index(Math.floor((i + .5) * nx / cols), Math.floor((j + .5) * ny / rows));
        const t = high === low ? .5 : (values[k + dim - 1] - low) / (high - low);
        bins[Math.round(128 * t)] += `M${i} ${j}h1v1h-1Z`;
      }
      let arrows = '';
      if (vector && peak > 0) {
        for (let y = Math.floor(ay / 2); y < ny; y += ay) for (let x = Math.floor(ax / 2); x < nx; x += ax) {
          const k = index(x, y), u = values[k] / peak * length, v = -values[k + 1] / peak * length;
          if (!u && !v) continue;
          const cx = left + pw * (x + .5) / nx, cy = top + ph * (y + .5) / ny;
          const point = (a: number, b = 0) => `${(cx + a * u - b * v).toFixed(2)} ${(cy + a * v + b * u).toFixed(2)}`;
          arrows += `M${point(-.5)}L${point(.5)}M${point(.25, .15)}L${point(.5)}L${point(.25, -.15)}`;
        }
      }
      const field = !vector ? get('valuelabels').replace(/^["{]|["}]$/g, '') :
        !v2 ? 'z component' : components[2] === '3' ? 'Component 3' : components[2];
      const directions = v2 ? `${components[0]} →  ${components[1]} ↑` : 'in xy plane';
      const key = vector ? `Arrows ${directions}  ·  max ${fmt(peak)} ${unit}` : '';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="sans-serif" fill="#1e3043">
        <rect width="100%" height="100%" fill="white"/>
        <text x="36" y="36" font-size="22" font-weight="bold">${label(title)}</text>
        <text x="804" y="36" text-anchor="end" font-size="16">z = ${fmt(z0 + z * dz)} ${label(mesh)}</text>
        <text x="36" y="60" font-size="15">${nx} × ${ny} nodes   ·   x →  y ↑</text>
        <text x="804" y="60" text-anchor="end" font-size="15">${label(key)}</text>
        <g transform="translate(${left} ${top}) scale(${pw / cols} ${ph / rows})" shape-rendering="crispEdges">
          ${bins.map((d, i) => d ? `<path fill="${colour(i)}" d="${d}"/>` : '').join('')}
        </g>
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          ${arrows ? `<path d="${arrows}" stroke="#fff" stroke-width="3.2"/><path d="${arrows}" stroke="#102539" stroke-width="1.7"/>` : ''}
        </g>
        <text x="420" y="532" text-anchor="middle" font-size="16">${label(unit ? field + ' (' + unit + ')' : field)}</text>
        <g shape-rendering="crispEdges">${bins.map((_, i) => `<rect x="${162 + 4 * i}" y="548" width="4" height="12" fill="${colour(low === high ? 64 : i)}"/>`).join('')}</g>
        <g font-size="14"><text x="162" y="581">${fmt(low)}</text><text x="678" y="581" text-anchor="end">${fmt(high)}</text></g>
      </svg>`;
      return { w, h, svg };
    },
  };
};

export default open;
