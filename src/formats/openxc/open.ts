import type { Cell, Open, View } from '../../core/types.ts';
import { reading, signals, timestamp, trace } from './meta.ts';

// OpenXC trace files store one message per line, with Unix time in seconds.
// Each signal has its own clock. Never align messages by row or assume a rate.
const MAX_BYTES = 16 * 1024 * 1024, MAX_LINES = 150_000, TABLE_ROWS = 20_000;
const scalar = (v: unknown): v is string | number | boolean =>
  typeof v === 'boolean' || (typeof v === 'string' && v.length <= 128) || reading(v);

const open: Open = (_, { bytes }) => {
  if (!trace(bytes)) throw new Error('No OpenXC vehicle measurements.');
  const points = new Map<string, [number, number][]>(), rows: Cell[][] = [
    ['Elapsed (s)', 'Unix time (s)', 'Signal', 'Value', 'Unit', 'Event'],
  ];
  const end = Math.min(bytes.length, MAX_BYTES), data = bytes.subarray(0, end);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let start = Infinity, last = -Infinity, at = 0, lines = 0, count = 0, skipped = 0;
  while (at < end && lines < MAX_LINES) {
    const from = at, lf = data.indexOf(10, at);
    if (lf < 0 && end < bytes.length) break;
    const stop = lf < 0 ? end : lf;
    at = stop + 1;
    lines++;
    if (stop - from > 4096) { skipped++; continue; }
    let m;
    try {
      const line = utf8.decode(data.subarray(from, stop)).trim();
      if (!line) continue;
      m = JSON.parse(line);
    } catch { skipped++; continue; }
    if (lines === 1 && m?.metadata && !m.name) continue;
    const { name, value, timestamp: t, event } = m ?? {};
    if (typeof name !== 'string' || !name.length || name.length > 96 || !timestamp(t) ||
        !scalar(value) || (event !== undefined && !scalar(event))) {
      skipped++; continue;
    }
    const signal = signals.get(name);
    if (signal) {
      if (typeof value !== 'number') { skipped++; continue; }
      let series = points.get(name);
      if (!series) points.set(name, series = []);
      series.push([t, value]);
    }
    start = Math.min(start, t);
    last = Math.max(last, t);
    if (++count <= TABLE_ROWS) rows.push([t, String(t), name, value, signal?.[1] ?? null, event ?? null]);
  }
  if (!points.size) throw new Error('No usable OpenXC samples.');
  // The table formats large numbers with limited precision. Keep the exact
  // timestamp as text and give each row the chart's elapsed time as well.
  for (let i = 1; i < rows.length; i++) rows[i][0] = Number(rows[i][0]) - start;
  const charts: { name: string; view: View }[] = [];
  for (const [key, [name, unit]] of signals) {
    const samples = points.get(key);
    if (!samples || samples.length < 2) continue;
    samples.sort((a, b) => a[0] - b[0]);
    // Bound plot precision so near-identical readings cannot produce unsafe
    // tick indices, even when zoomed. Keep the original readings in the table.
    const x = Float64Array.from(samples, p => +(p[0] - start).toPrecision(9));
    const y = Float64Array.from(samples, p => +p[1].toPrecision(12));
    charts.push({ name, view: { kind: 'chart', x: 'Elapsed time (s)', y: `${name} (${unit})`, series: [{ name, x, y }] } });
  }
  const table: View = { kind: 'table', sheets: [{ name: 'Messages', header: true, rows }] };
  const facts = {
    Messages: count, Duration: `${+(last - start).toFixed(6)} s`,
    'Skipped lines': skipped || undefined,
    'Trace preview': at < bytes.length ? `First ${lines} lines` : undefined,
    'Message table': count > TABLE_ROWS ? `First ${TABLE_ROWS} messages` : undefined,
  };
  if (!charts.length) return { view: table, facts };
  return { view: charts[0].view, also: [{ name: 'Messages', view: table }, ...charts.slice(1)], facts };
};
export default open;
