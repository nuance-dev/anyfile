// Arrow: the file, the stream, and the first Feather format. All of it is FlatBuffers and plain arrays.
import { ascii } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { Fb } from './fb.ts';
import { date, decimal, bigLE, f32, half, rowsFor, span, stamp, time, type Grid, type Unit, type Val } from './grid.ts';
import { lz4Frame } from './lz4.ts';

const UNITS: Unit[] = ['s', 'ms', 'us', 'ns'], text = new TextDecoder();
interface Field { name: string; type: number; t: Fb | null; kids: Field[]; dict?: { id: string; index: Field }; meta: Record<string, string> }
interface Batch { rb: Fb; body: Bytes }
type Zstd = (b: Bytes, size: number) => Uint8Array;

const pairs = (f: Fb, i: number) => Object.fromEntries(f.kids(i).map(k => [k.str(0), k.str(1)]));
const field = (f: Fb, deep = 0): Field => { if (deep > 40) throw new Error('nested too deep'); const d = f.child(4); return { name: f.str(0), type: f.u8(2), t: f.child(3), kids: f.kids(5).map(k => field(k, deep + 1)), meta: pairs(f, 6), ...(d ? { dict: { id: String(d.big(0)), index: { name: '', type: 2, t: d.child(1), kids: [], meta: {} } } } : {}) }; };

/** Walks the messages one after the other, as a stream is read. */
function* messages(b: Bytes, p: number): Generator<{ m: Fb; body: Bytes }> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (p + 8 <= b.length) {
    let n = v.getInt32(p, true); p += 4; if (n === -1) { n = v.getInt32(p, true); p += 4; } if (n === 0) return; if (n < 0 || p + n > b.length) { const big = v.getInt32(p - 4, false); if (big <= 0 || p + big > b.length) return; n = big; }
    const m = Fb.root(b.subarray(p, p + n)), len = m.i64(3); p += n; if (len < 0) return; yield { m, body: b.subarray(p, Math.min(b.length, p + len)) }; p += len;
  }
}
function* blocks(b: Bytes, foot: Fb, i: number): Generator<{ m: Fb; body: Bytes }> {
  const { p, n } = foot.vec(i, 24); for (let k = 0; k < n; k++) { const q = p + k * 24, at = Number(foot.v.getBigInt64(q, true)), head = foot.v.getInt32(q + 8, true), len = Number(foot.v.getBigInt64(q + 16, true)); if (at < 0 || head < 8 || at + head + len > b.length) throw new RangeError('block past the end'); const old = new DataView(b.buffer, b.byteOffset + at, 4).getInt32(0, true) !== -1; yield { m: Fb.root(b.subarray(at + (old ? 4 : 8), at + head)), body: b.subarray(at + head, at + head + len) }; }
}

/** Turns one batch into columns of values. Nodes and buffers lie in the order the fields are met. */
class Decoder {
  private node = 0; private buf = 0; private vari = 0; private readonly nodes; private readonly bufs; private readonly varis; private readonly codec: number;
  private readonly b: Batch; private readonly le: boolean; private readonly dicts: Map<string, Val[]>; private readonly zstd: Zstd;
  constructor(b: Batch, le: boolean, dicts: Map<string, Val[]>, zstd: Zstd) { this.b = b; this.le = le; this.dicts = dicts; this.zstd = zstd; this.nodes = b.rb.vec(1, 16); this.bufs = b.rb.vec(2, 16); this.varis = b.rb.vec(4, 8); const c = b.rb.child(3); this.codec = c ? c.u8(0) : -1; }
  private next(): Bytes {
    if (this.buf >= this.bufs.n) throw new RangeError('buffer missing'); const v = this.b.rb.v, q = this.bufs.p + this.buf++ * 16, at = Number(v.getBigInt64(q, true)), len = Number(v.getBigInt64(q + 8, true)); if (at < 0 || len < 0 || at + len > this.b.body.length) throw new RangeError('buffer past the end'); const b = this.b.body.subarray(at, at + len);
    if (this.codec < 0 || len < 8) return b; const size = Number(new DataView(b.buffer, b.byteOffset).getBigInt64(0, true)); if (size === -1) return b.subarray(8); if (size < 0 || size > 2 ** 31 || size > (len + 64) * 40000) throw new RangeError('buffer too large'); return this.codec === 0 ? lz4Frame(b.subarray(8), size) : this.zstd(b.subarray(8), size);
  }
  private num<T>(b: Bytes, size: number, n: number, get: (v: DataView, p: number, le: boolean) => T): T[] { if (n * size > b.length) throw new RangeError('values missing'); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: T[] = new Array(n), le = this.le; for (let i = 0; i < n; i++) out[i] = get(v, i * size, le); return out; }
  private i32(b: Bytes, n: number) { return this.num(b, 4, n, (v, p, le) => v.getInt32(p, le)); }
  private big(b: Bytes, n: number, signed = true) { return this.num(b, 8, n, (v, p, le) => signed ? v.getBigInt64(p, le) : v.getBigUint64(p, le)); }
  private offs(n: number, large: boolean) { const b = this.next(); if (!b.length) return new Array<number>(n + 1).fill(0); return large ? this.big(b, n + 1).map(Number) : this.i32(b, n + 1); }
  private wide(b: Bytes, size: number, n: number): bigint[] { if (n * size > b.length) throw new RangeError('values missing'); return Array.from({ length: n }, (_, i) => { const x = b.slice(i * size, (i + 1) * size); return bigLE(this.le ? x : x.reverse()); }); }

  column(f: Field, n: number, whole = false): Val[] {
    const { p, n: nn } = this.nodes; if (this.node >= nn) throw new RangeError('column missing'); const q = p + this.node++ * 16, len = Number(this.b.rb.v.getBigInt64(q, true)), nulls = Number(this.b.rb.v.getBigInt64(q + 8, true)), real = f.dict ? f.dict.index : f; if (len < 0 || len > 2 ** 31) throw new RangeError('length'); n = whole ? len : Math.min(n, len);
    const noMask = real.type === 1 || real.type === 14 || real.type === 22, old = real.type === 14 && this.v4, mask = noMask && !old ? null : this.next(); let out = this.values(real, n, len);
    if (mask && nulls && mask.length * 8 >= n) for (let i = 0; i < n; i++) if (!(mask[i >> 3] >> (i & 7) & 1)) out[i] = null;
    if (f.dict) { const d = this.dicts.get(f.dict.id) ?? []; out = out.map(i => i === null ? null : d[Number(i)] ?? null); } return out;
  }
  v4 = false;
  private values(f: Field, n: number, len: number): Val[] {
    const t = f.t;
    switch (f.type) {
      case 1: return new Array(n).fill(null);
      case 2: { const bits = t!.i32(0), s = t!.bool(1), b = this.next(); return bits === 8 ? this.num(b, 1, n, (v, p) => s ? v.getInt8(p) : v.getUint8(p)) : bits === 16 ? this.num(b, 2, n, (v, p, le) => s ? v.getInt16(p, le) : v.getUint16(p, le)) : bits === 32 ? this.num(b, 4, n, (v, p, le) => s ? v.getInt32(p, le) : v.getUint32(p, le)) : this.big(b, n, s); }
      case 3: { const k = t!.i16(0), b = this.next(); return k === 2 ? this.num(b, 8, n, (v, p, le) => v.getFloat64(p, le)) : k === 1 ? this.num(b, 4, n, (v, p, le) => f32(v.getFloat32(p, le))) : this.num(b, 2, n, (v, p, le) => half(v.getUint16(p, le))); }
      case 4: case 5: case 19: case 20: { const o = this.offs(n, f.type > 18), b = this.next(), str = f.type === 5 || f.type === 20; return Array.from({ length: n }, (_, i) => { const x = b.subarray(o[i], o[i + 1]); return str ? text.decode(x) : x; }); }
      case 6: { const b = this.next(); if (b.length * 8 < n) throw new RangeError('values missing'); return Array.from({ length: n }, (_, i) => !!(b[i >> 3] >> (i & 7) & 1)); }
      case 7: { const scale = t!.i32(1), size = t!.i32(2, 128) / 8; if (![4, 8, 16, 32].includes(size)) throw new Error('decimal'); return this.wide(this.next(), size, n).map(v => decimal(v, scale)); }
      case 8: return t!.i16(0, 1) === 0 ? this.i32(this.next(), n).map(date) : this.big(this.next(), n).map(v => date(Math.floor(Number(v) / 864e5)));
      case 9: { const u = UNITS[t!.i16(0, 1)], b = this.next(); return (t!.i32(1, 32) === 32 ? this.i32(b, n) : this.big(b, n)).map(v => time(v, u)); }
      case 10: { const u = UNITS[t!.i16(0)], utc = !!t!.at(1) && t!.str(1) !== ''; return this.big(this.next(), n).map(v => stamp(v, u, utc)); }
      case 11: { const u = t!.i16(0), b = this.next(); return u === 0 ? this.i32(b, n).map(m => span(m, 0, 0n)) : u === 1 ? this.num(b, 8, n, (v, p, le) => span(0, v.getInt32(p, le), BigInt(v.getInt32(p + 4, le)) * 1000000n)) : this.num(b, 16, n, (v, p, le) => span(v.getInt32(p, le), v.getInt32(p + 4, le), v.getBigInt64(p + 8, le))); }
      case 18: { const u = [10n ** 9n, 10n ** 6n, 1000n, 1n][t!.i16(0, 1)]; return this.big(this.next(), n).map(v => span(0, 0, v * u)); }
      case 12: case 21: { const o = this.offs(n, f.type === 21), k = this.column(f.kids[0], o[n] ?? 0); return Array.from({ length: n }, (_, i) => k.slice(o[i], o[i + 1])); }
      case 25: case 26: { const g = () => { const b = this.next(); return f.type === 26 ? this.big(b, n).map(Number) : this.i32(b, n); }, o = g(), s = g(), k = this.column(f.kids[0], 0, true); return o.map((a, i) => k.slice(a, a + s[i])); }
      case 13: { const k = f.kids.map(c => this.column(c, n)); return Array.from({ length: n }, (_, i) => Object.fromEntries(f.kids.map((c, j) => [c.name, k[j][i]]))); }
      case 14: { const ids = this.next(), dense = t!.i16(0) === 1, o = dense ? this.i32(this.next(), n) : null, tv = t!.vec(1, 4), codes = tv.n ? Array.from({ length: tv.n }, (_, i) => t!.v.getInt32(tv.p + i * 4, true)) : f.kids.map((_, i) => i), k = f.kids.map(c => this.column(c, 0, true)); return Array.from({ length: n }, (_, i) => k[codes.indexOf(ids[i])]?.[o ? o[i] : i] ?? null); }
      case 15: { const w = t!.i32(0), b = this.next(); if (w < 0 || w * n > b.length) throw new RangeError('values missing'); return Array.from({ length: n }, (_, i) => b.subarray(i * w, i * w + w)); }
      case 16: { const w = t!.i32(0); if (w < 0) throw new RangeError('list size'); const k = this.column(f.kids[0], n * w); return Array.from({ length: n }, (_, i) => k.slice(i * w, i * w + w)); }
      case 17: { const o = this.offs(n, false), k = this.column(f.kids[0], o[n] ?? 0) as Record<string, Val>[], [a, b] = f.kids[0].kids.map(c => c.name); return Array.from({ length: n }, (_, i) => Object.fromEntries(k.slice(o[i], o[i + 1]).filter(Boolean).map(e => [String(e[a]), e[b]]))); }
      case 22: { const ends = this.column(f.kids[0], 0, true).map(Number), k = this.column(f.kids[1], 0, true), out: Val[] = new Array(n); for (let i = 0, r = 0; i < n; i++) { while (r < ends.length && ends[r] <= i) r++; out[i] = k[r] ?? null; } return out; }
      case 23: case 24: { const w = this.next(), many = this.vari < this.varis.n ? Number(this.b.rb.v.getBigInt64(this.varis.p + this.vari++ * 8, true)) : 0; if (many > this.bufs.n) throw new RangeError('buffers'); const bs = Array.from({ length: many }, () => this.next()); return this.num(w, 16, n, (v, p, le) => { const l = v.getInt32(p, le), x = l <= 12 ? w.subarray(p + 4, p + 4 + l) : (bs[v.getInt32(p + 8, le)] ?? w.subarray(0, 0)).subarray(v.getInt32(p + 12, le), v.getInt32(p + 12, le) + l); return f.type === 24 ? text.decode(x) : x; }); }
    }
    throw new Error(`column type ${f.type} (${len})`);
  }
}

export async function readArrow(b: Bytes, name: string): Promise<{ grid: Grid; meta: Record<string, string>; fields: Field[]; packed: string }> {
  const file = ascii(b, 0, 6) === 'ARROW1'; let zstd: Zstd = () => { throw new Error('zstd'); };
  let schema: Fb | null = null, v4 = false; const dictMsgs: { m: Fb; body: Bytes }[] = [], batchMsgs: { m: Fb; body: Bytes }[] = [];
  if (file && ascii(b, b.length - 6) === 'ARROW1') try { const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getInt32(b.length - 10, true), foot = Fb.root(b.subarray(b.length - 10 - n, b.length - 10)); schema = foot.child(1); dictMsgs.push(...blocks(b, foot, 2)); batchMsgs.push(...blocks(b, foot, 3)); } catch { schema = null; dictMsgs.length = batchMsgs.length = 0; }
  if (!schema) for (const x of messages(b, file ? 8 : 0)) { const k = x.m.u8(1); if (k === 1) schema ??= x.m.child(2); else if (k === 2) dictMsgs.push(x); else if (k === 3) batchMsgs.push(x); }
  if (!schema) throw new Error('This file ends before its columns are named.');
  const s = schema, le = s.i16(0) === 0, fields = s.kids(1).map(f => field(f)), meta = pairs(s, 2), dicts = new Map<string, Val[]>(), byId = new Map<string, Field>(), seek = (f: Field) => { if (f.dict) byId.set(f.dict.id, f); f.kids.forEach(seek); }; fields.forEach(seek);
  const codec = [...dictMsgs.map(x => x.m.child(2)?.child(1) ?? null), ...batchMsgs.map(x => x.m.child(2))].map(r => r?.child(3)).find(Boolean)?.u8(0) ?? -1; if (codec === 1) { const z = await import('fzstd'); zstd = (x, size) => z.decompress(x, new Uint8Array(size)); }
  const load = (left: { m: Fb; body: Bytes }[], last = false) => { const wait: typeof left = []; for (const x of left) { const d = x.m.child(2)!, id = String(d.big(0)), f = byId.get(id); if (!f) continue; const inner: string[] = [], look = (k: Field) => { if (k.dict) inner.push(k.dict.id); k.kids.forEach(look); }; f.kids.forEach(look); if (!last && inner.some(i => !dicts.has(i))) { wait.push(x); continue; } const rb = d.child(1)!, dec = new Decoder({ rb, body: x.body }, le, dicts, zstd); dec.v4 = x.m.i16(0) < 4; const vals = dec.column({ ...f, dict: undefined }, rb.i64(0)); dicts.set(id, d.bool(2) ? [...dicts.get(id) ?? [], ...vals] : vals); } return wait; };
  let wait = load(dictMsgs); if (wait.length) wait = load(wait); if (wait.length) load(wait, true);
  const cap = rowsFor(fields.length), cols: Val[][] = fields.map(() => []); let rows = 0, total = 0, short = false;
  for (const x of batchMsgs) { const rb = x.m.child(2)!, n = rb.i64(0); total += n; if (rows >= cap || short) continue; const dec = new Decoder({ rb, body: x.body }, le, dicts, zstd), take = Math.min(n, cap - rows); dec.v4 = x.m.i16(0) < 4; try { const got = fields.map(f => dec.column(f, take)); got.forEach((g, c) => { for (const v of g) cols[c].push(v); }); rows += take; } catch (e) { if (!rows) throw e; short = true; } }
  return { grid: { name: name.replace(/\.[^.]+$/, ''), names: fields.map(f => f.name), rows, total, at: (r, c) => cols[c][r] }, meta, fields, packed: codec === 1 ? 'Zstandard' : codec === 0 ? 'LZ4' : '' };
}

/** Feather as it was before Arrow had a file format of its own. */
export function readFeather(b: Bytes, name: string): { grid: Grid; about: string } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint32(b.length - 8, true); if (n > b.length - 12) throw new RangeError('This file ends too early.'); const t = Fb.root(b.subarray(b.length - 8 - n, b.length - 8)), total = t.i64(1), list = t.kids(2), rows = Math.min(total, rowsFor(list.length)), pad = (x: number) => Math.ceil(x / 8) * 8;
  const array = (a: Fb, want: number): Val[] => {
    const k = a.u8(0), len = a.i64(3), m = Math.min(want, len), nulls = a.i64(4); let p = a.i64(2); if (p < 0 || p > b.length || len < 0) throw new RangeError('column past the end'); const mask = nulls ? p : -1; if (nulls) p += pad(Math.ceil(len / 8)); let out: Val[];
    const each = <T,>(size: number, get: (q: number) => T) => { if (p + size * m > b.length) throw new RangeError('column past the end'); return Array.from({ length: m }, (_, i) => get(p + i * size)); };
    if (k === 11 || k === 12 || k === 17 || k === 18) { const w = k > 16 ? 8 : 4, o = Array.from({ length: m + 1 }, (_, i) => w === 8 ? Number(v.getBigInt64(p + i * 8, true)) : v.getInt32(p + i * 4, true)), d = p + pad((len + 1) * w); out = Array.from({ length: m }, (_, i) => { const x = b.subarray(d + o[i], d + o[i + 1]); return k === 11 || k === 17 ? text.decode(x) : x; }); }
    else if (k === 0) out = Array.from({ length: m }, (_, i) => !!(b[p + (i >> 3)] >> (i & 7) & 1));
    else { const G: Record<number, [number, (q: number) => Val]> = { 1: [1, q => v.getInt8(q)], 2: [2, q => v.getInt16(q, true)], 3: [4, q => v.getInt32(q, true)], 4: [8, q => v.getBigInt64(q, true)], 5: [1, q => b[q]], 6: [2, q => v.getUint16(q, true)], 7: [4, q => v.getUint32(q, true)], 8: [8, q => v.getBigUint64(q, true)], 9: [4, q => f32(v.getFloat32(q, true))], 10: [8, q => v.getFloat64(q, true)] }; if (!G[k]) throw new Error(`column type ${k}`); out = each(...G[k]); }
    if (mask >= 0) for (let i = 0; i < m; i++) if (!(b[mask + (i >> 3)] >> (i & 7) & 1)) out[i] = null; return out;
  };
  const cols = list.map(c => { const vals = array(c.child(1)!, rows), kind = c.u8(2), m = c.child(3); if (kind === 1 && m) { const lv = array(m.child(0)!, 2 ** 31); return vals.map(x => x === null ? null : lv[Number(x)] ?? null); } if (kind === 2) { const u = UNITS[m?.u8(0) ?? 3], utc = !!m?.at(1) && m.str(1) !== ''; return vals.map(x => x === null ? null : stamp(x, u, utc)); } if (kind === 3) return vals.map(x => x === null ? null : date(Number(x))); if (kind === 4) { const u = UNITS[m?.u8(0) ?? 3]; return vals.map(x => x === null ? null : time(x, u)); } return vals; });
  return { grid: { name: name.replace(/\.[^.]+$/, ''), names: list.map(c => c.str(0)), rows, total, at: (r, c) => cols[c][r] }, about: t.at(0) ? t.str(0) : '' };
}
