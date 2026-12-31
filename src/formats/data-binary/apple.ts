// Objects frozen by Mac and iPhone programs: keyed archives, compiled interfaces, and the older typed streams.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { loose, Obj, Plain, sane, uuid, type Val } from './value.ts';

class Uid { n: number; constructor(n: number) { this.n = n; } }
const APPLE = Date.UTC(2001, 0, 1);
function bplist(b: Bytes): unknown {
  const r = new Reader(b, false), end = b.length - 32; if (end < 8) throw new RangeError('cut'); r.seek(end + 6); const ow = r.u8(), rw = r.u8(), n = r.u64(), top = r.u64(), at = r.u64(), done = new Map<number, unknown>(); sane(n * ow, b.length); if (!ow || !rw || ow > 8 || rw > 8) throw new Error('not a list');
  const uint = (w: number) => { let v = 0; for (let i = 0; i < w; i++) v = v * 256 + r.u8(); return v; };
  const get = (i: number): unknown => {
    if (done.has(i)) return done.get(i); if (i >= n) throw new Error('not a list'); r.seek(at + i * ow); r.seek(uint(ow)); const t = r.u8(), k = t >> 4; let c = t & 15; const len = () => { if (c === 15) { const q = r.u8(); if (q >> 4 !== 1) throw new Error('not a list'); c = uint(1 << (q & 15)); } return sane(c, r.left); }; let v: unknown;
    switch (k) {
      case 0: v = t === 8 ? false : t === 9 ? true : null; break; case 1: v = c === 3 ? r.v.getBigInt64((r.pos += 8) - 8) : c === 4 ? (r.skip(8), r.v.getBigInt64((r.pos += 8) - 8)) : uint(1 << c); break; case 2: v = c === 2 ? +r.f32().toPrecision(7) : r.f64(); break; case 3: v = new Date(APPLE + r.f64() * 1000); break;
      case 4: v = r.bytes(len()); break; case 5: v = r.str(len()); break; case 6: { const m = len(); v = new TextDecoder('utf-16be').decode(r.bytes(m * 2)); break; } case 7: v = loose(r.bytes(len())); break; case 8: v = new Uid(uint(c + 1)); break;
      case 10: case 12: { const a: unknown[] = [], m = len(), ix: number[] = []; for (let j = 0; j < m; j++) ix.push(uint(rw)); done.set(i, a); for (const x of ix) a.push(get(x)); return a; }
      case 13: { const d = new Map<string, unknown>(), m = len(), ks: number[] = [], vs: number[] = []; for (let j = 0; j < m; j++) ks.push(uint(rw)); for (let j = 0; j < m; j++) vs.push(uint(rw)); done.set(i, d); ks.forEach((x, j) => d.set(String(get(x)), get(vs[j]))); return d; }
      default: throw new Error('not a list');
    }
    done.set(i, v); return v;
  };
  return get(top);
}
/** A set of row numbers, kept as pairs of first and how many, seven bits to the byte. */
const ranges = (d: Val, at: number, n: number): Val => { const say = (a: number, k: number) => k === 1 ? `${a}` : `${a} to ${a + k - 1}`; const b = d instanceof Uint8Array ? d : d instanceof Obj && d.is?.v instanceof Uint8Array ? d.is.v : null; if (!b) return n ? [say(at, n)] : []; const v: number[] = []; for (let i = 0, x = 0, m = 1; i < b.length; i++) { x += (b[i] & 127) * m; m *= 128; if (b[i] < 128) { v.push(x); x = 0; m = 1; } } const o: Val[] = []; for (let i = 0; i + 1 < v.length; i += 2) o.push(say(v[i], v[i + 1])); return v.length % 2 ? null : o; };
const hexColour = (c: number[]) => '#' + c.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('') + (c.length > 3 && c[3] < 1 ? Math.round(Math.max(0, c[3]) * 255).toString(16).padStart(2, '0') : '');
const nums = (v: Val) => (v instanceof Uint8Array ? loose(v) : String(v ?? '')).replace(/\0/g, '').trim().split(/\s+/).map(Number);

export function keyed(b: Bytes): { v: Val; by: string } {
  const root = bplist(b); if (!(root instanceof Map) || !Array.isArray(root.get('$objects')) || !(root.get('$top') instanceof Map)) throw new Error('not an archive'); const objs = root.get('$objects') as unknown[], done = new Map<number, Val>();
  const conv = (x: unknown): Val => x instanceof Uid ? at(x.n) : Array.isArray(x) ? x.map(conv) : x instanceof Map ? new Map([...x].map(([k, v]) => [k, conv(v)] as [Val, Val])) : x as Val;
  const at = (i: number): Val => {
    if (done.has(i)) return done.get(i); const x = objs[i]; if (x === '$null' || x === undefined) return null; if (!(x instanceof Map)) { const v = conv(x); done.set(i, v); return v; }
    const ci = x.get('$class'), c = ci instanceof Uid ? objs[ci.n] : null, cls = c instanceof Map ? String(c.get('$classname') ?? '') : '', o = new Obj(cls), kids = c instanceof Map && Array.isArray(c.get('$classes')) ? (c.get('$classes') as unknown[]).map(String) : [cls]; done.set(i, o);
    const is = (n: string) => kids.includes(n), g = (k: string) => conv(x.get(k)), many = (k: string) => (Array.isArray(x.get(k)) ? x.get(k) as unknown[] : []).map(conv);
    if (is('NSDictionary') && x.has('NS.keys')) { const v = many('NS.objects'); o.is = { v: new Map(many('NS.keys').map((k, j) => [k, v[j]] as [Val, Val])) }; } else if ((is('NSArray') || is('NSSet') || is('NSOrderedSet')) && x.has('NS.objects')) o.is = { v: many('NS.objects') }; else if (is('NSArray') && x.has('NS.object.0')) { const a: Val[] = []; for (let j = 0; x.has(`NS.object.${j}`); j++) a.push(g(`NS.object.${j}`)); o.is = { v: a }; }
    else if (is('NSString') && (x.has('NS.string') || x.has('NS.bytes'))) { const v = x.has('NS.string') ? g('NS.string') : g('NS.bytes'); o.is = { v: v instanceof Uint8Array ? loose(v) : v }; } else if (is('NSData') && x.has('NS.data')) o.is = { v: g('NS.data') }; else if (is('NSDate') && x.has('NS.time')) o.is = { v: new Date(APPLE + Number(x.get('NS.time')) * 1000) }; else if (cls === 'NSUUID') o.is = { v: uuid(x.get('NS.uuidbytes') as Bytes) }; else if (cls === 'NSURL') o.is = { v: [g('NS.base'), g('NS.relative')].filter(Boolean).join('') }; else if (cls === 'NSNull') o.is = { v: null };
    else if (is('NSIndexSet') && (x.has('NSRangeData') || x.has('NSLocation') || x.get('NSRangeCount') === 0)) { const l = ranges(x.has('NSRangeData') ? g('NSRangeData') : null, Number(x.get('NSLocation') ?? 0), x.has('NSLocation') ? Number(x.get('NSLength') ?? 0) : 0); if (l) o.is = { v: l }; }
    else if ((cls === 'NSColor' || cls === 'UIColor') && (x.has('NSRGB') || x.has('UIRed') || x.has('NSWhite') || x.has('UIWhite'))) { const w = x.has('NSWhite') ? nums(g('NSWhite')) : [Number(x.get('UIWhite')), Number(x.get('UIAlpha') ?? 1)]; o.is = { v: hexColour(x.has('NSRGB') ? nums(g('NSRGB')) : x.has('UIRed') ? ['UIRed', 'UIGreen', 'UIBlue', 'UIAlpha'].map(k => Number(x.get(k) ?? 1)) : [w[0], w[0], w[0], w[1] ?? 1]) }; }
    else if (cls === 'NSFont' && x.has('NSName')) o.is = { v: `${g('NSName')} ${x.get('NSSize')}` }; else if (cls === 'NSValue') o.is = { v: g(['NS.rectval', 'NS.pointval', 'NS.sizeval'].find(k => x.has(k)) ?? 'NS.special') }; else for (const [k, v] of x) if (k !== '$class') o.f.push([k.replace(/^NS\./, ''), conv(v)]); return o;
  };
  const top = root.get('$top') as Map<string, unknown>, ks = [...top.keys()]; return { v: ks.length === 1 && ks[0] === 'root' ? conv(top.get('root')) : conv(top), by: String(root.get('$archiver') ?? '') };
}

export function nibArchive(b: Bytes): { v: Val; n: number } {
  const r = new Reader(b, true, 18), vint = () => { let v = 0, m = 1; for (let i = 0; i < 6; i++) { const c = r.u8(); v += (c & 127) * m; if (c & 128) return v; m *= 128; } throw new Error('not a nib'); }, h = Array.from({ length: 8 }, () => r.u32()); const part = <T>(i: number, f: () => T) => { sane(h[i], b.length); r.seek(h[i + 1]); return Array.from({ length: h[i] }, f); };
  const objs = part(0, () => [vint(), vint(), vint()]), keys = part(2, () => loose(r.bytes(vint()))), vals = part(4, (): [number, Val | Uid] => { const k = vint(), t = r.u8(); switch (t) { case 0: return [k, r.i8()]; case 1: return [k, r.i16()]; case 2: return [k, r.i32()]; case 3: return [k, r.v.getBigInt64((r.pos += 8) - 8, true)]; case 4: return [k, false]; case 5: return [k, true]; case 6: return [k, +r.f32().toPrecision(7)]; case 7: return [k, r.f64()]; case 8: return [k, r.bytes(vint())]; case 9: return [k, null]; case 10: return [k, new Uid(r.u32())]; } throw new Error('not a nib'); }), classes = part(6, () => { const n = vint(), x = vint(); r.skip(x * 4); return loose(r.bytes(n)).replace(/\0$/, ''); });
  const done = new Map<number, Val>(); const at = (i: number): Val => {
    if (done.has(i)) return done.get(i); const q = objs[i]; if (!q) return null; const cls = classes[q[0]] ?? '?', o = new Obj(cls); done.set(i, o); const f = vals.slice(q[1], q[1] + q[2]).map(([k, v]) => [keys[k] ?? '?', v instanceof Uid ? at(v.n) : geo(keys[k] ?? '', v as Val)] as [string, Val]), get = (k: string) => f.find(x => x[0] === k)?.[1];
    const items = f.filter(x => x[0] === 'UINibEncoderEmptyKey').map(x => x[1]); if (/^NS(Mutable)?(Array|Set)$/.test(cls)) o.is = { v: items }; else if (/^NS(Mutable)?Dictionary$/.test(cls)) { const m = new Map<Val, Val>(); for (let j = 0; j + 1 < items.length; j += 2) m.set(items[j], items[j + 1]); o.is = { v: m }; } else if (/^NS(Localizable|Mutable)?String$/.test(cls) && (get('NS.bytes') instanceof Uint8Array)) o.is = { v: loose(get('NS.bytes') as Bytes) }; else if (cls === 'NSNumber') o.is = { v: f.find(x => /^NS\./.test(x[0]))?.[1] }; else if (cls === 'UIColor' && get('UIRed') !== undefined) o.is = { v: hexColour(['UIRed', 'UIGreen', 'UIBlue', 'UIAlpha'].map(k => Number(get(k) ?? 1))) }; else if (cls === 'UIColor' && get('UIWhite') !== undefined) { const w = Number(get('UIWhite')); o.is = { v: hexColour([w, w, w, Number(get('UIAlpha') ?? 1)]) }; } else if (cls === 'UIFont' && get('UIFontName')) o.is = { v: `${text(get('UIFontName'))} ${get('UIFontPointSize')}` }; else if (cls === 'NSNull') o.is = { v: null };
    else o.f = f.filter(([k, v]) => k !== 'NSInlinedValue' && v !== null); return o;
  };
  return { v: at(0), n: objs.length };
}
const text = (v: Val): string => v instanceof Obj && v.is ? text(v.is.v) : String(v ?? '');
/** Rectangles and points are packed as a 6, 7 or 8 and then plain numbers. */
const geo = (k: string, v: Val): Val => { if (!(v instanceof Uint8Array) || !/(Bounds|Frame|Center|Size|Insets|Transform|Offset|Origin|Rect|Point)/.test(k)) return v; const w = v[0] === 7 ? 8 : v[0] === 6 ? 4 : 0; if (!w || (v.length - 1) % w) return v; const r = new Reader(v, true, 1), out: number[] = []; while (!r.end) out.push(+(w === 8 ? r.f64() : r.f32()).toFixed(3)); return new Plain(out.join(', ')); };

/** NSArchiver, from NeXTSTEP on. Every value carries its C type. */
export function typed(b: Bytes): Val {
  const r = new Reader(b), strs: Bytes[] = [], shared: Val[] = []; const ver = r.u8(), sig = r.str(r.u8()); if (ver !== 4 || !/^(streamtyped|typedstream)$/.test(sig)) throw new Error('not a typed stream'); r.le = sig === 'streamtyped';
  const num = (h = r.i8(), un = false): number => h === -127 ? un ? r.u16() : r.i16() : h === -126 ? un ? r.u32() : r.i32() : un ? h & 255 : h, float = (d: boolean) => { const h = r.i8(); return h === -125 ? d ? r.f64() : +r.f32().toPrecision(7) : num(h); }; num();
  const raw = (): Bytes | null => { const h = r.i8(); if (h === -123) return null; return r.bytes(sane(num(h, true), r.left)); }, str = (): Bytes | null => { const h = r.i8(); if (h === -123) return null; if (h === -124) { const s = raw()!; strs.push(s); return s; } const i = num(h) + 110; if (!strs[i]) throw new Error('not a typed stream'); return strs[i]; }; const ref = (h: number) => { const i = num(h) + 110; if (i < 0 || i >= shared.length) throw new Error('not a typed stream'); return shared[i]; };
  class Cls extends Obj { up: Cls | null = null; }
  const cls = (): Cls | null => { const h = r.i8(); if (h === -123) return null; if (h !== -124) return ref(h) as Cls; const c = new Cls(''), at = shared.push(c); void at; const name = loose(str()!); c.cls = name; const v = num(); void v; c.is = { v: name }; c.up = cls(); return c; };
  const split = (t: string): string[] => { const out: string[] = []; let i = 0; while (i < t.length) { let j = i; while ('^rnNoORV'.includes(t[j])) j++; const o = t[j], c = o === '{' ? '}' : o === '[' ? ']' : o === '(' ? ')' : ''; if (c) { let d = 0; do { if (t[j] === o) d++; if (t[j] === c) d--; j++; } while (d && j < t.length); } else j++; out.push(t.slice(i, j)); i = j; } return out; };
  const val = (t: string): Val => {
    switch (t[0]) {
      case 'c': case 'C': case 'B': return t[0] === 'C' ? r.u8() : r.i8(); case 's': case 'S': case 'i': case 'I': case 'l': case 'L': case 'q': case 'Q': return num(r.i8(), /[SILQ]/.test(t[0])); case 'f': return float(false); case 'd': return float(true); case '*': { const h = r.i8(); if (h === -123) return null; if (h !== -124) return ref(h); const s = loose(str()!); shared.push(s); return s; } case '%': case ':': { const s = str(); return s && loose(s); } case '+': { const s = raw(); return s && loose(s); } case '#': { const c = cls(); return c && c.cls; } case '@': return obj(); case '!': return null;
      case '[': { const m = /^\[(\d+)([\s\S]*)\]$/.exec(t); if (!m) break; const n = sane(+m[1], r.left); if (m[2] === 'c' || m[2] === 'C') return r.bytes(n); return Array.from({ length: n }, () => val(m[2])); } case '{': { const m = /^\{([^=]*)=?([\s\S]*)\}$/.exec(t); if (!m) break; const p = split(m[2]).map(val); return /Rect|Point|Size/.test(m[1]) ? new Plain(p.flat(3).map(String).join(', ')) : p; }
    }
    throw new Error('not a typed stream');
  };
  const group = () => { const t = str(); if (!t) throw new Error('not a typed stream'); return split(loose(t)).map(val); };
  const obj = (): Val => { const h = r.i8(); if (h === -123) return null; if (h !== -124) return ref(h); const o = new Obj(''); shared.push(o); const c = cls(); o.cls = c?.cls ?? ''; const g: Val[][] = []; while (r.b[r.pos] !== 0x86) g.push(group()); r.skip(1); thing(o, c, g); return o; };
  const thing = (o: Obj, c: Cls | null, g: Val[][]) => {
    const kin: string[] = []; for (let k = c; k && kin.length < 50; k = k.up) kin.push(k.cls); const is = (n: string) => kin.includes(n), all = g.flat(1);
    if (is('NSString')) o.is = { v: all[0] }; else if (is('NSArray') || is('NSSet')) o.is = { v: all.slice(1) }; else if (is('NSDictionary')) { const m = new Map<Val, Val>(); for (let i = 1; i + 1 < all.length; i += 2) m.set(all[i], all[i + 1]); o.is = { v: m }; } else if (is('NSData')) o.is = { v: all[1] }; else if (is('NSDate')) o.is = { v: new Date(APPLE + Number(all[0]) * 1000) }; else if (is('NSNumber') || is('NSValue')) o.is = { v: all[all.length - 1] };
    else if (is('NSColor') && (all[0] === 1 || all[0] === 2) && all.length > 4) o.is = { v: hexColour(all.slice(1, 5).map(Number)) }; else if (is('NSColor') && (all[0] === 3 || all[0] === 4) && all.length > 2) { const w = Number(all[1]); o.is = { v: hexColour([w, w, w, Number(all[2])]) }; } else o.list = g.map(x => x.length === 1 ? x[0] : x);
  };
  const out: Val[] = []; while (!r.end) { try { out.push(...group()); } catch (e) { if (!out.length) throw e; break; } } return out.length === 1 ? out[0] : out;
}
