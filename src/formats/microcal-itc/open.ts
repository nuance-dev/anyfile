import type { Cell, Open, View } from '../../core/types.ts';

const maxSamples = 100_000, maxInjections = 1_000, maxLines = maxSamples + 2 * maxInjections + 500;

function numeric(field: string) {
  const s = field.trim(), n = Number(s);
  if (s.length > 40 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) || !Number.isFinite(n))
    throw new Error('Invalid number in the MicroCal run.');
  return n;
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 12 * 1024 * 1024) throw new Error('MicroCal run is too large.');
  const lines = new TextDecoder('latin1').decode(bytes).split(/\r?\n/, maxLines + 1);
  if (lines.length > maxLines || lines.some(l => l.length > 4096)) throw new Error('MicroCal run exceeds line limits.');
  const count = /^\$\s*(\d+)\s*$/.exec(lines[1] ?? '');
  if (lines[0].trim() !== '$ITC' || !count || lines[2]?.trim() !== '$NOT') throw new Error('Missing MicroCal method.');
  const planned = Number(count[1]);
  if (planned > maxInjections) throw new Error('Too many MicroCal injections.');

  // Programmed settings and measured block boundaries are separate in this format.
  const method: number[][] = [];
  for (let i = 3; i < lines.length && lines[i].startsWith('$'); i++) {
    const fields = lines[i].slice(1).split(',', 5);
    if (fields.length !== 4) continue;
    if (method.length >= maxInjections) throw new Error('Too many MicroCal method steps.');
    method.push(fields.map(numeric));
  }

  // The free-text comment can itself contain lines resembling data. Skip to the instrument section first.
  const instrument = lines.findIndex(l => l.startsWith('%'));
  const baseline = lines.findIndex((l, i) => i > instrument && l.trim() === '@0');
  if (instrument < 0 || baseline < 0) throw new Error('Missing MicroCal baseline.');

  const readings: number[][] = [], injections: Cell[][] = [];
  let columns = 0, first = 0;
  for (let i = baseline + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('@')) {
      const fields = line.slice(1).split(',', 5).map(numeric);
      const [index, volume, duration, start] = fields;
      if (fields.length < 2 || fields.length > 4 || index !== injections.length + 1 || index > maxInjections || volume < 0 || duration < 0)
        throw new Error('Invalid MicroCal injection marker.');
      if (injections.length && readings.length === first) throw new Error('Missing injection readings.');
      first = readings.length;
      // Earlier exports omit the start time. The first reading can be several seconds later.
      injections.push([index, volume, duration ?? null, start ?? null, null]);
      continue;
    }

    if (readings.length >= maxSamples) throw new Error('Too many MicroCal readings.');
    const values = line.split(',', 10).map(numeric);
    columns ||= values.length;
    if (![3, 7, 9].includes(columns) || values.length !== columns) throw new Error('Invalid MicroCal reading width.');
    if (readings.length && values[0] <= readings[readings.length - 1][0]) throw new Error('MicroCal times are out of order.');
    if (injections.length && readings.length === first) injections[injections.length - 1][4] = values[0];
    values.push(injections.length);
    readings.push(values);
  }
  if (readings.length < 2 || readings.length === first) throw new Error('Incomplete MicroCal thermogram.');

  const time = 'Time (s)', power = 'Differential power (µcal/s)', temperature = 'Cell temperature (°C)';
  const x = Float64Array.from(readings, row => row[0]);
  const chart = (column: number, y: string): View => ({
    kind: 'chart', x: time, y, series: [{ x, y: Float64Array.from(readings, row => row[column]) }],
  });
  const injectionHead = ['Injection', 'Volume (µL)', 'Duration (s)', 'Start (s)', 'First reading (s)'];
  const hasMethod = method.length === planned && planned > 0;
  if (hasMethod) {
    injectionHead.push('Planned volume (µL)', 'Planned duration (s)', 'Spacing (s)', 'Filter (s)');
    injections.forEach((row, i) => row.push(...(method[i] ?? [null, null, null, null])));
  }
  const keep = injectionHead.map((_, i) => injections.some(row => row[i] !== null));
  const injectionRows = [injectionHead, ...injections].map(row => row.filter((_, i) => keep[i]));
  const extra = Array.from({ length: columns - 3 }, (_, i) => `Column ${i + 4}`);
  return {
    view: chart(1, power),
    also: [
      { name: 'Temperature', view: chart(2, temperature) },
      { name: 'Data', view: { kind: 'table', sheets: [
        { name: 'Readings', header: true, rows: [[time, power, temperature, ...extra, 'Injection (0 = baseline)'], ...readings] },
        ...(injections.length ? [{ name: 'Injections', header: true, rows: injectionRows }] : []),
      ] } },
    ],
    facts: {
      Readings: readings.length, Injections: injections.length,
      ...(method.length !== planned && { Method: 'Incomplete injection schedule omitted.' }),
      ...(planned !== injections.length && { Note: `The method lists ${planned} injections. The file contains ${injections.length} injection blocks.` }),
    },
  };
};

export default open;
