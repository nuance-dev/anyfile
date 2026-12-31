import { Zip, concat, inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

/** Snappy as iWork writes it: blocks with a four byte head and no checksum. */
export function unsnap(b: Bytes): Uint8Array {
  const out: Uint8Array[] = []; let total = 0;
  for (let p = 0; p + 4 <= b.length;) {
    const kind = b[p], n = b[p + 1] | b[p + 2] << 8 | b[p + 3] << 16, d = b.subarray(p + 4, p + 4 + n); p += 4 + n; if (kind !== 0) throw new Error('This document is damaged.');
    let i = 0, size = 0, sh = 0, c; do { c = d[i++]; size += (c & 127) * 2 ** sh; sh += 7; } while (c & 128 && sh < 35);
    if (!(size >= 0) || size > n * 64 + 64 || (total += size) > 4e8) throw new Error('This document is damaged.');
    const o = new Uint8Array(size); let q = 0;
    while (i < d.length && q < size) {
      const t = d[i++]; let len, off;
      if ((t & 3) === 0) { len = t >> 2; if (len >= 60) { const k = len - 59; len = 0; for (let j = 0; j < k; j++) len += (d[i++] ?? 0) * 2 ** (8 * j); } len++; const lit = d.subarray(i, i + Math.min(len, size - q)); o.set(lit, q); i += len; q += len; continue; }
      if ((t & 3) === 1) { len = (t >> 2 & 7) + 4; off = t >> 5 << 8 | d[i++]; } else if ((t & 3) === 2) { len = (t >> 2) + 1; off = d[i] | d[i + 1] << 8; i += 2; } else { len = (t >> 2) + 1; off = (d[i] | d[i + 1] << 8 | d[i + 2] << 16 | d[i + 3] << 24) >>> 0; i += 4; }
      if (!off || off > q) throw new Error('This document is damaged.'); for (let e = Math.min(size, q + len); q < e; q++) o[q] = o[q - off];
    }
    out.push(o);
  }
  return concat(out);
}

const utf = new TextDecoder();
/** One protobuf message, read by field number. Messages inside are read when asked for. */
export class Pb {
  private f = new Map<number, (number | Uint8Array)[]>(); private sub?: Map<Uint8Array, Pb>;
  constructor(b: Uint8Array) {
    let p = 0; const n = b.length, vi = () => { let r = 0, m = 1, c; do { if (p >= n) throw new RangeError('cut short'); c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
    while (p < n) {
      const t = vi(), k = Math.floor(t / 8); let v: number | Uint8Array;
      switch (t & 7) { case 0: v = vi(); break; case 1: v = b.subarray(p, p += 8); break; case 2: { const l = vi(); if (p + l > n) throw new RangeError('cut short'); v = b.subarray(p, p += l); break; } case 5: v = b.subarray(p, p += 4); break; default: throw new Error('This document is damaged.'); }
      const a = this.f.get(k); a ? a.push(v) : this.f.set(k, [v]);
    }
  }
  has(k: number) { return this.f.has(k); }
  keys() { return [...this.f.keys()]; }
  raw(k: number) { return this.f.get(k) ?? []; }
  private num(v: number | Uint8Array | undefined): number | undefined { if (v === undefined || typeof v === 'number') return v; const d = new DataView(v.buffer, v.byteOffset, v.length); return v.length === 4 ? d.getFloat32(0, true) : v.length === 8 ? d.getFloat64(0, true) : undefined; }
  /** The last one written wins, as protobuf wants it. */
  n(k: number): number | undefined { const a = this.f.get(k); return a && this.num(a[a.length - 1]); }
  int(k: number): number | undefined { const v = this.n(k); return v === undefined ? v : v >= 2 ** 63 ? v - 2 ** 64 : v; }
  u32(k: number): number | undefined { const a = this.f.get(k)?.at(-1); return a instanceof Uint8Array && a.length === 4 ? new DataView(a.buffer, a.byteOffset, 4).getUint32(0, true) : typeof a === 'number' ? a : undefined; }
  ns(k: number): number[] { return this.raw(k).flatMap(v => { if (v instanceof Uint8Array && v.length > 8 && v.length % 4 === 0) { const d = new DataView(v.buffer, v.byteOffset, v.length); return Array.from({ length: v.length / 4 }, (_, i) => d.getFloat32(i * 4, true)); } return [this.num(v) ?? 0]; }); }
  b(k: number): boolean | undefined { const v = this.n(k); return v === undefined ? v : v !== 0; }
  s(k: number): string | undefined { const v = this.f.get(k)?.at(-1); return v instanceof Uint8Array ? utf.decode(v) : undefined; }
  bytes(k: number): Uint8Array | undefined { const v = this.f.get(k)?.at(-1); return v instanceof Uint8Array ? v : undefined; }
  private msg(v: Uint8Array) { let m = (this.sub ??= new Map()).get(v); if (!m) { try { m = new Pb(v); } catch { m = new Pb(new Uint8Array()); } this.sub.set(v, m); } return m; }
  m(k: number): Pb | undefined { const v = this.f.get(k)?.at(-1); return v instanceof Uint8Array ? this.msg(v) : undefined; }
  ms(k: number): Pb[] { return this.raw(k).flatMap(v => v instanceof Uint8Array ? [this.msg(v)] : []); }
  /** Follows super, super.super and so on. */
  at(...ks: number[]): Pb | undefined { let m: Pb | undefined = this; for (const k of ks) m = m?.m(k); return m; }
  /** The object a TSP.Reference points to. */
  ref(k: number): number | undefined { return this.m(k)?.n(1) || undefined; }
  refs(k: number): number[] { return this.ms(k).flatMap(m => m.n(1) || []); }
}

export interface Obj { id: number; type: number; pb: Pb }

/** All objects of a document from iWork 2013 or later. */
export class Store {
  private raw = new Map<number, { type: number; b: Uint8Array }>(); private made = new Map<number, Obj | null>(); lost = 0;
  add(iwa: Uint8Array) {
    const b = unsnap(iwa); let p = 0; const vi = () => { let r = 0, m = 1, c; do { if (p >= b.length) throw new RangeError('cut short'); c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
    while (p < b.length) { const n = vi(); if (p + n > b.length) throw new RangeError('cut short'); const info = new Pb(b.subarray(p, p += n)), id = info.n(1) ?? 0; info.ms(2).forEach((m, i) => { const l = m.n(3) ?? 0, d = b.subarray(p, p += l); if (!i && !this.raw.has(id)) this.raw.set(id, { type: m.n(1) ?? 0, b: d }); }); }
  }
  get(id: number | undefined): Obj | undefined { if (!id) return; let o = this.made.get(id); if (o === undefined) { const r = this.raw.get(id); try { o = r ? { id, type: r.type, pb: new Pb(r.b) } : null; } catch { o = null; this.lost++; } this.made.set(id, o); } return o ?? undefined; }
  /** The message a reference field points to. */
  go(m: Pb | undefined, k: number): Pb | undefined { return this.get(m?.ref(k))?.pb; }
  *all(...types: number[]): Generator<Obj> { for (const [id, r] of this.raw) if (types.includes(r.type)) { const o = this.get(id); if (o) yield o; } }
  get size() { return this.raw.size; }
}

/** The files of a document, whether it was saved as one file, as a folder that was zipped, or with a second ZIP inside. */
export class Pack {
  readonly parts: { zip: Zip; root: string }[] = [];
  static async open(b: Bytes): Promise<Pack> {
    const k = new Pack(), z = new Zip(b), names = [...z.entries.keys()].filter(p => !p.startsWith('__MACOSX')), key = names.filter(p => /(^|\/)(Index\/Document\.iwa|Index\.zip|(index|presentation)\.(apxl|xml)(\.gz)?|\.iwpv2)$/.test(p)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
    if (!key) throw new Error('not an iWork document'); const root = key.replace(/(Index\/Document\.iwa|Index\.zip|(index|presentation)\.(apxl|xml)(\.gz)?|\.iwpv2)$/, ''); k.parts.push({ zip: z, root });
    if (z.has(root + 'Index.zip')) k.parts.push({ zip: new Zip(await z.read(root + 'Index.zip')), root: '' });
    return k;
  }
  names(): string[] { return this.parts.flatMap(p => [...p.zip.entries.keys()].filter(n => n.startsWith(p.root)).map(n => n.slice(p.root.length))); }
  has(n: string) { return this.parts.some(p => p.zip.has(p.root + n)); }
  size(n: string) { for (const p of this.parts) { const e = p.zip.entries.get(p.root + n); if (e) return e.size; } return 0; }
  async read(n: string): Promise<Uint8Array | null> { for (const p of this.parts) if (p.zip.has(p.root + n)) { const b = await p.zip.read(p.root + n); return /\.gz$/.test(n) && b[0] === 0x1f ? inflate(b, 'gzip', 4e8) : b; } return null; }
}
