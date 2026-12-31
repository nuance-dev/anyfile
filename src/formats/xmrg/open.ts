import type { Bytes, Cell, Open } from '../../core/types.ts';
import { grid } from './meta.ts';

// Fixed breaks in hundredths of a millimetre so two storms share a scale.
// Transparent means no coverage. A measured zero is opaque slate.
const breaks = [0, 1, 50, 100, 250, 500, 1000, 2000, 4000, 8000];
const colours = [0x263345, 0x385dae, 0x278cc7, 0x24bdd1, 0x46d397, 0xb8df65, 0xffd250, 0xff8a3d, 0xe33f55, 0xce6feb];

// Require a complete gzip stream, including its checksum. ISIZE bounds
// allocation and each chunk must fit, even if the trailer lies.
async function unpack(b: Bytes) {
  const limit = 33_000_000;
  if (b.length < 18 || b.length > limit) throw Error('Invalid compressed XMRG size');
  const n = new DataView(b.buffer, b.byteOffset, b.length).getUint32(b.length - 4, true);
  if (n < 34 || n > limit) throw Error('Invalid XMRG size');
  const out = new Uint8Array(n);
  const reader = new Blob([new Uint8Array(b)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let p = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length > n - p) { await reader.cancel(); throw Error('Oversized XMRG payload'); }
    out.set(value, p); p += value.length;
  }
  if (p !== n) throw Error('Incomplete XMRG payload');
  return out;
}

const open: Open = async (_, { bytes }) => {
  if (bytes[0] === 31 && bytes[1] === 139) bytes = await unpack(bytes);
  const layout = grid(bytes);
  if (!layout) throw Error('Invalid XMRG grid length');
  const { d, le, w, h, start, stride } = layout;
  const x = d.getInt32(4, le), y = d.getInt32(8, le);
  // Ignore the producer's login and save time. Only modern files have a valid time.
  const stamp = start === 98 ? String.fromCharCode(...bytes.subarray(66, 85)) : '';
  const iso = stamp.replace(' ', 'T') + 'Z';
  const valid = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp) && Number.isFinite(Date.parse(iso)) &&
    new Date(iso).toISOString().slice(0, 19) === iso.slice(0, 19);
  const flag = start === 24 ? '' : String.fromCharCode(...bytes.subarray(58, 63));
  if (flag.startsWith('FF') || (start === 98 && d.getInt32(86, le) === -999)) throw Error('Flash flood guidance is not precipitation');
  const hours = /^(MP|S3)[AM]\d\d$/.test(flag) ? Number(flag.slice(3)) : 0;
  for (let p = start; p < bytes.length; p += stride) {
    if (d.getInt32(p, le) !== 2 * w || d.getInt32(p + stride - 4, le) !== 2 * w) throw Error('Broken XMRG row');
  }

  const rgba = new Uint8Array(w * h * 4);
  const rows: Cell[][] | undefined = w <= 1024 && w * h <= 262144 ? [['HRAP Y / X', ...Array.from({ length: w }, (_, i) => x + i)]] : undefined;
  let count = 0, sum = 0, max = 0;
  // XMRG starts in the southwest. Display the northernmost row first in both views.
  for (let j = h - 1, k = 0; j >= 0; j--) {
    const row: Cell[] | undefined = rows ? [y + j] : undefined;
    for (let i = 0, p = start + j * stride + 4; i < w; i++, p += 2, k += 4) {
      const v = d.getInt16(p, le);
      if (v < 0) { row?.push(null); continue; }
      count++; sum += v; max = Math.max(v, max);
      row?.push(v / 100);
      let band = 0;
      while (band + 1 < breaks.length && v >= breaks[band + 1]) band++;
      const rgb = colours[band];
      rgba[k] = rgb >> 16; rgba[k + 1] = rgb >> 8; rgba[k + 2] = rgb; rgba[k + 3] = 255;
    }
    if (row) rows?.push(row);
  }
  if (!count) throw Error('No radar coverage in this XMRG grid');
  return {
    view: { kind: 'image', w, h, rgba, pixelated: true },
    facts: {
      'HRAP southwest': `${x}, ${y}`, 'Valid (UTC)': valid ? stamp : undefined,
      Duration: hours ? `${hours} h` : undefined,
      'Covered cells': count, 'No coverage': w * h - count,
      Mean: `${(sum / count / 100).toFixed(3)} mm`,
      Maximum: `${(max / 100).toFixed(2)} mm`,
      'Scale (mm)': 'Transparent when missing · slate 0 · blue 0.01 · sky 0.5 · cyan 1 · green 2.5 · lime 5 · yellow 10 · orange 20 · red 40 · violet 80+',
    },
    also: rows ? [{ name: 'Rainfall (mm)', view: { kind: 'table', sheets: [{ name: 'mm', rows, header: true }] } }] : undefined,
  };
};
export default open;
