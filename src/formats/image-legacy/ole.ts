import type { Bytes } from '../../core/types.ts';
import { u16, u32 } from './px.ts';

export interface Entry { name: string; dir: boolean; kids: Entry[]; size: number; clsid: string; read(): Bytes }
export const guid = (b: Bytes, p: number): string => { const h = (i: number) => b[p + i].toString(16).padStart(2, '0'); return [3, 2, 1, 0].map(h).join('') + '-' + [5, 4].map(h).join('') + '-' + [7, 6].map(h).join('') + '-' + [8, 9].map(h).join('') + '-' + [10, 11, 12, 13, 14, 15].map(h).join(''); };
/** The file system inside old Microsoft documents. */
export function ole(b: Bytes): Entry {
  if (u32(b, 0) !== 0xe011cfd0 || b.length < 1024) throw new Error('not a compound file'); const S = 1 << u16(b, 30), mini = 1 << u16(b, 32), cut = u32(b, 56); if (S !== 512 && S !== 4096 || mini !== 64) throw new Error('damaged'); const per = S / 4, top = Math.ceil(b.length / S), at = (s: number) => (s + 1) * S, fatAt: number[] = [];
  for (let i = 0; i < 109; i++) { const s = u32(b, 76 + i * 4); if (s < top) fatAt.push(s); } for (let s = u32(b, 68), n = 0; s < top && n < 4096; n++) { for (let i = 0; i < per - 1; i++) { const v = u32(b, at(s) + i * 4); if (v < top) fatAt.push(v); } s = u32(b, at(s) + (per - 1) * 4); }
  const next = (s: number) => { const f = fatAt[Math.floor(s / per)]; return f === undefined ? 0xfffffffe : u32(b, at(f) + s % per * 4); };
  const chain = (s: number, size = Infinity): Bytes => { const l: number[] = []; for (let n = 0; s < top && n <= top && l.length * S < size; n++) { l.push(s); s = next(s); } const o = new Uint8Array(Math.min(size, l.length * S)); l.forEach((v, i) => o.set(b.subarray(at(v), Math.min(at(v) + S, at(v) + o.length - i * S)), i * S)); return o; };
  const dir = chain(u32(b, 48)), mfat = chain(u32(b, 60)); let small: Bytes | null = null; const root = u32(dir, 116);
  const tiny = (s: number, size: number): Bytes => { small ??= chain(root); const o = new Uint8Array(Math.min(size, cut)); for (let q = 0; q < o.length && s * 4 + 4 <= mfat.length; q += 64) { o.set(small.subarray(s * 64, s * 64 + Math.min(64, o.length - q)), q); s = u32(mfat, s * 4); } return o; };
  const seen = new Set<number>(), make = (i: number): Entry => { const p = i * 128, n = Math.max(0, Math.min(64, u16(dir, p + 64)) / 2 - 1), start = u32(dir, p + 116), size = u32(dir, p + 120), type = dir[p + 66]; let name = ''; for (let k = 0; k < n; k++) name += String.fromCharCode(u16(dir, p + k * 2)); const e: Entry = { name, dir: type !== 2, kids: [], size, clsid: guid(dir, p + 80), read: () => size < cut ? tiny(start, size) : chain(start, size) }; if (type !== 2) walk(u32(dir, p + 76), e.kids); return e; };
  const walk = (i: number, to: Entry[]) => { const todo = [i]; while (todo.length) { const k = todo.pop()!; if (k * 128 + 128 > dir.length || seen.has(k)) continue; seen.add(k); to.push(make(k)); todo.push(u32(dir, k * 128 + 68), u32(dir, k * 128 + 72)); } }; seen.add(0); return make(0);
}
