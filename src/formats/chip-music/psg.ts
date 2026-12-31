// Square wave, wavetable and noise chips. Every write carries its time in chip clocks; sound comes out as exact steps.
import { Blip, type Voice } from './sound.ts';

/** Two ears. In mono everything goes to l and r is not kept. */
export class Out {
  l: Blip; r: Blip | null; readonly clock: number;
  constructor(clock: number, stereo = false) { this.clock = clock; this.l = new Blip(clock); this.r = stereo ? new Blip(clock) : null; }
  read(l: Float32Array, r: Float32Array, n: number, g = 1) { if (this.r) { this.l.read(l, n, g); this.r.read(r, n, g); } else this.l.read(l, n, g, r); }
}

/* ---- AY-3-8910 and YM2149 ---- */
const AY = [0, .00999, .01445, .02106, .0307, .04555, .0645, .10736, .12659, .20499, .2922, .37284, .49253, .63532, .80558, 1], LVL_AY = Float32Array.from({ length: 32 }, (_, i) => AY[i >> 1]), LVL_YM = Float32Array.from({ length: 32 }, (_, i) => i < 1 ? 0 : 10 ** (-1.5 * (31 - i) / 20));
export class Ay {
  r = new Uint8Array(16); t = 0; private c = [1, 1, 1]; private q = [0, 0, 0]; private nc = 1; private rng = 1; private ec = 1; private ep = 0; private hold = false; private last = [0, 0, 0]; private o: Out; private lv: Float32Array; private pan: number[][]; private div: number; ym: boolean;
  constructor(o: Out, ym = false, pan = [[1, 1], [1, 1], [1, 1]], div = 8) { this.o = o; this.ym = ym; this.lv = ym ? LVL_YM : LVL_AY; this.pan = pan; this.div = div; this.r[7] = 0xff; }
  write(t: number, a: number, v: number) { this.run(t); a &= 15; this.r[a] = v; if (a === 13) { this.ep = 0; this.hold = false; this.ec = this.env(); } this.level(); }
  private tone(i: number) { return (this.r[i * 2] | (this.r[i * 2 + 1] & 15) << 8) || 1; } private env() { return ((this.r[11] | this.r[12] << 8) || 1) * (this.ym ? 1 : 2); }
  private vol() { const s = this.r[13]; let p = this.ep; if (p >= (this.ym ? 32 : 16)) { p = 0; } const n = this.ym ? 31 : 15; const up = this.hold ? (s & 8 ? !!(s & 4) !== !!(s & 2) : false) : !!(s & 4) !== this.flip; const x = this.hold ? (up ? n : 0) : up ? p : n - p; return this.ym ? x : x * 2 + 1; }
  private flip = false;
  private level() {
    const m = this.r[7], n = this.rng & 1; for (let i = 0; i < 3; i++) { const v = this.r[8 + i], on = (this.q[i] | m >> i & 1) & (n | m >> i + 3 & 1); const x = on ? this.lv[v & 16 ? this.vol() : (v & 15) ? (v & 15) * 2 + 1 : 0] : 0, d = x - this.last[i]; if (d) { this.last[i] = x; const p = this.pan[i]; this.o.l.add(this.t, d * p[0]); this.o.r?.add(this.t, d * p[1]); } }
  }
  run(to: number) {
    const D = this.div, r = this.r;
    while (this.t < to) {
      const k = Math.min(this.c[0], this.c[1], this.c[2], this.nc, this.ec), dt = k * D; if (this.t + dt > to) { const part = Math.floor((to - this.t) / D); if (part <= 0) return; this.t += part * D; this.c[0] -= part; this.c[1] -= part; this.c[2] -= part; this.nc -= part; this.ec -= part; return; }
      this.t += dt; let ch = false; for (let i = 0; i < 3; i++) if ((this.c[i] -= k) <= 0) { this.c[i] = this.tone(i); this.q[i] ^= 1; ch = true; }
      if ((this.nc -= k) <= 0) { this.nc = (r[6] & 31 || 1) * 2; this.rng = this.rng >> 1 | ((this.rng ^ this.rng >> 3) & 1) << 16; ch = true; }
      if ((this.ec -= k) <= 0) { this.ec = this.env(); if (!this.hold && ++this.ep >= (this.ym ? 32 : 16)) { const s = r[13]; this.ep = 0; if (!(s & 8)) this.hold = true; else if (s & 1) this.hold = true; else if (s & 2) this.flip = !this.flip; } ch = true; }
      if (ch) this.level();
    }
  }
  restart() { this.flip = false; }
  voices(): Voice[] {
    const m = this.r[7], out: Voice[] = []; for (let i = 0; i < 3; i++) { const v = this.r[8 + i], tone = !(m >> i & 1), noise = !(m >> i + 3 & 1), T = this.tone(i), E = (this.r[11] | this.r[12] << 8) || 1, buzz = v & 16 && (!tone || T < 8) && (this.r[13] & 8) && !(this.r[13] & 1), f = buzz ? this.o.clock / this.div / 32 / E * (this.r[13] & 2 ? .5 : 1) : this.o.clock / this.div / 2 / T; out.push({ f, v: v & 16 ? .8 : (v & 15) / 15 * (tone || noise ? 1 : 0), noise: noise && !tone && !buzz }); } return out;
  }
}
// Writing the shape register starts the envelope again, in its first direction.
const write = Ay.prototype.write; Ay.prototype.write = function (t, a, v) { if ((a & 15) === 13) { this.run(t); this.restart(); } write.call(this, t, a, v); };

/* ---- SN76489 and its relatives ---- */
const SN = Float32Array.from({ length: 16 }, (_, i) => i === 15 ? 0 : 10 ** (-i / 10));
export class Sn {
  t = 0; private p = [0, 0, 0, 0]; private v = [15, 15, 15, 15]; private c = [1, 1, 1, 1]; private q = [1, 1, 1, 0]; private l = [0, 0, 0, 0]; private rr = [0, 0, 0, 0]; private reg = 0; private rng: number; private o: Out; private pan = 0xff; private taps: number; private wide: number; private zero: number;
  constructor(o: Out, taps = 9, wide = 16, zero = 1) { this.o = o; this.taps = taps || 9; this.wide = wide || 16; this.zero = zero; this.rng = 1 << this.wide - 1; }
  stereo(t: number, v: number) { this.run(t); this.pan = v; this.level(); }
  write(t: number, b: number) {
    this.run(t); if (b & 0x80) this.reg = b >> 4 & 7; const c = this.reg >> 1;
    if (this.reg & 1) this.v[c] = b & 15; else if (c === 3) { this.p[3] = b & 7; this.rng = 1 << this.wide - 1; } else this.p[c] = b & 0x80 ? this.p[c] & 0x3f0 | b & 15 : this.p[c] & 15 | (b & 63) << 4;
    this.level();
  }
  private per(i: number): number { return i < 3 ? this.p[i] || this.zero : (this.p[3] & 3) === 3 ? this.per(2) : 16 << (this.p[3] & 3); }
  private level() { for (let i = 0; i < 4; i++) { const hi = i < 3 && this.per(i) < 5 ? .5 : i < 3 ? this.q[i] : this.rng & 1, x = hi * SN[this.v[i]], l = this.pan >> 4 + i & 1 ? x : 0, r = this.pan >> i & 1 ? x : 0; if (l !== this.l[i]) { this.o.l.add(this.t, l - this.l[i]); this.l[i] = l; } if (r !== this.rr[i]) { this.o.r?.add(this.t, r - this.rr[i]); this.rr[i] = r; } } }
  run(to: number) {
    while (this.t < to) {
      const k = Math.min(this.c[0], this.c[1], this.c[2], this.c[3]); if (this.t + k * 16 > to) { const part = Math.floor((to - this.t) / 16); if (part <= 0) return; for (let i = 0; i < 4; i++) this.c[i] -= part; this.t += part * 16; return; }
      this.t += k * 16; for (let i = 0; i < 4; i++) if ((this.c[i] -= k) <= 0) { this.c[i] = this.per(i); this.q[i] ^= 1; if (i === 3 && this.q[3]) { let f = this.rng & (this.p[3] & 4 ? this.taps : 1); f ^= f >> 8; f ^= f >> 4; f ^= f >> 2; f ^= f >> 1; this.rng = this.rng >> 1 | (f & 1) << this.wide - 1; } } this.level();
    }
  }
  voices(): Voice[] { return [0, 1, 2, 3].map(i => ({ f: i < 3 ? this.o.clock / 32 / this.per(i) : 0, v: this.per(i) < 5 && i < 3 ? 0 : 1 - this.v[i] / 15, noise: i === 3 })); }
}

/* ---- Konami SCC ---- */
export class Scc {
  t = 0; private wave = new Int8Array(160); private f = [0, 0, 0, 0, 0]; private v = [0, 0, 0, 0, 0]; private on = 0; private c = [1, 1, 1, 1, 1]; private p = [0, 0, 0, 0, 0]; private l = [0, 0, 0, 0, 0]; private o: Out; private plus: boolean;
  constructor(o: Out, plus = false) { this.o = o; this.plus = plus; }
  /** a as seen at 9800: waves, then frequencies, volumes, switch. */
  write(t: number, a: number, v: number) { this.run(t); a &= 255; if (a < 128) { this.wave[a] = v; if (a >= 96 && !this.plus) this.wave[a + 32] = v; } else if (a < 0xa0) { a &= 15; if (a < 10) { const i = a >> 1; this.f[i] = a & 1 ? this.f[i] & 255 | (v & 15) << 8 : this.f[i] & 0xf00 | v; } else if (a < 15) this.v[a - 10] = v & 15; else this.on = v; } this.level(); }
  waveAt(t: number, a: number, v: number) { this.run(t); if (a < 160) this.wave[a] = v; this.level(); }
  setFreq(t: number, a: number, v: number) { this.write(t, 0x80 + a, v); } setVol(t: number, a: number, v: number) { this.write(t, 0x8a + a, v); } key(t: number, v: number) { this.write(t, 0x8f, v); }
  peek(a: number) { return this.wave[a & 127] & 255; }
  private level() { for (let i = 0; i < 5; i++) { const x = this.on >> i & 1 ? this.wave[i * 32 + this.p[i]] * this.v[i] / 1920 : 0; if (x !== this.l[i]) { this.o.l.add(this.t, x - this.l[i]); this.o.r?.add(this.t, x - this.l[i]); this.l[i] = x; } } }
  run(to: number) { while (this.t < to) { const k = Math.min(...this.c); if (this.t + k > to) { const d = to - this.t; for (let i = 0; i < 5; i++) this.c[i] -= d; this.t = to; return; } this.t += k; for (let i = 0; i < 5; i++) if ((this.c[i] -= k) <= 0) { if (this.f[i] < 9) this.c[i] = 4096; else { this.c[i] = this.f[i] + 1; this.p[i] = this.p[i] + 1 & 31; } } this.level(); } }
  voices(): Voice[] { return this.f.map((f, i) => ({ f: this.o.clock / 32 / (f + 1), v: this.on >> i & 1 ? this.v[i] / 15 : 0 })); }
}

/* ---- PC Engine ---- */
const HU = Float32Array.from({ length: 32 }, (_, i) => i > 30 ? 0 : 10 ** (-1.5 * i / 20));
export class Huc {
  t = 0; private sel = 0; private bal = 0xff; private ch = Array.from({ length: 6 }, () => ({ f: 0, c: 0, b: 0xff, w: new Uint8Array(32), i: 0, n: 0, dda: 0, k: 1, nk: 1, rng: 1, l: 0, r: 0 })); private lfoF = 0; private lfoC = 0; private o: Out;
  constructor(o: Out) { this.o = o; }
  write(t: number, a: number, v: number) {
    this.run(t); const c = this.ch[this.sel]; a &= 15; if (a === 0) { this.sel = v & 7; return; } if (a === 1) this.bal = v; else if (a === 8) this.lfoF = v; else if (a === 9) this.lfoC = v; else if (c) {
      if (a === 2) c.f = c.f & 0xf00 | v; else if (a === 3) c.f = c.f & 255 | (v & 15) << 8; else if (a === 4) { if (c.c & 0x40 && !(v & 0x40)) c.i = 0; c.c = v; } else if (a === 5) c.b = v; else if (a === 6) { if (c.c & 0x40) c.dda = v & 31; else { c.w[c.i] = v & 31; c.i = c.i + 1 & 31; } } else if (a === 7) c.n = v;
    } this.level();
  }
  private level() {
    for (let i = 0; i < 6; i++) { const c = this.ch[i]; let l = 0, r = 0; if (c.c & 0x80 && !(i === 1 && this.lfoC & 3 && !(this.lfoC & 0x80))) { const s = (c.c & 0x40 ? c.dda : i > 3 && c.n & 0x80 ? (c.rng & 1 ? 31 : 0) : c.w[c.i]) - 16, v = 31 - (c.c & 31), at = (b: number, m: number) => { const x = v + (15 - b) * 2 + (15 - m) * 2; return x > 30 ? 0 : HU[x]; }; l = s / 16 * at(c.b >> 4, this.bal >> 4); r = s / 16 * at(c.b & 15, this.bal & 15); } if (l !== c.l) { this.o.l.add(this.t, l - c.l); c.l = l; } if (r !== c.r) { this.o.r?.add(this.t, r - c.r); c.r = r; } }
  }
  run(to: number) {
    while (this.t < to) {
      let k = to - this.t; for (let i = 0; i < 6; i++) { const c = this.ch[i]; if ((c.c & 0xc0) === 0x80) { if (c.k < k) k = c.k; if (i > 3 && c.n & 0x80 && c.nk < k) k = c.nk; } } this.t += k;
      for (let i = 0; i < 6; i++) { const c = this.ch[i]; if ((c.c & 0xc0) !== 0x80) continue; if (i > 3 && c.n & 0x80) { if ((c.nk -= k) <= 0) { c.nk = ((~c.n & 31) || .5) * 128; const b = c.rng; c.rng = b >> 1 | ((b ^ b >> 1 ^ b >> 11 ^ b >> 12 ^ b >> 17) & 1) << 17; } } if ((c.k -= k) <= 0) { let f = c.f || 4096; if (i === 0 && this.lfoC & 3 && !(this.lfoC & 0x80)) f = f + ((this.ch[1].w[this.ch[1].i] - 16) << ((this.lfoC & 3) - 1) * 2) & 4095 || 4096; if (i === 1 && this.lfoC & 3) f *= this.lfoF || 256; c.k = f; c.i = c.i + 1 & 31; } } this.level();
    }
  }
  voices(): Voice[] { return this.ch.map((c, i) => ({ f: this.o.clock / 32 / (c.f || 4096), v: c.c & 0x80 && !(c.c & 0x40) ? (c.c & 31) / 31 * Math.max(c.b >> 4, c.b & 15) / 15 : 0, noise: i > 3 && !!(c.n & 0x80) })); }
}

/* ---- Game Boy ---- */
const DUTY = [1, 0x81, 0x87, 0x7e];
export class Gb {
  t = 0; reg = new Uint8Array(0x30); private wave = this.reg.subarray(0x20); private on = false; private seq = 0; private st = 8192; private o: Out; private step = 8192;
  private ch = Array.from({ length: 4 }, () => ({ on: false, k: 1, i: 0, len: 0, v: 0, e: 0, rng: 0x7fff, l: 0, r: 0 })); private sw = 0; private swT = 0; private swOn = false; private wbuf = 0;
  constructor(o: Out, step = 8192) { this.o = o; this.step = step; }
  private freq(i: number) { return this.reg[i * 5 + 3] | (this.reg[i * 5 + 4] & 7) << 8; } private dac(i: number) { return i === 2 ? !!(this.reg[10] & 0x80) : !!(this.reg[i * 5 + 2] & 0xf8); }
  private per(i: number) { return i < 2 ? (2048 - this.freq(i)) * 4 : i === 2 ? (2048 - this.freq(2)) * 2 : ((this.reg[0x12] & 7) * 16 || 8) << (this.reg[0x12] >> 4); }
  read(t: number, a: number) { this.run(t); if (a === 0x16) return (this.on ? 0x80 : 0) | 0x70 | this.ch.reduce((s, c, i) => s | (c.on ? 1 << i : 0), 0); return this.reg[a]; }
  /** a counts from FF10. */
  write(t: number, a: number, v: number) {
    this.run(t); if (a >= 0x30 || a < 0) return; if (a >= 0x20) { this.reg[a] = v; return; } if (a === 0x16) { const on = !!(v & 0x80); if (!on) { this.reg.fill(0, 0, 0x16); this.ch.forEach(c => c.on = false); } this.on = on; this.level(); return; } if (!this.on && a < 0x16) return;
    this.reg[a] = v; const i = Math.floor(a / 5), k = a % 5, c = this.ch[i]; if (i < 4) {
      if (k === 1) c.len = i === 2 ? 256 - v : 64 - (v & 63); if (!this.dac(i)) c.on = false;
      if (k === 4 && v & 0x80) { c.on = this.dac(i); if (!c.len) c.len = i === 2 ? 256 : 64; c.k = this.per(i); if (i !== 2) { c.v = this.reg[i * 5 + 2] >> 4; c.e = this.reg[i * 5 + 2] & 7 || 8; } else c.i = 0; if (i === 3) c.rng = 0x7fff; if (i === 0) { this.sw = this.freq(0); const s = this.reg[0]; this.swT = s >> 4 & 7 || 8; this.swOn = !!(s & 0x77); if (s & 7) this.slide(false); } }
    } this.level();
  }
  private slide(set: boolean) { const s = this.reg[0], d = this.sw >> (s & 7), f = s & 8 ? this.sw - d : this.sw + d; if (f > 2047) this.ch[0].on = false; else if (set && s & 7) { this.sw = f; this.reg[3] = f & 255; this.reg[4] = this.reg[4] & 0xf8 | f >> 8; } }
  private level() {
    const nr50 = this.reg[0x14], nr51 = this.reg[0x15]; for (let i = 0; i < 4; i++) { const c = this.ch[i]; let x = 0; if (c.on) { if (i < 2) x = this.per(i) < 28 ? c.v * .5 : (DUTY[this.reg[i * 5 + 1] >> 6] >> (7 - c.i) & 1) * c.v; else if (i === 2) { const s = this.reg[12] >> 5 & 3; x = s ? (c.i & 1 ? this.wbuf & 15 : this.wbuf >> 4) >> s - 1 : 0; } else x = (~c.rng & 1) * c.v; x = this.dac(i) ? x / 7.5 - (this.dac(i) ? 0 : 0) : 0; }
      const l = nr51 >> 4 + i & 1 ? x * ((nr50 >> 4 & 7) + 1) / 8 : 0, r = nr51 >> i & 1 ? x * ((nr50 & 7) + 1) / 8 : 0; if (l !== c.l) { this.o.l.add(this.t, l - c.l); c.l = l; } if (r !== c.r) { this.o.r?.add(this.t, r - c.r); c.r = r; } }
  }
  run(to: number) {
    while (this.t < to) {
      let k = Math.min(to - this.t, this.st); for (const c of this.ch) if (c.on && c.k < k) k = c.k; this.t += k;
      for (let i = 0; i < 4; i++) { const c = this.ch[i]; if (!c.on || (c.k -= k) > 0) continue; c.k += Math.max(4, this.per(i)); if (i < 2) c.i = c.i + 1 & 7; else if (i === 2) { c.i = c.i + 1 & 31; this.wbuf = this.wave[c.i >> 1]; } else { const b = (c.rng ^ c.rng >> 1) & 1; c.rng = c.rng >> 1 | b << 14; if (this.reg[0x12] & 8) c.rng = c.rng & ~0x40 | b << 6; } }
      if ((this.st -= k) <= 0) { this.st += this.step; this.seq = this.seq + 1 & 7; if (!(this.seq & 1)) for (let i = 0; i < 4; i++) { const c = this.ch[i]; if (this.reg[i * 5 + 4] & 0x40 && c.len && !--c.len) c.on = false; }
        if ((this.seq & 3) === 2 && this.swOn && --this.swT <= 0) { this.swT = this.reg[0] >> 4 & 7 || 8; if (this.reg[0] & 0x70) { this.slide(true); this.slide(false); } }
        if (this.seq === 7) for (const i of [0, 1, 3]) { const c = this.ch[i], n = this.reg[i * 5 + 2]; if (n & 7 && --c.e <= 0) { c.e = n & 7; if (n & 8) { if (c.v < 15) c.v++; } else if (c.v > 0) c.v--; } } }
      this.level();
    }
  }
  voices(): Voice[] { const on = this.reg[0x15]; return this.ch.map((c, i) => ({ f: i === 2 ? this.o.clock / 32 / this.per(2) : this.o.clock / 8 / this.per(i), v: c.on && (on >> i | on >> i + 4) & 1 ? i === 2 ? [0, 1, .5, .25][this.reg[12] >> 5 & 3] : c.v / 15 : 0, noise: i === 3 })); }
}

/* ---- Atari POKEY ---- */
const poly = (n: number, tap: number) => { const len = (1 << n) - 1, b = new Uint8Array(len); let s = len; for (let i = 0; i < len; i++) { b[i] = s & 1; s = s >> 1 | ((s ^ s >> tap) & 1) << n - 1; } return b; };
const P4 = poly(4, 1), P5 = poly(5, 2), P9 = poly(9, 4), P17 = poly(17, 5);
export class Pokey {
  t = 0; private f = [0, 0, 0, 0]; private c = [0, 0, 0, 0]; private ctl = 0; sk = 3; private k = [1, 1, 1, 1]; private q = [0, 0, 0, 0]; private hp = [0, 0]; private l = [0, 0, 0, 0]; private b: Blip; private clock: number; irq = 0; ien = 0; private z = 0;
  constructor(b: Blip, clock: number) { this.b = b; this.clock = clock; }
  private per(i: number) {
    const a = this.ctl, base = a & 1 ? 114 : 28, two = i & 1 && a & (i === 1 ? 16 : 8), fast = i === 0 || i === 1 && two ? a & 64 : i === 2 || i === 3 && two ? a & 32 : 0;
    if (two) { const n = this.f[i] * 256 + this.f[i - 1]; return fast ? n + 7 : (n + 1) * base; } return fast ? this.f[i] + 4 : (this.f[i] + 1) * base;
  }
  read(t: number, a: number) { this.run(t); a &= 15; if (a === 10) return this.ctl & 128 ? P9[t % 511] * 255 & (t * 37 & 255) : (P17[t % 131071] | P17[(t + 1) % 131071] << 1 | P17[(t + 2) % 131071] << 2 | P17[(t + 3) % 131071] << 3 | P17[(t + 4) % 131071] << 4 | P17[(t + 5) % 131071] << 5 | P17[(t + 6) % 131071] << 6 | P17[(t + 7) % 131071] << 7); if (a === 14) return ~this.irq & 255; return 255; }
  write(t: number, a: number, v: number) { this.run(t); a &= 15; if (a < 8) { if (a & 1) this.c[a >> 1] = v; else this.f[a >> 1] = v; } else if (a === 8) this.ctl = v; else if (a === 9) { for (let i = 0; i < 4; i++) this.k[i] = this.per(i); } else if (a === 14) { this.ien = v; this.irq &= v; } else if (a === 15) this.sk = v; this.level(); }
  private level() { for (let i = 0; i < 4; i++) { const c = this.c[i], v = c & 15, q = c & 16 ? 1 : i < 2 && this.ctl & (i ? 2 : 4) ? this.q[i] ^ this.hp[i] : this.q[i], x = this.per(i) < 45 && !(c & 16) && (c & 0xa0) === 0xa0 ? v / 30 : q ? v / 15 : 0; if (x !== this.l[i]) { this.b.add(this.t, x - this.l[i]); this.l[i] = x; } } }
  run(to: number) {
    if (!(this.sk & 3)) { this.t = to; return; }
    while (this.t < to) {
      let k = to - this.t; for (let i = 0; i < 4; i++) if (this.k[i] < k) k = this.k[i]; this.t += k; const T = this.t;
      for (let i = 0; i < 4; i++) { if ((this.k[i] -= k) > 0) continue; this.k[i] = Math.max(1, this.per(i)); if (i === 0 && this.ctl & 16 || i === 2 && this.ctl & 8) continue;
        const c = this.c[i], at = T + i; if (c & 128 || P5[at % 31]) { if (c & 32) this.q[i] ^= 1; else this.q[i] = c & 64 ? P4[at % 15] : this.ctl & 128 ? P9[at % 511] : P17[at % 131071]; }
        if (i === 2) this.hp[0] = this.q[0]; if (i === 3) this.hp[1] = this.q[1]; if (i !== 2) { const bit = i === 3 ? 4 : 1 << i; if (this.ien & bit) this.irq |= bit; } }
      this.level();
    }
  }
  /** Clocks until a timer wants attention. */
  next() { let n = 1e9; if (this.ien & 1) n = Math.min(n, this.k[0]); if (this.ien & 2) n = Math.min(n, this.k[1]); if (this.ien & 4) n = Math.min(n, this.k[3]); return n; }
  voices(): Voice[] { return this.c.map((c, i) => { const mute = i === 0 && this.ctl & 16 || i === 2 && this.ctl & 8, tone = (c & 0x20) === 0x20, buzz = !(c & 0x20) && !!(c & 0x40); return { f: this.clock / 2 / this.per(i) / (buzz ? 7.5 : tone && !(c & 128) ? 15.5 : 1), v: mute || c & 16 ? 0 : (c & 15) / 15, noise: !tone && !buzz }; }); }
}
