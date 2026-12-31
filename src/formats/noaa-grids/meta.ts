import type { Bytes, Meta } from '../../core/types.ts';

// Neither format has a magic string. NGS adds an IKIND word before the
// samples. Its value of 1 also identifies the byte order. GTX is big-endian.
export function header(b: Bytes, partial = false) {
  if (b.length < 44) return;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const le = v.getInt32(40, true) === 1, ngs = le || v.getInt32(40) === 1;
  const h = v.getInt32(32, le), w = v.getInt32(36, le);
  if (h < 2 || w < 2 || h > 16384 || w > 16384 || w * h > 40_000_000) return;
  const offset = ngs ? 44 : 40, size = offset + w * h * 4;
  if (b.length !== size && !(partial && b.length === 65536 && size > b.length)) return;
  const south = v.getFloat64(0, le), west = v.getFloat64(8, le);
  const dy = v.getFloat64(16, le), dx = v.getFloat64(24, le);
  const north = south + (h - 1) * dy, east = west + (w - 1) * dx;
  if (!(south >= -90 && north > south && north <= 90.000001 &&
        Math.abs(west) <= 360 && east > west && east - west <= 360.000001)) return;
  return { id: ngs ? 'ngs-geoid' : 'noaa-gtx', le, offset, w, h, south, west, dx, dy };
}

export default [
  { id: 'noaa-gtx', name: 'NOAA binary datum shift grid', ext: ['gtx'], group: 'map', sniff: h => header(h, true)?.id === 'noaa-gtx' },
  { id: 'ngs-geoid', name: 'NGS geoid height grid', ext: ['bin'], group: 'map', sniff: h => header(h, true)?.id === 'ngs-geoid' },
] satisfies Meta[];
