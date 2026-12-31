import type { Bytes } from '../../core/types.ts';
import { Reader, ascii } from '../../core/bytes.ts';
import { ALAW, MOST, ULAW, type Sound } from './pcm.ts';

/** Bits from the top of each byte, with the long runs of zeros that these codes start with. */
class Bits {
  p = 0; readonly b: Bytes; readonly n: number; constructor(b: Bytes) { this.b = b; this.n = b.length * 8; }
  get(n: number) { let v = 0; while (n > 0) { if (this.p >= this.n) throw new RangeError('past the end'); const s = 8 - (this.p & 7), k = Math.min(s, n); v = v * 2 ** k + (this.b[this.p >> 3] >> s - k & (1 << k) - 1); this.p += k; n -= k; } return v; }
  u(k: number) { let z = 0; for (;;) { if (this.p >= this.n) throw new RangeError('past the end'); const w = this.b[this.p >> 3] << (this.p & 7) & 255; if (w) { const c = Math.clz32(w) - 24; z += c; this.p += c + 1; break; } const c = 8 - (this.p & 7); z += c; this.p += c; } return z * 2 ** k + (k ? this.get(k) : 0); }
  s(k: number) { const v = this.u(k + 1); return v % 2 ? -(v - 1) / 2 - 1 : v / 2; }
  long() { return this.u(this.u(2)); }
}
const INIT: Record<number, number> = { 2: 128, 4: 32768, 6: 32768 }, HALF: Record<number, number> = { 1: 128, 2: 128, 3: 32768, 4: 32768, 5: 32768, 6: 32768 };
/** Shorten 1 to 3. The sound's own WAV header travels inside and gives the speed. */
export function shorten(b: Bytes): Sound {
  if (ascii(b, 0, 4) !== 'ajkg') throw new Error('This is not a Shorten recording'); const ver = b[4]; if (ver < 1 || ver > 3) throw new Error('This recording comes from a version that cannot be read');
  const r = new Bits(b.subarray(5)), type = r.long(), ch = r.long(); let size = r.long(); const lpc = r.long(), means = r.long(), skip = r.long(); if (!(type in HALF) && type !== 7 && type !== 10 || !(ch > 0 && ch <= 32) || !(size > 0 && size <= 65536) || lpc > 1024 || means > 1024 || skip > 65536) throw new Error('This recording uses a packing that cannot be read yet'); for (let i = 0; i < skip; i++) r.u(7);
  const wrap = Math.max(3, lpc), room = size, buf = Array.from({ length: ch }, () => new Int32Array(wrap + room)), off = Array.from({ length: ch }, () => new Array(Math.max(1, means)).fill(INIT[type] ?? 0)), out: Float32Array[][] = Array.from({ length: ch }, () => []), head: number[] = [], zero = INIT[type] ?? 0, half = HALF[type]; let shift = 0, c = 0, total = 0;
  try {
    for (;;) {
      const f = r.u(2); if (f === 4) break;
      if (f === 5) { size = r.long(); if (!(size > 0 && size <= room)) throw new Error('damaged'); continue; } if (f === 6) { shift = r.u(2); if (shift > 31) throw new Error('damaged'); continue; } if (f === 9) { const n = r.u(5); for (let i = 0; i < n; i++) { const x = r.u(8); if (head.length < 4096) head.push(x); } continue; } if (f > 9) throw new Error('damaged');
      const x = buf[c], o = off[c]; let mean = o[0]; if (means) { let s = ver < 2 ? 0 : means >> 1; for (const v of o) s += v; mean = Math.trunc(s / means); if (ver >= 2 && shift) mean = mean >> shift - 1 >> 1; }
      const w = wrap, e = w + size, k = f === 8 ? 0 : r.u(3);
      if (f === 8) x.fill(0, w, e); else if (f === 0) for (let i = w; i < e; i++) x[i] = r.s(k) + mean; else if (f === 1) for (let i = w; i < e; i++) x[i] = r.s(k) + x[i - 1]; else if (f === 2) for (let i = w; i < e; i++) x[i] = r.s(k) + 2 * x[i - 1] - x[i - 2]; else if (f === 3) for (let i = w; i < e; i++) x[i] = r.s(k) + 3 * (x[i - 1] - x[i - 2]) + x[i - 3];
      else { const n = r.u(2); if (n > wrap) throw new Error('damaged'); const q = Array.from({ length: n }, () => r.s(5)); for (let i = 0; i < n; i++) x[w - 1 - i] -= mean; for (let i = w; i < e; i++) { let s = ver < 2 ? 0 : 32; for (let j = 0; j < n; j++) s += Math.imul(q[j], x[i - 1 - j]); x[i] = r.s(k) + (s >> 5); } if (mean) for (let i = w - n; i < e; i++) x[i] += mean; }
      if (means) { let s = ver < 2 ? 0 : size >> 1; for (let i = w; i < e; i++) s += x[i]; o.shift(); o.push(ver < 2 ? Math.trunc(s / size) : Math.trunc(s / size) << shift); }
      const y = new Float32Array(size); if (half) for (let i = 0; i < size; i++) y[i] = ((x[w + i] << shift) - zero) / half; else { const T = type === 7 ? ULAW : ALAW; for (let i = 0; i < size; i++) y[i] = T[(x[w + i] & 255) ^ 128]; } out[c].push(y); x.copyWithin(0, size, size + w);
      if (++c === ch) { c = 0; total += size * ch; if (total > MOST) break; }
    }
  } catch (e) { if (!total) throw e; }
  let rate = 44100; if (head.length >= 28) { const h = Uint8Array.from(head), v = new Reader(h); if (ascii(h, 0, 4) === 'RIFF') { const at = ascii(h).indexOf('fmt '); if (at > 0 && at + 16 <= h.length) rate = v.seek(at + 12).u32(); } else if (ascii(h, 0, 4) === 'FORM') { const at = ascii(h).indexOf('COMM'); if (at > 0) { v.le = false; const e = v.seek(at + 16).u16(), m = v.u32(); rate = Math.round(m * 2 ** ((e & 0x7fff) - 16383 - 31)); } } }
  const n = Math.min(...out.map(o => o.length)); return { rate, ch: out.map(o => join(o.slice(0, n))) };
}
export const join = (p: Float32Array[]) => { let n = 0; for (const x of p) n += x.length; const o = new Float32Array(n); n = 0; for (const x of p) { o.set(x, n); n += x.length; } return o; };
