import type { Bytes, Meta } from '../../core/types.ts';

// A 16-byte Fortran record alone is common. Require the grid dimensions,
// paired delimiters and at least one complete row of 16-bit samples.
export function grid(bytes: Bytes, partial = false) {
  if (bytes.length < 34 || (bytes[0] !== 16 && bytes[3] !== 16)) return;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), le = bytes[0] === 16;
  const int = (at: number) => d.getInt32(at, le);
  if (int(0) !== 16 || int(20) !== 16) return;
  const w = int(12), h = int(16), row = 2 * w;
  if (w < 1 || h < 1 || w > 8192 || h > 8192 || w * h > 16_000_000) return;
  // NWS archives include pre-1997 grids without a second header. Their
  // 19- and 33-column rows look like 38- and 66-byte header records.
  const size = int(24), stride = row + 8;
  const fits = (n: number) => n === bytes.length || (partial && bytes.length === 65536 && n > bytes.length);
  let start = 24;
  if ((size === 66 || size === 38 || size === 37) && fits(32 + size + h * stride)) {
    if (bytes.length < 32 + size || int(28 + size) !== size) return;
    start = 32 + size;
  } else if (!fits(24 + h * stride)) return;
  if (bytes.length < start + stride || int(start) !== row || int(start + 4 + row) !== row) return;
  return { d, le, w, h, start, stride };
}

export default [
  { id: 'xmrg', name: 'XMRG precipitation grid', ext: ['xmrg', 'xmrg.gz'], group: 'science',
    sniff: (b, name) => !!grid(b, true) || (b[0] === 31 && b[1] === 139 && b[2] === 8 &&
      /(?:^xmrg\d{10}z|\.xmrg)\.gz$/i.test(name)) },
] satisfies Meta[];
