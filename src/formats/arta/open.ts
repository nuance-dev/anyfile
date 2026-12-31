// ARTA User Manual, sections 4.6.1 (PIR) and 9.14 (DPF). All fields are little-endian.
import { Reader } from '../../core/bytes.ts';
import type { Open, Opened } from '../../core/types.ts';

function floats(r: Reader, count: number) {
  const data = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const value = r.f32();
    if (!Number.isFinite(value)) throw new Error('Invalid ARTA value');
    data[i] = value;
  }
  return data;
}

function checkSize(r: Reader, words: number, info: number) {
  if (info < 0 || info > 65536 || r.left !== 4 * words + info) throw new Error('Invalid ARTA payload length');
}

function impulse(r: Reader, version: number): Opened {
  const info = r.i32(), rate = r.seek(24).i32(), count = r.i32();
  const mode = r.seek(40).i32(), cursor = r.seek(72).i32(), marker = r.i32();
  if (rate < 1 || rate > 768000 || count < 1 || count > 4194304 || mode < 0 || mode > 2) throw new Error('Invalid PIR header');
  checkSize(r, count, info);

  // Even dual-channel measurements store a single response, with no calibration applied here.
  const data = floats(r, count);
  let peak = 0;
  for (let i = 1; i < count; i++) if (Math.abs(data[i]) > Math.abs(data[peak])) peak = i;
  const time = (i: number) => i >= 0 && i < count ? (i * 1000 / rate).toFixed(3) + ' ms' : undefined;
  return {
    view: { kind: 'signal', channels: [{ name: mode ? 'Impulse response' : 'Recorded signal', rate, data }] },
    facts: {
      Measurement: ['External excitation', 'Single channel', 'Dual channel'][mode],
      'Sample rate': rate + ' Hz', Samples: count, 'Peak amplitude': Math.abs(data[peak]),
      'Peak time': data[peak] ? time(peak) : undefined,
      Cursor: version >= 0x101 ? time(cursor) : undefined, Marker: version >= 0x101 ? time(marker) : undefined,
      Notes: r.text(info, 'windows-1252') || undefined,
    },
  };
}

function directivity(r: Reader, version: number): Opened {
  const n = r.i32(), thirds = r.i32(), octaves = r.i32(), count = r.i32();
  if (n < 1 || n > 16384 || count < 1 || count > 720 || count * n > 2097152 ||
      thirds < 0 || thirds > n || octaves < 0 || octaves > n || octaves > 64) throw new Error('Invalid DPF dimensions');

  // The normalization block is optional. Its presence changes the fixed header from 36 to 48 bytes.
  const words = count + n + thirds + octaves + count * n;
  let reference: string | undefined;
  if (version === 0x101 && r.b.length >= 48 && r.b.length === 48 + 4 * words + r.v.getInt32(40, true)) {
    const magnitude = r.f32(), normalized = r.i32(), angle = r.f32();
    if (normalized) {
      if (!Number.isFinite(magnitude) || !Number.isFinite(angle)) throw new Error('Invalid DPF reference');
      reference = magnitude + ' dB at ' + angle + '°';
    }
  }
  const smoothing = r.i32(), info = r.i32();
  r.skip(4);
  checkSize(r, words, info);
  const angles = floats(r, count), frequencies = floats(r, n);
  for (let i = 0; i < n; i++) {
    if (frequencies[i] <= 0 || (i > 0 && frequencies[i] <= frequencies[i - 1])) throw new Error('Invalid DPF frequency axis');
  }
  const bands: number[] = [];
  for (let i = 0; i < thirds + octaves; i++) {
    const index = r.i32();
    if (index < 0 || index >= n) throw new Error('Invalid DPF octave index');
    if (i >= thirds) bands.push(index);
  }

  // Each angle owns one full row of the magnitude matrix. Octave plots take columns of that same matrix.
  const series = Array.from(angles, angle => ({ name: angle + '°', x: frequencies, y: floats(r, n) }));
  return {
    view: { kind: 'chart', x: 'Frequency (Hz)', y: 'Magnitude (dB)', series },
    also: bands.length ? [{ name: 'Octave bands', view: {
      kind: 'chart', x: 'Angle (°)', y: 'Magnitude (dB)',
      series: bands.map(i => ({ name: +frequencies[i].toPrecision(4) + ' Hz', x: angles, y: Float32Array.from(series, row => row.y[i]) })),
    } }] : undefined,
    facts: {
      Angles: count, Frequencies: n, Reference: reference,
      Smoothing: [1, 3, 6, 12].includes(smoothing) ? '1/' + smoothing + ' octave' : undefined,
      Notes: r.text(info, 'windows-1252') || undefined,
    },
  };
}

const open: Open = (id, { bytes }) => {
  const r = new Reader(bytes), signature = r.str(4), version = r.u32();
  if (version !== 0x100 && version !== 0x101) throw new Error('Unsupported ARTA version');
  if (id === 'arta-pir' && signature === 'PIR\0') return impulse(r, version);
  if (id === 'arta-dpf' && signature === 'DPF\0') return directivity(r, version);
  throw new Error('Invalid ARTA signature');
};
export default open;
