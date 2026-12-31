// Formats that hold plain values, the way JSON does: MessagePack, CBOR, UBJSON, BJData, Smile, BSON.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { data, hex, iso, loose, Obj, Plain, sane, uuid, whole, type Val } from './value.ts';

/** One value after another until the end. What came before the damage is kept. */
export function several(r: Reader, one: () => Val): { v: Val; n: number; cut: boolean } {
  const out: Val[] = []; let cut = false; while (!r.end) { try { out.push(one()); } catch (e) { if (!out.length || e instanceof RangeError && /call stack/i.test(e.message)) throw e; cut = true; break; } }
  if (!out.length) throw new Error('empty'); return { v: out.length === 1 ? out[0] : out, n: out.length, cut };
}
const big = (b: Bytes) => b.length ? BigInt('0x' + hex(b)) : 0n;
const list = (n: number, r: Reader, one: () => Val) => { sane(n, r.left); const a: Val[] = []; for (let i = 0; i < n; i++) a.push(one()); return a; };
const pairs = (n: number, r: Reader, one: () => Val) => { sane(n, r.left); const m = new Map<Val, Val>(); for (let i = 0; i < n; i++) { const k = one(); m.set(k, one()); } return m; };

export function msgpack(b: Bytes) {
  const r = new Reader(b, false), str = (n: number) => loose(r.bytes(n));
  const ext = (n: number): Val => { const t = r.i8(), d = r.bytes(n); if (t !== -1) return new Obj('', [['type', t], ['data', d]]); const q = new Reader(d, false); if (n === 4) return new Date(q.u32() * 1000); if (n === 8) { const x = q.v.getBigUint64(0); return new Date(Number(x & 0x3ffffffffn) * 1000 + Number(x >> 34n) / 1e6); } const ns = q.u32(); return new Date(q.i64() * 1000 + ns / 1e6); };
  const one = (): Val => {
    const c = r.u8(); if (c < 0x80) return c; if (c < 0x90) return pairs(c & 15, r, one); if (c < 0xa0) return list(c & 15, r, one); if (c < 0xc0) return str(c & 31); if (c >= 0xe0) return c - 256;
    switch (c) {
      case 0xc0: return null; case 0xc2: return false; case 0xc3: return true;
      case 0xc4: return r.bytes(r.u8()); case 0xc5: return r.bytes(r.u16()); case 0xc6: return r.bytes(r.u32());
      case 0xc7: return ext(r.u8()); case 0xc8: return ext(r.u16()); case 0xc9: return ext(r.u32());
      case 0xca: return +r.f32().toPrecision(7); case 0xcb: return r.f64();
      case 0xcc: return r.u8(); case 0xcd: return r.u16(); case 0xce: return r.u32(); case 0xcf: return r.v.getBigUint64(r.skip(8).pos - 8);
      case 0xd0: return r.i8(); case 0xd1: return r.i16(); case 0xd2: return r.i32(); case 0xd3: return r.v.getBigInt64(r.skip(8).pos - 8);
      case 0xd4: return ext(1); case 0xd5: return ext(2); case 0xd6: return ext(4); case 0xd7: return ext(8); case 0xd8: return ext(16);
      case 0xd9: return str(r.u8()); case 0xda: return str(r.u16()); case 0xdb: return str(r.u32());
      case 0xdc: return list(r.u16(), r, one); case 0xdd: return list(r.u32(), r, one); case 0xde: return pairs(r.u16(), r, one); case 0xdf: return pairs(r.u32(), r, one);
    }
    throw new Error('not MessagePack');
  };
  return several(r, one);
}

const STOP = Symbol('stop');
export function cborOne(r: Reader): Val {
  const len = (a: number): bigint => a < 24 ? BigInt(a) : a === 24 ? BigInt(r.u8()) : a === 25 ? BigInt(r.u16()) : a === 26 ? BigInt(r.u32()) : a === 27 ? r.v.getBigUint64(r.skip(8).pos - 8) : (() => { throw new Error('not CBOR'); })();
  const typed = (t: number, b: Bytes): Val => { const q = new Reader(b, !!(t & 4)), f = t & 16, s = t & 8, w = f ? 2 << (t & 3) : 1 << (t & 3), out: Val[] = []; if (w > 8) return b; while (q.left >= w) out.push(f ? w === 2 ? q.f16() : w === 4 ? +q.f32().toPrecision(7) : q.f64() : w === 1 ? s ? q.i8() : q.u8() : w === 2 ? s ? q.i16() : q.u16() : w === 4 ? s ? q.i32() : q.u32() : s ? q.v.getBigInt64((q.pos += 8) - 8, q.le) : q.v.getBigUint64((q.pos += 8) - 8, q.le)); return out; };
  const tag = (t: number, v: Val): Val => {
    if (t === 1 && typeof v === 'number') return new Date(v * 1000); if ((t === 2 || t === 3) && v instanceof Uint8Array) return t === 2 ? big(v) : -1n - big(v);
    if (t === 4 && Array.isArray(v) && v.length === 2) return new Plain(decimal(BigInt(v[1] as number), Number(v[0]))); if (t === 30 && Array.isArray(v)) return `${v[0]}/${v[1]}`; if (t === 5 && Array.isArray(v)) return Number(v[1]) * 2 ** Number(v[0]);
    if (t === 24 && v instanceof Uint8Array) { try { const q = new Reader(v, false), x = cborOne(q); if (q.end) return x; } catch { /* plain bytes after all */ } return v; }
    if (t === 37 && v instanceof Uint8Array && v.length === 16) return uuid(v); if (t === 42 && v instanceof Uint8Array) return new Plain(cid(v.subarray(1))); if (t >= 64 && t < 88 && v instanceof Uint8Array) return typed(t - 64, v);
    if (t === 100 && typeof v === 'number') return iso(v * 864e5).slice(0, 10); if ([0, 32, 33, 34, 35, 36, 40, 41, 258, 1004, 55799].includes(t)) return v; return new Obj('', [['tag', t], ['value', v]]);
  };
  const go = (): Val | typeof STOP => {
    const c = r.u8(), m = c >> 5, a = c & 31;
    if (a === 31) {
      if (m === 7) return STOP; if (m === 2 || m === 3) { const p: Bytes[] = []; let n = 0; while (r.b[r.pos] !== 0xff) { const k = r.u8(); if (k >> 5 !== m || (k & 31) === 31) throw new Error('not CBOR'); const x = r.bytes(Number(len(k & 31))); p.push(x); n += x.length; } r.skip(1); const all = new Uint8Array(n); n = 0; for (const x of p) { all.set(x, n); n += x.length; } return m === 2 ? all : loose(all); }
      if (m === 4) { const out: Val[] = []; for (;;) { const x = go(); if (x === STOP) return out; out.push(x as Val); } } if (m === 5) { const out = new Map<Val, Val>(); for (;;) { const k = go(); if (k === STOP) return out; out.set(k as Val, val()); } } throw new Error('not CBOR');
    }
    if (m === 7) { if (a === 20) return false; if (a === 21) return true; if (a === 22 || a === 23) return null; if (a === 25) return r.f16(); if (a === 26) return +r.f32().toPrecision(7); if (a === 27) return r.f64(); return `simple(${a === 24 ? r.u8() : a})`; }
    const n = len(a); if (m === 0) return n; if (m === 1) return -1n - n; const k = Number(n);
    return m === 2 ? r.bytes(k) : m === 3 ? loose(r.bytes(k)) : m === 4 ? list(k, r, val) : m === 5 ? pairs(k, r, val) : tag(k, ((x: Val) => typeof x === 'bigint' ? whole(x) : x)(val()));
  };
  const val = (): Val => { const x = go(); if (x === STOP) throw new Error('not CBOR'); return x as Val; };
  return val();
}
export const cbor = (b: Bytes) => { const r = new Reader(b, false); return several(r, () => cborOne(r)); };
/** Digits with the point put in. */
export function decimal(n: bigint, e: number): string { if (Math.abs(e) > 6000) return `${n}e${e}`; if (e >= 0) return String(n) + '0'.repeat(e); const s = String(n < 0n ? -n : n).padStart(1 - e, '0'); return (n < 0n ? '-' : '') + s.slice(0, e) + '.' + s.slice(e); }
export const base32 = (b: Bytes) => { let s = '', v = 0, n = 0; for (const x of b) { v = (v << 8 | x) & 0xffff; n += 8; while (n >= 5) { n -= 5; s += 'abcdefghijklmnopqrstuvwxyz234567'[v >> n & 31]; } } if (n) s += 'abcdefghijklmnopqrstuvwxyz234567'[v << (5 - n) & 31]; return s; };
const base58 = (b: Bytes) => { let n = big(b), s = ''; while (n) { s = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x) break; s = '1' + s; } return s; };
export const cid = (b: Bytes) => b[0] === 0x12 && b[1] === 0x20 ? base58(b) : 'b' + base32(b);

export function ubjson(b: Bytes, bj: boolean) {
  const r = new Reader(b, bj), INT = bj ? 'iUIulmLMB' : 'iUIlL';
  const num = (t: string): Val => { switch (t) { case 'i': return r.i8(); case 'U': case 'B': return r.u8(); case 'I': return r.i16(); case 'u': return r.u16(); case 'l': return r.i32(); case 'm': return r.u32(); case 'L': return r.v.getBigInt64(r.skip(8).pos - 8, bj); case 'M': return r.v.getBigUint64(r.skip(8).pos - 8, bj); case 'h': return r.f16(); case 'd': return +r.f32().toPrecision(7); case 'D': return r.f64(); } throw new Error('not UBJSON'); };
  const type = (): string => { let t = r.str(1); while (t === 'N') t = r.str(1); return t; }, count = () => { const t = type(); if (!INT.includes(t)) throw new Error('not UBJSON'); return Number(num(t)); }, str = () => loose(r.bytes(count()));
  const one = (t: string): Val => {
    switch (t) { case 'Z': return null; case 'T': return true; case 'F': return false; case 'C': return r.str(1); case 'S': return str(); case 'H': { const s = str(); return /^-?\d+$/.test(s) ? BigInt(s) : s; } case '[': return box(false); case '{': return box(true); } return num(t);
  };
  const box = (obj: boolean): Val => {
    let t = '', n = -1, dims: number[] | null = null; const peek = () => String.fromCharCode(r.b[r.pos]); if (peek() === '$') { r.skip(1); t = r.str(1); if (peek() !== '#') throw new Error('not UBJSON'); }
    if (peek() === '#') { r.skip(1); if (bj && peek() === '[') { r.skip(1); const d = box(false) as Val[]; dims = d.map(Number); n = dims.reduce((a, x) => a * x, 1); } else n = count(); }
    if (n >= 0) sane(n, /[ZTF]/.test(t) && t ? 1e6 : r.left);
    if (obj) { const m = new Map<Val, Val>(); for (let i = 0; n < 0 || i < n; i++) { if (n < 0) { while (peek() === 'N') r.skip(1); if (peek() === '}') { r.skip(1); break; } } const k = str(); m.set(k, one(t || type())); } return m; }
    const out: Val[] = []; for (let i = 0; n < 0 || i < n; i++) { const k = t || type(); if (n < 0 && k === ']') break; out.push(one(k)); }
    if (!dims || dims.length < 2) return out; let a = out; for (const d of dims.slice(1).reverse()) { if (!d) return out; const up: Val[] = []; for (let i = 0; i < a.length; i += d) up.push(a.slice(i, i + d)); a = up; } return a;
  };
  return several(r, () => one(type()));
}

export function smile(b: Bytes) {
  const r = new Reader(b, false); let names: string[] = [], texts: string[] = [], shareText = false;
  const head = () => { if (r.str(3) !== ':)\n') throw new Error('not Smile'); shareText = !!(r.u8() & 2); names = []; texts = []; };
  const vint = () => { let v = 0n; for (let i = 0; i < 11; i++) { const c = r.u8(); if (c & 128) return v << 6n | BigInt(c & 63); v = v << 7n | BigInt(c); } throw new Error('not Smile'); }, zig = () => { const v = vint(); return v & 1n ? -(v >> 1n) - 1n : v >> 1n; };
  const seven = (n: number) => { sane(n, r.left); const out = new Uint8Array(n); let v = 0, k = 0, i = 0; const last = n % 7; for (const end = Math.floor(n / 7) * 8 + (last ? last + 1 : 0), p = r.bytes(end); i < n;) { let q = 0; for (const x of p) { q++; const w = q === end && last ? last : 7; v = (v << w | x & 127) & 0xffff; k += w; if (k >= 8) { k -= 8; out[i++] = v >> k; } } break; } return out; };
  const long = () => { const z = r.b.indexOf(0xfc, r.pos); if (z < 0) throw new RangeError('cut'); const s = loose(r.bytes(z - r.pos)); r.skip(1); return s; };
  const keep = (a: string[], s: string) => { if (a.length >= 1024) a.length = 0; a.push(s); return s; }, ref = (a: string[], i: number) => { if (i >= a.length) throw new Error('not Smile'); return a[i]; }, text = (n: number) => { const s = loose(r.bytes(n)); return shareText ? keep(texts, s) : s; };
  const bigint = () => { const x = seven(Number(vint())); return x.length ? BigInt.asIntN(x.length * 8, big(x)) : 0n; };
  const f = (n: number, bits: number) => { let v = 0n; for (let i = 0; i < n; i++) v = v << 7n | BigInt(r.u8() & 127); const d = new DataView(new ArrayBuffer(8)); d.setBigUint64(0, BigInt.asUintN(bits, v)); return bits === 32 ? +d.getFloat32(4).toPrecision(7) : d.getFloat64(0); };
  const key = (c: number): string => { if (c === 0x20) return ''; if (c >= 0x30 && c < 0x34) return ref(names, (c & 3) << 8 | r.u8()); if (c === 0x34) return long(); if (c >= 0x40 && c < 0x80) return ref(names, c - 0x40); if (c >= 0x80 && c < 0xc0) return keep(names, loose(r.bytes(c - 0x7f))); if (c >= 0xc0 && c < 0xf8) return keep(names, loose(r.bytes(c - 0xbe))); throw new Error('not Smile'); };
  const one = (c = r.u8()): Val => {
    if (c > 0 && c < 0x20) return ref(texts, c - 1); if (c >= 0x40 && c < 0x60) return text(c - 0x3f); if (c >= 0x60 && c < 0x80) return text(c - 0x3f); if (c >= 0x80 && c < 0xa0) return text(c - 0x7e); if (c >= 0xa0 && c < 0xc0) return text(c - 0x7e); if (c >= 0xc0 && c < 0xe0) { const v = c & 31; return v & 1 ? -(v >> 1) - 1 : v >> 1; } if (c >= 0xec && c < 0xf0) return ref(texts, (c & 3) << 8 | r.u8());
    switch (c) {
      case 0x20: return ''; case 0x21: return null; case 0x22: return false; case 0x23: return true; case 0x24: case 0x25: return zig(); case 0x26: return bigint(); case 0x28: return f(5, 32); case 0x29: return f(10, 64); case 0x2a: { const e = Number(zig()); return new Plain(decimal(bigint(), -e)); }
      case 0xe0: case 0xe4: return long(); case 0xe8: return seven(Number(vint())); case 0xfd: return r.bytes(Number(vint()));
      case 0xf8: { const out: Val[] = []; for (let k = r.u8(); k !== 0xf9; k = r.u8()) out.push(one(k)); return out; }
      case 0xfa: { const m = new Map<Val, Val>(); for (let k = r.u8(); k !== 0xfb; k = r.u8()) m.set(key(k), one()); return m; }
    }
    throw new Error('not Smile');
  };
  head(); return several(r, () => { while (!r.end && (r.b[r.pos] === 0xff || r.b[r.pos] === 0x3a && r.b[r.pos + 1] === 0x29 && r.b[r.pos + 2] === 0x0a)) if (r.b[r.pos] === 0xff) r.skip(1); else head(); return one(); });
}

export function bsonOne(r: Reader, arr = false): Val {
  const at = r.pos, n = r.i32(); if (n < 5 || at + n > r.b.length) throw new RangeError('cut'); const m = new Map<Val, Val>(), items: Val[] = [];
  const str = () => { const k = r.i32(); if (k < 1) throw new Error('not BSON'); const s = loose(r.bytes(k - 1)); r.skip(1); return s; }, oid = () => hex(r.bytes(12));
  while (r.pos < at + n - 1) {
    const t = r.u8(), k = r.cstr(); let v: Val;
    switch (t) {
      case 1: v = r.f64(); break; case 2: case 14: v = str(); break; case 3: v = bsonOne(r); break; case 4: v = bsonOne(r, true); break;
      case 5: { const len = r.i32(), sub = r.u8(); let d = r.bytes(len); if (sub === 2) d = d.subarray(4); v = (sub === 3 || sub === 4) && len === 16 ? uuid(d) : d; break; }
      case 6: case 10: v = null; break; case 7: v = oid(); break; case 8: v = !!r.u8(); break; case 9: v = new Date(r.i64()); break;
      case 11: { const p = r.cstr(); v = `/${p}/${r.cstr()}`; break; } case 12: { const c = str(); v = `${c} ${oid()}`; break; } case 13: v = str(); break; case 15: { r.skip(4); const c = str(); v = new Map<Val, Val>([['code', c], ['scope', bsonOne(r)]]); break; }
      case 16: v = r.i32(); break; case 17: { const i = r.u32(), s = r.u32(); v = `${iso(s * 1000)}, ${i}`; break; } case 18: v = r.v.getBigInt64(r.skip(8).pos - 8, true); break; case 19: { const lo = r.v.getBigUint64(r.skip(8).pos - 8, true), hi = r.v.getBigUint64(r.skip(8).pos - 8, true); v = dec128(lo, hi); break; }
      case 127: v = 'highest key'; break; case 255: v = 'lowest key'; break; default: throw new Error('not BSON');
    }
    if (arr) items.push(v); else m.set(k, v);
  }
  if (r.pos !== at + n - 1 || r.u8() !== 0) throw new Error('not BSON'); return arr ? items : m;
}
const dec128 = (lo: bigint, hi: bigint) => { const s = hi >> 63n ? '-' : '', c = Number(hi >> 58n & 31n); if (c === 31) return 'NaN'; if (c === 30) return s + 'Infinity'; if (c >> 3 === 3) return s + '0'; const e = Number(hi >> 49n & 0x3fffn) - 6176, n = (hi & 0x1ffffffffffffn) << 64n | lo; return s + decimal(n, e); };
export const bson = (b: Bytes) => { const r = new Reader(b); return several(r, () => bsonOne(r)); };

/** mongodump --archive: a list of collections, then their documents in turns. */
export function mongoArchive(b: Bytes) {
  const r = new Reader(b); r.skip(4); const head = bsonOne(r) as Map<Val, Val>, out = new Map<Val, Val[]>(), end = () => r.v.getInt32(r.pos, true) === -1; let docs = 0, cut = false;
  const name = (m: Map<Val, Val>) => `${m.get('db') || ''}.${m.get('collection')}`.replace(/^\./, ''); while (!end()) { const m = bsonOne(r) as Map<Val, Val>; out.set(name(m), []); } r.skip(4);
  try { while (!r.end) { const m = bsonOne(r) as Map<Val, Val>, k = name(m); let a = out.get(k); if (!a) out.set(k, a = []); while (!end()) { a.push(bsonOne(r)); docs++; } r.skip(4); } } catch { cut = true; }
  return { v: out as Map<Val, Val>, docs, cut, server: String(head.get('server_version') ?? '') };
}
export { data };
