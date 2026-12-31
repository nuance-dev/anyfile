// Zarr and N5: folders of small packed blocks beside a page of JSON. They travel as one ZIP file.
import { Zip } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { blosc, bunzip2, gunzip, lz4, ready, unbitshuffle, unshuffle, zlib, zstd } from './codecs.ts';
import { bound, count, type Arr, type Attrs, type Tree } from './model.ts';
import { decode, dtype } from './npy.ts';

type Obj = { [k: string]: Json };
type Undo = (b: Bytes, n: number) => Bytes;
interface Store { list: string[]; read(p: string): Promise<Bytes | null> }
const obj = (v: Json | undefined): Obj => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const parse = (b: Bytes | null): Obj => { if (!b) return {}; try { return obj(JSON.parse(new TextDecoder().decode(b).replace(/([:\[,]\s*)(-?Infinity|NaN)/g, '$1"$2"')) as Json); } catch { return {}; } };
const V3: Record<string, string> = { bool: '|b1', int8: '|i1', uint8: '|u1', int16: '<i2', uint16: '<u2', int32: '<i4', uint32: '<u4', int64: '<i8', uint64: '<u8', float16: '<f2', float32: '<f4', float64: '<f8', complex64: '<c8', complex128: '<c16' };
function codec(c: Obj, w: number): Undo {
  const id = String(c.id ?? c.name ?? c.type), g = { ...c, ...obj(c.configuration) }; switch (id) {
    case 'blosc': return b => blosc(b); case 'zlib': return (b, n) => zlib(b, n); case 'gzip': return (b, n) => g.useZlib ? zlib(b, n) : gunzip(b, n); case 'zstd': return (b, n) => zstd(b, n); case 'bz2': case 'bzip2': return (b, n) => bunzip2(b, n); case 'lz4': return b => { const k = new DataView(b.buffer, b.byteOffset, 4).getUint32(0, true); return lz4(b.subarray(4), bound(k)); };
    case 'raw': case 'vlen-utf8': return b => b; case 'crc32c': return b => b.subarray(0, b.length - 4); case 'shuffle': return b => unshuffle(b, Number(g.elementsize ?? w)); case 'bitshuffle': return b => unbitshuffle(b, w);
    case 'delta': return b => { const t = dtype(String(g.dtype)), d = decode(b, t, b.length / t.w); if (d.k !== 'num' || d.a instanceof BigInt64Array || d.a instanceof BigUint64Array) throw new Error('Packed in an unusual way.'); for (let i = 1; i < d.a.length; i++) d.a[i] += d.a[i - 1]; return new Uint8Array(d.a.buffer as ArrayBuffer); };
    case 'fixedscaleoffset': return b => { const t = dtype(String(g.astype ?? g.dtype)), d = decode(b, t, b.length / t.w), o = dtype(String(g.dtype)); if (d.k !== 'num') throw new Error('damaged'); const v = Float64Array.from(d.a as Float64Array, x => Number(x) / Number(g.scale) + Number(g.offset)); return new Uint8Array((o.w === 4 ? Float32Array.from(v) : v).buffer as ArrayBuffer); };
    default: throw new Error(`Packed in an unusual way (${id}).`);
  }
}
/** Fits blocks into rows a to b. sub, when given, is the shape of the block that was read. */
function lay(out: Uint8Array, d: Bytes, o: number[], chunk: number[], shape: number[], w: number, a: number, b: number, f = false) {
  const n = shape.length; if (!n) { out.set(d.subarray(0, w)); return; } const st = new Array<number>(n).fill(1), cs = new Array<number>(n).fill(1); for (let k = n - 2; k >= 0; k--) st[k] = st[k + 1] * shape[k + 1]; if (f) for (let k = 1; k < n; k++) cs[k] = cs[k - 1] * chunk[k - 1]; else for (let k = n - 2; k >= 0; k--) cs[k] = cs[k + 1] * chunk[k + 1];
  const l = chunk.map((c, k) => Math.min(c, shape[k] - o[k])), ix = new Array<number>(n).fill(0); if (l.some(x => x <= 0)) return; const whole = cs[n - 1] === 1 && n > 1; for (;;) { let q = 0, g = 0; for (let k = 0; k < n; k++) { q += ix[k] * cs[k]; g += (o[k] + ix[k] - (k ? 0 : a)) * st[k]; } const row = o[0] + ix[0]; if (row >= a && row < b) { if (whole) out.set(d.subarray(q * w, (q + l[n - 1]) * w), g * w); else out.set(d.subarray(q * w, (q + 1) * w), g * w); } let k = whole ? n - 2 : n - 1; while (k >= 0 && ++ix[k] >= l[k]) ix[k--] = 0; if (k < 0) break; }
}
function array(s: Store, dir: string, path: string, shape: number[], chunk: number[], raw: string | Json, undo: Undo[], key: (i: number[]) => string, fill: Json, attrs: Attrs, dims?: (string | undefined)[], f = false, shard?: { inner: number[]; undo: Undo[]; tail: Undo[]; end: boolean }, n5 = false): Arr {
  const t = dtype(raw), w = t.w, bytes = count(chunk) * w; if (chunk.length !== shape.length || chunk.some(c => !(c > 0)) || shape.some(x => !(x >= 0))) throw new Error('damaged'); bound(bytes);
  const say = t.fields ? 'table' : t.t === 'b' ? 'true or false' : t.t === 'c' ? 'complex numbers' : 'SUaO'.includes(t.t) ? 'text' : t.t === 'M' ? 'dates' : ({ i: 'int', u: 'uint', f: 'float' } as Record<string, string>)[t.t] + w * 8;
  const blank = (n: number) => { const o = new Uint8Array(bound(n * w)); let v: number | null = typeof fill === 'number' ? fill : fill === 'NaN' ? NaN : fill === 'Infinity' ? Infinity : fill === '-Infinity' ? -Infinity : null; if (v && /[fiu]/.test(t.t) || Number.isNaN(v)) { v ??= 0; const one = new Uint8Array(w), dv = new DataView(one.buffer); if (t.t === 'f') { if (w === 4) dv.setFloat32(0, v, t.le); else if (w === 8) dv.setFloat64(0, v, t.le); } else if (w === 1) one[0] = v; else if (w === 2) dv.setInt16(0, v, t.le); else if (w === 4) dv.setInt32(0, v, t.le); else if (w === 8 && Number.isSafeInteger(v)) dv.setBigInt64(0, BigInt(v), t.le); for (let i = 0; i < n; i++) o.set(one, i * w); } return o; };
  return { path, shape, type: say, size: count(shape) * w, attrs, dims, fill: typeof fill === 'number' && fill !== 0 ? fill : undefined, async load(a, b) {
    const per = count(shape.slice(1)), n = shape.length ? (b - a) * per : 1, out = blank(n), grid = shape.map((x, i) => Math.ceil(x / chunk[i])), from = shape.length ? Math.floor(a / chunk[0]) : 0, to = shape.length ? Math.min(grid[0], Math.ceil(b / chunk[0])) : 1, rest = count(grid.slice(1)); if ((to - from) * rest > 1e6) throw new Error('Too many pieces.'); let seen = 0;
    for (let i = from; i < to; i++) for (let j = 0; j < rest; j++) {
      const ix = new Array<number>(shape.length); let q = j; for (let k = shape.length - 1; k > 0; k--) { ix[k] = q % grid[k]; q = Math.floor(q / grid[k]); } if (shape.length) ix[0] = i; const packed = await s.read(dir + key(ix)); if (!packed) continue; seen++; const o = ix.map((x, k) => x * chunk[k]);
      if (!shard) { let d: Bytes = packed, c = chunk; if (n5) { const v = new DataView(d.buffer, d.byteOffset, d.byteLength), mode = v.getUint16(0), k = v.getUint16(2); c = Array.from({ length: k }, (_, i) => v.getUint32(4 + i * 4)).reverse(); d = d.subarray(4 + k * 4 + (mode ? 4 : 0)); } for (const u of undo) d = u(d, bytes); lay(out, d, o, c, shape, w, a, b, f); continue; }
      const g = chunk.map((x, k) => Math.ceil(x / shard.inner[k])), m = count(g); let e: Bytes = shard.end ? packed.subarray(packed.length - m * 16 - shard.tail.length * 4) : packed.subarray(0, m * 16 + shard.tail.length * 4); for (const u of shard.tail) e = u(e, m * 16); const v = new DataView(e.buffer, e.byteOffset, e.byteLength);
      for (let p = 0; p < m; p++) { const at = v.getBigUint64(p * 16, true), size = v.getBigUint64(p * 16 + 8, true); if (at === 0xffffffffffffffffn) continue; let d: Bytes = packed.subarray(Number(at), Number(at + size)); for (const u of shard.undo) d = u(d, count(shard.inner) * w); const z = new Array<number>(g.length); let q = p; for (let k = g.length - 1; k >= 0; k--) { z[k] = q % g[k]; q = Math.floor(q / g[k]); } lay(out, d, o.map((x, k) => x + z[k] * shard.inner[k]), shard.inner, shape, w, a, b, f); }
    }
    if (!seen && count(shape)) throw new Error('The numbers are kept in other files.'); if (t.t === 'O') throw new Error('Holds Python objects.'); return decode(out, t, n, String(raw));
  } };
}
const up = (p: string) => p.slice(0, p.lastIndexOf('/') + 1), named = (dir: string, root: string) => dir.slice(root.length).replace(/\/$/, '');
export async function store(s: Store): Promise<Tree> {
  await ready(); const heads = s.list.filter(p => /(^|\/)(zarr\.json|\.zarray|\.zgroup|attributes\.json)$/.test(p)).sort((a, b) => a.length - b.length); if (!heads.length) throw new Error('not Zarr'); const root = up(heads[0]), arrays: Arr[] = [], groups = new Set<string>(); let attrs: Attrs = {}, lost = 0;
  for (const h of heads.slice(0, 5000)) {
    const dir = up(h), path = named(dir, root), m = parse(await s.read(h)); try {
      if (h.endsWith('.zgroup')) { if (path) groups.add(path); else attrs = parse(await s.read(dir + '.zattrs')); }
      else if (h.endsWith('.zarray')) { const w = dtype(m.dtype).w, un = [m.compressor, ...[...(Array.isArray(m.filters) ? m.filters : [])].reverse()].filter(Boolean).map(c => codec(obj(c), w)), sep = String(m.dimension_separator ?? '.'), a = parse(await s.read(dir + '.zattrs')); arrays.push(array(s, dir, path, m.shape as number[], m.chunks as number[], m.dtype, un, i => i.length ? i.join(sep) : '0', m.fill_value, a, Array.isArray(a._ARRAY_DIMENSIONS) ? a._ARRAY_DIMENSIONS as string[] : undefined, m.order === 'F')); }
      else if (h.endsWith('zarr.json')) {
        if (m.node_type === 'group') { if (path) groups.add(path); else attrs = obj(m.attributes); continue; } if (m.node_type !== 'array') continue; let chunk = obj(obj(m.chunk_grid).configuration).chunk_shape as number[]; const type = typeof m.data_type === 'string' ? V3[m.data_type] : undefined; if (!type) throw new Error('unknown numbers'); const w = dtype(type).w; let dt = type;
        const plan = (l: Json | undefined) => { const u: Undo[] = []; for (const c of (Array.isArray(l) ? l : []).map(obj)) { if (c.name === 'bytes') { if (obj(c.configuration).endian === 'big') dt = type.replace('<', '>'); } else if (c.name === 'transpose') { const o = obj(c.configuration).order; if (o !== 'C' && !(Array.isArray(o) && o.every((x, i) => x === i))) throw new Error('Stored in an unusual order.'); } else u.unshift(codec(c, w)); } return u; }, list = (m.codecs as Json[]).map(obj), sh = list.find(c => c.name === 'sharding_indexed'); let shard: Parameters<typeof array>[12], un: Undo[] = []; if (sh) { const c = obj(sh.configuration), tail = (c.index_codecs as Json[] ?? []).map(obj).filter(x => x.name !== 'bytes').map(x => codec(x, 8)); shard = { inner: c.chunk_shape as number[], undo: plan(c.codecs), tail, end: c.index_location !== 'start' }; } else un = plan(m.codecs);
        const e = obj(m.chunk_key_encoding), v2 = e.name === 'v2', sep = String(obj(e.configuration).separator ?? (v2 ? '.' : '/')); chunk ??= []; const names = Array.isArray(m.dimension_names) ? m.dimension_names.map(x => typeof x === 'string' ? x : undefined) : undefined; arrays.push(array(s, dir, path, m.shape as number[], chunk, dt, un, i => v2 ? (i.length ? i.join(sep) : '0') : ['c', ...i].join(sep), m.fill_value, obj(m.attributes), names, false, shard));
      } else { if (!m.dimensions) { if (path) groups.add(path); else attrs = m; continue; } const { dimensions, blockSize, dataType, compression, compressionType, ...a } = m, type = V3[String(dataType)]; if (!type) throw new Error('unknown numbers'); const c = obj(compression), un = c.type === 'raw' || compressionType === 'raw' ? [] : [codec(compressionType ? { type: compressionType } : c, 1)]; arrays.push(array(s, dir, path, [...dimensions as number[]].reverse(), [...blockSize as number[]].reverse(), type.replace('<', '>'), un, i => [...i].reverse().join('/'), 0, a, Array.isArray(a.axes) ? [...a.axes as string[]].reverse() : undefined, false, undefined, true)); }
    } catch { lost++; }
  }
  if (!arrays.length) throw new Error('No arrays inside.'); return { arrays, groups: [...groups], attrs, facts: lost ? { 'Not shown': `${lost} arrays` } : {} };
}
export const zipped = (b: Bytes): Promise<Tree> => { const z = new Zip(b); return store({ list: z.list().filter(e => !e.dir).map(e => e.path), read: async p => z.has(p) ? z.read(p) : null }); };
/** One array's own page of JSON, with its blocks beside it on the disk. */
export const beside = (name: string, b: Bytes, sibling: (n: string) => Promise<Bytes | null>): Promise<Tree> => store({ list: [name], read: async p => p === name ? b : sibling(p) });
