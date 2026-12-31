// The object tree inside Affinity files: a table of compressed parts, one of which is the document as tagged fields.
import type { Bytes } from '../../core/types.ts';
import { inflate } from '../../core/bytes.ts';

export interface Node { $: string; id?: number; [k: string]: any }
interface Part { at: number; size: number; packed: number; how: number }
const word = (b: Bytes, o: number) => String.fromCharCode(b[o + 3], b[o + 2], b[o + 1], b[o]);
const text = new TextDecoder();
const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const LIMIT = 4e8;

export class Box {
  parts = new Map<string, Part>(); version: number; private zstd?: (b: Uint8Array, out?: Uint8Array) => Uint8Array; private b: Bytes;
  constructor(b: Bytes) {
    this.b = b; const v = view(b), size = b.length; this.version = b[4]; if (size < 90 || b[0] !== 0 || b[1] !== 0xff || b[2] !== 0x4b || b[3] !== 0x41) throw new Error('not an Affinity file');
    const ids = new Map<number, Part | null>(), names = new Map<number, string>(), big = (o: number) => Number(v.getBigUint64(o, true)); let t = 0; for (let i = 8; i < 64; i++) if (b[i] === 0x23 && b[i + 1] === 0x49 && b[i + 2] === 0x6e && b[i + 3] === 0x66) { t = big(i + 4); break; }
    // Each save adds a table that points back at the one before; the newest entry of a part counts.
    for (let hop = 0; t && hop < 2000; hop++) {
      if (t + 60 > size || b[t] !== 0x23 || b[t + 1] !== 0x46 || b[t + 2] !== 0x54) throw new Error('the file is cut short'); const long = b[t + 3] >= 0x34, n = v.getUint32(t + 44, true); let p = t + 59; if (n * 5 > size) throw new Error('the file is damaged');
      for (let i = 0; i < n; i++) {
        const id = v.getUint32(p, true), kind = b[p + 4]; p += 5; if (kind === 2) { if (!ids.has(id)) ids.set(id, null); continue; } if (kind > 2) throw new Error('the file is damaged');
        const part = { at: big(p), size: big(p + 8), packed: big(p + 16), how: b[p + 28] }; p += long ? 37 : 33; if (!kind) { const l = v.getUint16(p, true); if (!names.has(id)) names.set(id, text.decode(b.subarray(p + 2, p + 2 + l))); p += 2 + l; } if (!ids.has(id)) ids.set(id, part);
      }
      const prev = big(t + 4); t = prev < size && prev !== t ? prev : 0;
    }
    for (const [id, p] of ids) { const n = names.get(id); if (p && n) this.parts.set(n, p); }
  }
  async ready() { this.zstd = (await import('fzstd')).decompress; return this; }
  async part(name: string): Promise<Uint8Array | null> {
    const p = this.parts.get(name); if (!p || p.size > LIMIT || p.at + 4 > this.b.length) return null; const s = this.b.subarray(p.at + 4, p.at + 4 + p.packed), how = p.how & 15; if (s.length < p.packed) return null;
    if (how === 0) return s; if (how === 1) return await inflate(s, 'deflate', p.size + 16); if (how !== 2) return null; const o = this.zstd!(s, new Uint8Array(p.size)); return o.length === p.size ? o : null;
  }
  /** One plane of a picture tile: 256 rows of 256 bytes, stored as differences. */
  async tile(name: string): Promise<Uint8Array | null> {
    const d = await this.part(name), how = this.parts.get(name)?.how ?? 0; if (!d || d.length !== 65536) return null; const o = d.slice();
    if (how & 0xc0) for (let i = 1; i < 65536; i++) o[i] += o[i - 1];   // 16 bit pixels keep their high bytes first, then the low ones
    return o;
  }
}

/** Fields are a type byte, a four letter name written backwards and a value; classes list their parents the first time they appear. */
export function tree(b: Bytes): { doc: Node; get: (o: any) => Node | null } {
  const v = view(b), objs = new Map<number, Node>(); let p = 16, deep = 0; const bad = (): never => { throw new Error('the file is damaged'); };
  if (b.length < 32 || b[1] !== 0xff || b[2] !== 0x4b || b[3] !== 0x53) bad();
  const need = (n: number) => { if (p + n > b.length) bad(); }, u8 = () => (need(1), b[p++]), u16 = () => (need(2), p += 2, v.getUint16(p - 2, true)), u32 = () => (need(4), p += 4, v.getUint32(p - 4, true)), i32 = () => u32() | 0, f32 = () => (need(4), p += 4, v.getFloat32(p - 4, true)), f64 = () => (need(8), p += 8, v.getFloat64(p - 8, true));
  const name = () => { need(4); p += 4; return word(b, p - 4); }, raw = (n: number) => { need(n); p += n; return b.subarray(p - n, p); }, str = () => text.decode(raw(u32())), many = <T>(n: number, f: () => T): T[] => { if (n > b.length - p) bad(); const o: T[] = []; for (let i = 0; i < n; i++) o.push(f()); return o; };
  const thing = (): any => {
    const k = u8(); if (!k) return null; if (k === 2 || k === 3) return { ref: u32() }; if (k !== 1) bad(); const o: Node = { $: '', id: u32() }; objs.set(o.id!, o); if (++deep > 400) bad();
    for (;;) { const f = u8(); if (f === 2) { fields(o); break; } if (f > 2) bad(); const c = name(); o.$ ||= c; if (!f) u16(); fields(o); if (f) break; } deep--; return o;
  };
  const struct = (): any => { if (!u8()) return null; const o: Node = { $: name() }; u16(); fields(o); return o; };
  const value = (t: number): any => {
    switch (t) {
      case 0x01: case 0x29: return u8(); case 0x02: return u16(); case 0x03: return i32(); case 0x04: case 0x08: need(8); p += 8; return Number(v.getBigInt64(p - 8, true)); case 0x07: case 0x2a: case 0x2f: case 0x34: return u32(); case 0x09: return f32(); case 0x0a: return f64();
      case 0x15: return many(2, i32); case 0x17: return many(4, i32); case 0x21: case 0x44: return many(4, f32); case 0x24: return many(2, f64); case 0x26: return many(4, f64); case 0x28: return many(6, f64); case 0x38: return [...raw(4)]; case 0x3c: return many(4, u16); case 0x48: return many(5, f32);
      case 0x2b: return str(); case 0x2c: return raw(u16()); case 0x2d: return raw(u32()); case 0x31: return thing(); case 0x32: return struct(); case 0x33: name(); return str();
      case 0x30: { u16(); const o: any[] = []; for (;;) { const t = u8(); if (!t) return o; o.push(t & 0x80 ? list(t & 0x7f, false) : value(t)); } }
    } return bad();
  };
  const list = (t: number, tagged: boolean): any[] => {
    const n = u32(); if (t === 0x2b) { return many(u32(), str); } if (t === 0x2c) { const s = u16(); return many(n, () => raw(s)); } if (t === 0x29) { if (n / 8 > b.length - p) bad(); const at = p; p += n + 7 >> 3; need(0); return Array.from({ length: n }, (_, i) => b[at + (i >> 3)] >> (i & 7) & 1); }
    if (t === 0x2a) { u16(); return many(n, u16); } if (t === 0x32 && tagged) { const c = name(); u16(); return many(n, () => { const o: Node = { $: c }; if (u8()) fields(o); return o; }); } return many(n, () => value(t));
  };
  const fields = (o: Node) => { if (++deep > 400) bad(); for (;;) { const t = u8(); if (!t) break; const n = name(); o[n] = t & 0x80 ? list(t & 0x7f, true) : value(t); } deep--; };
  const root: Node = { $: 'root' }; fields(root); const get = (o: any): Node | null => !o || typeof o !== 'object' ? null : o.ref !== undefined ? objs.get(o.ref) ?? null : o; const doc = get(root.DocR); if (!doc) return bad(); return { doc, get };
}
