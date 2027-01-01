import type { Cell, Open } from '../../core/types.ts';
import { timing, type Row } from '../chips-code/timing.ts';

const open: Open = (_, { bytes }) => {
  if (bytes.length > 32 * 1024 * 1024) throw new Error('This capture is too large.');
  const fields = new Map<string, string>(), values: number[] = [], ticks: number[] = [];
  // Each record is a hex word and an absolute decimal sample number.
  for (const [line] of new TextDecoder().decode(bytes).matchAll(/[^\r\n]+/g)) {
    if (line.startsWith(';')) {
      const m = /^;(size|channels|rate|enabledchannels|absolutelength|triggerposition|compressed):/i.exec(line);
      if (!m) continue;
      const key = m[1].toLowerCase(), value = line.slice(m[0].length).trim();
      if (fields.has(key) || !value || value.length > 20) throw new Error('Invalid capture header.');
      fields.set(key, value);
      continue;
    }
    const m = /^([\da-f]{1,8})@(\d{1,19})$/i.exec(line.trim());
    if (!m) {
      if (line.includes('@')) throw new Error('Invalid logic sample.');
      continue;
    }
    if (ticks.length >= 1_000_000) throw new Error('This capture has too many records.');
    const tick = +m[2];
    if (!Number.isSafeInteger(tick) || tick <= (ticks.at(-1) ?? -1))
      throw new Error('Sample numbers must increase and fit in a safe integer.');
    values.push(parseInt(m[1], 16));
    ticks.push(tick);
  }
  const integer = (key: string, fallback?: number) => {
    const s = fields.get(key);
    if (s === undefined && fallback !== undefined) return fallback;
    if (!s || !/^-?\d+$/.test(s) || !Number.isSafeInteger(+s)) throw new Error('Missing or invalid capture header.');
    return +s;
  };
  if (fields.has('compressed') && fields.get('compressed')?.toLowerCase() !== 'true')
    throw new Error('Only timestamped OLS captures are supported.');
  if (!ticks.length || integer('size', ticks.length) !== ticks.length)
    throw new Error('Missing samples in this capture.');
  const count = integer('channels'), rate = integer('rate'), trigger = integer('triggerposition', -1);
  const first = ticks[0], end = integer('absolutelength', ticks.at(-1)!);
  if (count < 1 || count > 32 || (rate !== -1 && rate <= 0) || rate > 0x7fffffff ||
      end < ticks.at(-1)! || trigger < -1 || trigger > end)
    throw new Error('The capture parameters are out of range.');
  // Channels is a count, not necessarily the highest enabled bit plus one.
  const mask = integer('enabledchannels', 2 ** count - 1);
  // The client may count fewer channels than the mask enables: every enabled bit is drawn.
  const bits = Array.from({ length: 32 }, (_, i) => i).filter(i => (mask >>> i) & 1);
  if (mask < -0x80000000 || mask > 0xffffffff || !bits.length)
    throw new Error('Invalid channel mask.');
  // AbsoluteLength is the maximum sample number, including that final sample.
  const names = bits.map(bit => 'D' + bit), span = end - first + 1;
  const facts = {
    Channels: bits.length, Records: ticks.length, Rate: rate === -1 ? 'State capture' : rate + ' Hz',
    'Trigger sample': trigger >= 0 ? trigger : undefined,
    'Table rows': ticks.length > 20_000 ? 'First 20,000 records' : undefined,
  };
  const rows: Cell[][] = [[rate === -1 ? 'State' : 'Sample', ...names]];
  for (let i = 0; i < Math.min(20_000, ticks.length); i++)
    rows.push([ticks[i], ...bits.map(bit => (values[i] >>> bit) & 1)]);
  const also = [{ name: 'Values', view: { kind: 'table' as const, sheets: [{ name: 'Values', header: true, rows }] } }];

  if (rate === -1) {
    // State numbers have no time unit. Draw their runs directly on a numbered grid.
    if (span > 100_000 || ticks.length * bits.length > 100_000) throw new Error('This state diagram is too large.');
    const lanes: Row[] = bits.map((bit, j) => ({
      name: names[j], spans: ticks.map((t, i) => ({
        a: t - first, z: (ticks[i + 1] ?? end + 1) - first, v: String((values[i] >>> bit) & 1),
      })),
    }));
    const page = timing(lanes, span, 1000 / span, {
      title: 'State number', every: Math.ceil(span / 10), ticks: i => String(first + i),
    });
    return { view: { kind: 'boards', boards: [page] }, facts, also };
  }

  // Bound the expanded data, not just the text. Preserve even one-tick pulses.
  if (span > 4_000_000 || span * bits.length > 16_000_000) throw new Error('The expanded capture is too large.');
  const offset = first - Math.max(0, trigger);
  // The signal view treats starts above 1e8 seconds as wall-clock timestamps.
  if (Math.abs(offset) > 1e12 || offset / rate > 1e8) throw new Error('The capture start is out of range.');
  const channels = bits.map((bit, j) => {
    const data = new Float32Array(span);
    for (let i = 0; i < ticks.length; i++)
      data.fill((values[i] >>> bit) & 1, ticks[i] - first, i + 1 < ticks.length ? ticks[i + 1] - first : span);
    return { name: names[j], rate, data };
  });
  return { view: { kind: 'signal', channels, start: offset / rate }, facts, also };
};
export default open;
