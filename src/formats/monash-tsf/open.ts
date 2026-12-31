import { decodeText } from '../../core/bytes.ts';
import type { Cell, Open, View } from '../../core/types.ts';

function numeric(s: string) {
  if (s.length > 128 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !Number.isFinite(+s)) throw new Error('Invalid TSF number');
  return +s;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('TSF file too large');
  const attributes: { name: string; type: string }[] = [];
  const series: { fields: Cell[]; values: (number | '?')[] }[] = [];
  const facts: Record<string, string | number> = {};
  let data = false, longest = 0, missing = 0;
  for (const [raw] of decodeText(bytes).matchAll(/[^\r\n]+/g)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (!data) {
      if (line.length > 4096) throw new Error('TSF header line too long');
      const [tag, value, type, extra] = line.split(/\s+/);
      switch (tag.toLowerCase()) {
        case '@attribute':
          if (!type || extra || !/^(string|numeric|date)$/i.test(type) || attributes.length >= 64) throw new Error('Invalid TSF attribute');
          attributes.push({ name: value, type: type.toLowerCase() });
          break;
        case '@relation': facts.Relation = line.slice(tag.length).trim(); break;
        case '@frequency':
          if (!value || type) throw new Error('Invalid TSF frequency');
          facts.Frequency = value;
          break;
        case '@horizon':
          if (!value || type || !/^\d+$/.test(value) || !Number.isSafeInteger(+value)) throw new Error('Invalid TSF horizon');
          facts.Horizon = +value;
          break;
        case '@missing': case '@equallength':
          if (type || !/^(true|false)$/i.test(value)) throw new Error('Invalid TSF flag');
          break;
        case '@data':
          if (value || !attributes.length) throw new Error('Invalid TSF data header');
          data = true;
          break;
        default: throw new Error('Unknown TSF header');
      }
      continue;
    }
    const parts = line.split(':', attributes.length + 2);
    if (parts.length !== attributes.length + 1) throw new Error('Wrong number of TSF attributes');
    const fields = attributes.map(({ type }, i) => {
      const s = parts[i].trim();
      if (!s || s.length > 4096) throw new Error('Invalid TSF field');
      return type === 'numeric' ? numeric(s) : s;
    });
    // Bound the rectangular table even for very uneven series lengths.
    const samples = parts[attributes.length].split(',', 250001);
    longest = Math.max(longest, samples.length);
    if (series.length >= 4096 || longest > 250000 || longest * (series.length + 1) > 2000000) throw new Error('TSF table too large');
    const values = samples.map(v => {
      const s = v.trim();
      if (s === '?') { missing++; return '?'; }
      return numeric(s);
    });
    series.push({ fields, values });
  }
  if (!series.length) throw new Error('No TSF series');

  // Steps are relative to each series' own start. Blank cells follow its end, '?' is a missing reading.
  const key = attributes.findIndex(a => a.name.toLowerCase() === 'series_name');
  const labels = series.map(({ fields }) => String(fields[key]));
  const named = key >= 0 && new Set(labels).size === labels.length;
  const names = named ? labels : series.map((_, i) => `Series ${i + 1}`);
  const rows: Cell[][] = [['Step', ...names]];
  for (let i = 0; i < longest; i++) rows.push([i + 1, ...series.map(s => s.values[i] ?? null)]);
  const details: Cell[][] = [[...attributes.map(a => a.name), 'Steps']];
  series.forEach(s => details.push([...s.fields, s.values.length]));
  if (!named) details.forEach((row, i) => row.unshift(i ? names[i - 1] : 'Column'));
  const view: View = { kind: 'table', sheets: [
    { name: 'Observations', header: true, rows },
    { name: 'Series', header: true, rows: details },
  ] };
  const also: { name: string; view: View }[] = [];
  if (series.length <= 8 && !missing && longest > 1) {
    const x = Float64Array.from({ length: longest }, (_, i) => i + 1);
    also.push({ name: 'Chart', view: { kind: 'chart', x: 'Step', series: series.map(({ values }, i) => ({
      name: names[i], x: x.subarray(0, values.length), y: Float64Array.from(values, Number),
    })) } });
  }
  return { view, also, facts: { ...facts, Series: series.length, 'Missing readings': missing } };
};
export default open;
