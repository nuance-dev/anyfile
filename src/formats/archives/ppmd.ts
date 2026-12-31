// PPMd variant H, the text model of RAR and 7z, after the public domain code of its makers. It guesses each letter from the ones before.
import type { Bytes } from '../../core/types.ts';

const N = 38, UNIT = 12, MAXF = 124, U2 = new Uint8Array(128), I2 = new Uint8Array(N), NS2BS = new Uint8Array(256).fill(6), NS2 = new Uint8Array(256), HB = new Uint8Array(256).fill(8, 64);
for (let i = 0, k = 0; i < N; i++) { for (let s = i >= 12 ? 4 : (i >> 2) + 1; s--;) U2[k++] = i; I2[i] = k; } NS2BS[0] = 0; NS2BS[1] = 2; NS2BS.fill(4, 2, 11); for (let i = 0; i < 3; i++) NS2[i] = i; for (let m = 3, k = 1, i = 3; i < 256; i++) { NS2[i] = m; if (--k === 0) k = ++m - 2; }
const ESC = [25, 14, 9, 7, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2], BIN = [0x3cdd, 0x1f3f, 0x59bf, 0x48f3, 0x64a1, 0x5abc, 0x6632, 0x6051];
/** Contexts: count u16, sum u16, states u32, shorter context u32. States, six bytes: letter, frequency, what follows (as two u16). */
export class Ppmd {
  esc = 0; pos = 0; private b: Bytes; private readonly rar: boolean; private low = 0; private code = 0; private range = 0;
  private m: Uint8Array; private h: Uint16Array; private w: Uint32Array; private size: number; private order: number;
  private free = new Uint32Array(N); private text = 0; private hi = 0; private lo = 0; private units = 0; private glue = 0; private fall = 0; private run = 0; private initRun = 0; private won = 0; private flag = 0; private min = 0; private max = 0; private found = 0;
  private bins = new Uint16Array(128 * 64); private sum = new Uint16Array(400); private shift = new Uint8Array(400); private cnt = new Uint8Array(400); private mask = new Uint8Array(256); private ps = new Uint32Array(256);
  constructor(b: Bytes, rar: boolean, size: number, order: number) { if (size > 2 ** 29 || order < 2 || order > 64) throw new Error('needs more memory than there is'); size &= ~3; this.b = b; this.rar = rar; this.size = size; this.order = order; const buf = new ArrayBuffer(size + 4 + UNIT); this.m = new Uint8Array(buf); this.h = new Uint16Array(buf); this.w = new Uint32Array(buf); this.restart(); }
  feed(b: Bytes, pos: number) { this.b = b; this.pos = pos; this.low = this.code = 0; this.range = 0xffffffff; if (!this.rar && this.b[this.pos++]) throw new Error('damaged'); for (let i = 0; i < 4; i++) this.code = (this.code << 8 | (this.b[this.pos++] ?? 0)) >>> 0; }

  private threshold(total: number) { this.range = Math.floor(this.range / total); return Math.floor((this.code - this.low >>> 0) / this.range); }
  private take(start: number, size: number) { if (this.rar) this.low = this.low + Math.imul(start, this.range) >>> 0; else this.code = this.code - Math.imul(start, this.range) >>> 0; this.range = Math.imul(this.range, size) >>> 0; this.norm(); }
  private norm() { const bottom = this.rar ? 0x8000 : 0; for (;;) { if ((this.low ^ this.low + this.range >>> 0) >>> 0 >= 0x1000000) { if (this.range >= bottom) break; this.range = -this.low & bottom - 1; } if (this.pos > this.b.length + 64) throw new Error('cut short'); this.code = (this.code << 8 | (this.b[this.pos++] ?? 0)) >>> 0; this.range = this.range << 8 >>> 0; this.low = this.low << 8 >>> 0; } }

  private next(s: number) { return (this.h[s + 2 >> 1] | this.h[s + 4 >> 1] << 16) >>> 0; }
  private setNext(s: number, v: number) { this.h[s + 2 >> 1] = v; this.h[s + 4 >> 1] = v >>> 16; }
  private copy(d: number, s: number) { d >>= 1; s >>= 1; const h = this.h; h[d] = h[s]; h[d + 1] = h[s + 1]; h[d + 2] = h[s + 2]; }
  private swap(x: number, y: number) { x >>= 1; y >>= 1; const h = this.h; for (let i = 0; i < 3; i++) { const t = h[x + i]; h[x + i] = h[y + i]; h[y + i] = t; } }
  private put(p: number, i: number) { this.w[p >> 2] = this.free[i]; this.free[i] = p; }
  private pull(i: number) { const p = this.free[i]; this.free[i] = this.w[p >> 2]; return p; }
  private split(p: number, from: number, to: number) { const n = I2[from] - I2[to]; p += I2[to] * UNIT; let i = U2[n - 1]; if (I2[i] !== n) { const k = I2[--i]; this.put(p + k * UNIT, n - k - 1); } this.put(p, i); }
  private join() {
    const { h, w } = this, head = 4 + this.size; let n = head; this.glue = 255;
    for (let i = 0; i < N; i++) { let q = this.free[i]; this.free[i] = 0; while (q) { const after = w[q >> 2]; w[q + 4 >> 2] = n; w[n + 8 >> 2] = q; n = q; h[q >> 1] = 0; h[q + 2 >> 1] = I2[i]; q = after; } }
    h[head >> 1] = 1; w[head + 4 >> 2] = n; w[n + 8 >> 2] = head; if (this.lo !== this.hi) h[this.lo >> 1] = 1;
    while (n !== head) { let nu = h[n + 2 >> 1]; for (;;) { const o = n + nu * UNIT; nu += h[o + 2 >> 1]; if (h[o >> 1] || nu >= 0x10000) break; const a = w[o + 4 >> 2], z = w[o + 8 >> 2]; w[z + 4 >> 2] = a; w[a + 8 >> 2] = z; h[n + 2 >> 1] = nu; } n = w[n + 4 >> 2]; }
    for (n = w[head + 4 >> 2]; n !== head;) { const after = w[n + 4 >> 2]; let nu = h[n + 2 >> 1], q = n; for (; nu > 128; nu -= 128, q += 128 * UNIT) this.put(q, N - 1); let i = U2[nu - 1]; if (I2[i] !== nu) { const k = I2[--i]; this.put(q + k * UNIT, nu - k - 1); } this.put(q, i); n = after; }
  }
  private rare(i0: number) { if (!this.glue) { this.join(); if (this.free[i0]) return this.pull(i0); } let i = i0; do { if (++i === N) { const n = I2[i0] * UNIT; this.glue--; return this.units - this.text > n ? this.units -= n : 0; } } while (!this.free[i]); const r = this.pull(i); this.split(r, i, i0); return r; }
  private alloc(i: number) { if (this.free[i]) return this.pull(i); const n = I2[i] * UNIT; if (n <= this.hi - this.lo) { const r = this.lo; this.lo += n; return r; } return this.rare(i); }

  private restart() {
    const { m, h, w } = this; this.free.fill(0); this.text = 4; this.hi = 4 + this.size; this.lo = this.units = this.hi - Math.floor(this.size / 8 / UNIT) * 7 * UNIT; this.glue = 0; this.fall = this.order; this.run = this.initRun = -Math.min(this.order, 12) - 1; this.won = 0;
    this.min = this.max = this.hi -= UNIT; w[this.min + 8 >> 2] = 0; h[this.min >> 1] = 256; h[this.min + 2 >> 1] = 257; this.found = this.lo; this.lo += 128 * UNIT; w[this.min + 4 >> 2] = this.found; for (let i = 0; i < 256; i++) { const s = this.found + i * 6; m[s] = i; m[s + 1] = 1; this.setNext(s, 0); }
    for (let i = 0; i < 128; i++) for (let k = 0; k < 8; k++) for (let j = 0; j < 64; j += 8) this.bins[i * 64 + j + k] = 16384 - Math.floor(BIN[k] / (i + 2)); for (let i = 0; i < 25; i++) for (let k = 0; k < 16; k++) { this.sum[i * 16 + k] = 5 * i + 10 << 3; this.shift[i * 16 + k] = 3; this.cnt[i * 16 + k] = 4; }
  }
  private successors(skip: boolean): number {
    const { m, h, w, ps } = this, up = this.next(this.found), sym = m[this.found]; let c = this.min, n = 0; if (!skip) ps[n++] = this.found;
    while (w[c + 8 >> 2]) { c = w[c + 8 >> 2]; let s: number; if (h[c >> 1] !== 1) { s = w[c + 4 >> 2]; while (m[s] !== sym) s += 6; } else s = c + 2; const v = this.next(s); if (v !== up) { c = v; if (!n) return c; break; } ps[n++] = s; }
    const us = m[up]; let uf: number; if (h[c >> 1] === 1) uf = m[c + 3]; else { let s = w[c + 4 >> 2]; while (m[s] !== us) s += 6; const cf = m[s + 1] - 1, s0 = h[c + 2 >> 1] - h[c >> 1] - cf; uf = 1 + (2 * cf <= s0 ? +(5 * cf > s0) : Math.floor((2 * cf + 3 * s0 - 1) / (2 * s0))) & 255; }
    while (n) { let q: number; if (this.hi !== this.lo) q = this.hi -= UNIT; else if (this.free[0]) q = this.pull(0); else if (!(q = this.rare(0))) return 0; h[q >> 1] = 1; m[q + 2] = us; m[q + 3] = uf; this.setNext(q + 2, up + 1); w[q + 8 >> 2] = c; this.setNext(ps[--n], q); c = q; } return c;
  }
  private model() {
    const { m, h, w } = this, F = this.found, sym = m[F], freq = m[F + 1]; let follow = this.next(F), c: number;
    if (freq < 31 && w[this.min + 8 >> 2]) { c = w[this.min + 8 >> 2]; if (h[c >> 1] === 1) { if (m[c + 3] < 32) m[c + 3]++; } else { let s = w[c + 4 >> 2]; if (m[s] !== sym) { do s += 6; while (m[s] !== sym); if (m[s + 1] >= m[s - 5]) { this.swap(s, s - 6); s -= 6; } } if (m[s + 1] < MAXF - 9) { m[s + 1] += 2; h[c + 2 >> 1] += 2; } } }
    if (!this.fall) { this.min = this.max = this.successors(true); if (!this.min) return this.restart(); this.setNext(this.found, this.min); return; }
    m[this.text++] = sym; let succ = this.text; if (this.text >= this.units) return this.restart();
    if (follow) { if (follow <= succ) { follow = this.successors(false); if (!follow) return this.restart(); } if (!--this.fall) { succ = follow; if (this.max !== this.min) this.text--; } } else { this.setNext(this.found, succ); follow = this.min; }
    const ns = h[this.min >> 1], s0 = h[this.min + 2 >> 1] - ns - (m[this.found + 1] - 1), ff = m[this.found + 1];
    for (c = this.max; c !== this.min; c = w[c + 8 >> 2]) {
      const n1 = h[c >> 1]; if (n1 !== 1) { if (!(n1 & 1)) { const old = n1 >> 1, i = U2[old - 1]; if (i !== U2[old]) { const p = this.alloc(i + 1); if (!p) return this.restart(); const o = w[c + 4 >> 2]; m.copyWithin(p, o, o + old * UNIT); this.put(o, i); w[c + 4 >> 2] = p; } } const sf = h[c + 2 >> 1]; h[c + 2 >> 1] = sf + +(2 * n1 < ns) + 2 * (+(4 * n1 <= ns) & +(sf <= 8 * n1)); }
      else { const s = this.alloc(0); if (!s) return this.restart(); this.copy(s, c + 2); w[c + 4 >> 2] = s; m[s + 1] = m[s + 1] < 30 ? m[s + 1] << 1 : MAXF - 4; h[c + 2 >> 1] = m[s + 1] + this.esc + +(ns > 3); }
      const sf0 = h[c + 2 >> 1]; let cf = 2 * ff * (sf0 + 6); const sf = s0 + sf0; if (cf < 6 * sf) { cf = 1 + +(cf > sf) + +(cf >= 4 * sf); h[c + 2 >> 1] = sf0 + 3; } else { cf = 4 + +(cf >= 9 * sf) + +(cf >= 12 * sf) + +(cf >= 15 * sf); h[c + 2 >> 1] = sf0 + cf; }
      const s = w[c + 4 >> 2] + n1 * 6; this.setNext(s, succ); m[s] = sym; m[s + 1] = cf; h[c >> 1] = n1 + 1;
    }
    this.max = this.min = follow;
  }
  private rescale() {
    const { m, h, w } = this, c = this.min, st = w[c + 4 >> 2], t = new Uint8Array(6); let s = this.found; const lift = (a: number) => t.set(m.subarray(a, a + 6)); lift(s); m.copyWithin(st + 6, st, s); m.set(t, st); s = st;
    let esc = h[c + 2 >> 1] - m[s + 1]; const add = +(this.fall !== 0); m[s + 1] = m[s + 1] + 4 + add >> 1; let sum = m[s + 1], i = h[c >> 1] - 1;
    do { s += 6; esc -= m[s + 1]; m[s + 1] = m[s + 1] + add >> 1; sum += m[s + 1]; if (m[s + 1] > m[s - 5]) { lift(s); let q = s; do { m.copyWithin(q, q - 6, q); q -= 6; } while (q !== st && t[1] > m[q - 5]); m.set(t, q); } } while (--i);
    if (!m[s + 1]) {
      const n = h[c >> 1]; do { i++; s -= 6; } while (!m[s + 1]); esc += i; h[c >> 1] = n - i; if (h[c >> 1] === 1) { lift(st); do { t[1] -= t[1] >> 1; esc >>= 1; } while (esc > 1); this.put(st, U2[(n + 1 >> 1) - 1]); m.set(t, c + 2); this.found = c + 2; return; }
      const n0 = n + 1 >> 1, n1 = h[c >> 1] + 1 >> 1; if (n0 !== n1) { const i0 = U2[n0 - 1], i1 = U2[n1 - 1]; if (i0 !== i1) { if (this.free[i1]) { const p = this.pull(i1); m.copyWithin(p, st, st + n1 * UNIT); this.put(st, i0); w[c + 4 >> 2] = p; } else this.split(st, i0, i1); } }
    }
    h[c + 2 >> 1] = sum + esc - (esc >> 1); this.found = w[c + 4 >> 2];
  }
  private follow() { const c = this.next(this.found); if (!this.fall && c > this.text) this.min = this.max = c; else this.model(); }

  /** The next letter; -1 at the end mark. */
  decode(): number {
    const { m, h, w, mask, ps } = this; let c = this.min;
    if (h[c >> 1] !== 1) {
      let s = w[c + 4 >> 2]; const sf = h[c + 2 >> 1], count = this.threshold(sf); let hi = m[s + 1];
      if (count < hi) { this.take(0, hi); this.found = s; const sym = m[s]; this.won = +(2 * hi > sf); this.run += this.won; h[c + 2 >> 1] += 4; m[s + 1] += 4; if (m[s + 1] > MAXF) this.rescale(); this.follow(); return sym; }
      this.won = 0; let i = h[c >> 1] - 1; do { s += 6; hi += m[s + 1]; if (hi > count) { this.take(hi - m[s + 1], m[s + 1]); const sym = m[s]; m[s + 1] += 4; h[c + 2 >> 1] += 4; this.found = s; if (m[s + 1] > m[s - 5]) { this.swap(s, s - 6); this.found = s -= 6; if (m[s + 1] > MAXF) this.rescale(); } this.follow(); return sym; } } while (--i);
      if (count >= sf) throw new Error('damaged'); this.flag = HB[m[this.found]]; this.take(hi, sf - hi); mask.fill(1); for (i = h[c >> 1]; i--; s -= 6) mask[m[s]] = 0;
    } else {
      const s = c + 2; this.flag = HB[m[this.found]]; const at = (m[s + 1] - 1) * 64 + this.won + NS2BS[h[w[c + 8 >> 2] >> 1] - 1] + this.flag + 2 * HB[m[s]] + (this.run >> 26 & 32), p = this.bins[at]; let zero: boolean;
      if (this.rar) { zero = this.threshold(16384) < p; if (zero) this.take(0, p); else this.take(p, 16384 - p); } else { const x = (this.range >>> 14) * p; zero = this.code < x; if (zero) this.range = x; else { this.code = this.code - x >>> 0; this.range = this.range - x >>> 0; } this.norm(); }
      if (zero) { this.bins[at] = p + 128 - (p + 32 >> 7); this.found = s; const sym = m[s]; if (m[s + 1] < 128) m[s + 1]++; this.won = 1; this.run++; this.follow(); return sym; }
      this.bins[at] = p - (p + 32 >> 7); this.esc = ESC[this.bins[at] >> 10]; mask.fill(1); mask[m[s]] = 0; this.won = 0;
    }
    for (;;) {
      const masked = h[this.min >> 1]; do { this.fall++; if (!w[this.min + 8 >> 2]) return -1; this.min = w[this.min + 8 >> 2]; } while (h[this.min >> 1] === masked);
      c = this.min; let s = w[c + 4 >> 2], hi = 0, n = 0; const ns = h[c >> 1], left = ns - masked; if (left < 1) throw new Error('damaged'); for (let i = 0; i < ns && n < left; i++, s += 6) if (mask[m[s]]) { hi += m[s + 1]; ps[n++] = s; }
      let see = -1, esc = 1; if (ns !== 256) { see = NS2[left - 1] * 16 + +(left < h[w[c + 8 >> 2] >> 1] - ns) + 2 * +(h[c + 2 >> 1] < 11 * ns) + 4 * +(masked > left) + this.flag; const r = this.sum[see] >> this.shift[see]; this.sum[see] -= r; esc = r || 1; }
      const total = esc + hi, count = this.threshold(total);
      if (count < hi) { let i = 0, k = m[ps[0] + 1]; while (k <= count) k += m[ps[++i] + 1]; s = ps[i]; this.take(k - m[s + 1], m[s + 1]); if (see >= 0 && this.shift[see] < 7 && --this.cnt[see] === 0) { this.sum[see] <<= 1; this.cnt[see] = 3 << this.shift[see]++; } this.found = s; const sym = m[s]; h[c + 2 >> 1] += 4; m[s + 1] += 4; if (m[s + 1] > MAXF) this.rescale(); this.run = this.initRun; this.model(); return sym; }
      if (count >= total) throw new Error('damaged'); this.take(hi, total - hi); if (see >= 0) this.sum[see] += total; while (n) mask[m[ps[--n]]] = 0;
    }
  }
}
