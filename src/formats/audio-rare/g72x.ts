import type { Bytes } from '../../core/types.ts';
import { NEXT, STEP, clamp16 } from './pcm.ts';

/* ITU-T G.726 (and G.721, its 32 kbit/s form): 2 to 5 bits a sample */
const mirror = (a: number[]) => [...a, ...[...a].reverse()];
const LAWS: Record<number, { dq: number[]; wi: number[]; fi: number[] }> = {
  2: { dq: [116, 365, 365, 116], wi: [-704, 14048, 14048, -704], fi: [0, 0xe00, 0xe00, 0] },
  3: { dq: mirror([-2048, 135, 273, 373]), wi: mirror([-128, 960, 4384, 18624]), fi: mirror([0, 0x200, 0x400, 0xe00]) },
  4: { dq: mirror([-2048, 4, 135, 213, 273, 323, 373, 425]), wi: mirror([-12, 18, 41, 64, 112, 198, 355, 1122].map(v => v * 32)), fi: mirror([0, 0, 0, 0x200, 0x200, 0x200, 0x600, 0xe00]) },
  5: { dq: mirror([-2048, -66, 28, 104, 169, 224, 274, 318, 358, 395, 429, 459, 488, 514, 539, 566]), wi: mirror([448, 448, 768, 1248, 1280, 1312, 1856, 3200, 4512, 5728, 7008, 8960, 11456, 14080, 16928, 22272]), fi: mirror([0, 0, 0, 0, 0, 0x200, 0x200, 0x200, 0x200, 0x200, 0x400, 0x600, 0x800, 0xa00, 0xc00, 0xc00]) },
};
const log = (v: number) => 32 - Math.clz32(v);
const mul = (an: number, s: number) => { const m = an > 0 ? an : -an & 0x1fff, e = Math.min(15, log(m)) - 6, x = m === 0 ? 32 : e >= 0 ? m >> e : m << -e, we = e + (s >> 6 & 15) - 13, w = x * (s & 63) + 48 >> 4, r = we >= 0 ? w << we & 0x7fff : w >> -we; return (an ^ s) < 0 ? -r : r; };
export function g726(d: Bytes, bits: number, low = false, most = 1e9): Float32Array {
  const T = LAWS[bits], n = Math.min(most, Math.floor(d.length * 8 / bits)), o = new Float32Array(n), a = [0, 0], b = [0, 0, 0, 0, 0, 0], q = [32, 32, 32, 32, 32, 32], sr = [32, 32], pk = [0, 0], sign = 1 << bits - 1, mask = (1 << bits) - 1; let yl = 34816, yu = 544, dms = 0, dml = 0, ap = 0, td = 0;
  for (let k = 0; k < n; k++) {
    const at = k * bits, p = at >> 3, s = at & 7, c = low ? (d[p] | (d[p + 1] ?? 0) << 8) >> s & mask : (d[p] << 8 | (d[p + 1] ?? 0)) >> 16 - s - bits & mask;
    let z = 0; for (let i = 0; i < 6; i++) z += mul(b[i] >> 2, q[i]); const sez = z >> 1, se = z + mul(a[1] >> 2, sr[1]) + mul(a[0] >> 2, sr[0]) >> 1;
    let y; if (ap >= 256) y = yu; else { y = yl >> 6; const f = yu - y, al = ap >> 2; y += f > 0 ? f * al >> 6 : f < 0 ? f * al + 63 >> 6 : 0; }
    const l = T.dq[c] + (y >> 2), mag = l < 0 ? 0 : 128 + (l & 127) << 7 >> 14 - (l >> 7 & 15), neg = !!(c & sign), s0 = neg ? se - mag : se + mag, ds = s0 - se + sez;
    const pk0 = ds < 0 ? 1 : 0, yi = yl >> 15, t1 = 32 + (yl >> 10 & 31) << yi, t2 = yi > 9 ? 31 << 10 : t1, tr = td && mag > t2 + (t2 >> 1) >> 1 ? 1 : 0;
    yu = Math.max(544, Math.min(5120, y + (T.wi[c] - y >> 5))); yl += yu + (-yl >> 6); let a2 = 0;
    if (tr) { a[0] = a[1] = 0; b.fill(0); } else {
      const x = pk0 ^ pk[0]; a2 = a[1] - (a[1] >> 7);
      if (ds) { const f = x ? a[0] : -a[0]; a2 += f < -8191 ? -256 : f > 8191 ? 255 : f >> 5; if (pk0 ^ pk[1]) a2 = a2 <= -12160 ? -12288 : a2 >= 12416 ? 12288 : a2 - 128; else a2 = a2 <= -12416 ? -12288 : a2 >= 12160 ? 12288 : a2 + 128; }
      a[1] = a2; a[0] -= a[0] >> 8; if (ds) a[0] += x ? -192 : 192; const m = 15360 - a2; a[0] = Math.max(-m, Math.min(m, a[0]));
      for (let i = 0; i < 6; i++) { b[i] -= b[i] >> (bits === 5 ? 9 : 8); if (mag) b[i] += neg === q[i] < 0 ? 128 : -128; }
    }
    for (let i = 5; i > 0; i--) q[i] = q[i - 1]; const fl = (m: number, g: boolean) => { if (!m) return g ? -992 : 32; const e = Math.min(15, log(m)); return (e << 6) + (m << 6 >> e) - (g ? 1024 : 0); };
    q[0] = fl(mag, neg); sr[1] = sr[0]; sr[0] = s0 === 0 ? 32 : s0 > -32768 ? fl(Math.abs(s0), s0 < 0) : -992; pk[1] = pk[0]; pk[0] = pk0; td = tr ? 0 : a2 < -11776 ? 1 : 0;
    dms += T.fi[c] - dms >> 5; dml += (T.fi[c] << 2) - dml >> 7; ap = tr ? 256 : y < 1536 || td || Math.abs((dms << 2) - dml) >= dml >> 3 ? ap + (512 - ap >> 4) : ap + (-ap >> 4);
    o[k] = clamp16(s0 << 2) / 32768;
  }
  return o;
}

/* ITU-T G.722 at 64 kbit/s: two bands, 16 kHz */
const WL = [-60, -30, 58, 172, 334, 538, 1198, 3042], RL = [0, 7, 6, 5, 4, 3, 2, 1, 7, 6, 5, 4, 3, 2, 1, 0], WH = [0, -214, 798], RH = [2, 1, 2, 1], Q2 = [-7408, -1616, 7408, 1616];
const IL = [2048, 2093, 2139, 2186, 2233, 2282, 2332, 2383, 2435, 2489, 2543, 2599, 2656, 2714, 2774, 2834, 2896, 2960, 3025, 3091, 3158, 3228, 3298, 3371, 3444, 3520, 3597, 3676, 3756, 3838, 3922, 4008];
const Q4 = [0, -20456, -12896, -8968, -6288, -4240, -2584, -1200, 20456, 12896, 8968, 6288, 4240, 2584, 1200, 0];
const Q6 = [-136, -136, -136, -136, -24808, -21904, -19008, -16704, -14984, -13512, -12280, -11192, -10232, -9360, -8576, -7856, -7192, -6576, -6000, -5456, -4944, -4464, -4008, -3576, -3168, -2776, -2400, -2032, -1688, -1360, -1040, -728, 24808, 21904, 19008, 16704, 14984, 13512, 12280, 11192, 10232, 9360, 8576, 7856, 7192, 6576, 6000, 5456, 4944, 4464, 4008, 3576, 3168, 2776, 2400, 2032, 1688, 1360, 1040, 728, 432, 136, -432, -136];
const MIRROR = [3, -11, 12, 32, -210, 951, 3876, -805, 362, -156, 53, -11];
class Band {
  s = 0; sp = 0; sz = 0; nb = 0; det: number; r = [0, 0, 0]; p = [0, 0, 0]; a = [0, 0, 0]; b = [0, 0, 0, 0, 0, 0, 0]; d = [0, 0, 0, 0, 0, 0, 0]; constructor(det: number) { this.det = det; }
  scale(w: number, top: number, base: number) { this.nb = Math.max(0, Math.min(top, (this.nb * 127 >> 7) + w)); const e = base - (this.nb >> 11), l = IL[this.nb >> 6 & 31]; this.det = (e < 0 ? l << -e : l >> e) << 2; }
  feed(x: number) {
    const { r, p, a, b, d } = this; d[0] = x; r[0] = clamp16(this.s + x); p[0] = clamp16(this.sz + x); const g0 = p[0] >> 15, g1 = p[1] >> 15, g2 = p[2] >> 15;
    const w1 = clamp16(a[1] << 2), w2 = Math.min(32767, g0 === g1 ? -w1 : w1), a2 = Math.max(-12288, Math.min(12288, (g0 === g2 ? 128 : -128) + (w2 >> 7) + (a[2] * 32512 >> 15))), top = clamp16(15360 - a2), a1 = Math.max(-top, Math.min(top, clamp16((g0 === g1 ? 192 : -192) + (a[1] * 32640 >> 15))));
    const u = x === 0 ? 0 : 128, sg = x >> 15; for (let i = 1; i < 7; i++) b[i] = clamp16((d[i] >> 15 === sg ? u : -u) + (b[i] * 32640 >> 15)); for (let i = 6; i > 0; i--) d[i] = d[i - 1];
    r[2] = r[1]; r[1] = r[0]; p[2] = p[1]; p[1] = p[0]; a[2] = a2; a[1] = a1; this.sp = clamp16((a[1] * clamp16(r[1] * 2) >> 15) + (a[2] * clamp16(r[2] * 2) >> 15)); let z = 0; for (let i = 6; i > 0; i--) z += b[i] * clamp16(d[i] * 2) >> 15; this.sz = z; this.s = clamp16(this.sp + z);
  }
}
export function g722(c: Bytes): Float32Array {
  const lo = new Band(32), hi = new Band(8), o = new Float32Array(c.length * 2), x = new Int32Array(24), c14 = (v: number) => Math.max(-16384, Math.min(16383, v));
  for (let k = 0; k < c.length; k++) {
    const l = c[k] & 63, h = c[k] >> 6, rl = c14(lo.s + (lo.det * Q6[l] >> 15)), dl = lo.det * Q4[l >> 2] >> 15; lo.scale(WL[RL[l >> 2]], 18432, 8); lo.feed(dl);
    const dh = hi.det * Q2[h] >> 15, rh = c14(dh + hi.s); hi.scale(WH[RH[h]], 22528, 10); hi.feed(dh);
    x.copyWithin(0, 2); x[22] = rl + rh; x[23] = rl - rh; let y1 = 0, y2 = 0; for (let i = 0; i < 12; i++) { y2 += x[2 * i] * MIRROR[i]; y1 += x[2 * i + 1] * MIRROR[11 - i]; } o[2 * k] = clamp16(y1 >> 11) / 32768; o[2 * k + 1] = clamp16(y2 >> 11) / 32768;
  }
  return o;
}

/* Dialogic telephone cards (OKI chips): 12 bits from 4 */
export function oki(d: Bytes): Float32Array {
  const o = new Float32Array(d.length * 2); let p = 0, i = 0; for (let k = 0; k < o.length; k++) { const n = k & 1 ? d[k >> 1] & 15 : d[k >> 1] >> 4, s = STEP[i + 8]; let x = s >> 3; if (n & 4) x += s; if (n & 2) x += s >> 1; if (n & 1) x += s >> 2; p = Math.max(-2048, Math.min(2047, p + (n & 8 ? -x : x))); i = Math.max(0, Math.min(48, i + NEXT[n & 7])); o[k] = p / 2048; } return o;
}

/* DFPWM, the tape and speaker sound of ComputerCraft: one bit a sample */
export function dfpwm(d: Bytes): Float32Array {
  const o = new Float32Array(Math.min(d.length, 5e6) * 8); let q = 0, s = 0, lt = -128, f = 0;
  for (let k = 0; k < o.length; k++) { const t = d[k >> 3] >> (k & 7) & 1 ? 127 : -128; let n = q + (s * (t - q) + 512 >> 10); if (n === q && n !== t) n += t > 0 ? 1 : -1; const last = q; q = n; const st = t === lt ? 1023 : 0; if (s !== st) s += st ? 1 : -1; if (s < 8) s = 8; const v = t !== lt ? n + last + 1 >> 1 : n; lt = t; f += 140 * (v - f) + 128 >> 8; o[k] = f / 128; }
  return o;
}
