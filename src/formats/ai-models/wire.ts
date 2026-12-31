// Protocol Buffers and FlatBuffers, read with the short field tables in schema-*.ts.
import type { Bytes } from '../../core/types.ts';

export type Obj = { [k: string]: any };
type Schema = Record<string, string>;
const utf8 = new TextDecoder('utf-8');

interface Field { name: string; type: string; many: boolean; map?: string }
const made = new WeakMap<Schema, Map<string, Map<number, Field>>>(), named = new WeakMap<Schema, Map<string, Map<number, string>>>();
const cached = <T>(w: WeakMap<Schema, Map<string, T>>, s: Schema, n: string, make: () => T): T => { let m = w.get(s); if (!m) w.set(s, m = new Map()); let f = m.get(n); if (f === undefined) m.set(n, f = make()); return f; };
const fieldsOf = (s: Schema, n: string) => cached(made, s, n, () => new Map((s[n] ?? '').split(';').filter(Boolean).map(x => { const [no, name, t] = x.split(' '), i = t.indexOf('%'); return [+no, { name, type: i < 0 ? t.replace('*', '') : t.slice(0, i), many: t.endsWith('*'), map: i < 0 ? undefined : t.slice(i + 1) || 's' }] as const; })));
const enumOf = (s: Schema, n: string) => cached(named, s, n, () => new Map((s[n] ?? '').replace(/^e\w+;/, '').split(';').map(x => { const [no, name] = x.split(' '); return [+no, name] as const; })));

/** One message, with every field under its own name. Fields the table does not know are passed over. */
export function proto(b: Bytes, schema: Schema, type: string, limit = 4e6): Obj {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let made = 0;
  const cut = (): never => { throw new Error('This file is cut short or damaged'); };
  let p = 0;
  const varint = (end: number): number => {   // the usual small numbers first; sign and 64 bits only when they are there
    let r = 0, m = 1; for (let i = 0; i < 7; i++) { if (p >= end) cut(); const c = b[p++]; r += (c & 127) * m; if (c < 128) return r; m *= 128; }
    let big = BigInt(r), s = 49n; for (let i = 0; i < 3; i++) { if (p >= end) cut(); const c = b[p++]; big |= BigInt(c & 127) << s; if (c < 128) return Number(BigInt.asIntN(64, big)); s += 7n; } return cut();
  };
  const one = (t: string, w: number, end: number, depth: number): any => {
    if (w === 0) { const n = varint(end); return t === 'b' ? n !== 0 : t === 'z' ? (n % 2 ? -(n + 1) / 2 : n / 2) : t[0] === '@' ? enumOf(schema, t).get(n) ?? n : n; }
    if (w === 5) { if (p + 4 > end) cut(); const x = t === 'f' ? v.getFloat32(p, true) : v.getUint32(p, true); p += 4; return x; }
    if (w === 1) { if (p + 8 > end) cut(); const x = t === 'd' ? v.getFloat64(p, true) : Number(v.getBigInt64(p, true)); p += 8; return x; }
    if (w !== 2) return cut(); const n = varint(end), at = p; if (n < 0 || at + n > end) cut(); p = at + n;
    if (t === 's') return utf8.decode(b.subarray(at, at + n)); if (t === 'y' || t.length === 1 || t[0] === '@') return b.subarray(at, at + n);
    const o = message(t, at, at + n, depth + 1); p = at + n; return o;
  };
  const packed = (t: string, at: number, end: number, out: any): any => {
    if (t === 'f' || t === 'd') { const w = t === 'f' ? 4 : 8, n = (end - at) / w | 0, a = t === 'f' ? new Float32Array(n) : new Float64Array(n); new Uint8Array(a.buffer).set(b.subarray(at, at + n * w)); if (!out?.length) return a; const j = new Float64Array(out.length + n); j.set(out); j.set(a, out.length); return j; }
    const a: any[] = Array.isArray(out) ? out : [...out ?? []]; p = at; while (p < end) { if (t === 'x') { a.push(v.getUint32(p, true)); p += 4; } else if (t === 'X') { a.push(Number(v.getBigInt64(p, true))); p += 8; } else a.push(one(t, 0, end, 0)); if (a.length > 5e7) cut(); } return a;
  };
  const message = (type: string, at: number, end: number, depth: number): Obj => {
    if (depth > 80 || ++made > limit) throw new Error('This model is nested too deeply to be read'); const f = fieldsOf(schema, type), o: Obj = {}; p = at;
    while (p < end) {
      const k = varint(end), no = Math.floor(k / 8), w = k & 7, d = f.get(no); if (no < 1) cut();
      if (!d) { if (w === 0) varint(end); else if (w === 5) p += 4; else if (w === 1) p += 8; else if (w === 2) { const n = varint(end); if (n < 0 || p + n > end) cut(); p += n; } else if (w !== 3 && w !== 4) cut(); if (p > end) cut(); continue; }
      if (d.map) { const n = varint(end), stop = p + n; if (n < 0 || stop > end) cut(); let key: any = '', val: any; while (p < stop) { const k = varint(stop); if (k >> 3 === 1) key = one(d.map, k & 7, stop, depth); else val = one(d.type, k & 7, stop, depth); } p = stop; if (String(key) !== '__proto__') (o[d.name] ??= {})[key] = val ?? (d.type.length > 1 ? {} : ''); continue; }
      const flat = d.type.length === 1 ? d.type !== 's' && d.type !== 'y' : d.type[0] === '@';
      if (d.many) { if (flat && w === 2) { const n = varint(end), a = p; if (n < 0 || a + n > end) cut(); o[d.name] = packed(d.type, a, a + n, o[d.name]); p = a + n; } else { let a = o[d.name]; if (!Array.isArray(a)) a = o[d.name] = [...a ?? []]; a.push(one(d.type, w, end, depth)); } }
      else o[d.name] = one(d.type, w, end, depth);
    }
    return o;
  };
  return message(type, 0, b.length, 0);
}

const WIDE: Record<string, number> = { i8: 1, u8: 1, b: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, i64: 8, u64: 8, f64: 8, s: 4 };
interface Col { name: string; type: string; many: boolean; def?: number }
const cols = new WeakMap<Schema, Map<string, Col[]>>();
const colsOf = (s: Schema, n: string) => cached(cols, s, n, () => (s[n] ?? '').split(';').slice(1).filter(Boolean).map(x => { const [name, t, d] = x.split(' '); return { name, type: t.replace('*', ''), many: t.endsWith('*'), def: d === undefined ? undefined : +d }; }));

/** A FlatBuffers table. at: where the root offset stands. */
export function flat(b: Bytes, schema: Schema, type: string, at = 0, limit = 4e6): Obj {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let made = 0;
  const num = (t: string, p: number): any => { switch (t) { case 'i8': return v.getInt8(p); case 'u8': return v.getUint8(p); case 'b': return v.getUint8(p) !== 0; case 'i16': return v.getInt16(p, true); case 'u16': return v.getUint16(p, true); case 'i32': return v.getInt32(p, true); case 'u32': return v.getUint32(p, true); case 'f32': return v.getFloat32(p, true); case 'f64': return v.getFloat64(p, true); case 'i64': return Number(v.getBigInt64(p, true)); default: return Number(v.getBigUint64(p, true)); } };
  const kind = (t: string) => t in WIDE ? 'n' : (schema[t] ?? '')[0] ?? '', base = (t: string) => { const s = schema[t]; return s.slice(1, s.indexOf(';')); };
  const wide = (t: string): number => { const k = kind(t); return k === 'n' ? WIDE[t] : k === 'e' ? WIDE[base(t)] : k === 's' ? shape(t).size : 4; };
  const shape = (t: string) => { let p = 0, a = 1; const at = colsOf(schema, t).map(c => { const w = wide(c.type), al = kind(c.type) === 's' ? 4 : w; a = Math.max(a, al); p = Math.ceil(p / al) * al; const q = p; p += w; return q; }); return { at, size: Math.ceil(p / a) * a }; };
  const str = (p: number) => { const n = v.getUint32(p, true); if (p + 4 + n > b.length) throw new Error('This file is cut short or damaged'); return utf8.decode(b.subarray(p + 4, p + 4 + n)); };
  const scalar = (t: string, p: number, d: number): any => { const k = kind(t); if (t === 's') return str(p + v.getUint32(p, true)); if (k === 'n') return num(t, p); if (k === 'e') { const n = num(base(t), p); return enumOf(schema, t).get(n) ?? n; } if (k === 's') { const s = shape(t), o: Obj = {}; colsOf(schema, t).forEach((c, i) => { o[c.name] = scalar(c.type, p + s.at[i], d); }); return o; } if (k === 't') return table(t, p + v.getUint32(p, true), d + 1); return undefined; };
  const table = (t: string, p: number, d: number): Obj => {
    if (d > 60 || ++made > limit) throw new Error('This model is nested too deeply to be read'); const vt = p - v.getInt32(p, true), len = v.getUint16(vt, true), o: Obj = {}; let slot = 4;
    for (const c of colsOf(schema, t)) {
      const k = kind(c.type), off = slot < len ? v.getUint16(vt + slot, true) : 0;
      if (k === 'u') { const up = slot + 2 < len ? v.getUint16(vt + slot + 2, true) : 0, which = off ? enumOf(schema, c.type).get(v.getUint8(p + off)) : undefined; slot += 4; if (which && which !== 'NONE') { o[`${c.name}_type`] = which; if (up && kind(which) === 't') o[c.name] = table(which, p + up + v.getUint32(p + up, true), d + 1); } continue; }
      slot += 2; if (!off) { if (!c.many && (k === 'n' && c.type !== 's' || k === 'e')) o[c.name] = k === 'e' ? enumOf(schema, c.type).get(c.def ?? 0) ?? c.def ?? 0 : c.type === 'b' ? !!c.def : c.def ?? 0; continue; }
      if (!c.many) { o[c.name] = scalar(c.type, p + off, d); continue; }
      const q = p + off + v.getUint32(p + off, true), n = v.getUint32(q, true), w = wide(c.type); if (k === '') continue; if (q + 4 + n * w > b.length) throw new Error('This file is cut short or damaged');
      if (c.type === 'u8') o[c.name] = b.subarray(q + 4, q + 4 + n);
      else if (c.type === 'f32' || c.type === 'f64' || c.type === 'i32' || c.type === 'i8') { const A = { f32: Float32Array, f64: Float64Array, i32: Int32Array, i8: Int8Array }[c.type], a = new A(n); new Uint8Array(a.buffer).set(b.subarray(q + 4, q + 4 + n * w)); o[c.name] = a; }
      else { const a: any[] = []; for (let i = 0; i < n; i++) a.push(scalar(c.type, q + 4 + i * w, d)); o[c.name] = a; }
    }
    return o;
  };
  return table(type, at + v.getUint32(at, true), 0);
}
