import type { Cell, Open, View } from '../../core/types.ts';

function quantity(code: string) {
  const layer = /^SW([1-9]|1\d|20)D$/.exec(code);
  if (layer) return `Soil water, layer ${layer[1]} (cm³/cm³)`;
  switch (code) {
    case 'LAID': return 'Leaf area index';
    case 'CWAD': return 'Aboveground dry mass (kg/ha)';
    case 'GWAD': return 'Grain dry mass (kg/ha)';
    case 'LWAD': return 'Leaf dry mass (kg/ha)';
    case 'CHTD': return 'Canopy height (m)';
    default: return code;
  }
}

function observationDate(raw: string) {
  if (!/^\d{5}$/.test(raw)) throw new Error('Expected a YYDDD date');
  const yy = Number(raw.slice(0, 2)), day = Number(raw.slice(2));
  const year = yy <= 35 ? 2000 + yy : 1900 + yy;
  const date = new Date(Date.UTC(year, 0, day));
  if (date.getUTCFullYear() !== year) throw new Error('Invalid day of year');
  return date;
}

interface Reading { date: Date; raw: string; values: (number | null)[] }

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('FileT exceeds 2 MiB');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const groups = new Map<number, Reading[]>();
  let experiment = '', codes: string[] = [], ends: number[] = [];
  let count = 0, missing = 0, first = Infinity, observations = 0;
  for (const [i, line] of text.split(/\r\n?|\n/, 30001).entries()) {
    if (i >= 30000 || line.length > 1024) throw new Error('FileT line limit exceeded');
    const s = line.trim();
    if (!s || s.startsWith('!')) continue;
    const invalid = () => new Error(`Invalid FileT record on line ${i + 1}`);
    if (/[\x00-\x1f\x7f]/.test(line)) throw invalid();
    if (!experiment) {
      const title = /^\*EXP\. *DATA *\(T\) *: *(.+)$/i.exec(s);
      if (!title) throw invalid();
      experiment = title[1];
      continue;
    }
    if (s.startsWith('@')) {
      if (!/^@ *TRNO +DATE +/i.test(s) || s.includes('@', 1)) throw invalid();
      const fields = [...line.toUpperCase().matchAll(/[^ @]+/g)];
      const names = fields.slice(2).map(m => m[0]);
      if (!names.length || names.length > 48 || names.some(n => !/^[A-Z][A-Z0-9#%_]{0,11}$/.test(n)) ||
          new Set(['TRNO', 'DATE', ...names]).size !== fields.length ||
          (codes.length && codes.join() !== names.join())) throw invalid();
      codes = names;
      ends = fields.map(m => m.index + m[0].length);
      continue;
    }
    if (!codes.length || ++count > 12000 || count * codes.length > 200000) throw invalid();
    // The code ends mark the right edges of fields. Full-width numbers
    // can touch, and a blank interior field must not shift later readings.
    const fixed = line.trimEnd().length === ends.at(-1) && ends[1] - ends[0] >= 6;
    const loose = s.split(/ +/);   // touching numbers and blanks can only lower the count
    const cells = fixed && loose.length !== ends.length
      ? ends.map((end, j) => line.slice(ends[j - 1] ?? 0, end).trim()) : loose;
    if (cells.length !== ends.length || !/^\d{1,5}$/.test(cells[0]) || !Number(cells[0])) throw invalid();
    const treatment = Number(cells[0]), raw = cells[1], date = observationDate(raw);
    first = Math.min(first, date.getTime());
    const values = cells.slice(2).map(cell => {
      if (cell && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(cell)) throw invalid();
      const value = Number(cell);
      if (!cell || value === -99) { missing++; return null; }
      if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw invalid();
      observations++;
      return value;
    });
    if (!groups.has(treatment)) groups.set(treatment, []);
    if (groups.size > 128) throw new Error('Too many FileT treatments');
    groups.get(treatment)!.push({ date, raw, values });
  }
  if (!observations) throw new Error('No FileT measurements');

  const rows: Cell[][] = [['Treatment', 'YYDDD', 'Date', 'Day', ...codes]];
  const elapsed = (r: Reading) => (r.date.getTime() - first) / 86400000;
  const treatments = [...groups].sort(([a], [b]) => a - b);
  let repeated = false;
  for (const [id, readings] of treatments) {
    readings.sort((a, b) => a.date.getTime() - b.date.getTime());
    for (const [i, r] of readings.entries()) {
      if (r.raw === readings[i - 1]?.raw) repeated = true;
      rows.push([id, r.raw, r.date.toISOString().slice(0, 10), elapsed(r), ...r.values]);
    }
  }
  const facts = {
    Experiment: experiment, Treatments: groups.size, Records: count, Measurements: observations, Missing: missing,
    'Two-digit years': '1936–2035', Charts: repeated ? 'Table only — repeated dates within a treatment' : undefined,
  };
  const table: View = { kind: 'table', sheets: [{ name: 'Observations', rows, header: true }] };
  // Keep replicates intact. Never connect separate plots or average them.
  const charts: { name: string; view: View }[] = [];
  if (!repeated) for (const [j, code] of codes.entries()) {
    const series = treatments.filter(([, rs]) => rs.some(r => r.values[j] !== null)).map(([id, rs]) => ({
      name: `Treatment ${id}`, x: Float64Array.from(rs, elapsed),
      y: Float64Array.from(rs, r => r.values[j] ?? NaN),
    }));
    if (!series.some(s => s.y.filter(Number.isFinite).length >= 2)) continue;
    const x = `Days since ${new Date(first).toISOString().slice(0, 10)} (d)`;
    const label = quantity(code);
    const y = (label === code ? label : `${code} · ${label}`) + (series.length === 1 ? ` · ${series[0].name}` : '');
    const name = label.split(' (')[0].replace('Soil water, layer ', 'Layer ');
    charts.push({ name, view: { kind: 'chart', series, x, y } });
  }
  if (!charts.length) return { view: table, facts };
  return { view: charts[0].view, also: [{ name: 'Observations', view: table }, ...charts.slice(1)], facts };
};
export default open;
