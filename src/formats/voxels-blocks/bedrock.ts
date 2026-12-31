import { inflate, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { Blocks } from './blocks.ts';
import { bedrock } from './legacy.ts';
import { comp, nbt, num, read, str } from './nbt.ts';
import { land, type Column } from './region.ts';

/** Snappy, as old tables use it. */
function snappy(b: Bytes) {
  const r = new Reader(b), n = r.varint(); if (n > 1 << 26) throw new Error('damaged'); const o = new Uint8Array(n); let p = 0;
  while (!r.end && p < n) { const t = r.u8(), k = t & 3; if (!k) { let l = t >> 2; if (l > 59) { const c = l - 59; l = 0; for (let i = 0; i < c; i++) l += r.u8() * 2 ** (8 * i); } const d = r.bytes(l + 1); if (p + d.length > n) break; o.set(d, p); p += d.length; } else { const l = k === 1 ? (t >> 2 & 7) + 4 : (t >> 2) + 1, back = k === 1 ? t >> 5 << 8 | r.u8() : k === 2 ? r.u16() : r.u32(); if (!back || back > p) throw new Error('damaged'); for (let i = 0; i < l && p < n; i++, p++) o[p] = o[p - back]; } } return o;
}
type Keep = (key: Bytes, seq: number, value: Bytes | null) => void;
async function table(b: Bytes, keep: Keep) {
  const r = new Reader(b); r.seek(b.length - 48); r.varint(); r.varint(); const at = r.varint(), len = r.varint();
  const block = async (o: number, n: number) => { const d = b.subarray(o, o + n), t = b[o + n]; return t === 0 ? d : t === 1 ? snappy(d) : t === 2 ? inflate(d, 'deflate', 1 << 27) : t === 4 ? inflate(d, 'deflate-raw', 1 << 27) : Promise.reject(new Error('damaged')); };
  const each = (d: Bytes, f: (k: Bytes, v: Bytes) => void) => { const q = new Reader(d), end = d.length - 4 - 4 * q.v.getUint32(d.length - 4, true); let last: Bytes = new Uint8Array(); while (q.pos < end) { const same = q.varint(), more = q.varint(), n = q.varint(), k = new Uint8Array(same + more); k.set(last.subarray(0, same)); k.set(q.bytes(more), same); last = k; f(k, q.bytes(n)); } };
  const spans: [number, number][] = []; each(await block(at, len), (_, v) => { const q = new Reader(v); spans.push([q.varint(), q.varint()]); });
  for (const [o, n] of spans) try { each(await block(o, n), (k, v) => { const z = k.length - 8, seq = new Reader(k, true, z).u64(); keep(k.subarray(0, z), Math.floor(seq / 256), k[z] ? v : null); }); } catch { /* the rest of the world still opens */ }
}
function log(b: Bytes, keep: Keep) {
  const parts: Bytes[] = []; const batch = (d: Bytes) => { const r = new Reader(d); let seq = r.u64(); for (let n = r.u32(); n > 0; n--, seq++) { const t = r.u8(), k = r.bytes(r.varint()); keep(k, seq, t ? r.bytes(r.varint()) : null); } }, r = new Reader(b);
  while (r.left > 7) { const room = 32768 - r.pos % 32768; if (room < 7) { r.skip(room); continue; } r.skip(4); const n = r.u16(), t = r.u8(); if (!t || n > r.left) break; const d = r.bytes(n); if (t === 1) { try { batch(d); } catch { break; } } else { if (t === 2) parts.length = 0; parts.push(d); if (t === 4) { const all = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of parts) { all.set(x, p); p += x.length; } try { batch(all); } catch { break; } } } }
}

const files = (z: Zip, read1: Opened['read']): Opened => ({ view: { kind: 'files', entries: z.list().map(e => ({ path: e.path, size: e.size, dir: e.dir, date: e.date })) }, read: read1 });

export async function world({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), names = z.list().filter(e => /(^|\/)db\/[^/]+\.(ldb|sst|log)$/i.test(e.path)).map(e => e.path), setup = z.list().find(e => /(^|\/)level\.dat$/i.test(e.path)); if (!names.length) throw new Error('There is no world in this file.');
  const found = new Map<string, { seq: number; v: Bytes | null; x: number; z: number; y: number }>();
  const keep: Keep = (k, seq, v) => { if (k.length !== 10 || k[8] !== 47) return; const id = String.fromCharCode(...k), old = found.get(id); if (old && old.seq >= seq) return; const r = new Reader(k); found.set(id, { seq, v, x: r.i32(), z: r.i32(), y: r.skip(1).i8() }); };
  for (const n of names) { try { const d = await z.read(n); /\.log$/i.test(n) ? log(d, keep) : await table(d, keep); } catch { /* one damaged table is not the whole world */ } }
  const b = new Blocks(), cols = new Map<string, Column>(), seen = [...found.values()].filter(c => c.v?.length); if (!seen.length) throw new Error('No land has been made in this world yet.');
  let root = {}; if (setup) try { root = (await read(await z.read(setup.path))).root; } catch { /* the land says enough */ } const info = comp(root), sx = num(info.SpawnX) >> 4, sz = num(info.SpawnZ) >> 4;
  // A world can be endless: the 32 x 32 chunks with the most land in them, near the start.
  const tally = new Map<string, number>(); for (const c of seen) { const k = `${(c.x + 16 - sx) >> 5},${(c.z + 16 - sz) >> 5}`; tally.set(k, (tally.get(k) ?? 0) + 1); } const home = tally.get('0,0') ?? 0, [key] = [...tally].sort((a, e) => e[1] - a[1])[0], [gx, gz] = home > 200 || home >= (tally.get(key) ?? 0) / 4 ? [0, 0] : key.split(',').map(Number), x0 = gx * 32 - 16 + sx, z0 = gz * 32 - 16 + sz; let bad = 0;
  for (const c of seen) {
    const X = c.x - x0, Z = c.z - z0; if (X < 0 || Z < 0 || X > 31 || Z > 31) continue;
    try {
      const r = new Reader(c.v!), ver = r.u8(); let y = c.y, n = 1; if (ver === 8 || ver === 9) { n = r.u8(); if (ver === 9) y = r.i8(); } else if (ver !== 1) { bad++; continue; } const ids = new Uint32Array(4096);
      for (let s = 0; s < Math.min(n, 2); s++) {
        const w = r.u8() >> 1, per = w ? 32 / w | 0 : 0, words = w ? Math.ceil(4096 / per) : 0, at = r.pos; r.skip(words * 4); const size = w ? r.u32() : 1; if (size > 4096) throw new Error('damaged'); const pal: number[] = []; for (let i = 0; i < size; i++) { const q = nbt(r); pal.push(q.val !== undefined && !q.states ? b.id(str(q.name)) : b.id(...bedrock(str(q.name), comp(q.states)))); }
        for (let i = 0; i < 4096; i++) { const k = w ? r.v.getUint32(at + (i / per | 0) * 4, true) >>> i % per * w & (1 << w) - 1 : 0, v = pal[k]; if (!v) continue; const o = (i >> 8) | (i >> 4 & 15) << 4 | (i & 15) << 8; if (!ids[o]) ids[o] = v; }
      }
      const id = `${X},${Z}`; let col = cols.get(id); if (!col) cols.set(id, col = { x: X, z: Z, parts: [] }); col.parts.push({ y, fill: put => { for (let i = 0; i < 4096; i++) if (ids[i]) put(i, ids[i]); } });
    } catch { bad++; }
  }
  const o = land([...cols.values()], b, { World: str(info.LevelName) || undefined, Chunks: cols.size, 'Could not read': bad ? `${bad} pieces` : undefined }), f = files(z, p => z.read(p)); return { ...o, also: [{ name: 'Files', view: f.view }], read: f.read };
}

/** Add-ons: a wall of their pictures, with the files behind it. */
export async function pack({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), f = files(z, p => z.read(p)), man = z.list().filter(e => /(^|\/)manifest\.json$/i.test(e.path)); if (!man.length && !z.list().some(e => /\.mcpack$/i.test(e.path))) throw new Error('not a Minecraft add-on'); let head: { name?: string; description?: string } = {};
  try { head = JSON.parse((await z.text(man[0].path)).replace(/^\uFEFF/, '').replace(/^\s*\/\/.*$/gm, '')).header ?? {}; if (/^pack\./.test(head.name ?? '')) { const l = z.list().find(e => /texts\/en_US\.lang$/i.test(e.path)), t = l ? await z.text(l.path) : ''; for (const k of ['name', 'description'] as const) { const m = t.match(new RegExp(`^pack\\.${k}=(.*)$`, 'm')); head[k] = m?.[1].trim(); } } } catch { /* a pack without a readable name */ }
  const boards: (Page & { x: number; y: number })[] = []; let x = 0, y = 0, tall = 0; const pics = z.list().filter(e => /\.png$/i.test(e.path) && e.size < 4e6).sort((a, e) => +/pack_icon/.test(e.path) - +/pack_icon/.test(a.path) || a.path.localeCompare(e.path)).slice(0, 600), wide = Math.max(6, Math.ceil(Math.sqrt(pics.length) * 1.3)) * 152;
  for (const p of pics) { const d = await z.read(p.path), r = new Reader(d, false, 16); if (d.length < 33) continue; const w = r.u32(), h = r.u32(); if (!w || !h || w > 8192 || h > 8192) continue; const k = Math.min(128 / w, 128 / h), W = Math.max(1, w * k), H = Math.max(1, h * k); if (x + 128 > wide) { x = 0; y += tall + 48; tall = 0; } boards.push({ x: x + (128 - W) / 2, y: y + 128 - H, w: W, h: H, name: p.path.split('/').pop()!.replace(/\.png$/i, ''), image: { w, h, blob: { type: 'image/png', data: d } } }); x += 152; tall = 128; }
  const facts = { Name: head.name?.replace(/§./g, ''), About: head.description?.replace(/§./g, ''), Pictures: boards.length || undefined }; return boards.length > 1 ? { view: { kind: 'boards', boards }, facts, also: [{ name: 'Files', view: f.view }], read: f.read } : { ...f, facts };
}
