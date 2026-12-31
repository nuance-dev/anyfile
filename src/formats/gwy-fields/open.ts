import type { Bytes, Cell, Open, Opened, Page, View } from '../../core/types.ts';
import { viridis } from '../arrays/colour.ts';
import meta from './meta.ts';

function header(b: Bytes, id: string, alignment: number) {
  const end = b.subarray(0, 65536).indexOf(0);
  if (end < 1 || b[end - 1] !== 10) throw new Error('Missing or oversized field header');
  // Even a header already aligned to a word needs a full word of padding.
  const start = end + alignment - end % alignment;
  if (start >= b.length || b.subarray(end, start).some(x => x)) throw new Error('Invalid field padding');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, end - 1)).split('\n');
  if (lines.shift() !== meta.find(m => m.id === id)?.magic[0].is.slice(1, -1)) throw new Error('Unknown field signature');
  const fields = new Map<string, string>();
  for (const line of lines) {
    const at = line.indexOf('='), key = line.slice(0, at).trim();
    if (at < 1 || !key || fields.has(key)) throw new Error('Invalid field header');
    fields.set(key, line.slice(at + 1).trim());
  }
  const get = (key: string) => fields.get(key) ?? '';
  function count(key: string, max: number) {
    const s = get(key), value = Number(s);
    if (!/^\d+$/.test(s) || value < 1 || value > max) throw new Error('Invalid or oversized ' + key);
    return value;
  }
  function payload(n: number) {
    if (n > 16_777_216 || b.length - start !== n * alignment) throw new Error('Invalid or oversized field data');
    return new DataView(b.buffer, b.byteOffset + start, b.length - start);
  }
  function real(key: string, fallback: number) {
    if (!fields.has(key)) return fallback;
    const s = get(key);
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) || !Number.isFinite(Number(s))) throw new Error('Invalid ' + key);
    return Number(s);
  }
  return { get, count, payload, real };
}

const label = (name: string, unit: string) => unit ? name + ' (' + unit + ')' : name;
const span = (min: number, max: number, unit: string) => [min, max].map(v => +v.toPrecision(7)).join(' … ') + (unit ? ' ' + unit : '');

// Preserve the absolute measurements. No plane subtraction, clipping or line levelling.
function colour(data: Float32Array | Float64Array) {
  let min = Infinity, max = -Infinity, masked = 0;
  for (const v of data) {
    if (!Number.isFinite(v)) { masked++; continue; }
    min = Math.min(min, v); max = Math.max(max, v);
  }
  if (!Number.isFinite(max - min)) throw new Error('No usable field range');
  const rgba = new Uint8Array(4 * data.length);
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) continue;
    const k = 3 * (max === min ? 128 : Math.round(255 * ((data[i] - min) / (max - min))));
    rgba[i * 4] = viridis[k]; rgba[i * 4 + 1] = viridis[k + 1]; rgba[i * 4 + 2] = viridis[k + 2]; rgba[i * 4 + 3] = 255;
  }
  return { rgba, min, max, masked };
}

type Header = ReturnType<typeof header>;
const limit = 20_000;
function points(rows: Cell[][], total: number): View {
  return { kind: 'table', sheets: [{ name: 'Points', header: true, rows, total }] };
}

function simple({ get, count, payload, real }: Header): Opened {
  const w = count('XRes', 16384), h = count('YRes', 16384), input = payload(w * h);
  const x = real('XReal', 1), y = real('YReal', 1);
  const ox = real('XOffset', 0), oy = real('YOffset', 0), xy = get('XYUnits');
  if (!(x > 0 && y > 0) || !Number.isFinite(x + ox) || !Number.isFinite(y + oy)) throw new Error('Invalid field dimensions');
  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = input.getFloat32(4 * i, true);
  const { rgba, min, max, masked } = colour(data), aspect = (x / w) / (y / h);
  const rows: Cell[][] = [[label('X', xy), label('Y', xy), label(get('Title') || 'Z', get('ZUnits'))]];
  for (let i = 0; i < Math.min(data.length, limit); i++) {
    const u = (i % w + .5) / w, v = (Math.floor(i / w) + .5) / h;
    rows.push([ox + u * x, oy + v * y, Number.isFinite(data[i]) ? data[i] : null]);
  }
  const facts = { Table: data.length > limit ? 'First 20,000 pixel centres' : 'Pixel centres', Channel: get('Title') || undefined, X: span(ox, ox + x, xy), Y: span(oy, oy + y, xy),
    Range: span(min, max, get('ZUnits')), Masked: masked || undefined, Display: aspect > .05 && aspect < 20 ? undefined : 'Square pixels' };
  return { view: { kind: 'image', w, h, rgba, aspect: aspect > .05 && aspect < 20 ? aspect : 1 }, facts, also: [{ name: 'Points', view: points(rows, data.length) }] };
}

function xyz({ get, count, payload }: Header): Opened {
  const channels = count('NChannels', 16), n = count('NPoints', 2_000_000), stride = channels + 2;
  const input = payload(n * stride), xy = get('XYUnits');
  const read = (i: number, j: number) => input.getFloat64(8 * (i * stride + j), true);
  const titles = Array.from({ length: channels }, (_, i) => label(get('Title' + (i + 1)) || 'Z' + (i + 1), get('ZUnits' + (i + 1))));
  const rows: Cell[][] = [[label('X', xy), label('Y', xy), ...titles]];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = read(i, 0), y = read(i, 1);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    if (i < limit) {
      const row = Array.from({ length: stride }, (_, j) => read(i, j));
      if (!row.every(Number.isFinite)) throw new Error('Invalid point value');
      rows.push(row);
    }
  }
  const dx = x1 - x0, dy = y1 - y0;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('Invalid point coordinates');
  const table = points(rows, n);
  const facts: NonNullable<Opened['facts']> = { Points: n, Channels: channels, X: span(x0, x1, xy), Y: span(y0, y1, xy),
    Table: n > limit ? 'First 20,000 points' : undefined };
  if (!dx || !dy || dx / dy < .01 || dx / dy > 100) {
    facts.Display = 'Points only for a narrow or one-dimensional scan';
    return { view: table, facts };
  }

  // XYZ points are unordered. Bin by position, averaging coincident readings and leaving empty bins clear.
  const side = Math.ceil(Math.sqrt(n)), size = (key: string, extent: number) => get(key) ? count(key, 4096) : Math.max(2, Math.round(side * (extent / Math.max(dx, dy))));
  const w = size('XRes', dx), h = size('YRes', dy);
  if (w * h * channels > 8_388_608) throw new Error('Field grid too large');
  const aspect = w > 1 && h > 1 ? (dx / dy) * (w / (w - 1)) * ((h - 1) / h) : w / h;
  const bins = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = Math.round((read(i, 0) - x0) / dx * (w - 1)), y = Math.round((read(i, 1) - y0) / dy * (h - 1));
    bins[i] = y * w + x;
  }
  facts.Display = w + ' × ' + h + ' bin means, Y increases downwards';
  const pages: Page[] = [], values = new Float64Array(w * h), counts = new Uint32Array(w * h);
  for (let c = 0; c < channels; c++) {
    values.fill(0); counts.fill(0);
    for (let i = 0; i < n; i++) {
      const v = read(i, c + 2), bin = bins[i];
      if (!Number.isFinite(v)) throw new Error('Invalid channel value');
      values[bin] += (v - values[bin]) / ++counts[bin];
      if (!Number.isFinite(values[bin])) throw new Error('Channel values out of range');
    }
    for (let i = 0; i < values.length; i++) if (!counts[i]) values[i] = NaN;
    const { rgba, min, max } = colour(values);
    facts['Z' + (c + 1)] = titles[c] + ' · ' + span(min, max, '');
    pages.push({ name: titles[c], w: 800, h: 800 / aspect, image: { w, h, rgba } });
  }
  return { view: { kind: 'pages', pages }, facts, also: [{ name: 'Points', view: table }] };
}

const open: Open = (id, { bytes }) => id === 'gxyzf' ? xyz(header(bytes, id, 8)) : simple(header(bytes, id, 4));
export default open;
