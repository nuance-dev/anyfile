// Room EQ Wizard, File menu, "Export impulse response as text" and "Export distortion data as text".
import type { Open, Opened, Cell } from '../../core/types.ts';

// A large IR contains millions of lines. Keep just the current one.
function* lines(text: string) {
  for (let i = 0; i < text.length;) {
    const end = text.indexOf('\n', i), next = end < 0 ? text.length : end;
    if (next - i > 4096) throw new Error('REW line too long');
    const line = text.slice(i, next).trim();
    if (line) yield line;
    i = next + 1;
  }
}

function numeric(s: string) {
  if (s.length > 40 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) || !Number.isFinite(+s))
    throw new Error('Invalid REW number');
  return +s;
}

function impulse(input: Generator<string, void>, size: number): Opened {
  let count = 0, interval = 0, start = NaN, index = -1, header = 0;
  const fields = new Set<string>();
  for (let line; (line = input.next().value);) {
    if (++header > 128) throw new Error('Missing REW timing data');
    const field = /^(\S+)\s*\/\/\s*(.+)$/.exec(line);
    if (!field) {
      if (/^[+\d.-]/.test(line) || line === '* Data start') throw new Error('Incomplete REW header');
      continue;
    }
    const [, raw, label] = field;
    if (fields.has(label)) throw new Error('Duplicate REW field');
    fields.add(label);
    const value = numeric(raw);
    if (label === 'Peak index') index = value;
    if (label === 'Response length') count = value;
    if (label === 'Sample interval (seconds)') interval = value;
    if (label === 'Start time (seconds)') { start = value; break; }
  }
  const rate = 1 / interval;
  if (!Number.isInteger(count) || count < 1 || count > 4194304 || count * 2 - 1 > size ||
      !Number.isInteger(index) || index < 0 || index >= count || rate < 1 || rate > 768000 ||
      !Number.isFinite(start) || Math.abs(start) > 86400) throw new Error('Invalid REW response length or timing');

  const data = new Float32Array(count);
  let n = 0, last = -1, marker = false;
  for (const line of input) {
    if (!n && !marker && line === '* Data start') { marker = true; continue; }
    if (n === count) throw new Error('Extra REW samples');
    data[n] = numeric(line);
    if (!Number.isFinite(data[n])) throw new Error('REW sample out of range');
    if (data[n]) last = n;
    n++;
  }
  if (n !== count) throw new Error('Truncated REW response');

  // Reverse-integrate the stored samples. Zero-energy tails have no finite dB value.
  const channels = [{ name: 'Impulse response', rate, data, unit: '' }];
  if (last >= 0) {
    let sum = 0;
    for (let i = last; i >= 0; i--) sum += data[i] ** 2;
    const decay = new Float32Array(last + 1);
    let remaining = 0;
    for (let i = last; i >= 0; i--) {
      remaining += data[i] ** 2;
      decay[i] = 10 * Math.log10(remaining / sum);
    }
    channels.push({ name: 'Energy decay', rate, data: decay, unit: 'dB' });
  }
  return {
    view: { kind: 'signal', start, channels },
    facts: {
      Samples: count, 'Sample rate': +rate.toPrecision(10) + ' Hz',
      'Peak index (file)': index, 'Peak time (file)': +((start + index * interval) * 1000).toFixed(6) + ' ms',
      'Energy decay': last < 0 ? 'Silent response' : 'Relative to total energy, without noise correction',
    },
  };
}

function distortion(input: Generator<string, void>): Opened {
  const labels: string[] = [];
  let header = 0, separator = /\s+/, unit = '(%)';
  for (let line; (line = input.next().value);) {
    if (++header > 128 || !line.startsWith('*')) throw new Error('Missing REW distortion columns');
    if (!/^\*\s*Freq ?\(Hz\)/.test(line)) continue;
    if (line.includes(';')) separator = /;/;
    else if (line.includes(',')) separator = /,/;
    const columns = line.slice(1).trim().replace('Freq (Hz)', 'Freq(Hz)').split(/[\s,;]+/);
    if (columns[0] !== 'Freq(Hz)') throw new Error('Invalid REW frequency column');
    if (columns[1] === 'Fundamental' && columns[2] === '(dB)') {
      labels.push('Fundamental');
      columns.splice(1, 2);
    }
    // Later versions add the noise floor and can write levels relative to the fundamental.
    unit = columns[2];
    if (columns[1] !== 'THD' || !/^\((?:%|dBr?|dBc)\)$/.test(unit)) throw new Error('Expected REW distortion');
    labels.push('THD');
    for (let i = 3; i < columns.length; i += 2) {
      if (!/^(?:Noise|H(?:[2-9]|1\d))$/.test(columns[i]) || labels.includes(columns[i]) || columns[i + 1] !== unit)
        throw new Error('Invalid REW harmonic columns');
      labels.push(columns[i]);
    }
    break;
  }
  if (!labels.length) throw new Error('Missing REW distortion data');

  const fundamental = labels[0] === 'Fundamental', rows: Cell[][] = [];
  const frequencies: number[] = [], values = labels.map(() => [] as number[]);
  for (const line of input) {
    if (rows.length >= 50000) throw new Error('Too many REW measurement rows');
    const fields = line.split(separator).map(s => s.trim());
    if (fields.length < (fundamental ? 3 : 2) || fields.length > labels.length + 1) throw new Error('Invalid REW row');
    const [hz, ...row] = fields.map(numeric);
    if (hz <= (frequencies.at(-1) ?? 0) || hz > 1e7) throw new Error('Invalid REW frequency axis');
    frequencies.push(hz);
    // REW can drop the highest harmonics as their frequencies exceed the sweep limit.
    for (let i = 0; i < row.length; i++) {
      if (values[i].length !== rows.length || Math.abs(row[i]) > 1e9 || (row[i] < 0 && unit === '(%)' && labels[i] !== 'Fundamental'))
        throw new Error('Invalid REW harmonic value or coverage');
      values[i].push(row[i]);
    }
    rows.push([hz, ...row, ...Array(labels.length - row.length).fill(null)]);
  }
  if (rows.length < 2) throw new Error('Incomplete REW distortion sweep');
  const x = Float64Array.from(frequencies);
  const series = values.map((v, i) => ({ name: labels[i], x: x.subarray(0, v.length), y: Float64Array.from(v) }));
  const headings = ['Hz', ...labels.map(s => s + (s === 'Fundamental' ? ' (dB)' : ' ' + unit))];
  const also: NonNullable<Opened['also']> = [];
  if (fundamental) also.push({ name: 'Fundamental', view: { kind: 'chart', x: 'Frequency (Hz)', y: 'Level (dB)', series: [series.shift()!] } });
  also.push({ name: 'Table', view: { kind: 'table', sheets: [{ name: 'Sweep', header: true, rows: [headings, ...rows] }] } });
  return {
    view: { kind: 'chart', x: 'Frequency (Hz)', y: 'Distortion ' + unit, series: series.filter(s => s.y.length) },
    facts: { Frequencies: rows.length, 'Frequency range': x[0] + ' to ' + x.at(-1) + ' Hz' }, also,
  };
}

const open: Open = (id, { bytes }) => {
  const ir = id === 'rew-ir';
  if (bytes.length > (ir ? 64 : 8) * 1024 * 1024) throw new Error('REW export too large');
  const input = lines(new TextDecoder().decode(bytes));
  const kind = ir ? 'Impulse Response' : 'Distortion';
  const first = (input.next().value || '').replace(/^\* /, '');
  if (!first?.startsWith(kind + ' data saved by REW V')) throw new Error('Unrecognised REW export');
  return ir ? impulse(input, bytes.length) : distortion(input);
};
export default open;
