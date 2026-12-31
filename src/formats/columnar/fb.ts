import type { Bytes } from '../../core/types.ts';
/** A table in a FlatBuffer. Fields are found by their number; missing ones give the default. */
export class Fb {
  readonly v: DataView; readonly p: number; private readonly vt: number; private readonly n: number;
  constructor(v: DataView, p: number) { this.v = v; this.p = p; this.vt = p - v.getInt32(p, true); this.n = v.getUint16(this.vt, true); }
  static root(b: Bytes, at = 0) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return new Fb(v, at + v.getUint32(at, true)); }
  at(i: number) { const o = 4 + i * 2; if (o + 2 > this.n) return 0; const f = this.v.getUint16(this.vt + o, true); return f ? this.p + f : 0; }
  u8(i: number, d = 0) { const p = this.at(i); return p ? this.v.getUint8(p) : d; }
  bool(i: number, d = false) { const p = this.at(i); return p ? this.v.getUint8(p) !== 0 : d; }
  i16(i: number, d = 0) { const p = this.at(i); return p ? this.v.getInt16(p, true) : d; }
  u16(i: number, d = 0) { const p = this.at(i); return p ? this.v.getUint16(p, true) : d; }
  i32(i: number, d = 0) { const p = this.at(i); return p ? this.v.getInt32(p, true) : d; }
  u32(i: number, d = 0) { const p = this.at(i); return p ? this.v.getUint32(p, true) : d; }
  i64(i: number, d = 0) { const p = this.at(i); return p ? Number(this.v.getBigInt64(p, true)) : d; }
  big(i: number) { const p = this.at(i); return p ? this.v.getBigInt64(p, true) : 0n; }
  private to(p: number) { return p + this.v.getUint32(p, true); }
  child(i: number) { const p = this.at(i); return p ? new Fb(this.v, this.to(p)) : null; }
  /** Where a vector starts and how many items it has, checked against the room there is. */
  vec(i: number, item: number): { p: number; n: number } { const p = this.at(i); if (!p) return { p: 0, n: 0 }; const q = this.to(p), n = this.v.getUint32(q, true); if (q + 4 + n * item > this.v.byteLength) throw new RangeError('list past the end'); return { p: q + 4, n }; }
  kids(i: number) { const { p, n } = this.vec(i, 4); return Array.from({ length: n }, (_, k) => new Fb(this.v, this.to(p + k * 4))); }
  bytes(i: number) { const { p, n } = this.vec(i, 1); return new Uint8Array(this.v.buffer, this.v.byteOffset + p, n); }
  str(i: number) { return new TextDecoder().decode(this.bytes(i)); }
  strs(i: number) { const { p, n } = this.vec(i, 4); return Array.from({ length: n }, (_, k) => { const q = this.to(p + k * 4), l = this.v.getUint32(q, true); if (q + 4 + l > this.v.byteLength) throw new RangeError('text past the end'); return new TextDecoder().decode(new Uint8Array(this.v.buffer, this.v.byteOffset + q + 4, l)); }); }
}
