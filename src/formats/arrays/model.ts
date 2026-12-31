// What every array file comes down to: named arrays with a shape, some words about them, and a way to load them.
import type { Bytes, Cell, Json } from '../../core/types.ts';

export type Nums = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array | BigInt64Array | BigUint64Array;
export type Data =
  | { k: 'num'; a: Nums; cx?: boolean; bool?: boolean }            // cx: real and imaginary parts take turns
  | { k: 'text'; a: string[] }
  | { k: 'cols'; n: number; cols: { name: string; data: Data }[] }   // a column may hold several values per row
  | { k: 'any'; a: Json[] };
export type Attrs = Record<string, Json>;
export interface Axis { name: string; unit?: string; at?: ArrayLike<number> }
export interface Arr {
  path: string; shape: number[]; type: string; size: number;
  /** Stored column by column: the first axis runs fastest. */
  f?: boolean;
  attrs?: Attrs; unit?: string; label?: string;
  dims?: (string | undefined)[];                                    // names of the axes
  names?: () => string[] | undefined;                               // of the columns, when there are a few side by side
  axes?: () => (Axis | null)[] | Promise<(Axis | null)[]>;
  fill?: number; scale?: number; offset?: number;
  kind?: 'image' | 'line' | 'bars' | 'aside' | 'spread';            // spread: best counted into bars. what the file itself says it is
  up?: boolean;                                                     // the first row is at the bottom
  /** Rows a to b of the slowest axis. */
  load(a: number, b: number): Data | Promise<Data>;
}
export interface Tree { arrays: Arr[]; groups?: string[]; attrs?: Attrs; root?: Json; facts?: Record<string, string | number | undefined>; main?: string }

export const MAX = 600e6;
export const count = (s: number[]) => s.reduce((a, b) => a * b, 1);
export const swap = (b: Bytes, w: number) => { if (!(w > 0)) throw new Error('This file is damaged.'); const o = new Uint8Array(b.length); for (let i = 0; i + w <= b.length; i += w) for (let j = 0; j < w; j++) o[i + j] = b[i + w - 1 - j]; return o; };
const KIND: Record<string, (b: ArrayBuffer) => Nums> = { i1: b => new Int8Array(b), u1: b => new Uint8Array(b), i2: b => new Int16Array(b), u2: b => new Uint16Array(b), i4: b => new Int32Array(b), u4: b => new Uint32Array(b), i8: b => new BigInt64Array(b), u8: b => new BigUint64Array(b), f4: b => new Float32Array(b), f8: b => new Float64Array(b) };
export const NAMES: Record<string, string> = { i1: 'int8', u1: 'uint8', i2: 'int16', u2: 'uint16', i4: 'int32', u4: 'uint32', i8: 'int64', u8: 'uint64', f2: 'float16', f4: 'float32', f8: 'float64' };
export const half = (h: number) => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15); };
/** Numbers out of bytes: t is a letter and a width, such as "f4". */
export function nums(b: Bytes, t: string, le = true): Nums {
  const w = +t.slice(1); if (b.length % w) b = b.subarray(0, b.length - b.length % w); const c = le || w === 1 ? b.slice() : swap(b, w);
  if (t === 'f2') return Float32Array.from(new Uint16Array(c.buffer as ArrayBuffer), half);
  const k = KIND[t]; if (!k) throw new Error(`numbers of type ${t}`); return k(c.buffer as ArrayBuffer);
}
/** Any numbers as plain ones. Whole numbers above 2^53 are rounded, which only matters in tables. */
export const plain = (a: Nums): Exclude<Nums, BigInt64Array | BigUint64Array> => a instanceof BigInt64Array || a instanceof BigUint64Array ? Float64Array.from(a, Number) : a;
export const cell = (d: Data, i: number): Cell => {
  if (d.k === 'num') { if (d.cx) { const r = Number(d.a[i * 2]), m = Number(d.a[i * 2 + 1]); return `${short(r)} ${m < 0 ? '\u2212' : '+'} ${short(Math.abs(m))}i`; } const v = d.a[i]; if (d.bool) return !!v; if (typeof v === 'bigint') return v > 9007199254740991n || v < -9007199254740991n ? String(v) : Number(v); return d.a instanceof Float32Array ? narrow(v) : v ?? null; }
  if (d.k === 'text') return d.a[i] ?? null; if (d.k === 'any') { const v = d.a[i]; return v !== null && typeof v === 'object' ? JSON.stringify(v).slice(0, 300) : v ?? null; }
  return d.cols.map(c => cell(c.data, i)).join(', ');
};
/** 0.1 stored in four bytes is 0.10000000149 in eight. Say 0.1. */
export const narrow = (v: number) => Number.isFinite(v) ? +v.toPrecision(7) : v;
export const short = (v: number) => String(+v.toPrecision(5)).replace('-', '\u2212');
export const len = (d: Data): number => d.k === 'num' ? d.a.length / (d.cx ? 2 : 1) : d.k === 'cols' ? d.n : d.a.length;
export const json = (d: Data, max = 2000): Json => { const n = len(d), o: Json[] = []; if (d.k === 'any') { return n === 1 ? d.a[0] : d.a.slice(0, max); } if (d.k === 'cols') { for (let i = 0; i < Math.min(n, max); i++) o.push(Object.fromEntries(d.cols.map(c => { const w = Math.max(1, Math.round(len(c.data) / Math.max(1, n))); return [c.name, w === 1 ? cell(c.data, i) : Array.from({ length: Math.min(w, 100) }, (_, j) => cell(c.data, i * w + j))]; }))); } else for (let i = 0; i < Math.min(n, max); i++) o.push(cell(d, i)); return n === 1 ? o[0] : o; };
export const by = (s: number[]) => s.join(' × ');
/** Puts a value into nested objects by its path. */
export function put(root: { [k: string]: Json }, path: string, v: Json) { const p = path.split('/').filter(Boolean); let o = root; for (const k of p.slice(0, -1)) { const n = o[k]; o = (n && typeof n === 'object' && !Array.isArray(n) ? n : (o[k] = {})) as { [k: string]: Json }; } const last = p[p.length - 1]; if (last === undefined) return; const old = o[last]; if (old && typeof old === 'object' && !Array.isArray(old) && v && typeof v === 'object' && !Array.isArray(v)) Object.assign(old, v); else o[last] = v; }
export function bound(n: number, what = 'array') { if (!(n >= 0) || n > MAX) throw new Error(`This ${what} is too large to show.`); return n; }
