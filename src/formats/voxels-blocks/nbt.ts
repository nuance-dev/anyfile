import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Json } from '../../core/types.ts';

/** Longs are kept as pairs of 32 bit halves, low first: that is how packed blocks are read. */
export class Longs { readonly w: Uint32Array; constructor(w: Uint32Array) { this.w = w; } get length() { return this.w.length / 2; } }
export type Tag = number | string | bigint | Uint8Array | Int32Array | Longs | Tag[] | Compound; export interface Compound { [k: string]: Tag }

/** Reads one tree. le: Bedrock's byte order. Counts are checked against what is left, so damage cannot ask for memory. */
export function nbt(r: Reader, wire = false): Compound {
  const utf = new TextDecoder(); let made = 0;
  const len = () => { const n = wire ? r.varint() >>> 1 : r.i32(); if (n < 0) return 0; return n; }, room = (n: number, size: number) => { if (n * size > r.left) throw new Error('This file is cut short.'); if ((made += n) > 2e8) throw new Error('This file is too large.'); return n; };
  const text = () => utf.decode(r.bytes(wire ? r.varint() : r.u16())), zig = () => { const n = r.varint(); return n % 2 ? -(n + 1) / 2 : n / 2; };
  const value = (t: number, d: number): Tag => {
    if (d > 512) throw new Error('This file is damaged.');
    switch (t) {
      case 1: return r.i8(); case 2: return r.i16(); case 3: return wire ? zig() : r.i32(); case 4: { if (wire) return zig(); const v = r.v.getBigInt64(r.pos, r.le); r.skip(8); return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v; }
      case 5: return r.f32(); case 6: return r.f64(); case 7: return r.bytes(room(len(), 1)); case 8: return text();
      case 9: { const k = r.u8(), n = len(); if (k === 0) return []; room(n, k === 1 ? 1 : k === 2 || k === 8 ? (wire && k === 8 ? 1 : 2) : k === 10 ? 1 : wire ? 1 : k === 5 || k === 3 || k > 6 ? 4 : 8); const a: Tag[] = new Array(n); for (let i = 0; i < n; i++) a[i] = value(k, d + 1); return a; }
      case 10: { const o: Compound = {}; for (;;) { const k = r.u8(); if (!k) return o; const name = text(); o[name] = value(k, d + 1); } }
      case 11: { const n = room(len(), wire ? 1 : 4), a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = wire ? zig() : r.i32(); return a; }
      case 12: { const n = room(len(), 8), a = new Uint32Array(n * 2); for (let i = 0; i < n; i++) { const x = r.u32(), y = r.u32(); a[i * 2] = r.le ? x : y; a[i * 2 + 1] = r.le ? y : x; } return new Longs(a); }
      default: throw new Error('This file is damaged.');
    }
  };
  const t = r.u8(); if (t !== 10 && t !== 9) throw new Error('not Minecraft data'); const name = text(), v = value(t, 0), o = (Array.isArray(v) ? { list: v } : v) as Compound; Object.defineProperty(o, '#name', { value: name, enumerable: false }); return o;
}
export const unpack = async (b: Bytes) => b[0] === 0x1f && b[1] === 0x8b ? inflate(b, 'gzip', 1 << 29) : b[0] === 0x78 && (b[0] << 8 | b[1]) % 31 === 0 ? inflate(b, 'deflate', 1 << 29) : b;
/** Any flavour: squeezed or not, either byte order, with or without Bedrock's eight bytes in front. */
export async function read(b: Bytes): Promise<{ root: Compound; le: boolean }> {
  const d = await unpack(b); let first: unknown;
  for (const [at, le, wire] of [[0, false, false], [8, true, false], [0, true, false], [0, true, true]] as const) { if (at && !(d.length > 9 && d[8] === 10)) continue; try { const r = new Reader(d, le, at), root = nbt(r, wire); if (r.left > 4096 && r.left > d.length / 2) throw new Error('not Minecraft data'); return { root, le }; } catch (e) { first ??= e; } } throw first;
}
export const comp = (t: Tag | undefined): Compound => t && typeof t === 'object' && !Array.isArray(t) && !ArrayBuffer.isView(t) && !(t instanceof Longs) ? t : {};
export const list = (t: Tag | undefined): Tag[] => Array.isArray(t) ? t : t instanceof Int32Array ? [...t] : [];
export const num = (t: Tag | undefined, or = 0) => typeof t === 'number' ? t : typeof t === 'bigint' ? Number(t) : or;
export const str = (t: Tag | undefined) => typeof t === 'string' ? t : '';
export const raw = (t: Tag | undefined) => t instanceof Uint8Array ? t : undefined;

/** Numbers of a few bits each inside longs. Since 1.16 none of them crosses from one long to the next. */
export function bits(l: Longs, width: number, count: number, crossing: boolean) {
  const out = new Uint32Array(count), w = l.w, mask = width >= 32 ? 0xffffffff : (1 << width) - 1; if (!width) return out; const per = 64 / width | 0;
  for (let i = 0; i < count; i++) { const p = crossing ? i * width : (i / per | 0) * 64 + i % per * width, k = p >>> 5, s = p & 31; if (k >= w.length) break; let v = w[k] >>> s; if (s + width > 32) v |= w[k + 1] << 32 - s; out[i] = (v & mask) >>> 0; } return out;
}

/** The tree people browse. */
export function tree(t: Tag, budget = { n: 200000 }): Json {
  if (budget.n-- < 0) return '…'; if (typeof t === 'bigint') return t.toString(); if (typeof t === 'number') return Number.isFinite(t) ? t : String(t); if (typeof t === 'string') return t;
  if (t instanceof Longs) { const v = new BigInt64Array(t.w.buffer, t.w.byteOffset, t.length), a = Array.from(v.subarray(0, 256), String); return t.length > 256 ? [...a, `and ${t.length - 256} more`] : a; }
  if (ArrayBuffer.isView(t)) { const a: Json[] = Array.from(t.subarray(0, 1024) as Uint8Array); if (t.length > 1024) a.push(`and ${t.length - 1024} more`); return a; }
  if (Array.isArray(t)) return t.map(x => tree(x, budget)); return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, tree(v, budget)]));
}
