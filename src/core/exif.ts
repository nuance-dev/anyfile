import type { Bytes } from './types.ts';

/** IFD0 in an EXIF TIFF payload. Never follow thumbnail or subdirectory pointers. */
export function orientation(b: Bytes | null): number {
  if (!b || b.length < 10 || b[0] !== b[1] || b[0] !== 0x49 && b[0] !== 0x4d) return 1;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49;
  const at = v.getUint32(4, le);
  if (v.getUint16(2, le) !== 42 || at < 8 || at + 2 > b.length) return 1;
  const count = v.getUint16(at, le), end = at + 2 + 12 * count;
  if (end > b.length) return 1;
  for (let p = at + 2; p < end; p += 12) {
    if (v.getUint16(p, le) !== 274 || v.getUint16(p + 2, le) !== 3 || v.getUint32(p + 4, le) !== 1) continue;
    const value = v.getUint16(p + 8, le);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}
