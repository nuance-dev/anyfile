// The specimen grid and the worker's outlines and bitmap strikes need the same character map.
import { Reader } from './bytes.ts';
import type { Bytes } from './types.ts';

export function cmap(b?: Bytes, maxp?: Bytes): Map<number, number> {
  const out = new Map<number, number>();
  if (!b || b.length < 4) return out;
  const dir = new Reader(b, false, 2), count = Math.min(dir.u16(), 64);
  const limit = maxp && maxp.length >= 6 ? maxp[4] << 8 | maxp[5] : 65536;
  let at = 0, best = 0, mac = false;
  for (let i = 0; i < count && dir.left >= 8; i++) {
    const p = dir.u16(), e = dir.u16(), off = dir.u32();
    const rank = p === 3 && e === 10 ? 6 : p === 0 && (e === 4 || e === 6) ? 5 : p === 3 && e === 1 ? 4 : p === 0 && e < 5 ? 3 : p === 3 && e === 0 ? 2 : p === 1 ? 1 : 0;
    if (rank > best && off + 4 <= b.length && [0, 4, 6, 12, 13].includes(dir.v.getUint16(off))) {
      at = off; best = rank; mac = p === 1;
    }
  }
  if (!best) return out;
  const decoder = mac ? new TextDecoder('macintosh') : null;
  const set = (c: number, g: number) => {
    if (!g || g >= limit || c > 0x10ffff || c >= 0xd800 && c < 0xe000) return;
    if (decoder && c >= 128) {
      if (c > 255) return;
      c = decoder.decode(Uint8Array.of(c)).codePointAt(0)!;
    }
    out.set(c, g);
  };
  try {
    const f = dir.v.getUint16(at), length = f >= 12 ? dir.v.getUint32(at + 4) : dir.v.getUint16(at + 2);
    const r = new Reader(b.subarray(at, at + length), false, 6);
    // Ordered, disjoint segments bound total work even when every glyph is missing.
    let last = -1;
    if (f === 0) {
      for (let c = 0; c < 256; c++) set(c, r.u8());
    } else if (f === 4) {
      const n = r.u16() >> 1, end = 14, start = end + 2 * n + 2, delta = start + 2 * n, range = delta + 2 * n;
      const array = range + 2 * n, u = (p: number) => r.v.getUint16(p);
      if (array > r.b.length) return out;
      for (let i = 0; i < 2 * n; i += 2) {
        const a = u(start + i), z = u(end + i), d = u(delta + i), offset = u(range + i), pos = range + i + offset;
        if (a <= last || z < a) continue;
        last = z;
        if (offset && (offset % 2 || pos < array || pos + 2 * (z - a + 1) > r.b.length)) continue;
        for (let c = a; c <= z && c < 0xffff; c++) {
          const g = offset ? u(pos + 2 * (c - a)) : c;
          if (!offset || g) set(c, (g + d) & 0xffff);
        }
      }
    } else if (f === 6) {
      const a = r.u16(), n = r.u16();
      for (let i = 0; i < n && a + i <= 0xffff; i++) set(a + i, r.u16());
    } else {
      const n = Math.min(r.seek(12).u32(), 1e5, Math.floor(r.left / 12));
      for (let i = 0; i < n && out.size < 2e5; i++) {
        const a = r.u32(), z = r.u32(), id = r.u32();
        if (a <= last || z < a || z > 0x10ffff) continue;
        last = z;
        if (id >= limit || f === 13 && !id) continue;
        const end = f === 13 ? z : Math.min(z, a + limit - id - 1);
        for (let c = a; c <= end && out.size < 2e5; c++) set(c, f === 13 ? id : id + c - a);
      }
    }
  } catch { /* a cut subtable leaves only the mappings read so far */ }
  return out;
}
