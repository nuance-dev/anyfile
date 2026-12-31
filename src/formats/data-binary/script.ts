// What scripting languages write when asked to save a value: Ruby, PHP, Erlang, Perl, and Go's gob.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { loose, Obj, Plain, sane, textOf, type Val } from './value.ts';
import { several } from './plain.ts';

export function ruby(b: Bytes) {
  const r = new Reader(b); const load = (): Val => {
    if (r.u8() !== 4 || r.u8() > 8) throw new Error('not Ruby'); const syms: string[] = [], objs: Val[] = [];
    const int = () => { const c = r.i8(); if (c === 0) return 0; if (c > 4) return c - 5; if (c < -4) return c + 5; const n = Math.abs(c); let v = 0; for (let i = 0; i < n; i++) v += r.u8() * 256 ** i; return c > 0 ? v : v - 256 ** n; }, raw = () => r.bytes(int());
    const sym = (): string => { const t = r.str(1); if (t === ':') { const s = loose(raw()); syms.push(s); return s; } if (t === ';') { const i = int(); if (i >= syms.length) throw new Error('not Ruby'); return syms[i]; } if (t === 'I') { const s = sym(); for (let n = int(); n > 0; n--) { sym(); one(); } return s; } throw new Error('not Ruby'); };
    const vars = () => { const out: [string, Val][] = [], n = sane(int(), r.left); for (let i = 0; i < n; i++) { const k = sym(); out.push([k, one()]); } return out; }, keep = <T extends Val>(v: T) => { objs.push(v); return v; };
    const one = (): Val => {
      const t = r.str(1);
      switch (t) {
        case '0': return null; case 'T': return true; case 'F': return false; case 'i': return int(); case ':': case ';': r.skip(-1); return sym(); case '@': { const i = int(); if (i >= objs.length || i < 0) throw new Error('not Ruby'); return objs[i]; }
        case 'l': { const s = r.str(1), n = int() * 2, d = r.bytes(n); let v = 0n; for (let i = n - 1; i >= 0; i--) v = v << 8n | BigInt(d[i]); return keep(s === '-' ? -v : v); } case 'f': { const s = loose(raw()); return keep(s === 'inf' ? Infinity : s === '-inf' ? -Infinity : s === 'nan' ? NaN : parseFloat(s)); }
        case '"': { const d = raw(); return keep(textOf(d) ?? d); } case '/': { const s = loose(raw()), o = r.u8(); return keep(`/${s}/${o & 4 ? 'm' : ''}${o & 1 ? 'i' : ''}${o & 2 ? 'x' : ''}`); } case 'c': case 'm': case 'M': return keep(loose(raw()));
        case 'I': {
          const at = objs.length, k = r.b[r.pos]; if (k === 0x3a) { r.skip(-1); return sym(); } const v = one(), iv = vars(), enc = iv.find(x => x[0] === 'E' || x[0] === 'encoding'), more = iv.filter(x => x !== enc);
          if (v instanceof Obj && v.cls === 'Time') { const f = (n: string) => more.find(x => x[0] === n)?.[1], ns = Number(f('nano_num') ?? 0), off = Number(f('offset') ?? 0), z = f('zone'), d = v.get('raw') as Bytes, q = new Reader(d), p = q.u32(), s = q.u32(); if (!(p >>> 31)) { v.is = { v: new Date(p * 1000) }; return v; } const ms = Date.UTC((p >>> 14 & 0xffff) + 1900, p >>> 10 & 15, p >>> 5 & 31, p & 31, s >>> 26, s >>> 20 & 63) + (s & 0xfffff) / 1000 + ns / 1e6, txt = new Date(ms + off * 1000).toISOString().replace('T', ' ').replace(/\.000Z$|Z$/, ''); v.is = { v: `${txt} ${typeof z === 'string' ? z : off ? `${off < 0 ? '-' : '+'}${String(Math.abs(off) / 3600 | 0).padStart(2, '0')}:${String(Math.abs(off) / 60 % 60).padStart(2, '0')}` : 'UTC'}` }; return v; }
          if (!more.length) return v; if (v instanceof Obj) { v.f.push(...more); return v; } const o = new Obj('', [['value', v], ...more]); if (at < objs.length) objs[at] = o; return o;
        }
        case '[': { const n = sane(int(), r.left), a: Val[] = keep([]); for (let i = 0; i < n; i++) a.push(one()); return a; } case '{': case '}': { const n = sane(int(), r.left), m = keep(new Map<Val, Val>()); for (let i = 0; i < n; i++) { const k = one(); m.set(k, one()); } if (t === '}') m.set('default', one()); return m; }
        case 'o': case 'S': { const o = keep(new Obj(sym())); o.f = vars().map(([k, v]) => [k.replace(/^@/, ''), v]); if ((o.cls === 'Set' || o.cls === 'SortedSet') && o.get('hash') instanceof Map) o.is = { v: [...(o.get('hash') as Map<Val, Val>).keys()].filter(k => k !== 'default') }; if (o.cls === 'Range') o.is = { v: `${show1(o.get('begin'))}${o.get('excl') ? '...' : '..'}${show1(o.get('end'))}` }; return o; }
        case 'u': { const o = keep(new Obj(sym())), d = raw(); o.f.push(['raw', d]); if (o.cls === 'BigDecimal') o.is = { v: new Plain(loose(d).replace(/^\d+:/, '').replace(/^(-?)0\.(\d+)e(-?\d+)$/i, (_, s: string, g: string, e: string) => { const n = +e; return s + (n <= 0 ? '0.' + '0'.repeat(-n) + g : n >= g.length ? g + '0'.repeat(n - g.length) : g.slice(0, n) + '.' + g.slice(n)); })) }; else if (o.cls !== 'Time' && d[0] === 4 && d[1] === 8) { try { o.f = [['holds', ruby(d).v]]; } catch { /* its own bytes */ } } return o; }
        case 'U': { const o = keep(new Obj(sym())); const v = one(); if (o.cls === 'Gem::Version' && Array.isArray(v)) o.is = { v: v[0] }; else o.f.push(['holds', v]); return o; }
        case 'C': { const c = sym(), v = one(); return new Obj(c, [['value', v]]); } case 'e': { sym(); return one(); } case 'd': return keep(new Obj('data', [['value', (sym(), one())]]));
      }
      throw new Error('not Ruby');
    };
    return one();
  };
  return several(r, load);
}
const show1 = (v: Val) => v === null || v === undefined ? '' : String(v);

export function php(b: Bytes) {
  const r = new Reader(b), slots: Val[] = [];
  const upto = (c: number) => { const z = b.indexOf(c, r.pos); if (z < 0 || z - r.pos > 400) throw new RangeError('cut'); const s = loose(r.bytes(z - r.pos)); r.skip(1); return s; }, need = (s: string) => { if (r.str(s.length) !== s) throw new Error('not PHP'); }, num = (c: number) => { const s = upto(c); if (!/^-?\d+$/.test(s)) throw new Error('not PHP'); return +s; };
  const str = () => { const n = num(58); need('"'); const d = r.bytes(n); need('"'); return textOf(d) ?? d; }, prop = (v: Val) => typeof v === 'string' ? v : v instanceof Uint8Array ? loose(v).replace(/^\0[^\0]*\0/, '') : String(v);
  const body = (n: number, f: (k: Val, v: Val) => void) => { need('{'); for (let i = sane(n, r.left); i > 0; i--) { const k = one(false); f(k, one()); } need('}'); };
  const one = (slot = true): Val => {
    const at = slot ? slots.push(null) - 1 : -1, t = r.str(1), set = (v: Val) => { if (at >= 0) slots[at] = v; return v; }; if (t === 'N') { need(';'); return null; } need(':');
    switch (t) {
      case 'b': return set(num(59) === 1); case 'i': { const s = upto(59); if (!/^[+-]?\d+$/.test(s)) throw new Error('not PHP'); return set(BigInt(s)); } case 'd': { const s = upto(59); return set(s === 'INF' ? Infinity : s === '-INF' ? -Infinity : Number(s)); } case 's': { const s = str(); need(';'); return set(s); }
      case 'a': { const n = num(58), m = new Map<Val, Val>(); set(m); body(n, (k, v) => m.set(typeof k === 'bigint' ? Number(k) : k, v)); if (n && [...m.keys()].every((k, i) => k === i)) { const a = [...m.values()]; return set(a); } return n ? m : set([]); }
      case 'O': { const o = new Obj(String(str())); need(':'); set(o); body(num(58), (k, v) => o.f.push([prop(k), v])); if (/^DateTime(Immutable)?$/.test(o.cls) && o.get('date')) o.is = { v: `${String(o.get('date')).replace(/\.0+$/, '')} ${o.get('timezone') ?? ''}`.trim() }; return o; }
      case 'C': { const c = String(str()); need(':'); const n = num(58); need('{'); const d = r.bytes(n); need('}'); return set(new Obj(c, [['data', textOf(d) ?? d]])); } case 'E': { const s = String(str()); need(';'); return set(s.replace(':', '::')); }
      case 'R': case 'r': { const i = num(59); if (t === 'R' && slot) slots.pop(); if (i < 1 || i > slots.length) throw new Error('not PHP'); return slots[i - 1]; }
    }
    throw new Error('not PHP');
  };
  return { r, one: () => { slots.length = 0; return one(); }, go: () => several(r, () => { slots.length = 0; const v = one(); while (!r.end && b[r.pos] <= 32) r.skip(1); return v; }), session: () => { const m = new Map<Val, Val>(); while (!r.end) { const k = upto(0x7c); m.set(k, one()); } return m; } };
}

export async function etf(b: Bytes): Promise<{ v: Val; n: number; cut: boolean }> {
  if (b[0] !== 131) throw new Error('not Erlang'); if (b[1] === 80) { const d = await inflate(b.subarray(6)); const q = new Uint8Array(d.length + 1); q[0] = 131; q.set(d, 1); b = q; }
  const r = new Reader(b, false), big = (n: number) => { const s = r.u8(), d = r.bytes(n); let v = 0n; for (let i = n - 1; i >= 0; i--) v = v << 8n | BigInt(d[i]); return s ? -v : v; }, atom = (s: string): Val => s === 'true' ? true : s === 'false' ? false : s === 'nil' || s === 'undefined' ? null : new Atom(s);
  const many = (n: number) => { sane(n, r.left); const a: Val[] = []; for (let i = 0; i < n; i++) a.push(one()); return a; }, name = (v: Val) => v instanceof Atom ? v.name : String(v);
  /** A list of {name, value} is how Erlang writes a record of settings. */
  const props = (a: Val[]): Val => { if (!a.length || !a.every(x => Array.isArray(x) && x.length === 2 && x[0] instanceof Atom)) return a; const m = new Map<Val, Val>(); for (const x of a as Val[][]) { const k = name(x[0]); if (m.has(k)) return a; m.set(k, x[1]); } return m; };
  const one = (): Val => {
    const t = r.u8();
    switch (t) {
      case 97: return r.u8(); case 98: return r.i32(); case 99: return parseFloat(r.text(31)); case 70: return r.f64(); case 100: case 118: return atom(loose(r.bytes(r.u16()))); case 115: case 119: return atom(loose(r.bytes(r.u8()))); case 104: return many(r.u8()); case 105: return many(r.u32()); case 106: return [];
      case 107: { const d = r.bytes(r.u16()); return textOf(d) ?? [...d]; } case 108: { const a = many(r.u32()), tail = one(); if (!Array.isArray(tail) || tail.length) a.push(tail); return a.every(x => typeof x === 'number' && x > 31 && x < 0x110000) && a.some(x => Number(x) > 255) ? String.fromCodePoint(...(a as number[]).slice(0, 5e4)) : props(a); }
      case 109: { const d = r.bytes(r.u32()); return textOf(d) ?? d; } case 77: { const n = r.u32(); r.skip(1); return r.bytes(n); } case 110: return big(r.u8()); case 111: return big(r.u32());
      case 116: { const n = sane(r.u32(), r.left), o = new Obj(''); o.map = []; for (let i = 0; i < n; i++) { const k = one(), v = one(); if (k instanceof Atom && k.name === '__struct__') o.cls = name(v).replace(/^Elixir\./, ''); else o.map.push([k, v]); } return elixir(o); }
      case 103: { const n = name(one()), i = r.u32(), s = r.u32(); r.skip(1); return `process ${i}.${s} on ${n}`; } case 88: { const n = name(one()), i = r.u32(), s = r.u32(); r.skip(4); return `process ${i}.${s} on ${n}`; } case 102: { const n = name(one()), i = r.u32(); r.skip(1); return `port ${i} on ${n}`; } case 89: { const n = name(one()), i = r.u32(); r.skip(4); return `port ${i} on ${n}`; } case 120: { const n = name(one()), i = r.u64(); r.skip(4); return `port ${i} on ${n}`; }
      case 101: { const n = name(one()), i = r.u32(); r.skip(1); return `reference ${i} on ${n}`; } case 114: case 90: { const k = r.u16(), n = name(one()); r.skip(t === 114 ? 1 : 4); const ids: number[] = []; for (let i = 0; i < k; i++) ids.push(r.u32()); return `reference ${ids.join('.')} on ${n}`; } case 113: { const m = name(one()), f = name(one()); return `${m}:${f}/${one()}`; } case 112: { const n = r.u32(), end = r.pos - 4 + n; r.skip(25); const m = name(one()); r.seek(end); return `function in ${m}`; }
    }
    throw new Error('not Erlang');
  };
  return several(r, () => { if (r.b[r.pos] === 131) r.skip(1); return one(); });
}
class Atom extends Obj { name: string; constructor(s: string) { super(''); this.name = s; this.is = { v: s }; } }
function elixir(o: Obj): Val {
  const g = (k: string) => { const v = o.map!.find(x => x[0] instanceof Atom && x[0].name === k)?.[1]; return v; }, p = (n: Val) => String(n).padStart(2, '0'), day = () => `${g('year')}-${p(g('month'))}-${p(g('day'))}`, clock = () => `${p(g('hour'))}:${p(g('minute'))}:${p(g('second'))}`;
  if (o.cls === 'Date') return day(); if (o.cls === 'Time') return clock(); if (o.cls === 'NaiveDateTime') return `${day()} ${clock()}`; if (o.cls === 'DateTime') return `${day()} ${clock()} ${show1(g('zone_abbr') instanceof Atom ? '' : g('zone_abbr'))}`.trim(); if (o.cls === 'MapSet' && g('map') instanceof Obj) return ((g('map') as Obj).map ?? []).map(x => x[0]); return o;
}

/** Perl's Storable, read from what perl writes. */
export function storable(b: Bytes) {
  const r = new Reader(b); if (r.str(4) === 'pst0') { /* a file */ } else r.seek(0); const major = r.u8(), net = major & 1; r.skip(1); if (major >> 1 !== 2) throw new Error('not Storable'); let iv = 8, nv = 8;
  if (net) r.le = false; else { const order = r.str(r.u8()); r.le = order[0] === '1'; r.skip(2); r.skip(1); nv = r.u8(); iv = order.length; }
  const seen: Val[] = [], classes: string[] = []; const len = () => r.u32(), hold = <T extends Val>(v: T): T => { seen.push(v); return v; };
  const bless = (c: string): Val => { const at = seen.length, v = one(); const o = new Obj(c); if (v instanceof Map) o.f = [...v].map(([k, x]) => [String(k), x]); else if (Array.isArray(v)) o.list = v; else o.f = [['value', v]]; if (v instanceof Map || Array.isArray(v)) { if (at < seen.length) seen[at] = o; } return o; };
  const bytes = (n: number): Val => { const d = r.bytes(n); return textOf(d) ?? (d.every(x => x > 31 || x === 10) ? loose(d) : d); };
  const one = (): Val => {
    const t = r.u8();
    switch (t) {
      case 0: { const i = r.u32(false); if (i >= seen.length) throw new Error('not Storable'); return seen[i]; } case 1: return hold(bytes(len())); case 10: return hold(bytes(r.u8())); case 23: return hold(loose(r.bytes(r.u8()))); case 24: return hold(loose(r.bytes(len()))); case 5: case 14: return hold(null); case 31: return null; case 15: case 34: return hold(true); case 16: case 35: return hold(false);
      case 6: return hold(iv === 8 ? r.v.getBigInt64((r.pos += 8) - 8, r.le) : r.i32()); case 7: if (nv !== 8) { r.skip(nv); return hold('a long number'); } return hold(r.f64()); case 8: return hold(r.u8() - 128); case 9: return hold(r.i32(false));
      case 2: { const n = sane(len(), r.left), a = hold<Val[]>([]); for (let i = 0; i < n; i++) a.push(one()); return a; } case 3: case 25: { const locked = t === 25 ? r.u8() : 0, n = sane(len(), r.left), m = hold(new Map<Val, Val>()); void locked; for (let i = 0; i < n; i++) { const v = one(); if (t === 25) r.skip(1); m.set(loose(r.bytes(len())), v); } return m; }
      case 4: case 20: case 27: case 28: { const at = seen.push(null) - 1, v = one(); seen[at] = v; return v; } case 17: { let n = r.u8(); if (n & 128) n = len(); const c = loose(r.bytes(n)); classes.push(c); return bless(c); } case 18: { let i = r.u8(); if (i & 128) i = len(); if (i >= classes.length) throw new Error('not Storable'); return bless(classes[i]); }
      case 29: r.skip(r.u8()); return one(); case 30: r.skip(len()); return one(); case 32: { const f = r.u8(), s = loose(r.bytes(f & 1 ? len() : r.u8())), x = loose(r.bytes(r.u8())); return hold(`/${s}/${x}`); } case 26: { hold(null); return one(); }
    }
    throw new Error('not Storable');
  };
  return one();
}

interface GobType { kind: 'array' | 'slice' | 'struct' | 'map' | 'self'; name: string; elem: number; key: number; len: number; fields: [string, number][] }
/** Go's gob: every stream carries the types it uses. */
export function gob(b: Bytes) {
  const r = new Reader(b, false), types = new Map<number, GobType>();
  const uint = (): bigint => { const c = r.u8(); if (c < 128) return BigInt(c); const n = 256 - c; if (n > 8) throw new Error('not gob'); let v = 0n; for (let i = 0; i < n; i++) v = v << 8n | BigInt(r.u8()); return v; }, u = () => Number(uint()), int = (): bigint => { const v = uint(); return v & 1n ? ~(v >> 1n) : v >> 1n; }, i = () => Number(int());
  const float = () => { const d = new DataView(new ArrayBuffer(8)); let v = uint(); for (let k = 0; k < 8; k++) { d.setUint8(k, Number(v & 255n)); v >>= 8n; } return d.getFloat64(0); }, text = () => loose(r.bytes(u()));
  const fields = (f: (n: number) => void) => { let n = -1; for (;;) { const d = u(); if (!d) return; n += d; if (n > 100000) throw new Error('not gob'); f(n); } };
  const define = (id: number) => { const t: GobType = { kind: 'struct', name: '', elem: 0, key: 0, len: 0, fields: [] }; const common = () => fields(n => { if (n === 0) t.name = text(); else i(); }); fields(k => { t.kind = (['array', 'slice', 'struct', 'map', 'self', 'self', 'self'] as const)[k]; fields(n => { if (n === 0) return common(); if (k === 0) n === 1 ? t.elem = i() : t.len = i(); else if (k === 1) t.elem = i(); else if (k === 3) n === 1 ? t.key = i() : t.elem = i(); else if (k === 2) { const c = sane(u(), r.left); for (let q = 0; q < c; q++) { const f: [string, number] = ['', 0]; fields(z => { if (z === 0) f[0] = text(); else f[1] = i(); }); t.fields.push(f); } } }); }); types.set(id, t); };
  const value = (id: number): Val => {
    switch (id) { case 1: return !!u(); case 2: return int(); case 3: return uint(); case 4: return +float().toPrecision(15); case 5: { const d = r.bytes(u()); return textOf(d) ?? d; } case 6: return text(); case 7: { const re = float(), im = float(); return `${re}${im < 0 ? '-' : '+'}${Math.abs(im)}i`; } case 8: { const n = text(); if (!n) return null; const t = i(); u(); if (!isStruct(t)) u(); const v = value(t); return v instanceof Obj ? v : new Obj(n, [['value', v]]); } }
    const t = types.get(id); if (!t) throw new Error('not gob'); if (t.kind === 'struct') { const o = new Obj(t.name); fields(n => { const f = t.fields[n]; if (!f) throw new Error('not gob'); o.f.push([f[0], value(f[1])]); }); return o; }
    if (t.kind === 'self') { const d = r.bytes(u()); if (t.name === 'Time' && d.length >= 15 && d[0] < 3) { const q = new Reader(d, false, 1), s = q.u64() - 62135596800, n = q.u32(); return new Date(s * 1000 + n / 1e6); } return textOf(d) ?? d; }
    const n = sane(u(), r.left); if (t.kind === 'map') { const m = new Map<Val, Val>(); for (let k = 0; k < n; k++) { const x = value(t.key); m.set(x, value(t.elem)); } return m; } const a: Val[] = []; for (let k = 0; k < n; k++) a.push(value(t.elem)); return a;
  };
  const isStruct = (id: number) => types.get(id)?.kind === 'struct';
  const msg = (): Val => { for (;;) { const end = u() + r.pos; if (end > b.length) throw new RangeError('cut'); const id = i(); if (id < 0) { define(-id); if (r.pos !== end) throw new Error('not gob'); continue; } if (!isStruct(id) && u() !== 0) throw new Error('not gob'); const v = value(id); if (r.pos !== end) throw new Error('not gob'); return v; } };
  return several(r, msg);
}
