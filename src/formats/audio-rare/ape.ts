import type { Bytes } from '../../core/types.ts';
import { Reader } from '../../core/bytes.ts';
import { fits, named, planes, tags, type Sound } from './pcm.ts';

const OLD = [0, 14824, 28224, 39348, 47855, 53994, 58171, 60926, 62682, 63786, 64463, 64878, 65126, 65276, 65365, 65419, 65450, 65469, 65480, 65487, 65491, 65493], NEW = [0, 19578, 36160, 48417, 56323, 60899, 63265, 64435, 64971, 65232, 65351, 65416, 65447, 65466, 65476, 65482, 65485, 65488, 65490, 65491, 65492, 65493];
const NETS = [[], [[16, 11]], [[64, 11]], [[32, 10], [256, 13]], [[16, 11], [256, 13], [1280, 15]]], sg = (x: number) => x < 0 ? 1 : x > 0 ? -1 : 0, SPAN = 2048;

const CRC = Int32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; return c; });

/** A range decoder; the bytes of every four are stored backwards. */
class Range {
  low = 0; range = 128; buf = 0; help = 0; p: number; readonly b: Bytes; readonly from: number; constructor(b: Bytes, from: number, skip: number) { this.b = b; this.from = from; this.p = skip; }
  byte() { const i = this.from + (this.p++ ^ 3); if (this.p > this.b.length - this.from + 64) throw new RangeError('past the end'); return this.b[i] ?? 0; }
  begin() { this.p++; this.buf = this.byte(); this.low = this.buf >>> 1; this.range = 128; }
  norm() { while (this.range <= 8388608) { this.buf = this.buf << 8 | this.byte(); this.low = (this.low * 256 + (this.buf >>> 1 & 255)) >>> 0; this.range = this.range * 256 >>> 0; } }
  freq(t: number) { this.norm(); this.help = Math.floor(this.range / t); if (!this.help) throw new Error('This recording is damaged'); return Math.floor(this.low / this.help); }
  take(size: number, at: number) { this.low = this.low - this.help * at >>> 0; this.range = this.help * size; }
  bits(n: number) { const v = this.freq(2 ** n); this.take(1, v); return v; }
  symbol(T: number[]) { const c = this.freq(65536); if (c > 65492) { if (c > 65535) throw new Error('This recording is damaged'); this.take(1, c); return c - 65535 + 63; } let s = 0; while (T[s + 1] <= c) s++; this.take(T[s + 1] - T[s], T[s]); return s; }
}
class Rice {
  k = 10; sum = 16384;
  next(r: Range, ver: number) {
    let x; if (ver >= 3990) { const piv = Math.max(1, Math.floor(this.sum / 32)); let o = r.symbol(NEW); if (o === 63) { o = r.bits(16) * 65536; o += r.bits(16); } let base; if (piv < 65536) { base = r.freq(piv); r.take(1, base); } else { let hi = piv, n = 0; while (hi > 65535) { hi = Math.floor(hi / 2); n++; } const h = r.freq(hi + 1); r.take(1, h); const l = r.freq(2 ** n); r.take(1, l); base = h * 2 ** n + l; } x = base + o * piv; }
    else { let o = r.symbol(OLD), k = this.k < 1 ? 0 : this.k - 1; if (o === 63) { k = r.bits(5); o = 0; } if (k <= 16) x = r.bits(k); else { x = r.bits(16); x += r.bits(k - 16) * 65536; } x += o * 2 ** k; }
    this.sum += Math.floor((x + 1) / 2) - Math.floor((this.sum + 16) / 32); if (this.sum < (this.k ? 2 ** (this.k + 4) : 0)) this.k--; else if (this.sum >= 2 ** (this.k + 5)) this.k++; return x % 2 ? (x + 1) / 2 | 0 : -x / 2 | 0;
  }
}
/** A long filter that learns from its own mistakes. */
class Net {
  c: Int16Array; d: Int16Array; a: Int16Array; p: number; avg = 0; readonly n: number; readonly sh: number; constructor(n: number, sh: number) { this.n = n; this.sh = sh; this.c = new Int16Array(n); this.d = new Int16Array(n + SPAN); this.a = new Int16Array(n + SPAN); this.p = n; }
  run(x: number, ver: number) {
    const { c, d, a, n, sh } = this, p = this.p, q = p - n, m = sg(x); let s = 0; if (m > 0) for (let i = 0; i < n; i++) { s = s + c[i] * d[q + i] | 0; c[i] += a[q + i]; } else if (m < 0) for (let i = 0; i < n; i++) { s = s + c[i] * d[q + i] | 0; c[i] -= a[q + i]; } else for (let i = 0; i < n; i++) s = s + c[i] * d[q + i] | 0;
    const y = Math.floor((s + 2 ** (sh - 1)) / 2 ** sh) + x | 0; d[p] = y > 32767 ? 32767 : y < -32768 ? -32768 : y;
    if (ver < 3980) { a[p] = y ? (y >> 28 & 8) - 4 : 0; a[p - 4] >>= 1; a[p - 8] >>= 1; } else { const z = Math.abs(y), v = this.avg; a[p] = z ? sg(y) * (8 << (z > v * 3 ? 1 : 0) + (z > v + Math.trunc(v / 3) ? 1 : 0)) : 0; this.avg = v + Math.trunc((z - v) / 16); a[p - 1] >>= 1; a[p - 2] >>= 1; a[p - 8] >>= 1; }
    if (++this.p === n + SPAN) { d.copyWithin(0, SPAN); a.copyWithin(0, SPAN); this.p = n; } return y;
  }
}
/** The short predictor that every speed ends with. */
class Tail {
  a = Int32Array.of(360, 317, -109, 98); b = new Int32Array(5); da = new Int32Array(5); sa = new Int32Array(5); db = new Int32Array(6); sb = new Int32Array(6); last = 0; fa = 0; fb = 0;
  run(x: number, other: number | null, wide: boolean) {
    const { a, b, da, sa, db, sb } = this; da[4] = da[3]; da[3] = da[2]; da[2] = da[1]; da[1] = this.last - da[0] | 0; da[0] = this.last; sa[3] = sa[2]; sa[2] = sa[1]; sa[1] = sg(da[1]); sa[0] = sg(da[0]);
    const A = Math.imul(da[0], a[0]) + Math.imul(da[1], a[1]) + Math.imul(da[2], a[2]) + Math.imul(da[3], a[3]) | 0; let B = 0;
    if (other !== null) { const v = other - (wide ? Math.floor(this.fb * 31 / 32) : Math.imul(this.fb, 31) >> 5) | 0; db[4] = db[3]; db[3] = db[2]; db[2] = db[1]; db[1] = v - db[0] | 0; db[0] = v; sb[4] = sb[3]; sb[3] = sb[2]; sb[2] = sb[1]; sb[1] = sg(db[1]); sb[0] = sg(v); this.fb = other; B = Math.imul(db[0], b[0]) + Math.imul(db[1], b[1]) + Math.imul(db[2], b[2]) + Math.imul(db[3], b[3]) + Math.imul(db[4], b[4]) | 0; }
    if (wide) { const W = da[0] * a[0] + da[1] * a[1] + da[2] * a[2] + da[3] * a[3], V = other === null ? 0 : db[0] * b[0] + db[1] * b[1] + db[2] * b[2] + db[3] * b[3] + db[4] * b[4]; this.last = x + Math.floor((W + Math.floor(V / 2)) / 1024) | 0; } else this.last = x + ((A + (B >> 1) | 0) >> 10) | 0; this.fa = this.last + (wide ? Math.floor(this.fa * 31 / 32) : Math.imul(this.fa, 31) >> 5) | 0; const s = sg(x); if (s) { a[0] += sa[0] * s; a[1] += sa[1] * s; a[2] += sa[2] * s; a[3] += sa[3] * s; if (other !== null) for (let i = 0; i < 5; i++) b[i] += sb[i] * s; } return this.fa;
  }
}

/** Monkey's Audio 3.95 and later, which is nearly every file there is. Slow presets stop after `patience` ms and say so. */
export function ape(b: Bytes, patience = 14000): Sound {
  const t = tags(b), r = new Reader(b, true, t.start); if (r.str(4) !== 'MAC ') throw new Error("This is not a Monkey's Audio recording"); const ver = r.u16(); let level, flags, per, last, count, bits, ch, rate, table, at;
  if (ver >= 3980) { r.skip(2); const dl = r.u32(), hl = r.u32(), sl = r.u32(), wl = r.u32(); r.seek(t.start + dl); level = r.u16(); flags = r.u16(); per = r.u32(); last = r.u32(); count = r.u32(); bits = r.u16(); ch = r.u16(); rate = r.u32(); table = t.start + dl + hl; at = table + sl + wl; }
  else { level = r.u16(); flags = r.u16(); ch = r.u16(); rate = r.u32(); const wl = r.u32(); r.skip(4); count = r.u32(); last = r.u32(); if (flags & 4) r.skip(4); const seeks = flags & 16 ? r.u32() : count; bits = flags & 1 ? 8 : flags & 8 ? 24 : 16; per = 294912; table = r.pos + (flags & 32 ? 0 : wl); at = table + seeks * 4; }
  if (ver < 3950) throw new Error("This was made by a version of Monkey's Audio from before 2001, which cannot be read yet"); const nets = NETS[level / 1000 - 1]; if (!nets || !(ch === 1 || ch === 2) || !(count > 0 && count * 4 <= b.length) || !(per > 0 && per <= 1 << 24) || last > per || ![8, 16, 24].includes(bits)) throw new Error('This recording uses a packing that cannot be read yet');
  const all = (count - 1) * per + last, out = planes(ch, Math.min(fits(all, ch), Math.max(per, b.length * 60))), div = 2 ** (bits - 1), wrap = 32 - bits, t0 = Date.now(), o0 = out[0], o1 = out[1]; let done = 0, late = false, wide = false, odd = false;
  /** One frame from `done` on. Gives the number of samples and whether the checksum agrees. */
  const frame = (base: number, skip: number, n: number): [number, boolean] => {
    const rg = new Range(b, base, skip), w32 = () => (rg.byte() << 24 | rg.byte() << 16 | rg.byte() << 8 | rg.byte()) >>> 0; let sum = w32(), kind = 0, crc = -1, at = done; if (sum >>> 31) { kind = w32(); sum &= 0x7fffffff; } const put = (v: number) => { if (bits === 8) crc = CRC[(crc ^ v + 128) & 255] ^ crc >>> 8; else for (let k = 0; k < bits; k += 8) crc = CRC[(crc ^ v >> k) & 255] ^ crc >>> 8; };
    if ((kind & 3) === 3 || kind & 1 && ch === 1) { o0.fill(0, at, at + n); o1?.fill(0, at, at + n); return [n, true]; } rg.begin(); const pair = ch === 2 && !(kind & 4), Y = new Rice(), X = new Rice(), ny = nets.map(([o, s]) => new Net(o, s)), nx = pair ? nets.map(([o, s]) => new Net(o, s)) : [], ty = new Tail(), tx = new Tail();
    try {
      for (let i = 0; i < n; i++, at++) {
        let y = Y.next(rg, ver); if (!pair) { for (const k of ny) y = k.run(y, ver); y = ty.run(y, null, wide) << wrap >> wrap; put(y); o0[at] = y / div; if (o1) { put(y); o1[at] = y / div; } }
        else { let x = X.next(rg, ver); for (const k of ny) y = k.run(y, ver); for (const k of nx) x = k.run(x, ver); y = ty.run(y, tx.fa, wide); x = tx.run(x, ty.fa, wide); const l = x - Math.trunc(y / 2) << wrap >> wrap, r = l + y << wrap >> wrap; put(l); put(r); o0[at] = l / div; o1[at] = r / div; }
        if (!(i & 16383) && Date.now() - t0 > patience) { late = true; return [i, true]; }
      }
    } catch { return [at - done, false]; } return [n, (~crc >>> 1) === sum];
  };
  for (let f = 0; f < count && done < o0.length && !late; f++) {
    const first = r.seek(table).u32() + t.start, seek = r.seek(table + f * 4).u32() + t.start, skip = seek - first & 3, base = seek - skip; if (base >= b.length || first < at - 4) break; const n = Math.min(f === count - 1 ? last : per, o0.length - done); let [m, good] = frame(base, skip, n);
    // Some versions counted with longer numbers in 24-bit recordings; only the checksum tells.
    if (!good && bits === 24 && !late) { wide = !wide; const [m2, g2] = frame(base, skip, n); if (g2 || m2 >= m) { m = m2; good = g2; } else { wide = !wide; if (m) [m] = frame(base, skip, n); } } if (!good && !late) odd = true; done += m; if (m < n) break;
  }
  if (!done) throw new Error('This recording is damaged');
  const cut = late || out[0].length < all; return { rate, ch: done < out[0].length ? out.map(o => o.slice(0, done)) : out, ...named(t), facts: { Packing: ({ 1000: 'Fast', 2000: 'Normal', 3000: 'High', 4000: 'Extra high', 5000: 'Insane' } as Record<number, string>)[level], Note: odd ? 'Part of this recording may be damaged' : undefined }, frames: cut ? all : undefined };
}
