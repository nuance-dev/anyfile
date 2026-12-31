// Python's pickle, read without running any of it: what would have been a call is only written down.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { numbers, total } from './tensors.ts';

/** An object of a class this reader does not have. */
export class Py { cls: string; args: any[]; state: any; items: any[] = []; map = new Map<any, any>(); constructor(cls: string, args: any[] = []) { this.cls = cls; this.args = args; } get short() { return this.cls.slice(this.cls.lastIndexOf('.') + 1); } get(k: string): any { return this.state instanceof Map ? this.state.get(k) : undefined; } }
export class Arr { type: string; shape: number[]; bytes: Bytes; fortran: boolean; fields?: { name: string; type: string; at: number }[]; step = 0; list?: any[]; constructor(type: string, shape: number[], bytes: Bytes, fortran = false) { this.type = type; this.shape = shape; this.bytes = bytes; this.fortran = fortran; } get n() { return total(this.shape); }
  values(most = 1e7): ArrayLike<number> | null { return this.n > most || !this.bytes.length ? null : numbers(this.type, this.bytes, this.n, this.big); } big = false;
  column(name: string): number[] { const f = this.fields?.find(f => f.name === name); if (!f || this.n > 5e6) return []; const out: number[] = [], w = f.type === 'float64' || f.type === 'int64' ? 8 : f.type === 'uint8' || f.type === 'int8' ? 1 : 4; for (let i = 0; i < this.n; i++) out.push(numbers(f.type, this.bytes.subarray(i * this.step + f.at, i * this.step + f.at + w), 1)![0]); return out; } }
const MARK = Symbol('mark'), utf8 = new TextDecoder(), latin = new TextDecoder('latin1');
const DT: Record<string, string> = { f8: 'float64', f4: 'float32', f2: 'float16', i8: 'int64', i4: 'int32', i2: 'int16', i1: 'int8', u8: 'uint64', u4: 'uint32', u2: 'uint16', u1: 'uint8', b1: 'bool', c8: 'complex64', c16: 'complex128' };
const kind = (d: any): string => d instanceof Py ? String(d.args[0] ?? '') : '', typeOf = (d: any) => { const k = kind(d).replace(/^[<>|=]/, ''); return DT[k] ?? (k === 'O8' || k === 'O' ? 'object' : k); };
const text = (b: any) => typeof b === 'string' ? b : b instanceof Uint8Array ? latin.decode(b) : String(b);
/** Text that was once bytes, as Python 2 and protocol 2 kept it. */
const plain = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));

export interface Options { persistent?: (id: any) => any; /** joblib puts arrays between the instructions. */ inline?: boolean }
export function unpickle(b: Bytes, o: Options = {}, r = new Reader(b)): any {
  const stack: any[] = [], memo = new Map<number, any>(); let steps = 0;
  const pop = () => { if (!stack.length) throw new Error('This file is damaged'); return stack.pop(); }, last = () => stack[stack.length - 1], toMark = () => { const i = stack.lastIndexOf(MARK); if (i < 0) throw new Error('This file is damaged'); const a = stack.splice(i); a.shift(); return a; };
  const line = () => { const z = b.indexOf(10, r.pos); if (z < 0) throw new Error('This file is cut short'); const s = latin.decode(b.subarray(r.pos, z)); r.pos = z + 1; return s; };
  const long = (n: number) => { const a = r.bytes(n); let v = 0n; for (let i = n - 1; i >= 0; i--) v = v << 8n | BigInt(a[i]); if (n && a[n - 1] & 128) v -= 1n << BigInt(8 * n); return v > -9007199254740992n && v < 9007199254740992n ? Number(v) : String(v); };
  const call = (f: any, args: any[]): any => {
    const c = f instanceof Py ? f.cls : String(f); if (/OrderedDict$|defaultdict$/.test(c)) { const m = new Map(); if (Array.isArray(args[0])) for (const p of args[0]) if (Array.isArray(p)) m.set(p[0], p[1]); return m; } if (/^(__builtin__|builtins)\.(set|frozenset|list|tuple)$/.test(c)) return args[0] ?? []; if (/multiarray\._reconstruct$/.test(c)) return new Arr('', [], new Uint8Array()); if (/_codecs\.encode$/.test(c)) return typeof args[0] === 'string' ? plain(args[0]) : args[0];
    if (/multiarray\.scalar$/.test(c)) { const t = typeOf(args[0]); if (args[1] instanceof Uint8Array || typeof args[1] === 'string') { const v = numbers(t, typeof args[1] === 'string' ? plain(args[1]) : args[1], 1); if (v) return t === 'bool' ? !!v[0] : v[0]; } return args[1]; }
    if (/multiarray\._frombuffer$|numeric\._frombuffer$/.test(c) && args[0] instanceof Uint8Array) return new Arr(typeOf(args[1]), args[2] ?? [], args[0], args[3] === 'F'); if (/copyreg?\._reconstructor$|copy_reg\._reconstructor$|copyreg\.__newobj__/.test(c)) return new Py(args[0]?.cls ?? c); return new Py(c, args);
  };
  const build = (t: any, s: any) => {
    if (t instanceof Arr && Array.isArray(s)) { const [, shape, d, fortran, data] = s; t.shape = Array.isArray(shape) ? shape.map(Number) : []; if (d instanceof Py) { t.type = typeOf(d); t.big = d.state?.[1] === '>' || kind(d)[0] === '>'; fieldsOf(t, d); } t.fortran = !!fortran; if (Array.isArray(data)) t.list = data; else t.bytes = typeof data === 'string' ? plain(data) : data instanceof Uint8Array ? data : new Uint8Array(); return; }
    if (t instanceof Py) { t.state = Array.isArray(s) && s.length === 2 && (s[0] instanceof Map || s[0] === null) && s[1] instanceof Map ? new Map([...s[0] ?? [], ...s[1]]) : s;
      if (o.inline && /NumpyArrayWrapper$/.test(t.cls) && t.state instanceof Map) { const st = t.state, d = st.get('dtype'), shape: number[] = (st.get('shape') ?? []).map(Number), type = typeOf(d), a = new Arr(type, shape, new Uint8Array(), st.get('order') === 'F'); a.big = d?.state?.[1] === '>'; fieldsOf(a, d); if (type === 'object') { const x = unpickle(b, o, r); a.list = x instanceof Arr ? x.list : x; } else { if (st.get('numpy_array_alignment_bytes') != null) r.skip(r.u8()); const w = a.step || width(kind(d)); a.bytes = r.bytes(total(shape) * w); } return a; } }
    else if (t instanceof Map && s instanceof Map) for (const [k, v] of s) t.set(k, v); return undefined;
  };
  const width = (k: string) => { const m = /(\d+)$/.exec(k); return m ? +m[1] * (/^[<>|=]?U/.test(k) ? 4 : 1) : 8; };
  const fieldsOf = (a: Arr, d: any) => { const s = d instanceof Py ? d.state : null; if (!Array.isArray(s) || !(s[4] instanceof Map)) return; a.fields = []; a.step = Number(s[5]); for (const [n, v] of s[4]) if (Array.isArray(v)) a.fields.push({ name: text(n), type: typeOf(v[0]), at: Number(v[1]) }); a.type = 'record'; };
  const put = (i: number) => { memo.set(i, last()); }, get = (i: number) => { if (!memo.has(i)) throw new Error('This file is damaged'); stack.push(memo.get(i)); };
  const append = (t: any, v: any[]) => { const a = Array.isArray(t) ? t : t instanceof Py ? t.items : null; if (a) for (const x of v) a.push(x); }, set = (t: any, v: any[]) => { const m = t instanceof Map ? t : t instanceof Py ? t.map : null; if (m) for (let i = 0; i + 1 < v.length; i += 2) m.set(v[i], v[i + 1]); };
  for (;;) {
    if (++steps > 2e7) throw new Error('This file is too large to read'); const op = r.u8();
    switch (op) {
      case 0x80: r.skip(1); break; case 0x95: r.skip(8); break; case 0x2e: return pop(); case 0x28: stack.push(MARK); break; case 0x30: pop(); break; case 0x31: toMark(); break; case 0x32: stack.push(last()); break;
      case 0x4e: stack.push(null); break; case 0x88: stack.push(true); break; case 0x89: stack.push(false); break;
      case 0x49: { const s = line(); stack.push(s === '01' ? true : s === '00' ? false : +s); break; } case 0x4c: { const s = line().replace(/L$/, ''); stack.push(Number.isSafeInteger(+s) ? +s : s); break; } case 0x46: stack.push(+line()); break;
      case 0x4a: stack.push(r.i32()); break; case 0x4b: stack.push(r.u8()); break; case 0x4d: stack.push(r.u16()); break; case 0x8a: stack.push(long(r.u8())); break; case 0x8b: stack.push(long(r.u32())); break; case 0x47: stack.push(r.f64(false)); break;
      case 0x53: { const s = line(); stack.push(s.slice(1, -1).replace(/\\x([\da-f]{2})|\\(.)/g, (_, h: string, c: string) => h ? String.fromCharCode(parseInt(h, 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c)); break; } case 0x54: stack.push(latin.decode(r.bytes(r.u32()))); break; case 0x55: stack.push(latin.decode(r.bytes(r.u8()))); break;
      case 0x56: stack.push(line().replace(/\\u([\da-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))); break; case 0x58: stack.push(utf8.decode(r.bytes(r.u32()))); break; case 0x8c: stack.push(utf8.decode(r.bytes(r.u8()))); break; case 0x8d: stack.push(utf8.decode(r.bytes(r.u64()))); break;
      case 0x42: stack.push(r.bytes(r.u32())); break; case 0x43: stack.push(r.bytes(r.u8())); break; case 0x8e: case 0x96: stack.push(r.bytes(r.u64())); break; case 0x97: case 0x98: break;
      case 0x5d: stack.push([]); break; case 0x29: stack.push([]); break; case 0x7d: stack.push(new Map()); break; case 0x8f: stack.push([]); break;
      case 0x6c: case 0x74: stack.push(toMark()); break; case 0x64: { const v = toMark(), m = new Map(); set(m, v); stack.push(m); break; } case 0x91: stack.push(toMark()); break; case 0x85: stack.push([pop()]); break; case 0x86: { const y = pop(), x = pop(); stack.push([x, y]); break; } case 0x87: { const z = pop(), y = pop(), x = pop(); stack.push([x, y, z]); break; }
      case 0x61: { const v = pop(); append(last(), [v]); break; } case 0x65: case 0x90: { const v = toMark(); append(last(), v); break; } case 0x73: { const v = pop(), k = pop(); set(last(), [k, v]); break; } case 0x75: { const v = toMark(); set(last(), v); break; }
      case 0x70: put(+line()); break; case 0x71: put(r.u8()); break; case 0x72: put(r.u32()); break; case 0x94: put(memo.size); break; case 0x67: get(+line()); break; case 0x68: get(r.u8()); break; case 0x6a: get(r.u32()); break;
      case 0x63: { const m = line(); stack.push(new Py(`${m}.${line()}`)); break; } case 0x93: { const n = pop(), m = pop(); stack.push(new Py(`${m}.${n}`)); break; } case 0x82: r.skip(1); stack.push(new Py('extension')); break; case 0x83: r.skip(2); stack.push(new Py('extension')); break; case 0x84: r.skip(4); stack.push(new Py('extension')); break;
      case 0x52: { const a = pop(), f = pop(); stack.push(call(f, Array.isArray(a) ? a : [])); break; } case 0x81: { const a = pop(), f = pop(); stack.push(call(f, Array.isArray(a) ? a : [])); break; } case 0x92: { pop(); const a = pop(), f = pop(); stack.push(call(f, a)); break; } case 0x69: { const m = line(), n = line(); stack.push(call(new Py(`${m}.${n}`), toMark())); break; } case 0x6f: { const a = toMark(), f = a.shift(); stack.push(call(f, a)); break; }
      case 0x62: { const s = pop(), t = last(), made = build(t, s); if (made) { stack.pop(); stack.push(made); for (const [k, v] of memo) if (v === t) memo.set(k, made); } break; }
      case 0x50: stack.push(o.persistent?.(line()) ?? null); break; case 0x51: { const id = pop(); stack.push(o.persistent?.(id) ?? null); break; }
      default: throw new Error('This is not a Python file this reader knows');
    }
  }
}
/** Anything Python kept, as something a tree can show. */
export function tidy(v: any, depth = 0, seen = new Set<any>()): any {
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'string') return v ?? null; if (typeof v === 'number') return Number.isFinite(v) ? v : String(v); if (depth > 12 || seen.has(v)) return '…'; seen.add(v); let out: any;
  if (v instanceof Uint8Array) out = v.length < 80 && v.every(c => c > 31 && c < 127) ? latin.decode(v) : `${v.length} bytes`;
  else if (v instanceof Arr) { const n = v.n, d = n <= 64 && v.type !== 'record' ? v.list ?? v.values() : null; out = d ? nest(Array.from(d as ArrayLike<any>, x => tidy(x, depth + 1, seen)), v.shape) : `${v.shape.join(' × ')} ${v.type}`; }
  else if (Array.isArray(v)) out = v.slice(0, 2000).map(x => tidy(x, depth + 1, seen));
  else if (v instanceof Map) { out = {}; for (const [k, x] of [...v].slice(0, 5000)) out[typeof k === 'object' ? JSON.stringify(tidy(k, depth + 1, seen)) : String(k)] = tidy(x, depth + 1, seen); }
  else if (v instanceof Py) { const s = v.state instanceof Map ? tidy(v.state, depth + 1, seen) : {}; if (v.args.length) s.with = tidy(v.args, depth + 1, seen); if (v.items.length) s.items = tidy(v.items, depth + 1, seen); if (v.map.size) Object.assign(s, tidy(v.map, depth + 1, seen)); out = Object.keys(s).length ? { type: v.short, ...s } : v.short; }
  else out = String(v); seen.delete(v); return out;
}
const nest = (a: any[], shape: number[]): any => shape.length < 2 ? a : Array.from({ length: shape[0] }, (_, i) => nest(a.slice(i * a.length / shape[0], (i + 1) * a.length / shape[0]), shape.slice(1)));
