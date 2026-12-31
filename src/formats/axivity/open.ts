import type { Open } from '../../core/types.ts';
import { source } from '../../core/far.ts';
import { signal } from '../biosignals/util.ts';

// Open Movement CWA (Docs/ax3/cwa.h). A 1024-byte MD header precedes 512-byte AX packets.
const HEADER = 1024, PACKET = 512, LIMIT = 16384;

const open: Open = (_, input) => {
  const file = source(input);
  const bytes = file.get(0, Math.min(file.size, HEADER + LIMIT * PACKET));
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const word = (p: number) => d.getUint16(p, true);
  const long = (p: number) => d.getUint32(p, true);
  if (bytes.length < HEADER + PACKET || word(0) !== 0x444d || word(2) !== HEADER - 4)
    throw new Error('The CWA header or first motion packet is missing.');

  const layout = bytes[HEADER + 25], axes = layout >> 4, packed = layout === 0x30;
  if (![0x30, 0x32, 0x62, 0x92].includes(layout) || !bytes[HEADER + 24])
    throw new Error('This CWA sensor layout or sampling rate is unsupported.');
  const stride = packed ? 4 : axes * 2;
  const rateCode = bytes[HEADER + 24] & 15, rate = 3200 / 2 ** (15 - rateCode);
  const session = long(HEADER + 6);
  let next = long(HEADER + 10), samples = 0, end = HEADER, note: string | undefined;

  // Only plot a continuous run. Validate counts and checksums before allocating lanes.
  for (; end + PACKET <= bytes.length; end += PACKET) {
    const n = word(end + 28);
    if (word(end) !== 0x5841 || word(end + 2) !== PACKET - 4 || !n || n * stride > 480) {
      note = 'Stopped at an invalid motion packet.';
      break;
    }
    let sum = 0;
    for (let p = end; p < end + PACKET; p += 2) sum += word(p);
    if (sum & 0xffff) {
      note = 'Stopped at a packet with a bad checksum.';
      break;
    }
    if (long(end + 6) !== session || long(end + 10) !== next || (end > HEADER && (bytes[end + 22] & 1))) {
      note = 'Only the first uninterrupted recording is shown.';
      break;
    }
    if (bytes[end + 25] !== layout || !bytes[end + 24] || (bytes[end + 24] & 15) !== rateCode) {
      note = 'Stopped at a sensor or sampling rate change.';
      break;
    }
    samples += n;
    next = (next + 1) >>> 0;
  }
  if (!samples) throw new Error(note ?? 'The recording contains no motion samples.');
  if (end < file.size) note ??= end === HEADER + LIMIT * PACKET
    ? 'Only the first 16384 packets are shown.' : 'The last packet is incomplete.';

  const sensors = axes === 3 ? ['Accel'] : ['Gyro', 'Accel', 'Mag'];
  const channels = Array.from({ length: axes }, (_, a) => {
    const sensor = sensors[Math.floor(a / 3)];
    return { name: sensor + ' ' + 'XYZ'[a % 3], unit: sensor === 'Accel' ? 'g' : 'counts', rate, data: new Float32Array(samples) };
  });
  let i = 0;
  for (let p = HEADER; p < end; p += PACKET) {
    const scale = 1 / (256 << (word(p + 18) >> 13));
    const count = word(p + 28);
    for (let j = 0, at = p + 30; j < count; j++, at += stride, i++) {
      if (packed) {
        // Three signed 10-bit fields share the high two exponent bits.
        const bits = long(at), factor = (1 << (bits >>> 30)) / 256;
        for (let a = 0; a < 3; a++) channels[a].data[i] = ((bits << (22 - 10 * a)) >> 22) * factor;
      } else {
        for (let a = 0; a < axes; a++) {
          const raw = d.getInt16(at + 2 * a, true);
          channels[a].data[i] = channels[a].unit === 'g' ? raw * scale : raw;
        }
      }
    }
  }
  return signal(channels, { facts: { Samples: samples, Timing: 'Nominal sample rate, without clock corrections' }, note });
};

export default open;
