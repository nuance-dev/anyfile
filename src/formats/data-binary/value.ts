import type { Bytes, Json } from '../../core/types.ts';

/** Anything a reader can hand over. Obj is a thing of a named class; the same Obj may be reached twice, or hold itself. */
export type Val = null | undefined | boolean | number | bigint | string | Bytes | Date | Val[] | Map<Val, Val> | Obj | Plain;
export class Obj { cls: string; f: [string, Val][]; list?: Val[]; map?: [Val, Val][]; is?: { v: Val }; constructor(cls: string, f: [string, Val][] = []) { this.cls = cls; this.f = f; } get(k: string) { return this.f.find(x => x[0] === k)?.[1]; } }
/** Already in its final shape. */
export class Plain { v: Json; constructor(v: Json) { this.v = v; } }
/** A sentence for people. */
export class Said extends Error {}

const utf = new TextDecoder('utf-8', { fatal: true });
/** The text these bytes hold, or null when they are not text. */
export function textOf(b: Bytes): string | null { try { const s = utf.decode(b); return /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s) ? null : s; } catch { return null; } }
export const loose = (b: Bytes) => { try { return utf.decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
export const hex = (b: Bytes) => { let s = ''; for (const x of b) s += (x < 16 ? '0' : '') + x.toString(16); return s; };
export const uuid = (b: Bytes) => hex(b).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
export function b64(b: Bytes) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }
const PIC: [string, number[]][] = [['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/jpeg', [0xff, 0xd8, 0xff]], ['image/gif', [0x47, 0x49, 0x46, 0x38]]];
/** Bytes as people can stand them: a picture when they are one, otherwise the first few and how many. */
export function data(b: Bytes): Json {
  if (!b.length) return ''; if (b.length < 3e5) for (const [t, m] of PIC) if (m.every((x, i) => b[i] === x)) return `data:${t};base64,${b64(b)}`;
  const s = hex(b.subarray(0, 32)).replace(/(.{8})(?=.)/g, '$1 '); return b.length > 32 ? `${s} … ${b.length.toLocaleString('en')} bytes` : s;
}
export const whole = (n: bigint): number | string => n >= -9007199254740991n && n <= 9007199254740991n ? Number(n) : String(n);
export const iso = (ms: number): string => { const d = new Date(ms); return Number.isNaN(+d) ? String(ms) : d.toISOString().replace('T', ' ').replace(/(:\d\d)\.000Z$/, '$1Z').replace('Z', ' UTC'); };
export const put = (o: { [k: string]: Json }, k: string, v: Json) => { let n = k; for (let i = 2; Object.prototype.hasOwnProperty.call(o, n); i++) n = `${k} (${i})`; if (n === '__proto__') Object.defineProperty(o, n, { value: v, enumerable: true, configurable: true, writable: true }); else o[n] = v; };

/** From what was read to what is shown. Loops are cut, and a file that unfolds without end stops at two million values. */
export function show(root: Val): Json {
  let room = 2e6; const open = new Set<unknown>();
  const key = (k: Val): string | null => k === null || k === undefined ? 'null' : typeof k === 'string' ? k : typeof k === 'object' ? k instanceof Date ? iso(+k) : k instanceof Uint8Array ? textOf(k) ?? hex(k.subarray(0, 40)) : k instanceof Obj && k.is ? key(k.is.v) : Array.isArray(k) && k.length < 5 && k.every(x => x === null || typeof x !== 'object') ? `(${k.map(key).join(', ')})` : null : String(k);
  const pairs = (ps: Iterable<[Val, Val]>, o: { [k: string]: Json }): Json => {
    const all = [...ps], ks = all.map(p => key(p[0])); if (ks.every(k => k !== null)) { all.forEach((p, i) => put(o, ks[i]!, go(p[1]))); return o; }
    const rows = all.map(p => ({ key: go(p[0]), value: go(p[1]) })); if (!Object.keys(o).length) return rows; put(o, 'items', rows); return o;
  };
  const go = (v: Val): Json => {
    if (v === null || v === undefined) return null; if (typeof v === 'bigint') return whole(v); if (typeof v !== 'object') return v;
    if (v instanceof Uint8Array) return data(v); if (v instanceof Date) return iso(+v); if (v instanceof Plain) return typeof v.v === 'string' && String(Number(v.v)) === v.v ? Number(v.v) : v.v;
    if (open.has(v)) return '(itself, further up)'; if (--room < 0) return '…'; open.add(v);
    try {
      if (Array.isArray(v)) { const out: Json[] = []; for (const x of v) { if (--room < 0) { out.push('…'); break; } out.push(go(x)); } return out; }
      if (v instanceof Map) return pairs(v, {});
      const o = v as Obj; if (o.is) return go(o.is.v);
      if (!o.f.length) { if (o.list && !o.map && !o.cls) return go(o.list); if (o.map && !o.list && !o.cls) return pairs(o.map, {}); }
      const out: { [k: string]: Json } = {}; if (o.cls) out.class = o.cls; for (const [k, x] of o.f) put(out, k, go(x)); if (o.list) put(out, 'items', go(o.list)); return o.map ? pairs(o.map, out) : out;
    } finally { open.delete(v); }
  };
  return go(root);
}
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** Counts from the file are never believed before this. */
export const sane = (n: number, left: number) => { if (!(n >= 0 && n <= left)) throw new RangeError('count larger than the file'); return n; };
