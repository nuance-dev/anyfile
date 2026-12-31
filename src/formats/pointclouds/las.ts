// LAS, LAZ and COPC: the surveyor's formats. COPC is a LAZ whose chunks form an octree, so a big one can be seen coarse first.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { Cloud, MOST } from './cloud.ts';
import { laz } from './wasm.ts';

const RGB: Record<number, number> = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 }, LEAST = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67];
export interface Head { minor: number; format: number; packed: boolean; length: number; count: number; data: number; scale: number[]; offset: number[]; copc?: { at: number; size: number }; made?: string; year?: number }

export function header(b: Bytes): Head {
  const r = new Reader(b); if (r.str(4) !== 'LASF') throw new Error('not LAS'); const minor = r.seek(25).u8(), made = r.seek(58).text(32, 'latin1').trim(); r.seek(92); const year = r.u16(), size = r.u16(), data = r.u32(), vlrs = r.u32(), kind = r.u8(), length = r.u16(); let count = r.u32();
  const format = kind & 63, f3 = () => [r.f64(), r.f64(), r.f64()]; r.seek(131); const scale = f3(), offset = f3(); if (minor >= 4 && size >= 375) count = r.seek(247).u64() || count;
  if (!(format in LEAST) || length < LEAST[format]) throw new Error('This kind of LAS file is not known.'); let copc: Head['copc']; r.seek(size);
  let packed = !!(kind & 0xc0); for (let i = 0; i < Math.min(vlrs, 200) && r.left > 54; i++) { r.skip(2); const user = r.text(16, 'latin1'), id = r.u16(), n = r.u16(); r.skip(32); if (user === 'copc' && id === 1) copc = { at: new Reader(b, true, r.pos + 40).u64(), size: new Reader(b, true, r.pos + 48).u64() }; if (user === 'laszip encoded') packed = true; r.skip(n); }
  return { minor, format, packed, length, count, data, scale, offset, copc, made, year };
}

/** Reads one point record into the cloud. */
export function reader(h: Head, c: Cloud) {
  const [sx, sy, sz] = h.scale, [ox, oy, oz] = h.offset, rgb = RGB[h.format] ?? 0, late = h.format >= 6;
  return (v: DataView, p: number) => {
    const k = v.getUint8(p + (late ? 16 : 15)); if (late ? v.getUint8(p + 15) & 4 : k & 128) return;   // withdrawn by the surveyor
    c.add(v.getInt32(p, true) * sx + ox, v.getInt32(p + 4, true) * sy + oy, v.getInt32(p + 8, true) * sz + oz, rgb ? v.getUint16(p + rgb, true) : 0, rgb ? v.getUint16(p + rgb + 2, true) : 0, rgb ? v.getUint16(p + rgb + 4, true) : 0, v.getUint16(p + 12, true), late ? k : k & 31);
  };
}

export async function add(b: Bytes, h: Head, c: Cloud) {
  const put = reader(h, c);
  if (!h.packed) { const n = Math.min(h.count, Math.floor((b.length - h.data) / h.length)), v = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i < n; i++) put(v, h.data + i * h.length); return; }
  if (h.count > b.length * 60) throw new Error('This file is damaged.'); const m = await laz(), to = m._malloc(h.length + 64); let v = new DataView(m.HEAPU8.buffer);
  const pull = (d: { getPoint(p: number): void }, n: number) => { for (let i = 0; i < n; i++) { d.getPoint(to); if (v.buffer !== m.HEAPU8.buffer) v = new DataView(m.HEAPU8.buffer); put(v, to); } };
  const all = h.copc ? pages(b, h.copc) : [], nodes = h.count > MOST && all.length ? all : null, rows = new Reader(b, true);
  for (const n of all) { if (n.size < h.length + 40) continue; rows.seek(n.at + h.length + 4); let sum = 0; for (let i = 0; i < 9; i++) sum += rows.u32(); if (sum > n.size) throw new Error('This file is damaged.'); }   // layer sizes, believed without a look by the engine
  if (nodes) { let left = MOST; for (const n of nodes) { if ((left -= n.points) < 0) break; const p = m._malloc(n.size + 64); m.HEAPU8.set(b.subarray(n.at, n.at + n.size), p); const d = new m.ChunkDecoder(); d.open(h.format, h.length, p); pull(d, n.points); d.delete(); m._free(p); } return; }
  const start = new Reader(b, true, h.data).i64(); if (start > b.length || start < 0 && new Reader(b, true, b.length - 8).i64() > b.length) throw new Error('This file is cut short.');
  const table = start > 0 ? start : new Reader(b, true, b.length - 8).i64(); if (new Reader(b, true, table + 4).u32() > b.length) throw new Error('This file is damaged.');   // it makes room for as many chunks as the file claims
  const p = m._malloc(b.length + 4096); if (!p) throw new Error('This file is too big to unpack here.'); m.HEAPU8.set(b, p); const z = new m.LASZip(); z.open(p, b.length); if (z.getPointLength() !== h.length) throw new Error('This file is damaged.');
  try { pull(z, Math.min(h.count, z.getCount())); } catch (e) { if (c.n < 100) throw e; c.facts.Damaged = 'Part of the points could not be read'; }
}

/** The octree of a COPC file, coarse levels first. */
function pages(b: Bytes, root: { at: number; size: number }) {
  const out: { level: number; at: number; size: number; points: number }[] = [], todo = [root], been = new Set<number>();
  while (todo.length) { const g = todo.pop()!; if (been.has(g.at) || been.size > 1e5) continue; been.add(g.at); const r = new Reader(b, true, g.at); for (let i = 0; i < Math.floor(g.size / 32) && r.left >= 32; i++) { const level = r.i32(); r.skip(12); const at = r.u64(), size = r.i32(), points = r.i32(); if (points === -1) todo.push({ at, size }); else if (points > 0 && size > 0 && at + size <= b.length) out.push({ level, at, size, points }); } }
  return out.sort((a, b) => a.level - b.level);
}

export async function las(b: Bytes) {
  const h = header(b), n = h.packed ? h.count : Math.min(h.count, Math.floor((b.length - h.data) / h.length)), c = new Cloud(h.copc ? Math.min(n, MOST) : n, { rgb: h.format in RGB, amp: true, cls: true });
  await add(b, h, c); if (h.copc && n > c.seen * 1.5) { c.facts.Points = n.toLocaleString('en-US'); c.facts.Shown = `${c.n.toLocaleString('en-US')} points`; }
  c.facts['Made with'] = h.made && /^[\x20-\x7e]{3,}$/.test(h.made) ? h.made.replace(/\s*\([\da-f]{6,}\)$/i, '') : undefined; c.facts.Year = h.year && h.year > 1990 && h.year < 2100 ? h.year : undefined; return c.show();
}
