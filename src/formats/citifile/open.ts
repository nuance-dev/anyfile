// Keysight CITIfile frequency sweeps. Each DATA declaration owns one whole BEGIN…END array.
import type { Cell, Open, View } from '../../core/types.ts';

const limit = 250_000;
// Keep near-identical values from producing sub-ULP tick steps. The table keeps the input precision.
const plotted = (n: number) => Number(n.toPrecision(12));

function scalar(s: string) {
  if (s.length > 64 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) throw new Error('Invalid CITIfile number.');
  const n = Number(s);
  if (Math.abs(n) > 1e100 || (n !== 0 && Math.abs(n) < 1e-100) || (!n && /[1-9]/.test(s.split(/e/i)[0])))
    throw new Error('CITIfile value out of range.');
  return n;
}

function frequency(s: string) {
  const f = scalar(s);
  if (f < 0) throw new Error('Negative frequency.');
  return f;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('This CITIfile is too large.');
  const lines = new TextDecoder().decode(bytes).matchAll(/[^\r\n]+/g);
  function next(): string {
    for (const [raw] of lines) {
      if (raw.length > 4096) throw new Error('CITIfile line too long.');
      const s = raw.trim();
      if (s && !/^(?:[!#]|COMMENT\b)/i.test(s)) return s;
    }
    return '';
  }
  function expect(keyword: string) {
    if (next().toUpperCase() !== keyword) throw new Error('Expected ' + keyword + ' in CITIfile.');
  }

  const magnitude: Extract<View, { kind: 'chart' }>['series'] = [], phase: typeof magnitude = [];
  const table: Extract<View, { kind: 'table' }> = { kind: 'table', sheets: [] };
  let header = next(), points = 0, pairs = 0, zeros = 0, indexed = false;
  let lo = Infinity, hi = -Infinity, longest = 0;
  do {
    if (!/^CITIFILE\s+A\.01\.0[01]$/i.test(header)) throw new Error('Expected a CITIfile A.01.00 or A.01.01 package.');
    let count = 0, label = '', line = next();
    const data: { name: string; format: string }[] = [];
    function trace(line: string) {
      const m = /^DATA\s+([A-Z]\w{0,15}(?:\[\d{1,4}(?:,\s*\d{1,4})?\])?)\s+(RI|MAGANGLE|DBANGLE)$/i.exec(line);
      if (!m) return false;
      if (magnitude.length + data.length >= 64) throw new Error('Too many CITIfile traces.');
      pairs += count;
      if (pairs > limit) throw new Error('Oversized CITIfile sweep.');
      data.push({ name: m[1].replace(/\s/g, '').toUpperCase(), format: m[2].toUpperCase() });
      return true;
    }
    while (line && !/^(?:VAR_LIST_BEGIN|SEG_LIST_BEGIN|BEGIN)$/i.test(line)) {
      const variable = /^VAR\s+FREQ\s+MAG\s+(\d+)$/i.exec(line);
      if (variable && !count) {
        count = Number(variable[1]);
        if (count < 1 || count > limit) throw new Error('Invalid CITIfile point count.');
      } else if (trace(line)) {
        // kept in order
      } else if (/^NAME\s+[\w.-]{1,64}$/i.test(line)) label = line.split(/\s+/)[1];
      else if (!/^CONSTANT\s/i.test(line)) throw new Error('Only CITIfile S-parameter frequency sweeps are supported.');
      line = next();
    }
    if (!line || !count) throw new Error('Incomplete CITIfile sweep.');
    const x = new Float64Array(count);
    const byPoint = line.toUpperCase() === 'BEGIN';
    if (table.sheets.length && indexed !== byPoint) throw new Error('Cannot combine indexed and frequency sweeps.');
    indexed = byPoint;
    if (indexed) {
      // The minimal package has no stimulus values. Never label sample numbers as hertz.
      for (let i = 0; i < count; i++) x[i] = i + 1;
    } else if (line.toUpperCase() === 'VAR_LIST_BEGIN') {
      for (let i = 0; i < count; i++) x[i] = frequency(next());
      expect('VAR_LIST_END');
    } else {
      const seg = next().split(/\s+/);
      if (seg.length !== 4 || seg[0].toUpperCase() !== 'SEG' || !/^\d+$/.test(seg[3]) || Number(seg[3]) !== count)
        throw new Error('Invalid CITIfile linear segment.');
      const a = frequency(seg[1]), b = frequency(seg[2]);
      if (count === 1 && a !== b) throw new Error('Ambiguous single frequency.');
      for (let i = 0; i < count; i++) x[i] = i === count - 1 ? b : a + (b - a) * i / (count - 1);
      expect('SEG_LIST_END');
    }

    // Some programs name each trace right before its numbers, after the frequencies.
    const apart = !data.length;
    if (apart && !trace(next())) throw new Error('No CITIfile traces.');

    const axis = indexed ? 'Point' : 'Frequency (Hz)';
    const columns: string[] = [axis], rows: Cell[][] = Array.from(x, f => [f]);
    const sweep = table.sheets.length + 1;
    table.sheets.push({ name: label ? sweep + ' · ' + label : 'Sweep ' + sweep, header: true, rows: [columns, ...rows] });
    points += count;
    longest = Math.max(longest, count);
    for (const f of x) { lo = Math.min(lo, f); hi = Math.max(hi, f); }
    if (sweep === 2) {
      for (const s of [...magnitude, ...phase]) s.name = '1 · ' + s.name;
    }
    for (const [j, { name, format }] of data.entries()) {
      if (j || !indexed) expect('BEGIN');
      const db = new Float64Array(count), angle = new Float64Array(count);
      columns.push(...(format === 'RI' ? ['Re', 'Im'] : [format === 'DBANGLE' ? 'dB' : 'Magnitude', 'Phase (°)']).map(c => name + ' ' + c));
      for (let i = 0; i < count; i++) {
        const pair = next().split(',');
        if (pair.length !== 2) throw new Error('Expected a CITIfile data pair.');
        const a = scalar(pair[0].trim()), b = scalar(pair[1].trim());
        rows[i].push(a, b);
        const r = format === 'RI' ? Math.hypot(a, b) : a;
        if (format === 'MAGANGLE' && r < 0) throw new Error('Negative linear magnitude.');
        if (format !== 'DBANGLE' && r === 0) {
          db[i] = angle[i] = NaN;
          zeros++;
        } else {
          db[i] = plotted(format === 'DBANGLE' ? a : 20 * Math.log10(r));
          angle[i] = plotted(format === 'RI' ? Math.atan2(b, a) * 180 / Math.PI : b);
        }
      }
      expect('END');
      const title = sweep === 1 ? name : sweep + ' · ' + name;
      magnitude.push({ name: title, x, y: db });
      phase.push({ name: title, x, y: angle });
      if (j < data.length - 1) continue;
      header = next();
      if (apart) trace(header);
    }
  } while (header);

  // Even at maximum zoom, a tick must be distinguishable from the next one.
  const narrow = hi > lo && hi - lo < hi * Number.EPSILON * Math.max(longest, 16) * 16;
  const facts = { Sweeps: table.sheets.length, Points: points, Traces: magnitude.length,
    Axis: indexed ? 'No frequency list supplied. Showing point numbers.' : undefined,
    Plot: narrow ? 'Frequency span too small to plot reliably.' : undefined,
    Zeros: zeros ? 'Zero magnitudes have no finite dB or phase. See the original pairs.' : undefined };
  if (lo === hi || narrow || zeros === pairs) return { view: table, facts };
  const x = indexed ? 'Point' : 'Frequency (Hz)';
  return { view: { kind: 'chart', series: magnitude, x, y: 'Magnitude (dB)' }, facts, also: [
    { name: 'Phase', view: { kind: 'chart', series: phase, x, y: 'Phase (°)' } },
    { name: 'Data pairs', view: table },
  ] };
};

export default open;
