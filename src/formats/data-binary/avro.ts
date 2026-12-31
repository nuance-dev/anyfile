import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';
import { data, iso, loose, put, Said, sane, uuid, whole } from './value.ts';
import { decimal } from './plain.ts';

type Schema = string | Schema[] | { type: Schema; name?: string; namespace?: string; fields?: { name: string; type: Schema }[]; items?: Schema; values?: Schema; symbols?: string[]; size?: number; logicalType?: string; scale?: number };
/** Snappy's raw block format, from its description. */
export function snappy(b: Bytes): Bytes {
  const r = new Reader(b), n = r.varint(); if (n > 1 << 28 || n > b.length * 64 + 64) throw new Error('damaged'); const out = new Uint8Array(n); let p = 0;
  while (p < n) { const t = r.u8(), k = t & 3; if (!k) { let l = t >> 2; if (l >= 60) { let v = 0; for (let i = 0; i < l - 59; i++) v += r.u8() * 256 ** i; l = v; } l++; if (p + l > n) throw new Error('damaged'); out.set(r.bytes(l), p); p += l; continue; } const l = k === 1 ? (t >> 2 & 7) + 4 : (t >> 2) + 1, d = k === 1 ? (t >> 5) << 8 | r.u8() : k === 2 ? r.u16() : r.u32(); if (!d || d > p || p + l > n) throw new Error('damaged'); for (let i = 0; i < l; i++, p++) out[p] = out[p - d]; } return out;
}
export async function avro(b: Bytes) {
  const r = new Reader(b); if (loose(r.bytes(3)) !== 'Obj' || r.u8() !== 1) throw new Error('not Avro'); const long = (q: Reader): bigint => { let v = 0n, s = 0n; for (;;) { const c = q.u8(); v |= BigInt(c & 127) << s; if (c < 128) break; if ((s += 7n) > 63n) throw new Error('not Avro'); } return v & 1n ? -(v >> 1n) - 1n : v >> 1n; }, len = (q: Reader) => sane(Number(long(q)), q.left);
  const blocks = (q: Reader, f: () => void) => { for (;;) { let n = Number(long(q)); if (!n) return; if (n < 0) { n = -n; long(q); } sane(n, Math.max(q.left, 1e4)); while (n--) f(); } };
  const meta = new Map<string, Bytes>(); blocks(r, () => { const k = loose(r.bytes(len(r))); meta.set(k, r.bytes(len(r))); }); const sync = r.bytes(16), codec = meta.has('avro.codec') ? loose(meta.get('avro.codec')!) : 'null', schema = JSON.parse(loose(meta.get('avro.schema') ?? new Uint8Array())) as Schema, named = new Map<string, Schema>();
  const learn = (s: Schema, ns = '') => { if (typeof s === 'string') return; if (Array.isArray(s)) { s.forEach(x => learn(x, ns)); return; } if (s.name) { const full = s.name.includes('.') ? s.name : [s.namespace ?? ns, s.name].filter(Boolean).join('.'); ns = full.slice(0, Math.max(0, full.lastIndexOf('.'))); named.set(full, s); if (!named.has(s.name)) named.set(s.name, s); } s.fields?.forEach(f => learn(f.type, ns)); if (s.items) learn(s.items, ns); if (s.values) learn(s.values, ns); if (typeof s.type === 'object') learn(s.type, ns); }; learn(schema);
  const day = (n: number) => iso(n * 864e5).slice(0, 10), clock = (ms: number) => iso(ms).slice(11).replace(' UTC', '');
  const read = (s: Schema, q: Reader, depth = 0): Json => {
    if (depth > 500) throw new Error('not Avro'); if (Array.isArray(s)) { const i = Number(long(q)); if (!(i in s)) throw new Error('not Avro'); return read(s[i], q, depth + 1); } const t = typeof s === 'string' ? s : s.type, lt = typeof s === 'string' ? '' : s.logicalType ?? '';
    switch (t) {
      case 'null': return null; case 'boolean': return !!q.u8(); case 'int': { const n = Number(long(q)); return lt === 'date' ? day(n) : lt === 'time-millis' ? clock(n) : n; } case 'long': { const n = long(q), x = Number(n); return lt.endsWith('timestamp-millis') ? iso(x) : lt.endsWith('timestamp-micros') ? iso(x / 1e3) : lt.endsWith('timestamp-nanos') ? iso(x / 1e6) : lt === 'time-micros' ? clock(x / 1e3) : whole(n); } case 'float': return +q.f32().toPrecision(7); case 'double': return q.f64();
      case 'string': return loose(q.bytes(len(q))); case 'bytes': case 'fixed': { const d = q.bytes(t === 'bytes' ? len(q) : (s as { size: number }).size); if (lt === 'decimal') { let v = 0n; for (const c of d) v = v << 8n | BigInt(c); return decimal(BigInt.asIntN(d.length * 8, v), -((s as { scale?: number }).scale ?? 0)); } if (lt === 'uuid' && d.length === 16) return uuid(d); if (lt === 'duration' && d.length === 12) { const w = new Reader(d); return `${w.u32()} months ${w.u32()} days ${w.u32() / 1000} s`; } return data(d); }
      case 'enum': return (s as { symbols: string[] }).symbols[Number(long(q))] ?? null; case 'array': { const a: Json[] = []; blocks(q, () => a.push(read((s as { items: Schema }).items, q, depth + 1))); return a; } case 'map': { const o: { [k: string]: Json } = {}; blocks(q, () => { const k = loose(q.bytes(len(q))); put(o, k, read((s as { values: Schema }).values, q, depth + 1)); }); return o; }
      case 'record': case 'error': { const o: { [k: string]: Json } = {}; for (const f of (s as { fields: { name: string; type: Schema }[] }).fields) put(o, f.name, read(f.type, q, depth + 1)); return o; }
    }
    if (typeof t === 'object') return read(t, q, depth + 1); const n = named.get(t); if (!n || n === s) throw new Error('not Avro'); return read(n, q, depth + 1);
  };
  const rows: Json[] = []; let cut = false; const zstd = codec === 'zstandard' ? (await import('fzstd')).decompress : null; if (!['null', 'deflate', 'snappy', 'zstandard'].includes(codec)) throw new Said(`This Avro file is packed with ${codec}, which cannot be opened here.`);
  try { while (!r.end) { const n = Number(long(r)); let d = r.bytes(len(r)); if (codec === 'deflate') d = await inflate(d, 'deflate-raw'); else if (codec === 'snappy') d = snappy(d.subarray(0, -4)); else if (zstd) d = zstd(d as Uint8Array); const q = new Reader(d); for (let i = 0; i < n; i++) { const p = q.pos; rows.push(read(schema, q)); if (q.pos === p && rows.length > 1e5) throw new Error('damaged'); } const m = r.bytes(16); if (m.some((x, i) => x !== sync[i])) throw new Error('damaged'); } } catch (e) { if (!rows.length) throw e; cut = true; }
  return { rows, schema, cut, name: typeof schema === 'object' && !Array.isArray(schema) ? schema.name ?? '' : '', flat: typeof schema === 'object' && !Array.isArray(schema) && schema.type === 'record' };
}
