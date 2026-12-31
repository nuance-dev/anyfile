// A Blender file is a memory dump with its own dictionary (DNA): every version names its structures, so one reader fits all.
import type { Bytes } from '../../core/types.ts';
import { Reader, ascii, inflate } from '../../core/bytes.ts';

export interface Block { code: string; at: number; len: number; dna: number; n: number }
interface Field { type: string; at: number; n: number; ptr: boolean; size: number }
interface Struct { type: string; size: number; fields: Map<string, Field> }
const SIZE: Record<string, number> = { char: 1, uchar: 1, int8_t: 1, uint8_t: 1, bool: 1, short: 2, ushort: 2, int16_t: 2, int: 4, long: 4, ulong: 4, float: 4, double: 8, int64_t: 8, uint64_t: 8 };

export async function unpack(b: Bytes): Promise<Bytes> {
  if (b[0] === 0x1f && b[1] === 0x8b) return inflate(b, 'gzip');
  if (b[0] === 0x28 && b[1] === 0xb5) { const { decompress } = await import('fzstd'); return decompress(b as Uint8Array); }
  return b;
}
export class Blend {
  r: Reader; big: boolean; version: number; blocks: Block[] = []; where = new Map<bigint, Block>(); structs: Struct[] = []; byName = new Map<string, Struct>();
  constructor(b: Bytes) {
    if (ascii(b, 0, 7) !== 'BLENDER') throw new Error('not a Blender file');
    const fresh = b[7] >= 48 && b[7] <= 57, head = fresh ? +ascii(b, 7, 2) : 12; this.big = fresh || b[7] === 45; const r = this.r = new Reader(b, fresh || b[8] === 118); this.version = +ascii(b, fresh ? 13 : 9, fresh ? 4 : 3) || 0; r.seek(head);
    const size = fresh ? 32 : this.big ? 24 : 20; let dna: Block | undefined;
    while (r.left >= size) {
      const code = r.str(4).replace(/\0/g, ''); let len: number, old: bigint, nr: number, n: number;
      if (fresh) { nr = r.u32(); old = r.v.getBigUint64(r.pos, r.le); r.skip(8); len = r.i64(); n = r.i64(); } else { len = r.i32(); old = this.pointer(r.pos); r.skip(this.big ? 8 : 4); nr = r.u32(); n = r.i32(); }
      if (len < 0 || code === 'ENDB') break; const k = { code, at: r.pos, len: Math.min(len, r.left), dna: nr, n }; this.blocks.push(k); if (old && !this.where.has(old)) this.where.set(old, k); if (code === 'DNA1') dna = k; r.skip(len);
    }
    if (!dna) throw new Error('This Blender file is cut short.'); this.learn(dna);
  }
  pointer(at: number) { return at + (this.big ? 8 : 4) > this.r.b.length ? 0n : this.big ? this.r.v.getBigUint64(at, this.r.le) : BigInt(this.r.v.getUint32(at, this.r.le)); }
  private learn(k: Block) {
    const r = this.r.seek(k.at + 8), list = () => { const n = r.u32(), l: string[] = []; if (n > 1e5) throw new Error('damaged'); for (let i = 0; i < n; i++) l.push(r.cstr()); while ((r.pos - k.at) & 3) r.skip(1); r.skip(4); return l; };
    const names = list(), types = list(), lens = types.map(() => r.u16()); while ((r.pos - k.at) & 3) r.skip(1); r.skip(4); const n = r.u32(); if (n > 1e5) throw new Error('damaged');
    for (let i = 0; i < n; i++) {
      const t = r.u16(), c = r.u16(), fields = new Map<string, Field>(); let at = 0;
      for (let j = 0; j < c; j++) { const ty = r.u16(), raw = names[r.u16()] ?? '', ptr = raw[0] === '*' || raw[0] === '(', m = [...raw.matchAll(/\[(\d+)\]/g)].reduce((a, x) => a * +x[1], 1), size = (ptr ? this.big ? 8 : 4 : lens[ty]) * m; fields.set(raw.replace(/^[(*]+/, '').replace(/[[)].*$/, ''), { type: types[ty], at, n: m, ptr, size }); at += size; }
      const s = { type: types[t], size: lens[t], fields }; this.structs.push(s); this.byName.set(s.type, s);
    }
  }
  /** What a pointer points at; type overrides what the file says (raw arrays have none). */
  follow(p: bigint, type?: string): Ob | undefined { const k = p ? this.where.get(p) : undefined; if (!k) return; const s = type ? this.byName.get(type) : this.structs[k.dna]; return s && new Ob(this, s, k.at, k); }
  of(code: string) { return this.blocks.filter(b => b.code === code).map(b => new Ob(this, this.structs[b.dna], b.at, b)).filter(o => o.s); }
}
/** One structure in the file. */
export class Ob {
  readonly f: Blend; readonly s: Struct; readonly at: number; readonly block: Block;
  constructor(f: Blend, s: Struct, at: number, block: Block) { this.f = f; this.s = s; this.at = at; this.block = block; }
  get type() { return this.s.type; }
  has(n: string) { return this.s.fields.has(n); }
  private raw(t: string, p: number): number { const v = this.f.r.v, le = this.f.r.le; if (p + (SIZE[t] ?? 4) > v.byteLength) return 0; switch (t) { case 'float': return v.getFloat32(p, le); case 'int': case 'long': return v.getInt32(p, le); case 'ulong': return v.getUint32(p, le); case 'short': case 'int16_t': return v.getInt16(p, le); case 'ushort': return v.getUint16(p, le); case 'double': return v.getFloat64(p, le); case 'int64_t': return Number(v.getBigInt64(p, le)); case 'uint64_t': return Number(v.getBigUint64(p, le)); case 'int8_t': return v.getInt8(p); default: return v.getUint8(p); } }
  num(n: string, i = 0) { const f = this.s.fields.get(n); return f && i < f.n ? this.raw(f.type, this.at + f.at + i * (SIZE[f.type] ?? 1)) : 0; }
  nums(n: string) { const f = this.s.fields.get(n); return f ? Array.from({ length: f.n }, (_, i) => this.raw(f.type, this.at + f.at + i * (SIZE[f.type] ?? 1))) : []; }
  text(n: string) { const f = this.s.fields.get(n); return f && !f.ptr ? this.f.r.seek(this.at + f.at).text(Math.min(f.n, this.f.r.left)) : ''; }
  pointer(n: string, i = 0) { const f = this.s.fields.get(n); return f?.ptr ? this.f.pointer(this.at + f.at + i * (this.f.big ? 8 : 4)) : 0n; }
  to(n: string, type?: string, i = 0) { return this.f.follow(this.pointer(n, i), type); }
  sub(n: string) { const f = this.s.fields.get(n), s = f && this.f.byName.get(f.type); return s && new Ob(this.f, s, this.at + f.at, this.block); }
  /** The i-th neighbour in an array of the same structure. */
  item(i: number) { return new Ob(this.f, this.s, this.at + i * this.s.size, this.block); }
  /** How many of this structure really fit in its block. */
  get room() { return Math.floor((this.block.at + this.block.len - this.at) / Math.max(1, this.s.size)); }
  offset(n: string) { return this.s.fields.get(n)?.at ?? -1; }
  list(n: string) { const l = this.sub(n), out: Ob[] = []; let o = l?.to('first'); const seen = new Set<number>(); while (o && !seen.has(o.at) && out.length < 2e5) { seen.add(o.at); out.push(o); o = o.next; } return out; }
  /** Structures in lists keep their links first, sometimes inside a wrapped structure. */
  get next(): Ob | undefined { return this.f.follow(this.f.pointer(this.at)); }
  /** Bytes behind a pointer. */
  data(n: string): { at: number; len: number } | undefined { const k = this.f.where.get(this.pointer(n)); return k && { at: k.at, len: k.len }; }
  get id() { return this.sub('id')?.text('name').slice(2) ?? ''; }
}
