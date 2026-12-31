// The wavelet pictures inside DjVu files. After the published DjVu 3 specification, appendix 1.
import type { Bytes } from '../../core/types.ts';
import { ZP } from './zp.ts';

const FIRST = [0x4000, 0x8000, 0x8000, 0x10000, 0x10000, 0x10000, 0x20000, 0x20000, 0x20000, 0x40000, 0x40000, 0x40000, 0x80000, 0x40000, 0x40000, 0x80000];
const BUCKETS = [[0, 1], [1, 1], [2, 1], [3, 1], [4, 4], [8, 4], [12, 4], [16, 16], [32, 16], [48, 16]];
const LOW = Uint8Array.from({ length: 16 }, (_, i) => i < 4 ? i : 3 + (i >> 2));
// Where coefficient i lands in its square of 32 by 32: the bits of i, dealt in turn to column and row.
const PLACE = Array.from({ length: 1024 }, (_, i) => { let x = 0, y = 0; for (let b = 0; b < 5; b++) { x |= (i >> 2 * b & 1) << 4 - b; y |= (i >> 2 * b + 1 & 1) << 4 - b; } return [x, y]; });
const ACTIVE = 1, MAYBE = 2, GO = 4;

class Plane {
  private step = Int32Array.from(FIRST); private band = 0; private k = new Uint8Array(98); private co: Int16Array; private bw: number; private bh: number; private state = new Uint8Array(256); private bs = new Uint8Array(16); readonly w: number; readonly h: number;
  // The second half of the contexts: 0 buckets, 1..80 coefficients, 81..96 waking, 97 growing.
  constructor(w: number, h: number) { this.w = w; this.h = h; this.bw = w + 31 >> 5; this.bh = h + 31 >> 5; this.co = new Int16Array(this.bw * this.bh * 1024); }
  slice(z: ZP) {
    const { band, step } = this, [from, n] = BUCKETS[band]; let some = false; if (band) some = step[band + 6] > 0 && step[band + 6] < 0x8000; else for (let i = 0; i < 7; i++) if (step[i] > 0 && step[i] < 0x8000) some = true;
    if (some) for (let b = 0, e = this.bw * this.bh; b < e; b++) this.block(z, b * 1024, from, n);
    if (band) step[band + 6] >>= 1; else for (let i = 0; i < 7; i++) step[i] >>= 1;
    this.band = (band + 1) % 10;
  }
  private block(z: ZP, at: number, from: number, n: number) {
    const { co, k, state, bs, band, step } = this, first = at + from * 16, s1 = band ? step[band + 6] : 0; let all = 0;
    for (let b = 0; b < n; b++) { let f = 0; for (let i = 0; i < 16; i++) { const s = band ? s1 : step[LOW[i]], v = s > 0 && s < 0x8000 ? co[first + b * 16 + i] ? ACTIVE : MAYBE : 0; state[b * 16 + i] = v; f |= v; } bs[b] = f; all |= f; }
    const go = n < 16 || all & ACTIVE || (all & MAYBE && z.bit(k, 0));
    if (go) for (let b = 0; b < n; b++) if (bs[b] & MAYBE) {
      let c = 0; if (band) { const t = at + (from + b) * 4; for (let i = 0; i < 4; i++) if (co[t + i]) c++; if (c > 3) c = 3; }
      if (z.bit(k, 1 + band * 8 + c + (all & ACTIVE ? 4 : 0))) bs[b] |= GO;
    }
    if (go) for (let b = 0; b < n; b++) if (bs[b] & GO) {
      let left = 0; const o = b * 16, act = bs[b] & ACTIVE ? 8 : 0; for (let i = 0; i < 16; i++) if (state[o + i] === MAYBE) left++;
      for (let i = 0; i < 16; i++) if (state[o + i] === MAYBE) {
        if (z.bit(k, 81 + Math.min(7, left) + act)) { left = 0; const s = band ? s1 : step[LOW[i]], v = s + (s >> 1); co[first + o + i] = z.sign() ? -v : v; }
        if (left) left--;
      }
    }
    if (all & ACTIVE) for (let i = 0, e = n * 16; i < e; i++) if (state[i] === ACTIVE) {
      const s = band ? s1 : step[LOW[i]], c = co[first + i]; let v = Math.abs(c); const up = v <= 3 * s ? z.bit(k, 97) : z.sign();
      v += up ? s >> 1 : s > 1 ? -(s >> 1) : -1; co[first + i] = c < 0 ? -v : v;
    }
  }
  /** Rows run upward. Values have six bits after the point. */
  pixels(): Int16Array {
    const { w, h, bw, bh, co } = this, d = new Int16Array(w * h);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { const at = (by * bw + bx) * 1024; for (let i = 0; i < 1024; i++) { const v = co[at + i]; if (!v) continue; const x = bx * 32 + PLACE[i][0], y = by * 32 + PLACE[i][1]; if (x < w && y < h) d[y * w + x] = v; } }
    for (let s = 16; s; s >>= 1) { lift(d, w, h, s, true); lift(d, w, h, s, false); }
    return d;
  }
}

function lift(d: Int16Array, w: number, h: number, s: number, down: boolean) {
  // Along: the direction of the filter. Across: every line it is run on.
  const last = Math.floor(((down ? h : w) - 1) / s), a = (down ? w : 1) * s, lines = Math.ceil((down ? w : h) / s), b = (down ? 1 : w) * s;
  const even = (k: number, l: number) => { const p = k * a + l * b, x1 = k > 0 ? d[p - a] : 0, x2 = k < last ? d[p + a] : 0, x0 = k > 2 ? d[p - 3 * a] : 0, x3 = k + 3 <= last ? d[p + 3 * a] : 0; d[p] -= 9 * (x1 + x2) - (x0 + x3) + 16 >> 5; };
  const odd = (k: number, l: number) => { const p = k * a + l * b; if (k > 2 && k + 3 <= last) d[p] += 9 * (d[p - a] + d[p + a]) - (d[p - 3 * a] + d[p + 3 * a]) + 8 >> 4; else if (k < last) d[p] += d[p - a] + d[p + a] + 1 >> 1; else d[p] += d[p - a]; };
  if (down) { for (let k = 0; k <= last; k += 2) for (let l = 0; l < lines; l++) even(k, l); for (let k = 1; k <= last; k += 2) for (let l = 0; l < lines; l++) odd(k, l); }
  else for (let l = 0; l < lines; l++) { for (let k = 0; k <= last; k += 2) even(k, l); for (let k = 1; k <= last; k += 2) odd(k, l); }
}

export interface Picture { w: number; h: number; rgb: Uint8ClampedArray }
const LIMIT = 80e6;
/** One picture may be spread over several chunks, each making it finer. Damage in a later one keeps what came before. */
export function iw44(chunks: Bytes[]): Picture {
  let planes: Plane[] = [], done = 0, delay = 0, w = 0, h = 0;
  for (const [i, c] of chunks.entries()) {
    try {
      let at = 2; if (c.length < 4) throw new Error('This picture is damaged'); if (!i) { if (c[0] !== 0) throw new Error('This picture is damaged'); const grey = c[2] >> 7; w = c[4] << 8 | c[5]; h = c[6] << 8 | c[7]; delay = c[8] & 127; at = 9; if (!w || !h || w * h > LIMIT) throw new Error('This picture is damaged'); if (c[3] < 2) delay = 0; planes = Array.from({ length: grey ? 1 : 3 }, () => new Plane(w, h)); if (c[3] < 2) at = 8; }
      const z = new ZP(c.subarray(at)); for (let s = c[1]; s > 0; s--, done++) { planes[0].slice(z); if (planes.length > 1) { if (delay) delay--; else { planes[1].slice(z); planes[2].slice(z); } } }
    } catch (e) { if (!planes.length || done < 6) throw e; break; }
  }
  if (!planes.length) throw new Error('There is no picture here');
  const rgb = new Uint8ClampedArray(w * h * 3), v = planes.map(p => p.pixels()), fit = (x: number) => (x = x + 32 >> 6) < -128 ? -128 : x > 127 ? 127 : x;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, o = ((h - 1 - y) * w + x) * 3, l = fit(v[0][p]);
    if (v.length < 3) rgb[o] = rgb[o + 1] = rgb[o + 2] = 127 - l; else { const b = fit(v[1][p]), r = fit(v[2][p]), t = r + (r >> 1), g = l + 128 - (b >> 2); rgb[o] = l + 128 + t; rgb[o + 1] = g - (t >> 1); rgb[o + 2] = g + (b << 1); }
  }
  return { w, h, rgb };
}
