import type { Open } from '../../core/types.ts';

// NIED K-NET ASCII, one component per file. Values start in column 19.
const labels = ['Origin Time', 'Lat.', 'Lon.', 'Depth. (km)', 'Mag.', 'Station Code',
  'Station Lat.', 'Station Lon.', 'Station Height(m)', 'Record Time', 'Sampling Freq(Hz)',
  'Duration Time(s)', 'Dir.', 'Scale Factor', 'Max Acc. (gal)', 'Last Correction', 'Memo.'];
const plain = (s: string) => s.replace(/Long\b/, 'Lon').replace(/[.\s]/g, '');
const channels = ['N-S (borehole)', 'E-W (borehole)', 'U-D (borehole)', 'N-S (surface)', 'E-W (surface)', 'U-D (surface)'];

const open: Open = (_, { bytes }) => {
  if (bytes.length > 12 * 1024 * 1024) throw new Error('K-NET file exceeds 12 MiB');
  const text = new TextDecoder().decode(bytes);
  let pos = 0;
  const fields = labels.map(label => {
    const end = text.indexOf('\n', pos);
    if (end < 0 || end >= 4096) throw new Error('Invalid K-NET header');
    const line = text.slice(pos, end).trimEnd();
    pos = end + 1;
    // The network writes "Long." and "Max. Acc."; its own manual shortens them.
    if (plain(line.slice(0, 18)) !== plain(label)) throw new Error('Expected ' + label);
    return line.slice(18).trim();
  });
  const station = fields[5], trigger = fields[9], direction = fields[12];
  if (!/^[A-Z0-9]{6}$/.test(station)) throw new Error('Invalid K-NET station');
  if (!/^\d{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(trigger))
    throw new Error('Invalid K-NET trigger time');
  if (!/^(N-S|E-W|U-D|[1-6])$/.test(direction)) throw new Error('Unknown K-NET direction');
  const component = direction.length === 1 ? channels[Number(direction) - 1] : direction;

  const rate = Number(/^(\d{1,4})Hz$/.exec(fields[10])?.[1]);
  const duration = Number(/^(\d{1,7}(?:\.\d{1,6})?)$/.exec(fields[11])?.[1]);
  const expected = duration * rate, n = Math.round(expected);
  if (!Number.isFinite(n) || n < 2 || n > 1_000_000 || Math.abs(n - expected) > 1e-6 || text.length <= pos)
    throw new Error('Invalid K-NET sampling rate, duration or sample count');
  const ratio = /^(\d{1,8}(?:\.\d{1,6})?)\(gal\)\/(\d{1,10})$/.exec(fields[13]);
  if (!ratio || !Number(ratio[1]) || !Number(ratio[2])) throw new Error('Invalid K-NET scale factor');
  const scale = Number(ratio[1]) / Number(ratio[2]);

  // Keep the instrument offset in the trace. Only the reported peak removes the mean.
  const data = new Float32Array(n);
  const token = /\S+/g;
  token.lastIndex = pos;
  let count = 0, sum = 0, low = Infinity, high = -Infinity;
  for (let m; (m = token.exec(text));) {
    if (count === n) break;
    if ( !/^[+-]?\d{1,7}$/.test(m[0])) throw new Error('Invalid or excess K-NET samples');
    const raw = Number(m[0]);
    data[count++] = raw * scale;
    low = Math.min(low, raw);
    high = Math.max(high, raw);
    sum += raw;
  }
  if (count < 2) throw new Error('Incomplete K-NET trace');
  const peak = Math.max(high - sum / count, sum / count - low) * scale;
  return {
    // NIED public records include 15 seconds before the trigger, shown here as t = 0.
    view: { kind: 'signal', start: -15, channels: [{ name: station + ' ' + component, unit: 'gal', rate, data: data.subarray(0, count) }] },
    facts: { Station: station, Component: component, 'Trigger (0 s)': trigger, Samples: count, Missing: n - count || undefined, 'Sample rate': rate + ' Hz',
      'Peak |acceleration − mean|': Number(peak.toPrecision(6)) + ' gal' },
  };
};
export default open;
