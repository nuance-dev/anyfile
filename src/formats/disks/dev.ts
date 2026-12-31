import { Reader } from '../../core/bytes.ts';
import { near } from '../../core/far.ts';
import type { Bytes, Far } from '../../core/types.ts';

export const GONE = 'Part of this disk is missing.', MOST = 200_000, BIG = 2 ** 30;
/** Something that can be read at any place: a file, a partition, or a disk that is packed inside a file. */
export abstract class Dev {
  abstract readonly size: number;
  abstract get(at: number, n: number): Bytes;
  r(at: number, n: number, le = true) { return new Reader(this.get(at, n), le); }
  /** As much as there is of n bytes. */
  some(at: number, n: number) { return at >= this.size ? new Uint8Array() : this.get(at, Math.min(n, this.size - at)); }
  /** Films on a Video CD use more of each sector than other files. Only CD tracks answer. */
  film?(at: number, n: number): { size: number; get(): Bytes } | null;
  part(at: number, size = this.size - at): Dev { return new Part(this, at, size); }
}
export class Mem extends Dev {
  readonly f: Far; readonly size: number; constructor(b: Bytes | Far) { super(); this.f = 'get' in b ? b : near(b); this.size = this.f.size; }
  get(at: number, n: number) { if (!(at >= 0 && n >= 0 && at + n <= this.size)) throw new Error(GONE); return this.f.get(at, n); }
}
class Part extends Dev {
  readonly d: Dev; readonly o: number; readonly size: number;
  constructor(d: Dev, o: number, size: number) { super(); this.d = d; this.o = o; this.size = size; }
  get(at: number, n: number) { if (!(at >= 0 && n >= 0 && at + n <= this.size)) throw new Error(GONE); return this.d.get(this.o + at, n); }
}
/** A disk kept as equal pieces, each found on its own. null is a piece of zeros. */
export class Pieces extends Dev {
  readonly size: number; readonly step: number; readonly find: (i: number) => Bytes | null; private kept = new Map<number, Bytes | null>(); private room: number;
  constructor(size: number, step: number, find: (i: number) => Bytes | null) { super(); if (!(step >= 256 && step <= 2 ** 28 && size >= 0 && size < 2 ** 52)) throw new Error('This disk makes no sense.'); this.size = size; this.step = step; this.find = find; this.room = Math.max(2, Math.floor(2 ** 25 / step)); }
  private piece(i: number) { let p = this.kept.get(i); if (p === undefined) { p = this.find(i); if (this.kept.size >= this.room) this.kept.delete(this.kept.keys().next().value!); this.kept.set(i, p); } return p; }
  get(at: number, n: number) {
    if (!(at >= 0 && n >= 0 && at + n <= this.size)) throw new Error(GONE); if (n > BIG) throw new Error('This file is too big to open from inside the disk.');
    let i = Math.floor(at / this.step), o = at - i * this.step; const one = o + n <= this.step ? this.piece(i) : undefined; if (one && o + n <= one.length) return one.subarray(o, o + n);
    const out = new Uint8Array(n); for (let k = 0; k < n; i++, o = 0) { const m = Math.min(n - k, this.step - o), p = this.piece(i); if (p) { if (p.length < o + m && i < Math.floor((this.size - 1) / this.step)) throw new Error(GONE); out.set(p.subarray(o, o + m), k); } k += m; } return out;
  }
}
/** Pieces of different lengths, one after the other. at < 0 is a run of zeros. */
export class Runs extends Dev {
  readonly size: number; readonly d: Dev; readonly runs: { from: number; at: number; n: number; d?: Dev }[] = [];
  constructor(d: Dev, runs: { at: number; n: number; d?: Dev }[], size?: number) { super(); this.d = d; let p = 0; for (const r of runs) { this.runs.push({ from: p, ...r }); p += r.n; } this.size = size ?? p; }
  get(at: number, n: number) {
    if (!(at >= 0 && n >= 0 && at + n <= this.size)) throw new Error(GONE); if (n > BIG) throw new Error('This file is too big to open from inside the disk.'); if (!n) return new Uint8Array();
    let lo = 0, hi = this.runs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.runs[m].from <= at) lo = m; else hi = m - 1; }
    let r = this.runs[lo]; if (r && r.at >= 0 && at + n <= r.from + r.n) return (r.d ?? this.d).get(r.at + at - r.from, n);
    const out = new Uint8Array(n); for (let k = 0; k < n && (r = this.runs[lo]); lo++) { const o = at + k - r.from, m = Math.min(n - k, r.n - o); if (m <= 0) continue; if (r.at >= 0) out.set((r.d ?? this.d).get(r.at + o, m), k); k += m; } return out;
  }
}

/** One thing in a folder. key tells folders apart, so a damaged disk that points back at itself ends. */
export interface Kid { name: string; key?: number | string; size?: number; date?: number; link?: string; locked?: boolean; sha1?: string; get?: () => Bytes; list?: () => Kid[] }
export interface Item { path: string; dir: boolean; size?: number; date?: number; link?: string; locked?: boolean; get?: () => Bytes; sha1?: string }
export interface Vol { type: string; label?: string; items: Item[]; more?: Record<string, string | number | undefined> }
const clean = (s: string) => s.replace(/\//g, ':').replace(/\0/g, '');
export function spread(root: Kid[], key?: number | string, items: Item[] = [], under = ''): Item[] {
  const seen = new Set<number | string>(key === undefined ? [] : [key]), names = new Set<string>(), todo: { kids: Kid[]; under: string }[] = [{ kids: root, under }];
  for (let q = 0; q < todo.length; q++) for (const k of todo[q].kids) {
    if (items.length >= MOST) return items; const name = clean(k.name); if (!name || name === '.' || name === '..') continue; const path = todo[q].under + name; if (names.has(path)) continue; names.add(path);
    items.push({ path, dir: !!k.list, size: k.list || k.link !== undefined ? undefined : k.size, date: k.date && k.date > 0 && k.date < 4e12 ? k.date : undefined, link: k.link, locked: k.locked, sha1: k.sha1, get: k.get });
    if (k.list && !k.locked) { if (k.key !== undefined) { if (seen.has(k.key)) continue; seen.add(k.key); } let kids: Kid[]; try { kids = k.list(); } catch { continue; } todo.push({ kids, under: path + '/' }); }
  }
  return items;
}
/** The file at the end of a link, or nothing. */
export function follow(items: Map<string, Item>, from: string, to: string): Item | undefined {
  for (let hop = 0; hop < 16; hop++) {
    const p = to[0] === '/' ? [] : from.split('/').slice(0, -1); for (const s of to.split('/')) if (s === '..') p.pop(); else if (s && s !== '.') p.push(s);
    let it = items.get(p.join('/'));
    if (!it) for (let i = 1; i < p.length; i++) { const d = items.get(p.slice(0, i).join('/')); if (d?.link !== undefined) { from = d.path; to = d.link + '/' + p.slice(i).join('/'); it = d; break; } }
    else if (it.link === undefined) return it; else { from = it.path; to = it.link; }
    if (!it) return;
  }
}
export const cap = (n: number) => { if (!(n >= 0 && n <= BIG)) throw new Error('This file is too big to open from inside the disk.'); return n; };
export const nul = (s: string) => { const z = s.indexOf('\0'); return (z < 0 ? s : s.slice(0, z)).trim(); };
export const u16s = (b: Bytes, le = true) => new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(b);
export const guid = (r: Reader) => { const h = (n: number, w: number) => n.toString(16).padStart(w, '0'), a = h(r.u32(true), 8), b = h(r.u16(true), 4), c = h(r.u16(true), 4), d = [...r.bytes(8)].map(x => h(x, 2)).join(''); return `${a}-${b}-${c}-${d.slice(0, 4)}-${d.slice(4)}`; };
const SETS: Record<string, string> = { mac: 'macintosh', dos: 'ibm437' }, CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
export const chars = (b: Bytes, set: 'mac' | 'dos') => set === 'dos' ? Array.from(b, c => c < 128 ? String.fromCharCode(c) : CP437[c - 128]).join('') : new TextDecoder(SETS[set]).decode(b);
