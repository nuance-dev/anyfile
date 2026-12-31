import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { Blocks } from './blocks.ts';
import { about, build, words } from './craft.ts';
import { legacy } from './legacy.ts';
import { bits, comp, list, Longs, nbt, num, raw, str, type Compound } from './nbt.ts';
import { Space } from './space.ts';

type Section = { y: number; fill: (put: (i: number, v: number) => void) => void };
export type Column = { x: number; z: number; parts: Section[] };

/** The land in up to 32 x 32 chunks, cut off a little below its lowest valley. */
export function land(cols: Column[], b: Blocks, note: Opened['facts'] = {}): Opened {
  if (!cols.length) throw new Error('No land has been made in this region yet.'); const top = new Map<string, Int32Array>(), low: number[] = [], solid = (v: number) => b.of(v).solid; let roof = 0;
  for (const c of cols) { const h = new Int32Array(256).fill(-9999); let left = 256; for (const p of [...c.parts].sort((a, e) => e.y - a.y)) { if (!left) break; const here = new Int32Array(256).fill(-1); p.fill((i, v) => { if (h[i & 255] === -9999 && solid(v) && (i >> 8) > here[i & 255]) here[i & 255] = i >> 8; }); for (let i = 0; i < 256; i++) if (here[i] >= 0) { h[i] = p.y * 16 + here[i]; left--; if (h[i] === 127) roof++; } } top.set(`${c.x},${c.z}`, h); for (const v of h) if (v > -9999) low.push(v); }
  if (!low.length) throw new Error('No land has been made in this region yet.'); low.sort((a, e) => a - e); const mid = low[low.length >> 1], under = roof > low.length * .97 && mid === 127, floor = under ? 28 : Math.max(low[low.length * .01 | 0] - 4, mid - 40), lid = under ? 90 : 1e9, s = new Space();
  for (const c of cols) for (const p of c.parts) if (p.y * 16 + 15 >= floor && p.y * 16 <= lid) p.fill((i, v) => { const y = p.y * 16 + (i >> 8); if (y >= floor && y <= lid) s.set(c.x * 16 + (i & 15), y, c.z * 16 + (i >> 4 & 15), v); });
  return { view: { kind: 'mesh', up: 'y', meshes: build(s, b, true) }, facts: { ...about(s, b, note), Shown: under ? 'the caves, without their roof' : 'the land from above' } };
}

function chunk(root: Compound, b: Blocks): Section[] {
  const ver = num(root.DataVersion), l = root.Level ? comp(root.Level) : root, out: Section[] = [], blocks = raw(l.Blocks), nib = (a: Bytes | undefined, i: number) => a ? i & 1 ? a[i >> 1] >> 4 : a[i >> 1] & 15 : 0, memo = new Map<number, number>(), old = (id: number, d: number) => { const k = id << 4 | d; let v = memo.get(k); if (v === undefined) memo.set(k, v = b.id(...legacy(id, d))); return v; };
  if (blocks && blocks.length >= 32768) { const d = raw(l.Data); for (let y = 0; y < 8; y++) out.push({ y, fill: put => { for (let i = 0; i < 4096; i++) { const k = (i & 15) << 11 | (i >> 4 & 15) << 7 | y << 4 | i >> 8, id = blocks[k]; if (id) { const v = old(id, nib(d, k)); if (v) put(i, v); } } } }); return out; }
  for (const q of list(l.sections ?? l.Sections).map(comp)) {
    const y = num(q.Y), st = comp(q.block_states), pal = list(st.palette ?? q.Palette).map(comp).map(p => b.id(str(p.Name), words(p.Properties))), data = st.data ?? q.BlockStates, ids = raw(q.Blocks);
    if (ids && ids.length >= 4096) { const d = raw(q.Data), add = raw(q.Add); out.push({ y, fill: put => { for (let i = 0; i < 4096; i++) { const id = ids[i] | nib(add, i) << 8; if (id) { const v = old(id, nib(d, i)); if (v) put(i, v); } } } }); }
    else if (pal.length && pal.some(Boolean)) out.push({ y, fill: put => { if (pal.length === 1) { for (let i = 0; i < 4096; i++) put(i, pal[0]); return; } if (!(data instanceof Longs)) return; const v = bits(data, Math.max(4, 32 - Math.clz32(pal.length - 1)), 4096, ver < 2529); for (let i = 0; i < 4096; i++) { const k = pal[v[i]]; if (k) put(i, k); } } });
  }
  return out;
}

export async function region({ bytes, name }: Input): Promise<Opened> {
  const r = new Reader(bytes, false), b = new Blocks(), cols: Column[] = []; let bad = 0; if (bytes.length < 8192) throw new Error('This region is empty.'); const w = /r\.(-?\d+)\.(-?\d+)\./.exec(name);
  for (let i = 0; i < 1024; i++) {
    const at = r.seek(i * 4).u24() * 4096; if (!at) continue;
    try { r.seek(at); const n = r.u32(), how = r.u8(), d = r.bytes(n - 1), root = nbt(new Reader(how === 1 ? await inflate(d, 'gzip', 1 << 26) : how === 2 ? await inflate(d, 'deflate', 1 << 26) : how === 3 ? d : no(), false)); const parts = chunk(root, b); if (parts.length) cols.push({ x: i & 31, z: i >> 5, parts }); } catch { bad++; }
  }
  if (!cols.length && bad) throw new Error('None of this region could be read.'); return land(cols, b, { Chunks: cols.length, Region: w ? `${w[1]}, ${w[2]}` : undefined, 'Could not read': bad ? `${bad} chunks` : undefined });
}
const no = (): never => { throw new Error('unknown compression'); };
