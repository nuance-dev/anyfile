import type { Cell, Open, View } from '../../core/types.ts';

type Clock = 'interval' | 'daily' | 'monthly' | 'run' | 'annual';
interface Stamp { clock: Clock; x: number; fields: Cell[] }
interface Report { name: string; unit: string; frequency: string; clock: Clock; cumulative: boolean }
interface Curve { name: string; x: number[]; y: number[] }
interface Plot { run: number; title: string; report: Report; curves: Map<number, Curve>; length: number }

function number(s: string) {
  if (!s || s.length > 48 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) || Math.abs(+s) > 1e30) throw Error('Invalid numeric value');
  return +s;
}
function integer(s: string, max: number, min = 1) {
  const v = number(s);
  if (!Number.isInteger(v) || v < min || v > max) throw Error('Invalid report code or date');
  return v;
}
const days = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function minute(s: string) {
  const m = number(s);
  if (m < 0 || m > 60) throw Error('Invalid minute');
  return m;
}

// Hour 1 spans midnight to 01:00. The simulation day, unlike the calendar date,
// stays ordered across New Year and does not repeat at a daylight saving change.
function stamp(clock: Clock, a: string[]): Stamp {
  if (a.length !== { interval: 9, daily: 6, monthly: 3, run: 2, annual: 2 }[clock]) throw Error('Incomplete timestamp');
  const d = integer(a[1], 1000000);
  if (clock === 'annual' || clock === 'run') return { clock, x: d, fields: [null, null] };
  const month = integer(a[2], 12);
  if (clock === 'monthly') return { clock, x: d, fields: [month, null] };
  const day = integer(a[3], days[month]), dst = integer(a[4], 1, 0);
  if (clock === 'daily') return { clock, x: d, fields: [month, day, null, null, null, dst, a[5]] };
  const hour = integer(a[5], 24), start = minute(a[6]), end = minute(a[7]);
  if (end <= start) throw Error('Invalid interval');
  return { clock, x: (d - 1) * 24 + hour - 1 + end / 60, fields: [month, day, hour, start, end, dst, a[8]] };
}

function report(label: string, comment: string): Report {
  const frequency = comment.split('[', 1)[0].trim();
  const f = frequency.toLowerCase().replaceAll(' ', '');
  const clock = f === 'daily' ? 'daily' : f === 'monthly' ? 'monthly' : f === 'runperiod' ? 'run' :
    f === 'annual' ? 'annual' : ['hourly', 'timestep', 'eachcall', 'detailed'].includes(f) ? 'interval' : null;
  const at = label.lastIndexOf('['), units = at >= 0 && label.endsWith(']');
  const name = (units ? label.slice(0, at) : label).trim().replace(',', ' · ');
  if (!clock || !name || name.length > 512) throw Error('Invalid EnergyPlus report definition');
  return { name, unit: units ? label.slice(at + 1, -1) : '', frequency, clock, cumulative: /^Cumulative /i.test(name) };
}

// Summary rows contain two extrema with increasingly precise date fields.
// Leave dates that are implicit in the parent interval empty.
function extremes(time: Stamp, fields: string[]) {
  const { clock } = time;
  const n = clock === 'daily' ? 3 : clock === 'monthly' ? 4 : 5;
  if (fields.length !== 2 * n || clock === 'interval') throw Error('Incomplete extrema');
  const one = (i: number) => {
    const month = n === 5 ? integer(fields[i + 1], 12) : null;
    const day = n >= 4 ? integer(fields[i + n - 3], days[month ?? Number(time.fields[0])]) : null;
    return [number(fields[i]), month, day, integer(fields[i + n - 2], 24), minute(fields[i + n - 1])];
  };
  return [...one(0), ...one(n)];
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw Error('EnergyPlus output exceeds 32 MiB');
  const source = new TextDecoder().decode(bytes);
  if (!/^Program Version,\s*EnergyPlus\b/i.test(source)) throw Error('Expected EnergyPlus output');
  const codes = new Map<number, Clock | 'environment' | Report>(), plots = new Map<string, Plot>();
  const rows: Cell[][] = [['Run', 'Report', 'Reading', 'Unit', 'Frequency', 'End', 'Axis', 'Month', 'Day', 'Hour', 'Start min', 'End min', 'DST', 'Day type', 'Code']];
  const stats: Cell[][] = [['Run', 'Report', 'Unit', 'Frequency', 'End', 'Minimum', 'Min month', 'Min day', 'Min hour', 'Min minute', 'Maximum', 'Max month', 'Max day', 'Max hour', 'Max minute', 'Code']];
  const runs: Cell[][] = [['Run', 'Environment', 'Latitude', 'Longitude', 'Time zone', 'Elevation (m)']];
  let run = 0, time: Stamp | undefined, data = false, done = false, lineCount = 0, curveCount = 0, textBudget = 24000000;
  const axes = { interval: 'h', daily: 'day', monthly: 'day', run: 'day', annual: 'year' };
  for (let start = 0; start < source.length;) {
    let end = source.indexOf('\n', start);
    if (end < 0) end = source.length;
    if (end - start > 2048 || ++lineCount > 600000) throw Error('EnergyPlus record limit exceeded');
    const line = source.slice(start, end).trim();
    start = end + 1;
    if (lineCount === 1 || !line || line.startsWith('!')) continue;
    if (!data && line === 'End of Data Dictionary') { data = true; continue; }
    if (data && line === 'End of Data') { done = true; break; }
    if (!data) {
      const [definition, comment = ''] = line.split('!', 2);
      const match = /^(\d+),\s*(\d+),(.+)$/.exec(definition);
      if (!match || codes.size >= 10000) throw Error('Invalid or oversized dictionary');
      const id = integer(match[1], 2147483647), label = match[3].trim();
      if (codes.has(id)) throw Error('Duplicate report code');
      // Time markers are dictionary entries too. Older writers can use code 6 for a variable.
      codes.set(id, label.startsWith('Environment Title[],') ? 'environment' :
        label.startsWith('Day of Simulation[],') ? 'interval' :
        label.startsWith('Cumulative Day of Simulation[],') ? 'daily' :
        label.startsWith('Cumulative Days of Simulation[],') ? 'monthly' :
        label === 'Cumulative Days of Simulation[]' ? 'run' :
        label === 'Calendar Year of Simulation[]' ? 'annual' : report(label, comment));
      continue;
    }
    const a = line.split(',', 13).map(s => s.trim());
    const id = integer(a[0], 2147483647), def = codes.get(id);
    if (!def || a.length === 13) throw Error('Unknown or malformed EnergyPlus record');
    if (def === 'environment') {
      if (a.length !== 6 || !a[1] || ++run > 512) throw Error('Invalid environment');
      runs.push([run, a[1], ...a.slice(2).map(number)]);
      time = undefined;
      continue;
    }
    if (!run) throw Error('Missing environment');
    if (typeof def === 'string') { time = stamp(def, a); continue; }
    if (!time || def.clock !== time.clock) throw Error('Missing or mismatched timestamp');
    const { name, unit, frequency, clock, cumulative } = def, value = number(a[1]);
    if (frequency.toLowerCase() === 'hourly' && (time.fields[3] !== 0 || time.fields[4] !== 60)) throw Error('Incomplete hour');
    textBudget -= name.length + unit.length + frequency.length + String(time.fields[6] ?? '').length;
    if (rows.length > 200000 || textBudget < 0) throw Error('Too many EnergyPlus readings');
    rows.push([run, name, value, unit, frequency, time.x, axes[clock], ...time.fields, ...Array(7 - time.fields.length).fill(null), id]);
    if (a.length > 2 || (clock !== 'interval' && !cumulative)) {
      stats.push([run, name, unit, frequency, time.x, ...extremes(time, a.slice(2)), id]);
    }

    const key = JSON.stringify([run, frequency, unit, cumulative]);
    let plot = plots.get(key);
    if (!plot) {
      plot = { run, title: runs[run][1] as string, report: def, curves: new Map(), length: 0 };
      plots.set(key, plot);
    }
    let curve = plot.curves.get(id);
    if (!curve) {
      if (++curveCount > 10000) throw Error('Too many EnergyPlus series');
      curve = { name, x: [], y: [] };
      plot.curves.set(id, curve);
    }
    if (curve.x.length && time.x <= curve.x.at(-1)!) throw Error('Repeated or reversed report time');
    curve.x.push(time.x);
    curve.y.push(value);
    plot.length = Math.max(plot.length, curve.x.length);
  }
  if (!plots.size) {
    // A run that stopped early, or a file kept for its list: say which readings it was meant to hold.
    const planned = [...codes].flatMap(([id, c]) => typeof c === 'string' ? [] : [[c.name, c.unit, c.frequency, id]]);
    if (!planned.length) throw Error('Empty EnergyPlus results');
    return { view: { kind: 'table', sheets: [{ name: 'Reports', header: true, rows: [['Report', 'Unit', 'Frequency', 'Code'], ...planned] }] },
      facts: { Reports: planned.length, Readings: 'None in this file' } };
  }

  // Prefer the longest run over short design days. Keep every reading in the table.
  const charts = [...plots.values()].sort((a, b) => b.length - a.length).slice(0, 8).map(p => {
    const { frequency, unit, clock, cumulative } = p.report;
    const series = [...p.curves.values()].slice(0, 8).map(c => ({ name: c.name, x: Float64Array.from(c.x), y: Float64Array.from(c.y) }));
    const label = [cumulative ? 'Cumulative' : '', frequency, unit].filter(Boolean).join(' · ');
    const x = clock === 'annual' ? 'Calendar year' : clock === 'interval' ? 'Simulation time (h)' : 'Simulation day';
    // For the same measurement in several zones, put the quantity on the axis once.
    const metric = series[0].name.split(' · ')[1];
    let y = series.length === 1 ? [series[0].name, frequency, unit].filter(Boolean).join(' · ') : label;
    if (series.length > 1 && metric && series.every(s => s.name.endsWith(' · ' + metric))) {
      y = metric + ' · ' + label;
      for (const s of series) s.name = s.name.slice(0, -metric.length - 3);
    }
    const view: View = { kind: 'chart', series, x: p.title + ' · ' + x, y };
    return { name: (run > 1 ? 'Run ' + p.run + ' · ' : '') + label, view };
  });
  const sheets = [{ name: 'Readings', rows, header: true }, { name: 'Runs', rows: runs, header: true }];
  if (stats.length > 1) sheets.push({ name: 'Extrema', rows: stats, header: true });
  const table: View = { kind: 'table', sheets };
  const extra = curveCount - charts.reduce((n, c) => n + c.view.series.length, 0);
  return { view: charts[0].view, also: [{ name: 'Table', view: table }, ...charts.slice(1)],
    facts: { Runs: run, Readings: rows.length - 1, Simulation: done ? undefined : 'Stopped before the end', Series: curveCount, 'Table only': extra ? extra + ' series' : undefined } };
};
export default open;
