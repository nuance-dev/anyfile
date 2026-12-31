// Java's own way of writing objects down (java.io.Serializable).
import { concat, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { hex, iso, Obj, Plain, sane, uuid, type Val } from './value.ts';
import { decimal } from './plain.ts';

interface Desc { name: string; flags: number; fields: [string, string][]; up: Desc | null; proxy?: string[] }
class Block { b: Bytes; constructor(b: Bytes) { this.b = b; } }
const END = Symbol('end'); type Item = Val | Block | typeof END;
const PRIM: Record<string, string> = { B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long', S: 'short', Z: 'boolean' };
export const javaName = (n: string): string => { const d = /^\[+/.exec(n)?.[0].length ?? 0, t = n.slice(d); return d ? (PRIM[t] ?? t.replace(/^L|;$/g, '')) + '[]'.repeat(d) : t; };

export function java(b: Bytes) {
  const r = new Reader(b, false), refs: unknown[] = []; if (r.u16() !== 0xaced || r.u16() !== 5) throw new Error('not Java objects');
  const utf = (n: number) => { const d = r.bytes(n); let s = ''; for (let i = 0; i < d.length;) { const c = d[i++]; s += String.fromCharCode(c < 0x80 ? c : c < 0xe0 ? (c & 31) << 6 | d[i++] & 63 : (c & 15) << 12 | (d[i++] & 63) << 6 | d[i++] & 63); } return s; };
  const prim = (t: string): Val => { switch (t) { case 'B': return r.i8(); case 'C': return String.fromCharCode(r.u16()); case 'D': return r.f64(); case 'F': return +r.f32().toPrecision(7); case 'I': return r.i32(); case 'J': return r.v.getBigInt64((r.pos += 8) - 8); case 'S': return r.i16(); case 'Z': return !!r.u8(); } return item() as Val; };
  const desc = (): Desc | null => {
    const t = r.u8(); if (t === 0x70) return null; if (t === 0x71) return refs[r.u32() - 0x7e0000] as Desc; const d: Desc = { name: '', flags: 0, fields: [], up: null };
    if (t === 0x7d) { refs.push(d); const n = sane(r.i32(), r.left); d.proxy = []; for (let i = 0; i < n; i++) d.proxy.push(utf(r.u16())); d.name = d.proxy.join(', '); d.flags = 2; } else if (t === 0x72) { d.name = utf(r.u16()); r.skip(8); refs.push(d); d.flags = r.u8(); const n = r.u16(); for (let i = 0; i < n; i++) { const k = r.str(1), f = utf(r.u16()); if (k === 'L' || k === '[') item(); d.fields.push([k, f]); } } else throw new Error('not Java objects');
    rest(); d.up = desc(); return d;
  };
  const rest = () => { const out: (Val | Block)[] = []; for (;;) { const x = item(); if (x === END) return out; out.push(x as Val | Block); } };
  const item = (): Item => {
    const t = r.u8();
    switch (t) {
      case 0x70: return null; case 0x71: return refs[r.u32() - 0x7e0000] as Val; case 0x74: { const s = utf(r.u16()); refs.push(s); return s; } case 0x7c: { r.skip(4); const s = utf(r.u32()); refs.push(s); return s; } case 0x77: return new Block(r.bytes(r.u8())); case 0x7a: return new Block(r.bytes(r.u32())); case 0x78: return END; case 0x79: refs.length = 0; return item();
      case 0x76: { const d = desc(); const s = d ? `class ${javaName(d.name)}` : null; refs.push(s); return s; } case 0x72: case 0x7d: r.skip(-1); return javaName(desc()!.name); case 0x7e: { const d = desc(), at = refs.push(null) - 1; return refs[at] = item() as Val; }
      case 0x75: { const d = desc()!, a: Val[] = [], at = refs.push(a) - 1, n = r.i32(), k = d.name[1]; if (k === 'B') { const x = r.bytes(n); refs[at] = x; return x; } sane(n, r.left); if (k === 'C') { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(r.u16()); refs[at] = s; return s; } for (let i = 0; i < n; i++) a.push(prim(k)); return a; }
      case 0x73: { const d = desc(); if (!d) throw new Error('not Java objects'); const o = new Obj(d.name.replace(/\$/g, '.')); refs.push(o); const chain: Desc[] = []; for (let c: Desc | null = d; c && chain.length < 200; c = c.up) chain.unshift(c); const extra: (Val | Block)[] = []; for (const c of chain) { if (c.flags & 4) { if (!(c.flags & 8)) throw new Error('old Java objects'); extra.push(...rest()); continue; } for (const [k, n] of c.fields) o.f.push([n, prim(k)]); if (c.flags & 1) extra.push(...rest()); } known(o, d, extra); return o; }
      case 0x7b: throw new RangeError('cut');
    }
    throw new Error('not Java objects');
  };
  const all: Val[] = []; let cut = false; while (!r.end) { try { const x = item(); if (x === END) break; all.push(x instanceof Block ? blockVal(x.b) : x); } catch (e) { if (!all.length) throw e; cut = true; break; } } if (!all.length) throw new Error('empty'); return { v: all.length === 1 ? all[0] : all as Val, cut };
}
/** Loose bytes between objects: writeInt, writeUTF and friends leave no trace of which. */
const blockVal = (b: Bytes): Val => { if (b.length > 2 && (b[0] << 8 | b[1]) === b.length - 2) { const s = new TextDecoder().decode(b.subarray(2)); if (!/[\x00-\x08\ufffd]/.test(s)) return s; } return b.length === 4 ? new DataView(b.buffer, b.byteOffset).getInt32(0) : b; };

/** The classes everyone uses show what they hold. */
function known(o: Obj, d: Desc, extra: (Val | Block)[]) {
  const vals = extra.filter(x => !(x instanceof Block)) as Val[], raw = concat(extra.filter((x): x is Block => x instanceof Block).map(x => x.b)), q = new Reader(raw, false), n = d.name, is = (v: Val) => { o.is = { v }; }, duo = (v: Val[]) => { const m = new Map<Val, Val>(); for (let i = 0; i + 1 < v.length; i += 2) m.set(v[i], v[i + 1]); return m; };
  if (/^java\.lang\.(Integer|Long|Short|Byte|Double|Float|Boolean|Character)$/.test(n)) return is(o.get('value')); if (n === 'java.util.Date' || /^java\.sql\.(Date|Timestamp|Time)$/.test(n)) return raw.length >= 8 ? is(new Date(q.i64())) : undefined;
  if (/^java\.util\.(ArrayList|LinkedList|ArrayDeque|PriorityQueue|concurrent\.(CopyOnWriteArrayList|ConcurrentLinkedQueue|ConcurrentLinkedDeque|LinkedBlockingQueue|LinkedBlockingDeque))$/.test(n)) return is(vals.filter((x, i) => !(n.includes('Concurrent') || n.includes('Blocking')) || x !== null || i < vals.length - 1)); if (/^java\.util\.(HashSet|LinkedHashSet)$/.test(n)) return is(vals); if (n === 'java.util.TreeSet') return is(vals.slice(1));
  if (/^java\.util\.(HashMap|LinkedHashMap|TreeMap|Hashtable|IdentityHashMap|EnumMap|Properties|concurrent\.ConcurrentHashMap|concurrent\.ConcurrentSkipListMap)$/.test(n)) return is(duo(vals)); if (/^java\.util\.(Vector|Stack)$/.test(n)) { const a = o.get('elementData'); return Array.isArray(a) ? is(a.slice(0, Number(o.get('elementCount')))) : undefined; }
  if (n === 'java.util.Arrays$ArrayList') return is(o.get('a')); if (n === 'java.util.CollSer') return is((Number(o.get('tag')) & 255) === 3 ? duo(vals) : vals); if (/^java\.util\.Collections\$(Unmodifiable|Synchronized|Checked)/.test(n)) { const inner = o.get('m') ?? o.get('c') ?? o.get('list'); return inner !== undefined ? is(inner) : undefined; } if (/^java\.util\.Collections\$(Singleton)/.test(n)) return is(n.endsWith('Map') ? new Map([[o.get('k'), o.get('v')]]) : [o.get('element')]); if (/^java\.util\.Collections\$Empty/.test(n)) return is([]);
  if (n === 'java.util.UUID') { const w = new DataView(new ArrayBuffer(16)); w.setBigInt64(0, BigInt(o.get('mostSigBits') as bigint)); w.setBigInt64(8, BigInt(o.get('leastSigBits') as bigint)); return is(uuid(new Uint8Array(w.buffer))); }
  if (n === 'java.math.BigInteger') { const m = o.get('magnitude'); if (m instanceof Uint8Array) is((m.length ? BigInt('0x' + hex(m)) : 0n) * BigInt(Number(o.get('signum')))); return; } if (n === 'java.math.BigDecimal') { const v = o.get('intVal'); if (v instanceof Obj && typeof v.is?.v === 'bigint') is(new Plain(decimal(v.is.v, -Number(o.get('scale'))))); return; }
  if (n === 'java.io.File') return is(o.get('path')); if (n === 'java.net.URI') return is(o.get('string')); if (n === 'java.util.Locale') return is([o.get('language'), o.get('country')].filter(Boolean).join('_')); if (n === 'java.util.concurrent.atomic.AtomicInteger' || n === 'java.util.concurrent.atomic.AtomicLong') return is(o.get('value'));
  if (n === 'java.time.Ser' && raw.length) { const s = time(q); if (s !== null) is(s); return; }
  for (const x of extra) if (x instanceof Block) { if (x.b.length) o.f.push(['written by the class', blockVal(x.b)]); } else (o.list ??= []).push(x);
}
const p2 = (n: number) => String(n).padStart(2, '0');
function time(q: Reader): string | null {
  const date = () => { const y = q.i32(), m = q.u8(); return `${y}-${p2(m)}-${p2(q.u8())}`; }, nano = (n: number) => n ? '.' + String(n).padStart(9, '0').replace(/0+$/, '') : '', clock = () => { const h = q.i8(); if (h < 0) return `${p2(~h)}:00`; const m = q.i8(); if (m < 0) return `${p2(h)}:${p2(~m)}`; const s = q.i8(); if (s < 0) return `${p2(h)}:${p2(m)}:${p2(~s)}`; return `${p2(h)}:${p2(m)}:${p2(s)}${nano(q.i32())}`; }, off = () => { const o = q.i8(), s = o === 127 ? q.i32() : o * 900; return s ? `${s < 0 ? '-' : '+'}${p2(Math.floor(Math.abs(s) / 3600))}:${p2(Math.floor(Math.abs(s) / 60) % 60)}` : 'UTC'; };
  switch (q.u8()) { case 1: { const s = q.i64(), n = q.i32(); return `${s} s${n ? ` ${n} ns` : ''}`; } case 2: { const s = q.i64(), n = q.i32(); return iso(s * 1000).replace(/(\.\d+)? UTC$/, `${nano(n)} UTC`); } case 3: return date(); case 4: return clock(); case 5: { const d = date(); return `${d} ${clock()}`; } case 6: { const d = date(), t = clock(), o = off(); q.u8(); return `${d} ${t} ${o}`; } case 7: return q.str(q.u16()); case 8: return off(); case 10: { const d = date(), t = clock(); return `${d} ${t} ${off()}`; } case 11: return String(q.i32()); case 12: { const y = q.i32(); return `${y}-${p2(q.u8())}`; } case 13: { const m = q.u8(); return `${p2(m)}-${p2(q.u8())}`; } } return null;
}
