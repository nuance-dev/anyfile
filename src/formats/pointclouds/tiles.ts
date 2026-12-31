// Clouds cut into an octree of small files for the web: Potree and Entwine. Coarse levels are taken first, until there is enough to see.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { Cloud, near } from './cloud.ts';
import { add, header } from './las.ts';

const json = (b: Bytes | null) => { if (!b) throw new Error('The other parts of this cloud are not next to it.'); return JSON.parse(new TextDecoder().decode(b)); };
const lonely = () => new Error('The other parts of this cloud are not next to it.');
const ENOUGH = 3e6, FILES = 1500;

interface One { version: string; octreeDir: string; boundingBox: Record<'lx' | 'ly' | 'lz' | 'ux' | 'uy' | 'uz', number>; pointAttributes: string | string[]; scale: number; hierarchyStepSize?: number; hierarchy?: [string, number][]; points?: number }
const WIDE: Record<string, number> = { POSITION_CARTESIAN: 12, COLOR_PACKED: 4, RGBA_PACKED: 4, RGB_PACKED: 3, RGB: 3, NORMAL_FLOATS: 12, NORMAL: 12, NORMAL_BYTE_PACKED: 4, NORMAL_SPHEREMAPPED: 2, NORMAL_OCT16: 2, FILLER_1B: 1, INTENSITY: 2, CLASSIFICATION: 1, RETURN_NUMBER: 1, NUMBER_OF_RETURNS: 1, SOURCE_ID: 2, INDICES: 4, SPACING: 4, GPS_TIME: 8 };

export async function potree1(input: Input): Promise<Opened> {
  const m = json(input.name.toLowerCase() === 'cloud.js' ? input.bytes : await near(input, 'cloud.js')) as One; if (!m.octreeDir || !m.boundingBox) throw new Error('not Potree');
  const step = m.hierarchyStepSize || 5, a = m.pointAttributes, las = typeof a === 'string' && /^LA[SZ]$/.test(a), ext = las ? `.${(a as string).toLowerCase()}` : '.bin', dir = (n: string) => { let p = `${m.octreeDir}/r/`; const s = n.slice(1); for (let i = 0; i < Math.floor(s.length / step); i++) p += s.slice(i * step, (i + 1) * step) + '/'; return p; };
  const get = async (n: string, e: string) => await near(input, dir(n) + n + e) ?? (n.length < 40 ? await input.sibling(`${m.octreeDir}/${n}${e}`) : null);
  const box = (n: string) => { const b = m.boundingBox, lo = [b.lx, b.ly, b.lz]; let s = [b.ux - b.lx, b.uy - b.ly, b.uz - b.lz]; for (const d of n.slice(1)) { s = s.map(v => v / 2); if (+d & 4) lo[0] += s[0]; if (+d & 2) lo[1] += s[1]; if (+d & 1) lo[2] += s[2]; } return lo; };
  const c = new Cloud(m.points && m.points < ENOUGH ? m.points : 1e5, { rgb: true, amp: true, cls: las }); let level = ['r'], files = 0, left = false; const listed = m.hierarchy && new Set(m.hierarchy.map(h => h[0])), kids = new Map<string, number>();
  while (level.length) {
    const next: string[] = [];
    for (const n of level) {
      if (c.seen > ENOUGH || files > FILES) { left = true; break; } if (!listed && (n.length - 1) % step === 0) { const h = await get(n, '.hrc'); if (h) { const r = new Reader(h), q = [n]; for (let i = 0; i < q.length && r.left >= 5; i++) { const mask = r.u8(); r.skip(4); kids.set(q[i], mask); if (q[i].length - n.length < step) for (let k = 0; k < 8; k++) if (mask >> k & 1) q.push(q[i] + k); } } }
      const b = await get(n, ext); files++; if (!b) { left = true; if (n === 'r') throw lonely(); continue; }
      if (las) { const h = header(b); await add(b, h, c); } else {
        const names = a as string[], w = names.reduce((s, x) => s + (WIDE[x] ?? NaN), 0), off = (...k: string[]) => { let s = 0; for (const x of names) { if (k.includes(x)) return s; s += WIDE[x]; } return -1; }; if (!(w >= 12)) throw new Error('This cloud is packed in an unknown way.'); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), p0 = off('POSITION_CARTESIAN'), col = off('COLOR_PACKED', 'RGBA_PACKED', 'RGB_PACKED', 'RGB'), it = off('INTENSITY'), [x, y, z] = box(n), s = m.scale;
        for (let p = 0; p + w <= b.length; p += w) c.add(v.getUint32(p + p0, true) * s + x, v.getUint32(p + p0 + 4, true) * s + y, v.getUint32(p + p0 + 8, true) * s + z, col < 0 ? 0 : b[p + col], col < 0 ? 0 : b[p + col + 1], col < 0 ? 0 : b[p + col + 2], it < 0 ? 0 : v.getUint16(p + it, true));
      }
      for (let k = 0; k < 8; k++) if (listed ? listed.has(n + k) : (kids.get(n) ?? 0) >> k & 1) next.push(n + k);
    } level = left && c.seen > ENOUGH ? [] : next;
  }
  if (!las) c.full = 255; return part(c, left, m.points);
}
const part = (c: Cloud, left: boolean, all?: number) => { const o = c.show(); if (all && all > c.seen) { o.facts!.Points = all.toLocaleString('en-US'); o.facts!.Shown = `${c.n.toLocaleString('en-US')} points`; } else if (left) o.facts!.Shown = 'Only the parts next to this file'; return o; };

interface Two { points: number; hierarchy: { firstChunkSize: number }; offset: number[]; scale: number[]; encoding?: string; attributes: { name: string; size: number }[] }
const even = (m: number) => { let x = m & 0x249249; x = (x | x >> 2) & 0x0c30c3; x = (x | x >> 4) & 0x00f00f; return (x | x >> 8) & 0xff; };   // every third bit of 24, put together

export async function potree2(input: Input): Promise<Opened> {
  const here = input.name.toLowerCase(), m = json(here === 'metadata.json' || here.endsWith('.json') ? input.bytes : await input.sibling('metadata.json')) as Two, tree = here === 'hierarchy.bin' ? input.bytes : await input.sibling('hierarchy.bin'), data = here === 'octree.bin' ? input.bytes : await input.sibling('octree.bin'); if (!m.hierarchy?.firstChunkSize || !m.attributes) throw new Error('not Potree'); if (!tree || !data) throw lonely();
  const r = new Reader(tree), nodes: { level: number; at: number; size: number; n: number }[] = [], todo = [{ at: 0, size: m.hierarchy.firstChunkSize, level: 0 }]; let chunks = 0;
  while (todo.length && chunks++ < 5e4) { const g = todo.shift()!, count = Math.floor(Math.min(g.size, tree.length - g.at) / 22), levels = [g.level]; let made = 1; for (let i = 0; i < count && i < levels.length; i++) { r.seek(g.at + i * 22); const type = r.u8(), mask = r.u8(), n = r.u32(), at = r.i64(), size = r.i64(); if (type === 2) { todo.push({ at, size, level: levels[i] }); continue; } if (n && size > 0 && at >= 0 && at + size <= data.length) nodes.push({ level: levels[i], at, size, n }); for (let k = 0; k < 8; k++) if (mask >> k & 1 && made++ < count) levels.push(levels[i] + 1); } }
  nodes.sort((a, b) => a.level - b.level); const brotli = m.encoding === 'BROTLI', unpack = brotli ? await brotliOf() : null, find = (...k: string[]) => m.attributes.findIndex(a => k.includes(a.name.toLowerCase())), P = find('position', 'position_cartesian'), C = find('rgb', 'rgba'), I = find('intensity'), K = find('classification'), w = m.attributes.reduce((s, a) => s + a.size, 0), [sx, sy, sz] = m.scale, [ox, oy, oz] = m.offset; if (P < 0) throw new Error('This cloud has no positions in it.');
  const c = new Cloud(Math.min(m.points, ENOUGH * 1.2), { rgb: C >= 0, amp: I >= 0, cls: K >= 0 }), before = (k: number, n: number) => m.attributes.slice(0, k).reduce((s, a) => s + (brotli ? (a.name === 'position' ? 16 : a.name === 'rgb' ? 8 : a.size) * n : a.size), 0);
  for (const q of nodes) {
    if (c.seen > ENOUGH) break; const raw = data.subarray(q.at, q.at + q.size), b = unpack ? unpack(raw) : raw, v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = Math.min(q.n, Math.floor(b.length / w)), [p, k, a, t] = [P, C, I, K].map(x => x < 0 ? -1 : before(x, q.n));
    for (let i = 0; i < n; i++) {
      if (!brotli) { const s = i * w; c.add(v.getInt32(s + p, true) * sx + ox, v.getInt32(s + p + 4, true) * sy + oy, v.getInt32(s + p + 8, true) * sz + oz, k < 0 ? 0 : v.getUint16(s + k, true), k < 0 ? 0 : v.getUint16(s + k + 2, true), k < 0 ? 0 : v.getUint16(s + k + 4, true), a < 0 ? 0 : v.getUint16(s + a, true), t < 0 ? 0 : b[s + t]); continue; }
      const words = (at: number) => { const lo = v.getUint32(at, true), hi = v.getUint32(at + 4, true); return [lo & 0xffffff, (lo >>> 24 | hi << 8) & 0xffffff]; }, mix = (at: number, bit: number) => { const [l, h] = words(at); return even(l >> bit) | even(h >> bit) << 8; }, at = p + i * 16, xyz = [0, 1, 2].map(j => mix(at + 8, j) | mix(at, j) << 16), rgb = k < 0 ? [0, 0, 0] : [0, 1, 2].map(j => mix(k + i * 8, j));
      c.add(xyz[0] * sx + ox, xyz[1] * sy + oy, xyz[2] * sz + oz, rgb[0], rgb[1], rgb[2], a < 0 ? 0 : v.getUint16(a + i * 2, true), t < 0 ? 0 : b[t + i]);
    }
  } return part(c, false, m.points);
}
const brotliOf = async () => { const m = await import('brotli/decompress.js') as unknown as { decompress?: (b: Bytes) => Uint8Array; default?: { decompress?: (b: Bytes) => Uint8Array } }, f = m.decompress ?? m.default?.decompress; if (!f) throw new Error('A part of the app did not load.'); return f; };

interface Ept { points: number; dataType: string; schema: { name: string; type: string; size: number; scale?: number; offset?: number }[] }
export async function ept(input: Input): Promise<Opened> {
  const top = input.name.toLowerCase().startsWith('ept'), m = json(top ? input.bytes : await input.sibling('ept.json')) as Ept; if (!m.schema || !m.dataType) throw new Error('not Entwine');
  const list = async (k: string) => json(await near(input, `ept-hierarchy/${k}.json`)) as Record<string, number>, nodes = new Map<string, number>(Object.entries(top ? await list('0-0-0-0') : json(input.bytes))), deep = (k: string) => +k.split('-')[0], file = { laszip: '.laz', binary: '.bin', zstandard: '.zst' }[m.dataType]; if (!file) throw new Error('This cloud is packed in an unknown way.');
  const has = (n: string) => m.schema.some(s => s.name === n), c = new Cloud(Math.min(m.points || 1e5, ENOUGH * 1.2), { rgb: has('Red'), amp: has('Intensity'), cls: has('Classification') }); let left = false, files = 0; const queue = [...nodes.keys()].sort((a, b) => deep(a) - deep(b));
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]; let n = nodes.get(k)!; if (n === -1) { const more = await list(k).catch(() => null); if (!more) { left = true; continue; } n = more[k] ?? 0; for (const [q, v] of Object.entries(more)) if (!nodes.has(q)) { nodes.set(q, v); queue.push(q); } } if (!(n > 0)) continue; if (c.seen > ENOUGH || files++ > FILES) { left = true; break; }
    let b = await near(input, `ept-data/${k}${file}`); if (!b) { left = true; if (k === '0-0-0-0') throw lonely(); continue; }
    if (file === '.laz') { await add(b, header(b), c); continue; } if (file === '.zst') b = (await import('fzstd')).decompress(b as Uint8Array<ArrayBuffer>);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = m.schema.reduce((s, x) => s + x.size, 0), get = (name: string) => { let at = 0; for (const s of m.schema) { if (s.name === name) { const p = at, t = s.type[0] + s.size, by = s.scale ?? 1, o = s.offset ?? 0; return (i: number) => { const q = i * w + p; return (t === 's4' ? v.getInt32(q, true) : t === 'u4' ? v.getUint32(q, true) : t === 'f4' ? v.getFloat32(q, true) : t === 'f8' ? v.getFloat64(q, true) : t === 'u2' ? v.getUint16(q, true) : t === 's2' ? v.getInt16(q, true) : t === 's8' || t === 'u8' ? Number(v.getBigInt64(q, true)) : v.getUint8(q)) * by + o; }; } at += s.size; } return () => 0; };
    const [x, y, z, r, g, l, a, t] = ['X', 'Y', 'Z', 'Red', 'Green', 'Blue', 'Intensity', 'Classification'].map(get), all = Math.floor(b.length / w); for (let j = 0; j < all; j++) c.add(x(j), y(j), z(j), r(j), g(j), l(j), a(j), t(j));
  } return part(c, left, m.points);
}
