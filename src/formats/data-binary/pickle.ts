// Python pickles are little programs. This one only writes down what they would build and runs nothing.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { iso, loose, Obj, Plain, sane, show, uuid, type Val } from './value.ts';
import { decimal } from './plain.ts';

const MARK = Symbol('mark'); type Item = Val | typeof MARK;
/** A name from a module, not yet called. */
export class Name extends Obj { }
export class Arr extends Obj { shape: number[] = []; data: Val[] = []; dtype = ''; }
const isName = (v: Val, re: RegExp): v is Name => v instanceof Name && re.test(v.cls);
const bytesOf = (v: Val): Bytes | null => v instanceof Uint8Array ? v : typeof v === 'string' ? Uint8Array.from(v, c => c.charCodeAt(0)) : null;
const short = (s: string) => s.replace(/^(__main__|builtins|__builtin__|collections|datetime|decimal|_?pathlib(\._local)?)\./, '');

interface Dtype { kind: string; size: number; le: boolean; unit?: string; fields?: [string, Dtype, number][] }
const dtypeOf = (v: Val): Dtype | null => {
  if (!(v instanceof Obj) || v.cls !== 'numpy.dtype') return null; const c = String(v.get('code') ?? ''), m = /^[<>|=]?([a-zA-Z?])(\d*)$/.exec(c); if (!m) return null; const st = v.get('state'), s = Array.isArray(st) ? st : [];
  let fields: Dtype['fields']; if (Array.isArray(s[3]) && s[4] instanceof Map) { fields = []; for (const n of s[3]) { const f = s[4].get(n) as Val[], d = Array.isArray(f) ? dtypeOf(f[0]) : null; if (!d) return null; fields.push([String(n), d, Number(f[1])]); } }
  const meta = Array.isArray(s[8]) && Array.isArray(s[8][1]) ? s[8][1] : null, unit = meta ? bytesOf(meta[0]) : null; return { kind: m[1], size: +(m[2] || 1), le: s[1] !== '>', unit: unit ? loose(unit) : undefined, fields };
};
const UNIT: Record<string, number> = { D: 864e5, h: 36e5, m: 6e4, s: 1e3, ms: 1, us: 1e-3, ns: 1e-6 };
const when = (n: bigint, unit = 'ns'): Val => { if (n === -(1n << 63n)) return null; const s = iso(Number(n) * (UNIT[unit] ?? 1e-6)).replace(/ UTC$/, ''); return s.replace(/ 00:00:00$/, ''); };
function cells(b: Bytes, d: Dtype, n: number): Val[] {
  const size = d.kind === 'U' ? d.size * 4 : d.size; if (!size) return Array(Math.min(n, 1e6)).fill(''); sane(n * size, b.length); const r = new Reader(b, d.le), out: Val[] = [];
  const one = (): Val => {
    if (d.fields) { const p = r.pos, m = new Map<Val, Val>(); for (const [k, f, o] of d.fields) m.set(k, cells(b.subarray(p + o), f, 1)[0]); r.seek(p + size); return m; }
    switch (d.kind) {
      case 'f': return size === 8 ? r.f64() : size === 4 ? +r.f32().toPrecision(7) : size === 2 ? +r.f16().toPrecision(4) : r.bytes(size); case 'i': return size === 1 ? r.i8() : size === 2 ? r.i16() : size === 4 ? r.i32() : r.v.getBigInt64((r.pos += 8) - 8, d.le); case 'u': return size === 1 ? r.u8() : size === 2 ? r.u16() : size === 4 ? r.u32() : r.v.getBigUint64((r.pos += 8) - 8, d.le);
      case 'b': return !!r.u8(); case 'c': { const a = size === 16 ? r.f64() : r.f32(), z = size === 16 ? r.f64() : r.f32(); return `${a}${z < 0 ? '-' : '+'}${Math.abs(z)}j`; } case 'M': return when(r.v.getBigInt64((r.pos += 8) - 8, d.le), d.unit); case 'm': return span(Number(r.v.getBigInt64((r.pos += 8) - 8, d.le)) * (UNIT[d.unit ?? 'ns'] ?? 1e-6) / 1000);
      case 'U': { let s = ''; for (let i = 0; i < d.size; i++) { const c = r.u32(); if (c && c < 0x110000) s += String.fromCodePoint(c); } return s; } case 'S': return r.text(size);
    }
    return r.bytes(size);
  };
  for (let i = 0; i < n; i++) out.push(one()); return out;
}
const span = (s: number) => { const neg = s < 0; s = Math.abs(s); const d = Math.floor(s / 86400), r = s % 86400, t = [r / 3600, r / 60 % 60, r % 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':'), f = +(r % 1).toFixed(6); return (neg ? '-' : '') + (d ? `${d} d ` : '') + t + (f ? String(f).slice(1) : ''); };
const nest = (a: Val[], shape: number[], fortran: boolean): Val => {
  if (!shape.length) return a[0]; if (shape.length === 1) return a; const step = shape.map((_, i) => fortran ? shape.slice(0, i).reduce((x, y) => x * y, 1) : shape.slice(i + 1).reduce((x, y) => x * y, 1));
  const go = (d: number, at: number): Val => { const out: Val[] = []; for (let i = 0; i < shape[d]; i++) out.push(d === shape.length - 1 ? a[at + i * step[d]] : go(d + 1, at + i * step[d])); return out; }; return go(0, 0);
};
function fill(a: Arr, st: Val) {
  if (!Array.isArray(st) || st.length < 5) return; const [, sh, dt, fo, raw] = st, d = dtypeOf(dt); if (!Array.isArray(sh) || !d) return; const shape = sh.map(Number), n = shape.reduce((x, y) => x * y, 1); if (shape.some((x, i) => !(x >= 0) || i > 31)) return;
  const b = bytesOf(raw); if (d.kind === 'O' ? !Array.isArray(raw) || raw.length < n : !b) return; a.dtype = d.kind + d.size; a.shape = shape; a.data = d.kind === 'O' ? raw as Val[] : cells(b!, d, Math.min(n, 2e6)); if (n > 2e6) { a.f = [['shape', shape.join(' × ')], ['first values', a.data.slice(0, 1e5)]]; a.is = undefined; return; } a.is = { v: nest(a.data, shape, fo === true) };
}

/** Calling a name: the well-known ones give the plain value, the rest is written down. */
function call(f: Val, args: Val[], kw?: Val): Val {
  const n = f instanceof Name ? f.cls : '?', a0 = args[0], b0 = bytesOf(a0);
  if (/^(copy_reg|copyreg)\._reconstructor$/.test(n)) { const o = new Obj(a0 instanceof Name ? short(a0.cls) : '?'); if (Array.isArray(args[2])) o.list = args[2]; else if (args[2] instanceof Map) o.map = [...args[2]]; return o; }
  if (/^(copy_reg|copyreg)\.__newobj(_ex)?__$/.test(n)) return call(a0, args.slice(1));
  if (n === '_codecs.encode' && typeof a0 === 'string') return bytesOf(a0); if (/^(__builtin__|builtins)\.(bytes|bytearray)$/.test(n)) return Array.isArray(a0) ? Uint8Array.from(a0.map(Number)) : b0 ?? new Uint8Array();
  if (/^(__builtin__|builtins)\.(set|frozenset|list|tuple)$/.test(n)) return Array.isArray(a0) ? a0 : []; if (/\.complex$/.test(n)) return `${a0}${Number(args[1]) < 0 ? '-' : '+'}${Math.abs(Number(args[1]))}j`; if (/^(__builtin__|builtins)\.(slice|range|xrange)$/.test(n)) return `${short(n)}(${args.map(x => x === null ? 'None' : String(x)).join(', ')})`; if (/^(__builtin__|builtins)\.getattr$/.test(n) && a0 instanceof Name) return new Name(`${a0.cls}.${String(args[1])}`);
  if (/^collections\.(OrderedDict|Counter)$/.test(n)) return Array.isArray(a0) ? new Map(a0.filter((p): p is Val[] => Array.isArray(p)).map(p => [p[0], p[1]] as [Val, Val])) : a0 instanceof Map ? a0 : new Map(); if (n === 'collections.defaultdict') return new Map(); if (n === 'collections.deque') return Array.isArray(a0) ? a0 : [];
  if (/^(_pydatetime|datetime)\./.test(n)) {
    const p = (x: number) => String(x).padStart(2, '0'), micro = (b: Bytes, i: number) => { const u = b[i] << 16 | b[i + 1] << 8 | b[i + 2]; return u ? '.' + String(u).padStart(6, '0').replace(/0+$/, '') : ''; }, zone = args[1] === undefined || args[1] === null ? '' : ' ' + String(show(args[1]));
    if (n.endsWith('.datetime') && b0?.length === 10) return `${b0[0] << 8 | b0[1]}-${p(b0[2] & 127)}-${p(b0[3])} ${p(b0[4])}:${p(b0[5])}:${p(b0[6])}${micro(b0, 7)}${zone}`; if (n.endsWith('.date') && b0?.length === 4) return `${b0[0] << 8 | b0[1]}-${p(b0[2])}-${p(b0[3])}`; if (n.endsWith('.time') && b0?.length === 6) return `${p(b0[0] & 127)}:${p(b0[1])}:${p(b0[2])}${micro(b0, 3)}${zone}`;
    if (n.endsWith('.timedelta')) return span(Number(args[0]) * 86400 + Number(args[1] ?? 0) + Number(args[2] ?? 0) / 1e6); if (n.endsWith('.timezone')) return typeof a0 === 'string' ? a0 === '00:00:00' ? 'UTC' : a0 : 'UTC'; if (n.endsWith('timezone.utc')) return 'UTC';
  }
  if (/^(zoneinfo\.ZoneInfo|pytz\._p|pytz\._UTC)/.test(n)) return a0 ? String(a0) : 'UTC'; if (n === 'decimal.Decimal' || n === 'fractions.Fraction') return new Plain(args.map(String).join('/')); if (/^_?pathlib/.test(n)) return args.map(String).join('/').replace(/^\/\//, '/');
  if (/^numpy\.(_core|core)\.multiarray\._reconstruct$/.test(n)) return new Arr(''); if (n === 'numpy.dtype') return new Obj('numpy.dtype', [['code', a0]]);
  if (/^numpy\.(_core|core)\.multiarray\.scalar$/.test(n)) { const d = dtypeOf(a0), b = bytesOf(args[1]); if (d && b && d.kind !== 'O') return cells(b, d, 1)[0]; return args[1]; }
  if (/^numpy\.(_core|core)\.numeric\._frombuffer$/.test(n)) { const a = new Arr(''); fill(a, [1, args[2], args[1], args[3] === 'F', a0]); return a; }
  if (n === 'pandas._libs.arrays.__pyx_unpickle_NDArrayBacked') return new Obj(short(String((a0 as Obj)?.cls ?? ''))); if (/^pandas\..*_new_(Index|DatetimeIndex)$|^pandas\..*_new_PeriodIndex$/.test(n) && a0 instanceof Name) { const o = new Obj(a0.cls); if (args[1] instanceof Map) o.f = [...args[1]].map(([k, v]) => [String(k), v]); return o; }
  if (/^pandas\._libs\.internals\._unpickle_block$/.test(n)) return new Obj('pandas block', [['values', a0], ['place', args[1]]]); if (/pandas\..*\._unpickle_timestamp$/.test(n)) return typeof a0 === 'number' || typeof a0 === 'bigint' ? when(BigInt(a0), ({ 7: 's', 8: 'ms', 9: 'us' } as Record<string, string>)[String(args[3])] ?? 'ns') : null; if (/pandas\..*_nat_unpickle$/.test(n)) return null;
  const o = new Obj(short(n)); if (args.length === 1 && n.includes('.') && a0 !== null && typeof a0 !== 'object') o.f.push(['value', a0]); else if (args.length) o.f.push(['arguments', args]); if (kw instanceof Map && kw.size) o.f.push(['options', kw]); return o;
}
function build(o: Val, st: Val): Val {
  if (o instanceof Arr) { fill(o, st); return o; } if (!(o instanceof Obj)) return o; if (o.cls === 'numpy.dtype') { o.f.push(['state', st]); return o; }
  if (o.cls === 'UUID' || o.cls === 'uuid.UUID') { const n = st instanceof Map ? st.get('int') : null; if (typeof n === 'bigint' || typeof n === 'number') { const h = BigInt(n).toString(16).padStart(32, '0'); o.is = { v: uuid(Uint8Array.from(h.match(/../g)!, x => parseInt(x, 16))) }; return o; } }
  const add = (m: Val) => { if (m instanceof Map) for (const [k, v] of m) o.f.push([String(k), v]); }; if (st instanceof Map) add(st); else if (Array.isArray(st) && st.length === 2 && (st[1] instanceof Map || st[0] instanceof Map) && st.every(x => x === null || x instanceof Map)) st.forEach(add); else o.f.push(['state', st]); return o;
}

const RISK = /^(os|posix|nt|subprocess|socket|sys|shutil|pty|commands|webbrowser|runpy|importlib|ctypes|requests|urllib)\b|^(builtins|__builtin__)\.(eval|exec|compile|open|__import__)$/;
export function pickle(b: Bytes) {
  const all: Val[] = [], risky = new Set<string>(), names = new Set<string>(); const r = new Reader(b); let proto = 0;
  const load = (): Val => {
    const st: Item[] = [], memo = new Map<number, Item>(); let budget = b.length * 4 + 1000;
    const pop = (): Val => { if (!st.length) throw new Error('not a pickle'); const v = st.pop()!; return v === MARK ? null : v as Val; }, top = () => st[st.length - 1] as Val, line = () => { const z = b.indexOf(10, r.pos); if (z < 0) throw new RangeError('cut'); const s = loose(r.bytes(z - r.pos)); r.skip(1); return s.replace(/\r$/, ''); };
    const latin = () => { const z = b.indexOf(10, r.pos); if (z < 0) throw new RangeError('cut'); const d = r.bytes(z - r.pos); let s = ''; for (const c of d) s += String.fromCharCode(c); r.skip(1); return s; }; const toMark = (): Val[] => { const i = st.lastIndexOf(MARK); if (i < 0) throw new Error('not a pickle'); const a = st.splice(i); a.shift(); return a as Val[]; }, long = (d: Bytes): Val => { let n = 0n; for (let i = d.length - 1; i >= 0; i--) n = n << 8n | BigInt(d[i]); return d.length ? BigInt.asIntN(d.length * 8, n) : 0n; };
    const global = (m: string, n: string) => { const f = `${m}.${n}`; names.add(f); if (RISK.test(f)) risky.add(f); return new Name(f, [['name', f]]); };
    const append = (o: Val, xs: Val[]) => { if (Array.isArray(o)) for (const x of xs) o.push(x); else if (o instanceof Obj) (o.list ??= []).push(...xs.slice(0, 1e5)); }, set = (o: Val, xs: Val[]) => { for (let i = 0; i + 1 < xs.length; i += 2) if (o instanceof Map) o.set(xs[i], xs[i + 1]); else if (o instanceof Obj) (o.map ??= []).push([xs[i], xs[i + 1]]); };
    const u64 = () => { const n = r.u64(); return sane(n, r.left); }, put = (i: number) => { memo.set(i, top()); }, get = (i: number) => { if (!memo.has(i)) throw new Error('not a pickle'); st.push(memo.get(i)!); };
    const text = (s: string) => /^(['"])([\s\S]*)\1$/.exec(s)?.[2].replace(/\\(x[\da-f]{2}|.)/gi, (_, e: string) => e[0] === 'x' ? String.fromCharCode(parseInt(e.slice(1), 16)) : ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[e] ?? e) ?? s;
    for (;;) {
      if (--budget < 0) throw new Error('not a pickle'); const op = r.u8();
      switch (op) {
        case 0x80: proto = Math.max(proto, r.u8()); if (proto > 5) throw new Error('not a pickle'); break; case 0x95: r.skip(8); break; case 0x2e: return pop(); case 0x28: st.push(MARK); break; case 0x30: st.pop(); break; case 0x31: toMark(); break; case 0x32: st.push(top()); break;
        case 0x46: st.push(Number(line())); break; case 0x47: st.push(r.f64(false)); break; case 0x49: { const s = line(); st.push(s === '01' ? true : s === '00' ? false : Number(s)); break; } case 0x4a: st.push(r.i32()); break; case 0x4b: st.push(r.u8()); break; case 0x4d: st.push(r.u16()); break; case 0x4c: st.push(BigInt(line().replace(/L$/, ''))); break; case 0x8a: st.push(long(r.bytes(r.u8()))); break; case 0x8b: st.push(long(r.bytes(r.u32()))); break;
        case 0x4e: st.push(null); break; case 0x88: st.push(true); break; case 0x89: st.push(false); break;
        case 0x53: st.push(text(line())); break; case 0x54: st.push(str(r.bytes(r.u32()))); break; case 0x55: st.push(str(r.bytes(r.u8()))); break; case 0x56: st.push(latin().replace(/\\u([\da-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))); break; case 0x58: st.push(loose(r.bytes(r.u32()))); break; case 0x8c: st.push(loose(r.bytes(r.u8()))); break; case 0x8d: st.push(loose(r.bytes(u64()))); break;
        case 0x42: st.push(r.bytes(r.u32())); break; case 0x43: st.push(r.bytes(r.u8())); break; case 0x8e: case 0x96: st.push(r.bytes(u64())); break; case 0x97: st.push('kept in another file'); break; case 0x98: break;
        case 0x5d: st.push([]); break; case 0x6c: st.push(toMark()); break; case 0x61: { const v = pop(); append(top(), [v]); break; } case 0x65: { const v = toMark(); append(top(), v); break; } case 0x90: { const v = toMark(); append(top(), v); break; } case 0x8f: st.push([]); break; case 0x91: st.push(toMark()); break;
        case 0x29: st.push([]); break; case 0x74: st.push(toMark()); break; case 0x85: st.push([pop()]); break; case 0x86: { const y = pop(), x = pop(); st.push([x, y]); break; } case 0x87: { const z = pop(), y = pop(), x = pop(); st.push([x, y, z]); break; }
        case 0x7d: st.push(new Map()); break; case 0x64: { const o = new Map<Val, Val>(); set(o, toMark()); st.push(o); break; } case 0x73: { const v = pop(), k = pop(); set(top(), [k, v]); break; } case 0x75: { const v = toMark(); set(top(), v); break; }
        case 0x63: { const m = line(); st.push(global(m, line())); break; } case 0x93: { const n = pop(), m = pop(); st.push(global(String(m), String(n))); break; } case 0x52: { const a = pop(), f = pop(); st.push(call(f, Array.isArray(a) ? a : [a])); break; } case 0x81: { const a = pop(), f = pop(); st.push(call(f, Array.isArray(a) ? a : [a])); break; } case 0x92: { const k = pop(), a = pop(), f = pop(); st.push(call(f, Array.isArray(a) ? a : [a], k)); break; }
        case 0x69: { const m = line(), n = line(); st.push(call(global(m, n), toMark())); break; } case 0x6f: { const a = toMark(); st.push(call(a[0], a.slice(1))); break; } case 0x62: { const s = pop(), o = pop(); st.push(build(o, s)); break; }
        case 0x70: put(+line()); break; case 0x71: put(r.u8()); break; case 0x72: put(r.u32()); break; case 0x94: put(memo.size); break; case 0x67: get(+line()); break; case 0x68: get(r.u8()); break; case 0x6a: get(r.u32()); break;
        case 0x50: st.push(new Obj('kept elsewhere', [['id', line()]])); break; case 0x51: st.push(new Obj('kept elsewhere', [['id', pop()]])); break; case 0x82: st.push(new Obj('extension', [['number', r.u8()]])); break; case 0x83: st.push(new Obj('extension', [['number', r.u16()]])); break; case 0x84: st.push(new Obj('extension', [['number', r.i32()]])); break;
        default: throw new Error('not a pickle');
      }
    }
  };
  // Python 2 wrote text and bytes alike.
  const str = (d: Bytes): Val => { let ok = true; for (const c of d) if (c > 126 || c < 9) { ok = false; break; } return ok ? loose(d) : d; };
  while (!r.end) { try { all.push(load()); } catch (e) { if (!all.length) throw e; break; } }
  return { v: all.length === 1 ? all[0] : all as Val, proto, risky: [...risky], names: [...names] };
}

/* pandas: the table inside */
const flat = (v: Val): Val[] | null => {
  if (v instanceof Arr) return v.shape.length === 1 ? v.data : null; if (Array.isArray(v)) return v; if (!(v instanceof Obj)) return null;
  if (/RangeIndex$/.test(v.cls)) { const a = Number(v.get('start')), z = Number(v.get('stop')), s = Number(v.get('step')) || 1, out: Val[] = []; for (let i = a; s > 0 ? i < z : i > z; i += s) { if (out.length > 2e6) return null; out.push(i); } return out; }
  if (/Categorical$|CategoricalIndex$/.test(v.cls)) { const st = v.get('state'), parts = Array.isArray(st) ? st : [], codes = flat(v.get('_codes') ?? v.get('_ndarray') ?? parts.find(x => x instanceof Arr)), t = v.get('_dtype') ?? v.get('dtype') ?? parts.find(x => x instanceof Obj && /Dtype$/.test(x.cls)), cats = t instanceof Obj ? flat(t.get('categories') ?? t.get('_categories')) : null; return codes && cats ? codes.map(c => Number(c) < 0 ? null : cats[Number(c)]) : null; }
  if (/MultiIndex$/.test(v.cls)) { const l = v.get('levels'), c = v.get('codes') ?? v.get('labels'); if (!Array.isArray(l) || !Array.isArray(c)) return null; const ls = l.map(flat), cs = c.map(flat); if (ls.some(x => !x) || cs.some(x => !x) || !cs.length) return null; return cs[0]!.map((_, i) => cs.map((x, k) => { const j = Number(x![i]); return j < 0 ? '' : String(ls[k]![j]); }).join(', ')); }
  if (Array.isArray(v.get('state'))) for (const s of v.get('state') as Val[]) { const a = flat(s); if (s instanceof Arr && a) return a; }
  for (const k of ['data', '_ndarray', '_data', '_values']) { const x = v.get(k); if (x === undefined) continue; const a = flat(x), m = flat(v.get('_mask')); if (a) return m && m.length === a.length ? a.map((q, i) => m[i] ? null : q) : a; } return null;
};
export interface Frame { rows: Cell[][]; total: number; cols: number }
const cell = (v: Val): Cell => { const x = show(v); return x !== null && typeof x === 'object' ? JSON.stringify(x) : typeof x === 'number' && !Number.isFinite(x) ? Number.isNaN(x) ? null : String(x) : x; };
export function frame(v: Val): Frame | null {
  if (!(v instanceof Obj) || !/^pandas\.(.*\.)?(DataFrame|Series)$/.test(v.cls)) return null; const m = v.get('_mgr') ?? v.get('_data'); if (!(m instanceof Obj)) return null;
  let axes: Val[], blocks: [Val, Val][]; const args = m.get('arguments'), st = m.get('state'), old = Array.isArray(st) && st[3] instanceof Map ? st[3].get('0.14.1') : null;
  if (old instanceof Map && Array.isArray(old.get('axes')) && Array.isArray(old.get('blocks'))) { axes = old.get('axes') as Val[]; blocks = (old.get('blocks') as Val[]).map(x => x instanceof Map ? [x.get('values'), x.get('mgr_locs')] : [null, null]); }
  else if (Array.isArray(args) && args.length > 1) { axes = Array.isArray(args[1]) ? args[1] : [args[1]]; blocks = (Array.isArray(args[0]) ? args[0] : [args[0]]).map(x => x instanceof Obj ? [x.get('values'), x.get('place')] : [null, null]); } else return null;
  const one = axes.length === 1, index = flat(axes[one ? 0 : 1]), names = one ? [v.get('_name') ?? v.get('name') ?? 'value'] : flat(axes[0]); if (!index || !names) return null; const cols: Val[][] = [];
  for (const [vals, place] of blocks) {
    const at = one ? [0] : typeof place === 'string' && place.startsWith('slice') ? (([a, z, s]) => { const o: number[] = []; for (let i = a; i < z && o.length < names.length; i += s || 1) o.push(i); return o; })(place.slice(6, -1).split(',').map(Number)) : (flat(place) ?? []).map(Number);
    const shape = vals instanceof Arr ? vals.shape : vals instanceof Obj ? (() => { const n = [vals.get('_ndarray'), ...(Array.isArray(vals.get('state')) ? vals.get('state') as Val[] : [])].find(x => x instanceof Arr); return n instanceof Arr ? n.shape : []; })() : [];
    if (shape.length === 2) { const src = vals instanceof Arr ? vals : [vals instanceof Obj ? vals.get('_ndarray') : null, ...((vals as Obj).get('state') as Val[] ?? [])].find(x => x instanceof Arr) as Arr, rows = src.is?.v; if (!Array.isArray(rows)) return null; at.forEach((c, i) => { cols[c] = rows[i] as Val[]; }); }
    else { const f = flat(vals); if (!f || at.length !== 1) return null; cols[at[0]] = f; }
  }
  for (let i = 0; i < names.length; i++) if (!cols[i]) return null; const plain = axes[one ? 0 : 1] instanceof Obj && /RangeIndex$/.test((axes[one ? 0 : 1] as Obj).cls), title = (axes[one ? 0 : 1] as Obj).get?.('name'), n = Math.min(index.length, 1e5);
  const rows: Cell[][] = [[...plain ? [] : [title ? String(title) : ''], ...names.map(x => typeof x === 'string' ? x : String(cell(x)))]]; for (let i = 0; i < n; i++) rows.push([...plain ? [] : [cell(index[i])], ...names.map((_, c) => cell(cols[c][i]))]);
  return { rows, total: index.length, cols: names.length };
}
/** The tables and the arrays become their plain selves wherever they sit. */
export function settle(v: Val) { const seen = new Set<unknown>(), go = (x: Val): void => { if (!x || typeof x !== 'object' || seen.has(x) || seen.size > 5e5) return; seen.add(x); if (Array.isArray(x)) { if (typeof x[0] !== 'number' && typeof x[0] !== 'string') x.forEach(go); return; } if (x instanceof Map) { for (const [, y] of x) go(y); return; } if (!(x instanceof Obj)) return;
    const f = frame(x); if (f) { const [h, ...b] = f.rows; x.is = { v: b.slice(0, 5000).map(r => new Map(h.map((k, i) => [k, r[i]] as [Val, Val]))) }; return; } if (x instanceof Name) { x.is = { v: short(x.cls) }; return; } if (x.cls === 'numpy.dtype') { x.is = { v: String(x.get('code')) }; return; } if (/^pandas\./.test(x.cls)) { const a = flat(x); if (a) { x.is = { v: a }; return; } } for (const [, y] of x.f) go(y); x.list?.forEach(go); x.map?.forEach(p => go(p[1])); }; go(v); }
export { decimal };
