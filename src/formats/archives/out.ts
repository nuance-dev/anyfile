// Where unpacked bytes go. It grows as needed, never past MAX, and copies from itself the way every compressor wants.
import type { Bytes } from '../../core/types.ts';
export const MAX = 1.6e9;
export const le16 = (b: Bytes, p: number) => b[p] | b[p + 1] << 8, le32 = (b: Bytes, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0, le64 = (b: Bytes, p: number) => le32(b, p) + le32(b, p + 4) * 2 ** 32, be32 = (b: Bytes, p: number) => (b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) >>> 0;
export class Grow {
  b: Uint8Array; n = 0; cut = false;
  /** hint: the size it should have. Believed only up to 64 MB, since a damaged file can claim anything. */
  constructor(hint = 0) { this.b = new Uint8Array(Math.min(Math.max(1024, hint || 0), 1 << 26)); }
  room(k: number) { const need = this.n + k; if (need <= this.b.length) return; if (need > MAX) throw new Error('too big to unpack here'); const t = new Uint8Array(Math.min(MAX, Math.max(need, this.b.length * 2))); t.set(this.b.subarray(0, this.n)); this.b = t; }
  put(c: number) { if (this.n === this.b.length) this.room(1); this.b[this.n++] = c; }
  add(x: Bytes) { this.room(x.length); this.b.set(x, this.n); this.n += x.length; }
  /** len bytes from dist back; they may overlap what is being written. */
  copy(dist: number, len: number) { if (dist > this.n || dist < 1) throw new Error('damaged'); this.room(len); const b = this.b; let n = this.n, s = n - dist; if (dist >= len && len > 24) b.copyWithin(n, s, s + len); else for (const e = n + len; n < e;) b[n++] = b[s++]; this.n += len; }
  /** What came out before the damage is still worth showing. */
  keep(f: () => void) { try { f(); } catch (e) { if (this.n < 1) throw e; this.cut = true; } const r = this.done(); if (this.cut) CUT.add(r); return r; }
  done(): Uint8Array { return this.b.length === this.n ? this.b : this.b.length > this.n * 1.2 ? this.b.slice(0, this.n) : this.b.subarray(0, this.n); }
}
/** Results whose end is missing. */
export const CUT = new WeakSet<Bytes>();
