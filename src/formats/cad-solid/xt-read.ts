// The nodes of a Parasolid part, from its text or its binary form. Newer files say themselves how their nodes differ from schema 13006.
import { Reader, ascii } from '../../core/bytes.ts';
import { known, variants, type Field } from './xt-fields.ts';

export type Value = number | string | null | Value[];
export interface Node { kind: number; id: number; [field: string]: Value }
interface Source { int(): number | null; short(): number | null; byte(): number | null; real(): number | null; char(): string; flag(): number; ptr(): number; name(): string; count(): number; end(): boolean; mark(): string }

const VISIBLE = new Set([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 29, 30, 31, 32, 38, 50, 51, 52, 53, 54, 56, 60, 67, 68, 70, 80, 81, 90, 100, 120, 124, 130, 133, 134, 137]), NONE = -3.14158e13;

const binary = (r: Reader): Source => {
  const ptr = () => { const a = r.i16(); if (a >= 0) return a - 1; const q = r.i16(); return q * 32767 - a - 1; };
  return { int: () => { const v = r.i32(); return v === -32764 ? null : v; }, short: () => { const v = r.i16(); return v === -32764 ? null : v; }, byte: () => r.u8(), real: () => { const v = r.f64(); return v === NONE ? null : v; }, char: () => String.fromCharCode(r.u8()), flag: () => r.u8(), ptr, count: () => r.i32(), name: () => r.str(r.u8()), end: () => r.left < 4, mark: () => String.fromCharCode(r.u8()) };
};
const written = (s: string, at: number): Source & { at(): number } => {
  let p = at; const num = (): number | null => { while (s[p] === ' ') p++; if (s[p] === '?') { p++; return null; } const e = s.indexOf(' ', p), t = s.slice(p, e < 0 ? s.length : e); if (!t || t.length > 40 || !/^[-+.\deE]+$/.test(t)) throw new Error('This Parasolid file is damaged.'); p += t.length + 1; return +t; };
  const char = () => { if (p >= s.length) throw new RangeError('past the end'); if (s[p] === '\\' && p + 1 < s.length) { const e = s[p + 1]; p += 2; return e === 'n' ? '\n' : e === 'r' ? '\r' : e === '0' ? '\0' : e; } return s[p++]; }, need = () => num() ?? 0;
  return { int: num, short: num, byte: num, real: num, char, flag: () => /[TF]/.test(s[p]) ? +(s[p++] === 'T') : need(), ptr: need, count: need, name: () => { const n = need(); const t = s.slice(p, p + n); p += n; return t; }, end: () => p >= s.length, mark: () => s[p++], at: () => p };
};

type Read = { all: Map<number, Node>; version: string; shapes: Map<number, Field[]>; whole: boolean };
/** Every node of the file. Where it does not say how its nodes are laid out, the layouts of the years around it are tried. */
export function nodes(b: Uint8Array): Read {
  const v = +(/SCH_(\d+?)\d{5}_/.exec(ascii(b, Math.max(0, begin(b)), 120).replace(/[\r\n]/g, ''))?.[1] ?? 0); let best: Read | undefined, why: unknown;
  for (const table of variants(v)) try { const r = attempt(b, table); if (r.whole) return r; if (!best || r.all.size > best.all.size) best = r; } catch (e) { why ??= e; }
  if (best) return best; throw why;
}
function attempt(b: Uint8Array, table: Map<number, Field[]>): Read {
  let s: Source, whole = false, embedded = false, version = '', extra = 0; const start = begin(b); if (start < 0) throw new Error('This is not a Parasolid part.');
  if (b[start] === 0x50) {
    const r = new Reader(b, false, start + 4); version = r.str(r.u16()); const schema = r.str(Math.min(64, r.i32())); embedded = /^SCH_\d+_\d+_\d+/.test(schema); if (embedded) r.skip(2); extra = r.i32(); s = binary(r);
  } else {
    const t = ascii(b, start).replace(/[\r\n]+/g, ''), w = written(t, 1); version = w.name(); const schema = w.name(); embedded = /^SCH_\d+_\d+_\d+/.test(schema); extra = w.int() ?? 0; if (extra > 16) extra = w.int() ?? 0; s = w;
  }
  if (extra < 0 || extra > 16) throw new Error('This Parasolid file is damaged.');
  const shape = new Map<number, Field[]>(), all = new Map<number, Node>(), field = (): Field => { const name = s.name(), cls = s.short(), n = s.ptr(); return { name, type: cls ? 'p' : s.name(), n, sent: n === 1 ? !!s.flag() : true }; };
  const learn = (type: number): Field[] => {
    const base = known.get(type), n = s.byte() ?? 0; if (n === 255 && base) return base; const out: Field[] = [];
    if (!base) { s.name(); s.name(); for (let i = 0; i < n; i++) out.push(field()); return out; }
    for (let i = 0; ;) { const c = s.mark(); if (c === 'C') { if (!base[i]) throw new Error('This Parasolid file is damaged.'); out.push(base[i++]); } else if (c === 'D') i++; else if (c === 'I' || c === 'A') out.push(field()); else if (c === 'Z') break; else throw new Error('This Parasolid file is damaged.'); if (out.length > 400) throw new Error('This Parasolid file is damaged.'); }
    return out;
  };
  const one = (t: string): Value => {
    switch (t) {
      case 'd': case 't': return s.int(); case 'n': case 'w': return s.short(); case 'u': return s.byte(); case 'c': return s.char(); case 'l': return s.flag(); case 'p': return s.ptr(); case 'f': return s.real();
      case 'v': case 'h': { const x = s.real(); if (x === null && b[start] !== 0x50) return null; const y = s.real(), z = s.real(); return x === null || y === null || z === null ? null : [x, y, z]; }
      case 'i': return [s.real(), s.real()]; case 'b': return [s.real(), s.real(), s.real(), s.real(), s.real(), s.real()];
    }
    throw new Error(`This Parasolid file is newer than this app (${t}).`);
  };
  try {
    while (!s.end()) {
      const type = s.short() ?? 0; if (type === 1) { whole = true; break; } if (type < 1 || type > 2000) throw new Error('This Parasolid file is damaged.');
      let f = shape.get(type); if (!f) { f = embedded ? learn(type) : table.get(type); if (!f) throw new Error(`This Parasolid file has parts that are not known here (${type}).`); shape.set(type, f); }
      const many = f.some(x => x.n === 1) ? s.count() : 0; if (many < 0 || many > b.length) throw new Error('This Parasolid file is damaged.');
      const id = s.ptr(), node: Node = { kind: type, id }; for (const x of f) if (x.sent) { if (x.n === 0) node[x.name] = one(x.type); else { const n = x.n === 1 ? many : x.n, l: Value[] = []; for (let i = 0; i < n; i++) l.push(one(x.type)); node[x.name] = x.type === 'c' ? l.join('') : l; } }
      if (extra && VISIBLE.has(type)) for (let i = 0; i < extra; i++) s.int(); all.set(id, node);
    }
  } catch (e) { if (!(e instanceof RangeError) || !all.size) throw e; }   // cut short: what came before still counts
  return { all, whole, shapes: shape, version: /version (\d+?)\d{5}$/.exec(version)?.[1] ?? '' };
}
/** Where the part begins, after the header that people can read. */
export function begin(b: Uint8Array): number {
  const h = ascii(b, 0, Math.min(b.length, 65536)), t = h.search(/T\d+ ?[\r\n]* ?: TRANSMIT/), p = h.search(/PS\0\0[\s\S]{2}: TRANSMIT/); return p >= 0 ? p : t;
}
