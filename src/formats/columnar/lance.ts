// Lance: one file of columns, and the folder of such files that makes a table. Pages came in one shape first (2.0), then in small chunks (2.1 on).
import type { Bytes } from '../../core/types.ts';
import { Zip, ascii } from '../../core/bytes.ts';
import { bigLE, date, decimal, f32, half, rowsFor, span, stamp, time, type Grid, type Unit, type Val } from './grid.ts';
import { lanes } from './lanes.ts';
import { lz4Block } from './lz4.ts';
import { num, nums, proto, str, subs, type Msg } from './proto.ts';

type Num = number | bigint;
interface Store { cls: 'i' | 'u' | 'f' | 'bit' | 'raw' | 'text' | 'bytes'; bits: number }
interface Field { name: string; id: number; type: string; kids: Field[] }
/** Marks a row whose whole group is empty, that many groups up. */
class Gone { readonly up: number; constructor(up: number) { this.up = up; } }
const utf = new TextDecoder(), norm = (x: bigint): Num => { const n = Number(x); return Number.isSafeInteger(n) ? n : x; }, dv = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength), pad = (n: number) => Math.ceil(n / 8) * 8;

function storeOf(t: string): Store {
  const p = t.split(':'), m = /^(u?)int(\d+)$/.exec(p[0]); if (m) return { cls: m[1] ? 'u' : 'i', bits: +m[2] };
  switch (p[0]) { case 'bool': return { cls: 'bit', bits: 1 }; case 'halffloat': return { cls: 'f', bits: 16 }; case 'float': return { cls: 'f', bits: 32 }; case 'double': return { cls: 'f', bits: 64 }; case 'string': case 'large_string': case 'json': return { cls: 'text', bits: 0 }; case 'binary': case 'large_binary': case 'blob': return { cls: 'bytes', bits: 0 }; case 'date32': case 'time32': return { cls: 'i', bits: 32 }; case 'date64': case 'time64': case 'timestamp': case 'duration': return { cls: 'i', bits: 64 }; case 'decimal': return { cls: 'raw', bits: +p[1] }; case 'fixed_size_binary': return { cls: 'raw', bits: +p[1] * 8 }; case 'null': return { cls: 'u', bits: 8 }; case 'dict': return storeOf(p[1]); }
  throw new Error(`type ${t}`);
}
const UN: Record<string, Unit> = { s: 's', ms: 'ms', us: 'us', ns: 'ns' };
const say = (t: string): ((x: Val) => Val) | null => { const p = t.split(':'); switch (p[0]) { case 'date32': return x => date(Number(x)); case 'date64': return x => date(Math.floor(Number(x) / 864e5)); case 'timestamp': return x => stamp(x, UN[p[1]], !!p[2] && p[2] !== '-'); case 'time32': case 'time64': return x => time(x, UN[p[1]]); case 'duration': return x => span(0, 0, BigInt(x as Num) * { s: 1000000000n, ms: 1000000n, us: 1000n, ns: 1n }[p[1] as 's']); case 'decimal': return x => decimal(bigLE(x as Bytes), +p[3]); } return null; };

/** n values of fixed size, straight from bytes. */
function fixed(b: Bytes, n: number, s: Store): Val[] {
  const w = s.bits / 8; if (n * s.bits > b.length * 8) throw new RangeError('values past the end'); if (s.bits === 1) return Array.from({ length: n }, (_, i) => s.cls === 'bit' ? !!(b[i >> 3] >> (i & 7) & 1) : b[i >> 3] >> (i & 7) & 1); if (s.cls === 'raw') return Array.from({ length: n }, (_, i) => b.subarray(i * w, i * w + w));
  const v = dv(b), out: Val[] = new Array(n), k = s.cls + s.bits; for (let i = 0, p = 0; i < n; i++, p += w) out[i] = k === 'i8' ? v.getInt8(p) : k === 'i16' ? v.getInt16(p, true) : k === 'i32' ? v.getInt32(p, true) : k === 'i64' ? norm(v.getBigInt64(p, true)) : k === 'u8' ? b[p] : k === 'u16' ? v.getUint16(p, true) : k === 'u32' ? v.getUint32(p, true) : k === 'u64' ? norm(v.getBigUint64(p, true)) : k === 'f32' ? f32(v.getFloat32(p, true)) : k === 'f64' ? v.getFloat64(p, true) : k === 'f16' ? half(v.getUint16(p, true)) : null; return out;
}
/** Bit patterns back into values of the column's own type. */
const mean = (xs: Num[], s: Store, bits: number): Val[] => { if (s.cls === 'u' && s.bits === bits) return xs; const d = new DataView(new ArrayBuffer(8)), b = new Uint8Array(d.buffer), one: Store = { cls: s.cls, bits }; return xs.map(x => { d.setBigUint64(0, BigInt(x), true); return s.cls === 'raw' ? b.slice(0, bits / 8) : fixed(b, 1, one)[0]; }); };
const spelled = (b: Bytes, s: Store): Val => s.cls === 'text' ? utf.decode(b) : b.slice();

/** The text table of FSST as Lance writes it: a count, the pieces, then their lengths. */
function pieces(t: Bytes): ((b: Bytes) => Bytes) { const n = t[0], on = t[3] & 1; if (!on) return b => b; return b => { const o: number[] = []; for (let i = 0; i < b.length; i++) if (b[i] === 255) o.push(b[++i]); else { const c = b[i], l = t[8 + n * 8 + c]; if (c >= n) throw new Error('damaged text'); for (let k = 0; k < l; k++) o.push(t[8 + c * 8 + k]); } return Uint8Array.from(o); }; }
type Zstd = (b: Bytes, n: number) => Bytes;
/** One squeezed run of values. Buffers are used up in the order the description names them. block: the whole thing is one buffer. */
class Unpack {
  readonly zstd: Zstd; constructor(zstd: Zstd) { this.zstd = zstd; }
  bits(e: Msg): number { const [k, x] = first(e), m = proto(x); return k === 1 || k === 4 || k === 5 ? num(m, 1) : k === 8 || k === 9 ? this.bits(subs(m, 1)[0]) : k === 10 ? this.bits(subs(m, 3)[0]) : 0; }
  run(e: Msg, bufs: Bytes[], n: number, s: Store, block = false): Val[] {
    const [k, x] = first(e), m = proto(x), next = () => { const b = bufs.shift(); if (!b) throw new RangeError('buffer missing'); return b; }; if (n > 2 ** 28) throw new RangeError('length');
    switch (k) {
      case 1: return subs(m, 2).length ? this.run(new Map([[1, [flatOf(num(m, 1))]]]), [this.open(subs(m, 2)[0], next())], n, s) : fixed(next(), n, { cls: s.cls, bits: num(m, 1) });
      case 2: return this.texts(next(), n, block).map(b => spelled(b, s));
      case 3: { const v = m.get(1)?.[0]; if (!(v instanceof Uint8Array)) return new Array(n).fill(null); return new Array(n).fill(s.bits ? fixed(v, 1, s)[0] : spelled(v, s)); }
      case 4: { const b = next(), type = num(m, 1), inner = proto(first(subs(m, 3)[0])[1]), w = num(inner, 1), whole = Math.floor(n / 1024) * 1024, tail = n - whole, full = Math.ceil(n / 1024) * 128 * w; if (b.length >= full) return mean(lanes(b, type, w, n), s, type); const a = whole ? lanes(b, type, w, whole) : [], r = fixed(b.subarray(whole / 8 * w), tail, { cls: 'u', bits: type }) as Num[]; return mean([...a, ...r], s, type); }
      case 5: { const b = next(), type = num(m, 1), out: Num[] = []; let p = 0; for (let i = 0; i < n; i += 1024) { const w = Number(fixed(b.subarray(p), 1, { cls: 'u', bits: type })[0]); p += type / 8; for (const y of lanes(b.subarray(p, p + 128 * w), type, w, Math.min(1024, n - i))) out.push(y); p += 128 * w; } return mean(out, s, type); }
      case 6: { const f = pieces(m.get(1)![0] as Bytes), raw = this.run(subs(m, 2)[0], bufs, n, { cls: 'bytes', bits: 0 }, block) as Bytes[]; return raw.map(b => spelled(f(b), s)); }
      case 8: { let a: Bytes, l: Bytes; if (block) { const b = next(), z = Number(dv(b).getBigUint64(0, true)); a = b.subarray(8, 8 + z); l = b.subarray(8 + z); } else { a = next(); l = next(); } const bits = this.bits(subs(m, 1)[0]), vals = fixed(a, Math.floor(a.length * 8 / bits), { cls: s.cls, bits }), out: Val[] = []; for (let i = 0; i < l.length && out.length < n; i++) for (let c = Math.min(l[i], n - out.length); c > 0; c--) out.push(vals[i]); if (out.length < n) throw new RangeError('runs end early'); return out; }
      case 9: { const b = next(), bits = this.bits(e), w = bits / 8, o = new Uint8Array(n * w); if (o.length > b.length) throw new RangeError('values past the end'); for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) o[i * w + j] = b[j * n + i]; return fixed(o, n, { cls: s.cls, bits }); }
      case 10: { const how = subs(m, 1)[0], inner = subs(m, 3)[0], many = first(inner)[0] === 8 && !block ? 2 : 1; const got = Array.from({ length: many }, () => this.open(how, next())); return this.run(inner, got, n, s, block); }
    }
    throw new Error(`packing ${k}`);
  }
  open(how: Msg, b: Bytes): Bytes { const v = dv(b), scheme = num(how, 1); const magic = [0, 4, 8].find(o => b.length >= o + 4 && v.getUint32(o, true) === 0xfd2fb528); if (scheme === 1) { const n = v.getUint32(0, true); if (n > 2 ** 30 || n > b.length * 300 + 64) throw new RangeError('part too large'); const o = new Uint8Array(n); lz4Block(b.subarray(4), o); return o; } if (magic === undefined) throw new Error('packed part'); return this.zstd(b.subarray(magic), magic === 8 ? Number(v.getBigUint64(0, true)) : magic ? v.getUint32(0, true) : 0); }
  private texts(b: Bytes, n: number, block: boolean): Bytes[] { const v = dv(b); let at = 0, base = 0, wide = 4; if (block) { wide = v.getUint32(0, true) / 8; base = v.getUint32(4, true); at = 8; if (wide === 8) { base = Number(v.getBigUint64(4, true)); at = 12; } } if (at + (n + 1) * wide > b.length) throw new RangeError('text past the end'); const o = (i: number) => base + (wide === 8 ? Number(v.getBigUint64(at + i * 8, true)) : v.getUint32(at + i * 4, true)); return Array.from({ length: n }, (_, i) => { if (o(i + 1) > b.length) throw new RangeError('text past the end'); return b.subarray(o(i), o(i + 1)); }); }
}
const first = (e: Msg): [number, Bytes] => { const [k, v] = [...e][0] ?? [0, []], x = v[0]; return [k, x instanceof Uint8Array ? x : new Uint8Array()]; };
const flatOf = (bits: number) => bits < 128 ? Uint8Array.of(8, bits) : Uint8Array.of(8, bits & 127 | 128, bits >> 7);

interface Page { bufs: Bytes[]; n: number; enc: Msg; kind: string }
interface Column { pages: Page[]; shared: Bytes[] }

export interface LanceFile { rows: number; fields: Field[]; column(f: Field, max: number): Val[] }
export async function lanceFile(b: Bytes): Promise<LanceFile> {
  const { decompress } = await import('fzstd'), un = new Unpack((x, n) => n ? decompress(x, new Uint8Array(n)) : decompress(x)), E = b.length, v = dv(b); if (E < 48 || ascii(b, E - 4, 4) !== 'LANC') throw new Error('This file ends too early, and a Lance table keeps its index at the end.'); const major = v.getUint16(E - 8, true), minor = v.getUint16(E - 6, true); if (major < 2 && !(major === 0 && minor === 3)) throw new Error('This table was made by an early Lance and cannot be read here.');
  const u = (p: number) => Number(v.getBigUint64(p, true)), cut = (at: number, n: number) => { if (at < 0 || n < 0 || at + n > E) throw new RangeError('part past the end'); return b.subarray(at, at + n); }, table = u(E - 32), globals = u(E - 24), many = v.getUint32(E - 12, true), old = major === 0 || minor === 0;
  if (many > E / 16) throw new RangeError('columns'); const desc = proto(cut(u(globals), u(globals + 8))), flat = subs(subs(desc, 1)[0], 1).map(f => ({ name: str(f, 2), id: num(f, 3), up: f.has(4) ? Number(BigInt.asIntN(32, BigInt(f.get(4)![0] as Num))) : 0, type: str(f, 5), kids: [] as Field[] })), byId = new Map(flat.map(f => [f.id, f])), fields: Field[] = []; for (const f of flat) (byId.get(f.up) !== f && f.up >= 0 && byId.get(f.up)?.kids || fields).push(f);
  const cols: Column[] = Array.from({ length: many }, (_, c) => { const m = proto(cut(u(table + c * 16), u(table + c * 16 + 8))), take = (o: Msg, a: number, z: number) => { const l = nums(o, z); return nums(o, a).map((p, i) => cut(p, l[i])); }; return { shared: take(m, 3, 4), pages: subs(m, 2).map(p => { const any = proto(subs(subs(p, 4)[0], 2)[0]?.get(1)?.[0] as Bytes ?? new Uint8Array()); return { bufs: take(p, 1, 2), n: num(p, 3), kind: str(any, 1), enc: proto(any.get(2)?.[0] as Bytes ?? new Uint8Array()) }; }) }; });
  const place = new Map<Field, number>(); let next = 0; const lay = (f: Field) => { if (old || !f.kids.length) place.set(f, next++); f.kids.forEach(lay); }; fields.forEach(lay);

  /* The first shape: every value at its place, lists as running ends. */
  const early = (f: Field, n: number): Val[] => {
    const col = cols[place.get(f)!], out: Val[] = []; if (!col) throw new RangeError('column missing'); if (f.type === 'struct') { const k = f.kids.map(x => early(x, n)); return Array.from({ length: n }, (_, i) => Object.fromEntries(f.kids.map((x, j) => [x.name, k[j][i]]))); }
    const s = f.kids.length ? { cls: 'u' as const, bits: 64 } : listed(f.type), ranges: ([number, number] | null)[] = []; let base = 0;
    const arr = (e: Msg, p: Page, m: number, s: Store): Val[] => {
      const [k, x] = first(e), o = proto(x); switch (k) {
        case 1: { const h = subs(o, 2)[0] ?? new Map(), from = num(h, 2) === 1 ? col.shared : p.bufs, bits = num(o, 1); let y = from[num(h, 1)]; if (!y) throw new RangeError('buffer missing'); const c = subs(o, 3)[0]; if (c && str(c, 1) && str(c, 1) !== 'none') y = un.zstd(y, 0); return fixed(y, m, { cls: s.cls, bits: s.cls === 'raw' ? s.bits : bits }); }
        case 2: { const [j, y] = first(o), q = proto(y); if (j === 3) return new Array(m).fill(null); if (j === 1) return arr(subs(q, 1)[0], p, m, s); const ok = arr(subs(q, 1)[0], p, m, { cls: 'bit', bits: 1 }), vals = arr(subs(q, 2)[0], p, m, s); return vals.map((x, i) => ok[i] ? x : null); }
        case 3: { const w = num(o, 1), it = arr(subs(o, 2)[0], p, m * w, s); return Array.from({ length: m }, (_, i) => it.slice(i * w, i * w + w)); }
        case 4: { const adj = num(o, 2), ends = arr(subs(o, 1)[0], p, m, { cls: 'u', bits: 64 }).map(Number); let at = 0; for (const e of ends) { const no = e >= adj, z = no ? e - adj : e; ranges.push(no ? null : [base + at, base + z]); at = z; } base += num(o, 3); return ends; }
        case 6: { const adj = num(o, 3), ends = arr(subs(o, 1)[0], p, m, { cls: 'u', bits: 64 }).map(Number), total = ends.length ? ends.at(-1)! % adj : 0, raw = !total ? new Uint8Array() : arr(subs(o, 2)[0], p, 1, { cls: 'raw', bits: Math.max(8, total * 8) }).map(q => q as Bytes)[0] ?? new Uint8Array(); let at = 0; return ends.map(e => { const no = e >= adj, z = no ? e - adj : e, y = raw.subarray(at, z); at = z; return no ? null : spelled(y, s); }); }
        case 7: { const items = arr(subs(o, 2)[0], p, num(o, 3), s); return arr(subs(o, 1)[0], p, m, { cls: 'u', bits: 64 }).map(i => Number(i) ? items[Number(i) - 1] ?? null : null); }
        case 8: { const g = pieces(o.get(2)![0] as Bytes); return arr(subs(o, 1)[0], p, m, { cls: 'bytes', bits: 0 }).map(x => x === null ? null : spelled(g(x as Bytes), s)); }
        case 10: case 12: { const h = subs(o, 3)[0] ?? new Map(), y = (num(h, 2) === 1 ? col.shared : p.bufs)[num(h, 1)]; if (!y) throw new RangeError('buffer missing'); const w = num(o, 1), type = num(o, 2); if (k === 12) return mean(lanes(y, type, w, m), s, type); const raw = bitsOf(y, m, w); return num(o, 4) ? raw.map(q => norm(BigInt.asIntN(w, BigInt(q)))) : mean(raw, s, type); }
        case 11: return arr(subs(o, 1)[0], p, m, { cls: 'raw', bits: num(o, 2) * 8 });
      } throw new Error(`packing ${k}`);
    };
    for (const p of col.pages) { if (out.length >= n) break; if (p.n > 2 ** 28) throw new RangeError('length'); for (const x of arr(p.enc, p, p.n, s)) out.push(x); }
    if (f.kids.length) { const r = ranges.slice(0, n), last = r.reduce((a, x) => x ? Math.max(a, x[1]) : a, 0), k = early(f.kids[0], last); return r.map(x => x && k.slice(x[0], x[1])); }
    const g = deep(f.type); return g ? out.slice(0, n).map(x => x === null ? null : g(x)) : out.slice(0, n);
  };

  /* The second shape: each lowest column carries its own lists and gaps as two small numbers per value. */
  const later = (f: Field, n: number): Val[] => {
    const col = cols[place.get(f)!], out: unknown[] = []; if (!col) throw new RangeError('column missing'); const s = listed(f.type), g = deep(f.type);
    for (const p of col.pages) {
      if (out.length >= n) break; const [kind, body] = first(p.enc), m = proto(body); let rep: Num[] | null = null, def: Num[] | null = null, vals: Val[] = [], layers: number[] = [];
      if (kind === 1) {
        layers = nums(m, 6); const re = subs(m, 1)[0], de = subs(m, 2)[0], ve = subs(m, 3)[0], di = subs(m, 4)[0], nb = num(m, 7, 1), large = num(m, 10) === 1, total = num(m, 9), meta = dv(p.bufs[0]), data = p.bufs[1], step = large ? 4 : 2; rep = re ? [] : null; def = de ? [] : null; let at = 0, left = total;
        const dict = di ? un.run(di, [p.bufs[2]], num(m, 5), s, true) : null, vs: Store = dict ? { cls: 'u', bits: un.bits(ve) } : s;
        for (let c = 0; c * step < p.bufs[0].length; c++) {
          const w = large ? meta.getUint32(c * 4, true) : meta.getUint16(c * 2, true), size = ((w >>> 4) + 1) * 8, k = w & 15 ? 1 << (w & 15) : left, x = data.subarray(at, at + size), h = dv(x); at += size; left -= k; if (k < 0 || k > 2 ** 24) throw new RangeError('length'); let q = 2; const levels = h.getUint16(0, true), rs = re ? h.getUint16(q, true) : 0; if (re) q += 2; const ds = de ? h.getUint16(q, true) : 0; if (de) q += 2; const sizes = Array.from({ length: nb }, () => { const z = large ? h.getUint32(q, true) : h.getUint16(q, true); q += step; return z; });
          q = pad(q); const part = (z: number) => { const y = x.subarray(q, q + z); q = pad(q + z); return y; }, u16: Store = { cls: 'u', bits: 16 }; if (re) for (const y of un.run(re, [part(rs)], levels, u16, true)) rep!.push(y as Num); if (de) for (const y of un.run(de, [part(ds)], levels, u16, true)) def!.push(y as Num); const bs = sizes.map(part), got = values(ve, bs, k, vs); for (const y of got) vals.push(dict ? dict[Number(y)] ?? null : y);
        }
      } else if (kind === 2) {
        layers = nums(m, 5); let bs = [...p.bufs], z = m.get(6)?.[0]; const re = subs(m, 7)[0], de = subs(m, 8)[0], u16: Store = { cls: 'u', bits: 16 }, bare = minor < 2 && !re && !de && bs.length === 2;
        if (bare) { rep = bs[0].length ? fixed(bs[0], bs[0].length / 2, u16) as Num[] : null; def = bs[1].length ? fixed(bs[1], bs[1].length / 2, u16) as Num[] : null; bs = []; } else if (!(z instanceof Uint8Array && z.length) && bs.length > +!!re + +!!de) { const c = bs[0], d = dv(c), k = d.getUint32(0, true); if (k > 4) throw new RangeError('value'); const len = d.getUint32(k * 4, true); z = c.subarray(c.length - len); bs = bs.slice(1); }
        if (re) rep = un.run(re, [bs.shift()!], num(m, 9), u16, true) as Num[]; if (de) def = un.run(de, [bs.shift()!], num(m, 10), u16, true) as Num[];
        vals = new Array(def?.length ?? rep?.length ?? p.n).fill(z instanceof Uint8Array ? s.bits ? values(new Map([[1, [flatOf(s.bits)]]]), [z], 1, s)[0] : spelled(z, s) : null);
      }
      else if (kind === 3) {
        layers = nums(m, 8); const br = num(m, 1), bd = num(m, 2), ve = subs(m, 7)[0], fix = num(m, 3), off = num(m, 4), total = num(m, 5), b0 = p.bufs[0], d = dv(b0), cw = br + bd ? br + bd <= 8 ? 1 : br + bd <= 16 ? 2 : 4 : 0; rep = br ? [] : null; def = bd ? [] : null; let q = 0; const raw: Bytes[] = [], stop = layers.findIndex(x => x === 2 || x > 3), item = levelsBelow(layers, stop); if (total > b0.length * 8) throw new RangeError('length');
        for (let i = 0; i < total; i++) { let hide = false, empty = false; if (cw) { const c = cw === 1 ? b0[q] : cw === 2 ? d.getUint16(q, true) : d.getUint32(q, true); q += cw; const df = c & (1 << bd) - 1; if (rep) rep.push(c >>> bd); if (def) def.push(df); empty = df > 0; hide = stop >= 0 && df > item; } if (hide) continue; if (fix) { const z = Math.ceil(fix / 8); raw.push(b0.subarray(q, q + z)); q += z; } else if (empty) raw.push(new Uint8Array()); else { const z = off === 64 ? Number(d.getBigUint64(q, true)) : d.getUint32(q, true); q += off / 8; raw.push(b0.subarray(q, q + z)); q += z; } if (q > b0.length) throw new RangeError('values past the end'); }
        if (fix) { const z = Math.ceil(fix / 8), all = new Uint8Array(raw.length * z); raw.forEach((x, i) => all.set(x, i * z)); vals = values(ve, [all], raw.length, s); } else { const [k, x] = first(ve), tab = k === 6 ? pieces(proto(x).get(1)![0] as Bytes) : k === 10 ? (y: Bytes) => un.open(subs(proto(x), 1)[0], y) : null; vals = raw.map(y => spelled(y.length && tab ? tab(y) : y, s)); }
      } else throw new Error(`page ${kind}`);
      for (const y of nest(layers, rep, def, vals.map(x => x === null || !g ? x : g(x)))) out.push(y);
    }
    return out.slice(0, n) as Val[];
  };
  const values = (e: Msg, bufs: Bytes[], n: number, s: Store): Val[] => { const [k, x] = first(e); if (k !== 11 && !(s as Vec).each) return un.run(e, bufs, n, s); const m = proto(x), w = (s as Vec).each ?? num(m, 1), inner = k === 11 ? subs(m, 2)[0] : new Map([[1, [flatOf(s.bits)]]]); let ok: Val[] | null = null; if (k === 11 && num(m, 3)) ok = fixed(bufs.shift()!, n * w, { cls: 'bit', bits: 1 }); const all = un.run(inner, bufs, n * w, { cls: s.cls, bits: s.bits }); return Array.from({ length: n }, (_, i) => all.slice(i * w, i * w + w).map((x, j) => ok && !ok[i * w + j] ? null : x)); };
  const build = (f: Field, n: number): Val[] => { if (!f.kids.length) return later(f, n); const k = f.kids.map(x => build(x, n)); if (f.type === 'struct') return Array.from({ length: k[0]?.length ?? 0 }, (_, i) => knot(f, k.map(c => c[i]))); return k[0]; };
  /** Joins what the lowest columns say about one group, however deep in lists it lies. */
  const knot = (f: Field, xs: Val[]): Val => { const g = xs.find(x => (x as unknown) instanceof Gone) as unknown as Gone | undefined; if (g) return g.up > 1 ? new Gone(g.up - 1) as unknown as Val : null; return Object.fromEntries(f.kids.map((x, i) => [x.name, xs[i]])); };
  const inList = (f: Field): boolean => f.kids.some(k => f.type !== 'struct' && k.kids.length > 0 || inList(k));
  const clean = (x: Val): Val => (x as unknown) instanceof Gone ? null : Array.isArray(x) ? x.map(clean) : x;
  const zipped = (f: Field, n: number): Val[] => {
    if (!inList(f)) return build(f, n).map(clean); const leaves: { f: Field; path: Field[] }[] = [], walk = (x: Field, path: Field[]) => { if (x.kids.length) x.kids.forEach(k => walk(k, [...path, x])); else leaves.push({ f: x, path }); }; walk(f, []); const got = new Map(leaves.map(l => [l.f, later(l.f, n)]));
    const merge = (x: Field, vals: Map<Field, Val>): Val => { if (!x.kids.length) return vals.get(x)!; if (x.type === 'struct') return knot(x, x.kids.map(k => merge(k, vals))); const [some] = vals.values(); const any = vals.values().next().value ?? some; if (!Array.isArray(any)) return any ?? null; return any.map((_, i) => merge(x.kids[0], new Map([...vals].map(([k, y]) => [k, (y as Val[])[i]])))); };
    return Array.from({ length: Math.min(n, ...[...got.values()].map(x => x.length)) }, (_, i) => clean(merge(f, new Map([...got].map(([k, y]) => [k, y[i]])))));
  };
  return { rows: num(desc, 2), fields, column: (f, max) => old ? early(f, max) : zipped(f, max) };
}
interface Vec extends Store { each?: number }
/** A list of fixed length lives inside the type of its column: fixed_size_list:float:128. */
const listed = (t: string): Vec => { const m = /^fixed_size_list:(.+):(\d+)$/.exec(t); return m ? { ...storeOf(m[1]), each: +m[2] } : storeOf(t); };
const deep = (t: string): ((x: Val) => Val) | null => { const m = /^fixed_size_list:(.+):(\d+)$/.exec(t); if (!m) return say(t); const g = say(m[1]); return g && (x => (x as Val[]).map(y => y === null ? null : g(y))); };
const bitsOf = (b: Bytes, n: number, w: number): Num[] => { if (n * w > b.length * 8) throw new RangeError('values past the end'); return Array.from({ length: n }, (_, i) => { let x = 0n; for (let k = 0; k < w; k++) { const p = i * w + k; if (b[p >> 3] >> (p & 7) & 1) x |= 1n << BigInt(k); } return norm(x); }); };
const levelsBelow = (layers: number[], stop: number) => layers.slice(0, stop < 0 ? undefined : stop).filter(l => l === 3).length;

/** Turns the two small numbers per value back into rows. Layers go from the value outwards: 3 may be empty, 2 and 4 to 6 are lists. */
function nest(layers: number[], rep: Num[] | null, def: Num[] | null, vals: Val[]): unknown[] {
  const lists = layers.map((l, i) => l === 2 || l > 3 ? i : -1).filter(i => i >= 0), means: { at: number; empty: boolean }[] = [{ at: -1, empty: false }]; layers.forEach((l, at) => { if (l === 3 || l === 4 || l === 6) means.push({ at, empty: false }); if (l === 5 || l === 6) means.push({ at, empty: true }); });
  if (!lists.length) return def ? def.map((d, i) => { const m = means[Number(d)]; return !m || m.at < 0 ? vals[i] : m.at ? new Gone(m.at) : null; }) : vals;
  const out: unknown[] = [], open: unknown[][] = [], n = rep?.length ?? def?.length ?? 0; let vi = 0;
  for (let i = 0; i < n; i++) {
    const r = Number(rep?.[i] ?? 0), m = means[Number(def?.[i] ?? 0)] ?? means[0]; let lv = lists.length; const put = (level: number, x: unknown) => { if (level === lists.length) out.push(x); else { if (!open[level]) throw new Error('damaged list'); open[level].push(x); } };
    /* open[k] is the list now being filled at list level k, counted from the value. */
    lv = m.at < 0 ? 0 : lists.filter(p => p < m.at || p === m.at && m.empty).length; const inner = m.at >= 0 && layers[m.at] !== 3 ? lists.indexOf(m.at) : -1;
    for (let k = r - 1; k >= (inner >= 0 ? inner : lv); k--) { if (inner === k) { put(k + 1, m.empty ? [] : null); break; } const l: unknown[] = []; put(k + 1, l); open[k] = l; }
    if (inner >= 0) continue; const item = m.at < 0 || m.at < lists[0]; if (item) { const x = vals[vi++]; open[0].push(m.at < 0 ? x : m.at ? new Gone(m.at) : null); } else put(lv, new Gone(m.at - lists[lv - 1]));
  }
  return out;
}

export async function readLance(b: Bytes, name: string): Promise<{ grid: Grid; left: string[] }> { return gather([{ files: [await lanceFile(b)] }], name); }
/** These numbers use all 64 bits and are part of a file's name. */
const whole = (m: Msg, f: number) => { const x = m.get(f)?.[0]; return BigInt.asUintN(64, BigInt(typeof x === 'number' || typeof x === 'bigint' ? x : 0)); };
interface Part { files: LanceFile[]; gone?: Set<number> }
function gather(parts: Part[], name: string, order?: Field[]): { grid: Grid; left: string[] } {
  const fields = order ?? parts[0]?.files[0]?.fields ?? [], cap = rowsFor(fields.length), left: string[] = [], cols: { name: string; v: Val[] }[] = [], sizes = parts.map(p => p.files[0]?.rows ?? 0), total = parts.reduce((a, p, i) => a + sizes[i] - (p.gone?.size ?? 0), 0);
  for (const f of fields) try { const out: Val[] = []; parts.forEach((p, i) => { if (out.length >= cap) return; const file = p.files.find(x => x.fields.some(y => y.id === f.id)), own = file?.fields.find(y => y.id === f.id), want = Math.min(sizes[i], cap - out.length + (p.gone?.size ?? 0)), x = file && own ? file.column(own, want) : new Array<Val>(want).fill(null); if (x.length < want) throw new RangeError('rows missing'); x.forEach((y, r) => { if (!p.gone?.has(r) && out.length < cap) out.push(y); }); }); cols.push({ name: f.name, v: out }); } catch { left.push(f.name); }
  if (!cols.length) throw new Error('The columns of this table are packed in ways that are not known here.'); return { grid: { name, names: cols.map(c => c.name), rows: Math.min(total, cap), total, at: (r, c) => cols[c].v[r] }, left };
}
/** The folder: the newest list of parts says which files count and which rows were deleted since. */
export async function readLanceFolder(zip: Zip, name: string, rowSet: (b: Bytes) => Set<number>): Promise<{ grid: Grid; left: string[]; parts: number; version: number }> {
  const all = zip.list().map(f => f.path), lists = all.filter(p => /(^|\/)_versions\/\d+\.manifest$/.test(p)); if (!lists.length) throw new Error('The list of versions of this table is missing.'); let best: { m: Msg; v: number; root: string } | null = null;
  for (const p of lists) { const b = await zip.read(p), v = dv(b), at = Number(v.getBigUint64(b.length - 16, true)), n = v.getUint32(at, true); if (at + 4 + n > b.length) continue; const m = proto(b.subarray(at + 4, at + 4 + n)), ver = num(m, 3); if (!best || ver > best.v) best = { m, v: ver, root: p.slice(0, p.lastIndexOf('_versions/')) }; } if (!best) throw new Error('The list of versions of this table is damaged.');
  const { m, root } = best, parts: Part[] = []; for (const f of subs(m, 2)) { const files: LanceFile[] = []; for (const d of subs(f, 2)) files.push(await lanceFile(await zip.read(`${root}data/${str(d, 1)}`))); const del = subs(f, 3)[0]; let gone: Set<number> | undefined; if (del) { const stem = `${root}_deletions/${num(f, 1)}-${whole(del, 2)}-${whole(del, 3)}`; if (num(del, 1)) gone = rowSet(await zip.read(stem + '.bin')); else { const { readArrow } = await import('./arrow.ts'), { grid } = await readArrow(await zip.read(stem + '.arrow'), ''); gone = new Set(Array.from({ length: grid.rows }, (_, r) => Number(grid.at(r, 0)))); } } parts.push({ files, gone }); }
  const tops = subs(m, 1).filter(f => !f.has(4) || BigInt.asIntN(32, BigInt(f.get(4)![0] as Num)) < 0n).map(f => ({ name: str(f, 2), id: num(f, 3), type: str(f, 5), kids: [] })); return { ...gather(parts, name, tops), parts: parts.length, version: best.v };
}
