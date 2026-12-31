import type { Cell, Open } from '../../core/types.ts';

type Sample = { time: number; total: number; values: Map<string, number> };

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Heap profile too large');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\n', 350001);
  if (lines.length > 350000) throw new Error('Too many heap profile lines');
  const [job, date, timeUnit, valueUnit] = ['JOB', 'DATE', 'SAMPLE_UNIT', 'VALUE_UNIT'].map((key, i) => {
    const field = /^(\w+)[ \t]+"(.*)"$/.exec(lines[i]?.trim());
    if (!field || field[1] !== key || field[2].length > (i < 2 ? 8192 : 64)) throw new Error('Invalid heap profile header');
    return field[2];
  });

  const samples: Sample[] = [], marks: Cell[][] = [], peaks = new Map<string, number>();
  let current: Sample | undefined, entries = 0, peak = 0;
  for (let i = 4; i < lines.length; i++) {
    if (lines[i].length > 4096) throw new Error('Heap profile line too long');
    const line = lines[i].trim();
    if (!line) continue;
    const marker = /^(BEGIN_SAMPLE|END_SAMPLE|MARK)[ \t]+(.+)$/.exec(line);
    if (marker) {
      if (!/^\d{1,12}(?:\.\d{1,9})?$/.test(marker[2])) throw new Error('Invalid sample time');
      const time = Number(marker[2]);
      if (marker[1] === 'END_SAMPLE') {
        if (!current || time !== current.time) throw new Error('Mismatched heap sample');
        for (const [name, value] of current.values) peaks.set(name, Math.max(peaks.get(name) ?? 0, value));
        if (peaks.size > 50000) throw new Error('Too many heap categories');
        peak = Math.max(peak, current.total);
        samples.push(current);
        current = undefined;
      } else if (current) throw new Error('Missing end of heap sample');
      else if (marker[1] === 'MARK') {
        if (marks.length >= 50000) throw new Error('Too many heap marks');
        marks.push([time]);
      } else {
        if (samples.length >= 50000 || time < (samples.at(-1)?.time ?? 0)) throw new Error('Invalid heap sample sequence');
        current = { time, total: 0, values: new Map() };
      }
      continue;
    }

    // Cost centre stacks may contain spaces. Only the final field is the size.
    const split = Math.max(line.lastIndexOf(' '), line.lastIndexOf('\t'));
    const name = line.slice(0, split).trimEnd(), raw = line.slice(split + 1);
    if (!current || split < 1 || !/^\d+$/.test(raw) || ++entries > 200000) throw new Error('Invalid heap entry');
    const value = Number(raw);
    current.total += value;
    // Leave headroom for fractional chart ticks between adjacent integer totals.
    if (current.total > 2 ** 48) throw new Error('Heap size out of range');
    current.values.set(name, (current.values.get(name) ?? 0) + value);
  }
  if (!samples.length || !peaks.size) throw new Error('No complete heap data');

  // Keep the chart legible without building a dense sample × category matrix.
  const ranked = [...peaks.keys()].sort((a, b) => peaks.get(b)! - peaks.get(a)!);
  const shown = ranked.slice(0, ranked.length > 7 ? 6 : 7);
  const x = Float64Array.from(samples, s => s.time);
  // Keep tick indices precise even at maximum chart zoom.
  const span = x[x.length - 1] - x[0];
  if (span && x[x.length - 1] * x.length / span > 1e14) throw new Error('Sample times too close together');
  const series = [{ name: 'Total', x, y: Float64Array.from(samples, s => s.total) }];
  for (const name of shown) series.push({ name, x, y: Float64Array.from(samples, s => s.values.get(name) ?? 0) });
  const grouped = ranked.length - shown.length;
  if (grouped) series.push({ name: `Other (${grouped})`, x,
    y: Float64Array.from(samples, s => shown.reduce((left, key) => left - (s.values.get(key) ?? 0), s.total)) });

  const time = `Time (${timeUnit})`, size = `Heap (${valueUnit})`;
  const rows: Cell[][] = [['Sample', time, 'Category', size]];
  samples.forEach((s, i) => {
    for (const [name, value] of s.values) rows.push([i + 1, s.time, name, value]);
  });
  const sheets = [
    { name: 'Totals', header: true, rows: [['Sample', time, size], ...samples.map((s, i) => [i + 1, s.time, s.total])] },
    { name: 'Breakdown', header: true, rows },
  ];
  if (marks.length) sheets.push({ name: 'Marks', header: true, rows: [[time], ...marks] });
  return {
    view: { kind: 'chart', x: time, y: size, series },
    also: [{ name: 'Samples', view: { kind: 'table', sheets } }],
    facts: { Job: job, Date: date, Samples: samples.length, Categories: ranked.length, Peak: `${peak} ${valueUnit}`,
      Note: current ? 'Incomplete final sample omitted' : undefined },
  };
};
export default open;
