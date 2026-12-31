// Yamaha's four-operator chips: YM2612, YM2203, YM2608, YM2610 and YM2151, with their sample channels.
import { Ay, Out } from './psg.ts';
import type { Voice } from './sound.ts';

const SINE = Uint16Array.from({ length: 512 }, (_, i) => Math.round(-Math.log2(Math.sin(((i & 256 ? i & 255 ^ 255 : i & 255) + .5) * Math.PI / 512)) * 256)), EXP = Int16Array.from({ length: 0x2000 }, (_, i) => Math.floor(8168 * 2 ** (-i / 256)));
const INC = [[0, 1, 0, 1, 0, 1, 0, 1], [0, 1, 0, 1, 1, 1, 0, 1], [0, 1, 1, 1, 0, 1, 1, 1], [0, 1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 2, 1, 1, 1, 2], [1, 2, 1, 2, 1, 2, 1, 2], [1, 2, 2, 2, 1, 2, 2, 2]];
const DT = [new Uint8Array(32), [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 8, 8, 8], [1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 8, 9, 10, 11, 12, 13, 14, 16, 16, 16, 16], [2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 20, 22, 22, 22, 22]];
class Op {
  dt = 0; mul = 1; tl = 127; ks = 0; ar = 0; d1 = 0; d2 = 0; rr = 1; sl = 0; am = 0; ssg = 0; ph = 0; inc = 0; kc = 0; lvl = 1023; st = 3; key = 0; inv = false; ra = 0; rd = 0; rs = 0; r4 = 0;
  rates() { const k = this.kc >> 3 - this.ks, f = (r: number) => r ? Math.min(63, 2 * r + k) : 0; this.ra = f(this.ar); this.rd = f(this.d1); this.rs = f(this.d2); this.r4 = Math.min(63, this.rr * 4 + 2 + k); }
  on() { if (this.key) return; this.key = 1; this.ph = 0; this.inv = (this.ssg & 12) === 12; this.st = 0; if (this.ra >= 62) { this.lvl = 0; this.st = this.sl ? 1 : 2; } }
  off() { if (!this.key) return; this.key = 0; if (this.st < 3 && this.ssg & 8 && this.inv) this.lvl = 512 - this.lvl & 1023; this.st = 3; }
  env(c: number) {
    const r = this.st === 0 ? this.ra : this.st === 1 ? this.rd : this.st === 2 ? this.rs : this.r4; if (r < 2) return; let n: number; if (r < 48) { const s = 11 - (r >> 2); if (c & (1 << s) - 1) return; n = INC[r & 3][c >> s & 7]; } else n = r > 59 ? 8 : INC[4 + (r & 3)][c & 7] << (r >> 2) - 12; if (!n) return;
    if (this.st === 0) { if (r < 62) this.lvl += ~this.lvl * n >> 4; if (this.lvl <= 0) { this.lvl = 0; this.st = this.sl ? 1 : 2; } return; }
    if (this.ssg & 8) { if (this.lvl < 512) this.lvl += n * 4; if (this.lvl >= 512 && this.st !== 3) { if (this.ssg & 1) { this.inv = !!(this.ssg & 4) !== !!(this.ssg & 2); if (!(this.inv)) this.lvl = 1023; else this.lvl = 512; this.st = 2; this.rs = 0; } else { if (this.ssg & 2) this.inv = !this.inv; else this.ph = 0; this.st = 0; if (this.ra >= 62) { this.lvl = 0; this.st = 1; } } return; } if (this.st === 3 && this.lvl >= 512) this.lvl = 1023; } else { this.lvl += n; if (this.lvl > 1023) this.lvl = 1023; }
    if (this.st === 1 && this.lvl >= this.sl) this.st = 2;
  }
  out(mod: number, am: number) { const p = (this.ph >> 10) + mod & 1023, l = (this.ssg & 8 && this.inv && this.st < 3 ? 512 - this.lvl & 1023 : this.lvl) + (this.tl << 3) + (this.am ? am : 0); if (l > 1023) return 0; const x = SINE[p & 511] + (l << 2); return p > 511 ? -EXP[x] : EXP[x]; }
}
class Fm { op = [new Op(), new Op(), new Op(), new Op()]; alg = 0; fb = 0; l = 1; r = 1; ams = 0; pms = 0; f = 0; b = 0; p1 = 0; p2 = 0; m = 0; kc = 0; kf = 0; x = 0; }
/** One channel, one sample. */
const voice = (c: Fm, am: number) => {
  const [a, b, d, e] = c.op, fb = c.fb ? c.p1 + c.p2 >> 10 - c.fb : 0, o1 = a.out(fb, am); c.p2 = c.p1; c.p1 = o1; const h = o1 >> 1; let x: number;
  switch (c.alg) {
    case 0: x = e.out(d.out(b.out(h, am) >> 1, am) >> 1, am); break; case 1: x = e.out(d.out(h + (b.out(0, am) >> 1), am) >> 1, am); break; case 2: x = e.out(h + (d.out(b.out(0, am) >> 1, am) >> 1), am); break; case 3: x = e.out((b.out(h, am) >> 1) + (d.out(0, am) >> 1), am); break;
    case 4: x = b.out(h, am) + e.out(d.out(0, am) >> 1, am); break; case 5: x = b.out(h, am) + d.out(h, am) + e.out(h, am); break; case 6: x = b.out(h, am) + d.out(0, am) + e.out(0, am); break; default: x = o1 + b.out(0, am) + d.out(0, am) + e.out(0, am);
  }
  return x > 8191 ? 8191 : x < -8192 ? -8192 : x;
};
const idle = (c: Fm) => c.op.every(o => o.lvl >= 1023 && o.st === 3), loud = (c: Fm) => { const car = c.alg < 4 ? [3] : c.alg === 4 ? [1, 3] : c.alg < 7 ? [1, 2, 3] : [0, 1, 2, 3]; let v = 0, m = 0; for (const i of car) { const o = c.op[i], x = o.key && o.st < 3 ? Math.max(0, 1 - (o.lvl + o.tl * 8) / 520) : 0; if (x > v) { v = x; m = o.mul; } } return [v, m]; };

const LFO = [108, 77, 71, 67, 62, 44, 8, 5], PM = [0, 3.4, 6.7, 10, 14, 20, 40, 80].map(c => 2 ** (c / 1200) - 1), SLOT = [0, 2, 1, 3];
export class Opn {
  ch: Fm[]; right = 0; rate: number; dac = -1; private cnt = 0; private e3 = 0; private lo = 0; private lp = 0; private lk = 0; private c3 = 0; private f3 = [0, 0, 0, 0]; private b3 = [0, 0, 0, 0]; private fh = [0, 0]; ssg: Ay | null = null; delta: DeltaT | null = null; private rhythm: AdpcmA | null = null; private clock: number; reg = new Uint8Array(512); kind: number; private am = 0; missed = false;
  /** kind: 2612, 2203, 2608 or 2610. ssg goes to its own output, in chip clocks. */
  constructor(kind: number, clock: number, ssgOut?: Out, roms?: { a?: Uint8Array; b?: Uint8Array }) {
    this.kind = kind; this.clock = clock; this.rate = clock / (kind === 2203 ? 72 : 144); this.ch = Array.from({ length: kind === 2203 ? 3 : 6 }, () => new Fm()); if (kind !== 2612 && ssgOut) this.ssg = new Ay(ssgOut, true, undefined, kind === 2203 ? 16 : 32);
    if (kind === 2608) this.delta = new DeltaT(this.rate, new Uint8Array(0x40000), true); if (kind === 2610) { this.delta = new DeltaT(this.rate, roms?.b ?? roms?.a ?? new Uint8Array(1), false); this.rhythm = new AdpcmA(roms?.a ?? new Uint8Array(1)); }
  }
  setRoms(a: Uint8Array, b?: Uint8Array) { if (this.rhythm) this.rhythm.rom = a; if (this.delta) this.delta.mem = b ?? a; }
  private tune(c: Fm, i: number) {
    for (let k = 0; k < 4; k++) { let f = c.f, b = c.b; if (i === 2 && this.c3 && k < 3) { const s = [1, 2, 0][k]; f = this.f3[s]; b = this.b3[s]; } const o = c.op[k], n4 = f >> 10 & 1, kc = b << 2 | n4 << 1 | (n4 ? (f & 0x380 ? 1 : 0) : (f & 0x380) === 0x380 ? 1 : 0); let x = (f << b) >> 1; const d = DT[o.dt & 3][kc]; x += o.dt & 4 ? -d : d; o.kc = kc; o.inc = (x & 0x1ffff) * o.mul; o.rates(); }
  }
  write(t: number, port: number, a: number, v: number) {
    const A = a | port << 8; this.reg[A] = v; if (!port && a < 16) { this.ssg?.write(t, a, v); return; }
    if (a < 0x30) {
      if (this.kind === 2608 && port && a < 0x11) { this.delta!.write(a, v); return; } if (this.kind === 2608 && !port && a === 0x10 && v & 63 && !(v & 128)) this.missed = true;
      if (this.kind === 2610) { if (!port && a >= 0x10 && a < 0x1c) { this.delta!.write(a - 0x10, v); return; } if (port) { this.rhythm!.write(a, v); return; } } if (port) return;
      if (a === 0x22) { this.lo = v & 8 ? LFO[v & 7] : 0; if (!this.lo) this.lp = this.am = 0; } else if (a === 0x27) { this.c3 = v >> 6 & 3; if (this.ch[2]) this.tune(this.ch[2], 2); } else if (a === 0x28) { const c = this.ch[(v & 3) + (v & 4 && this.ch.length > 3 ? 3 : 0)]; if ((v & 3) < 3 && c) for (let k = 0; k < 4; k++) v >> 4 + k & 1 ? c.op[k].on() : c.op[k].off(); } else if (this.kind === 2612) { if (a === 0x2a) { if (this.dac >= 0) this.dac = v; this.dv = v; } else if (a === 0x2b) this.dac = v & 128 ? this.dv : -1; } return;
    }
    const i = a & 3; if (i === 3) return; const n = i + port * 3, c = this.ch[n]; if (!c) return;
    if (a < 0xa0) { const o = c.op[SLOT[a >> 2 & 3]]; switch (a >> 4) { case 3: o.dt = v >> 4 & 7; o.mul = (v & 15) * 2 || 1; this.tune(c, n); break; case 4: o.tl = v & 127; break; case 5: o.ks = v >> 6; o.ar = v & 31; o.rates(); break; case 6: o.am = v >> 7; o.d1 = v & 31; o.rates(); break; case 7: o.d2 = v & 31; o.rates(); break; case 8: o.sl = (v >> 4 === 15 ? 31 : v >> 4) << 5; o.rr = v & 15; o.rates(); break; case 9: o.ssg = v & 15; } return; }
    const g = a >> 2 & 3; if (a < 0xb0) { if (g === 1) this.fh[0] = v; else if (g === 0) { c.f = v | (this.fh[0] & 7) << 8; c.b = this.fh[0] >> 3 & 7; this.tune(c, n); } else if (port) return; else if (g === 3) this.fh[1] = v; else { this.f3[i] = v | (this.fh[1] & 7) << 8; this.b3[i] = this.fh[1] >> 3 & 7; this.tune(this.ch[2], 2); } }
    else if (g === 0) { c.alg = v & 7; c.fb = v >> 3 & 7; } else if (g === 1) { c.l = v >> 7; c.r = v >> 6 & 1; c.ams = v >> 4 & 3; c.pms = v & 7; if (this.kind === 2203) c.l = c.r = 1; }
  }
  private dv = 128;
  next(): number {
    let l = 0, r = 0; if (this.lo && ++this.lk >= this.lo) { this.lk = 0; this.lp = this.lp + 1 & 127; this.am = (this.lp < 64 ? this.lp : 127 - this.lp) * 2; } const e = ++this.e3 >= 3; if (e) { this.e3 = 0; this.cnt++; }
    for (let i = 0; i < this.ch.length; i++) {
      const c = this.ch[i]; if (i === 5 && this.dac >= 0) { const x = (this.dac - 128) * 64; if (c.l) l += x; if (c.r) r += x; continue; } if (idle(c)) { c.p1 = c.p2 = 0; continue; }
      const x = voice(c, c.ams ? this.am >> [8, 3, 1, 0][c.ams] : 0); if (c.l) l += x; if (c.r) r += x; let k = 0; if (c.pms && this.lo) { const s = this.lp >> 2, t = s & 8 ? 7 - (s & 7) : s & 7; k = PM[c.pms] * t / 7 * (s & 16 ? -1 : 1); }
      for (const o of c.op) { o.ph = o.ph + (k ? Math.round(o.inc * (1 + k)) >> 1 : o.inc >> 1) & 0xfffff; if (e) o.env(this.cnt); }
    }
    if (this.delta) { const x = this.delta.next(); if (this.delta.l) l += x; if (this.delta.r) r += x; } if (this.rhythm) { this.rhythm.tick(); l += this.rhythm.l; r += this.rhythm.r; }
    this.right = r / 32768; return l / 32768;
  }
  voices(): Voice[] { const v: Voice[] = this.ch.map((c, i) => { const [k, m] = loud(c); return { f: i === 5 && this.dac >= 0 ? 0 : (c.f << c.b) * m / 4 * this.rate / 0x100000 * (m > 1 ? 1 : 1), v: i === 5 && this.dac >= 0 ? 0 : k }; }); if (this.ssg) v.push(...this.ssg.voices()); if (this.rhythm) v.push({ f: 0, v: this.rhythm.on ? .7 : 0, noise: true }); return v; }
}

/** The sample channel of the OPNA, OPNB and MSX-AUDIO. */
export class DeltaT {
  mem: Uint8Array; l = 1; r = 1; private rate: number; private reg = new Uint8Array(17); private ram: boolean; private at = 0; private end = 0; private beg = 0; private on = false; private pos = 0; private x = 0; private d = 127; private was = 0; private w = 0; shift = 2;
  constructor(rate: number, mem: Uint8Array, ram: boolean) { this.rate = rate; this.mem = mem; this.ram = ram; }
  write(a: number, v: number) {
    const R = this.reg; R[a] = v; const u = this.ram ? (R[1] & 3 ? 5 : 2) : 8; if (a === 0) { if (v & 1) this.on = false; if (v & 128) { this.beg = (R[2] | R[3] << 8) << u; this.end = ((R[4] | R[5] << 8) + 1 << u) - 1; if (v & 0x40 && this.ram) return; this.on = true; this.at = this.beg * 2; this.x = this.was = 0; this.d = 127; this.pos = 0; } else this.on = false; if (v & 0x60) this.w = (R[2] | R[3] << 8) << u; }
    else if (a === 1) { this.l = v >> 7; this.r = v >> 6 & 1; } else if (a === 2 || a === 3) this.w = (R[2] | R[3] << 8) << u; else if (a === 8 && this.ram && (R[0] & 0x60) === 0x60) { if (this.w < this.mem.length) this.mem[this.w] = v; this.w++; }
  }
  next() {
    if (!this.on) return 0; const R = this.reg, n = R[9] | R[10] << 8; this.pos += n; while (this.pos >= 65536) { this.pos -= 65536; const b = this.at >> 1; if (b > this.end || b >= this.mem.length) { if (R[0] & 16) { this.at = this.beg * 2; this.x = 0; this.d = 127; } else { this.on = false; return 0; } } const c = this.mem[this.at >> 1] >> (this.at & 1 ? 0 : 4) & 15; this.at++; this.was = this.x; const k = c & 7; this.x = Math.max(-32768, Math.min(32767, this.x + (c & 8 ? -1 : 1) * ((2 * k + 1) * this.d >> 3))); this.d = Math.max(127, Math.min(24576, this.d * [57, 57, 57, 57, 77, 102, 128, 153][k] >> 6)); }
    return (this.was + (this.x - this.was) * this.pos / 65536) * R[11] / 256 / 2;
  }
}
const STEP = Array.from({ length: 49 }, (_, i) => Math.floor(16 * 1.1 ** i)), ADJ = [-1, -1, -1, -1, 2, 5, 7, 9];
class AdpcmA {
  rom: Uint8Array; l = 0; r = 0; on = 0; private g = 0; private R = new Uint8Array(256); private k = 0; private c = Array.from({ length: 6 }, () => ({ at: 0, end: 0, x: 0, s: 0 })); constructor(rom: Uint8Array) { this.rom = rom; }
  write(a: number, v: number) { this.R[a] = v; if (a === 0) for (let i = 0; i < 6; i++) if (v >> i & 1) { if (v & 128) this.on &= ~(1 << i); else { const c = this.c[i], R = this.R; c.at = (R[0x10 + i] | R[0x18 + i] << 8) << 9; c.end = (R[0x20 + i] | R[0x28 + i] << 8) + 1 << 9; c.x = c.s = 0; this.on |= 1 << i; } } if (a === 1) this.g = v & 63; }
  tick() {
    if (++this.k < 3) return; this.k = 0; this.l = this.r = 0; for (let i = 0; i < 6; i++) if (this.on >> i & 1) { const c = this.c[i]; if (c.at >= c.end || c.at >> 1 >= this.rom.length) { this.on &= ~(1 << i); continue; } const n = this.rom[c.at >> 1] >> (c.at & 1 ? 0 : 4) & 15, s = STEP[c.s]; c.at++; c.x += (n & 8 ? -1 : 1) * ((2 * (n & 7) + 1) * s >> 3); c.x = c.x << 20 >> 20; c.s = Math.max(0, Math.min(48, c.s + ADJ[n & 7])); const p = this.R[8 + i], y = c.x * 4 * 10 ** (-.75 * ((p & 31 ^ 31) + (this.g ^ 63)) / 20); if (p & 128) this.l += y; if (p & 64) this.r += y; }
  }
}

const NOTE = [0, 1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 12], DT2 = [0, 600, 781, 950], PMS = [0, 5, 10, 20, 50, 100, 400, 700], MS = [0, 2, 1, 3];
/** YM2151, the voice of arcade boards and the X68000. */
export class Opm {
  ch = Array.from({ length: 8 }, () => new Fm()); right = 0; rate: number; private e3 = 0; private cnt = 0; private noise = 1; private nk = 0; private nr = 0; private ph = 0; private lf = 0; private amd = 0; private pmd = 0; private wave = 0; private am = 0; private pm = 0; private lk = 0; private rnd = 0; private clock: number; timer = 0;
  constructor(clock: number) { this.clock = clock; this.rate = clock / 64; }
  private tune(c: Fm) { const kc = c.kc, base = ((kc >> 4) - 4) * 12 + NOTE[kc & 15] - 8 + c.kf / 64; for (const o of c.op) { const x = 440 * 2 ** ((base + DT2[o.ssg] / 100) / 12) * 0x100000 / 55930.39, d = DT[o.dt & 3][kc >> 2]; o.kc = kc >> 2; o.inc = Math.max(0, Math.round(x) + (o.dt & 4 ? -d : d)) * o.mul; o.rates(); } }
  write(a: number, v: number) {
    if (a < 0x20) { if (a === 8) { const c = this.ch[v & 7]; [3, 5, 4, 6].forEach((b, k) => v >> b & 1 ? this.on(c.op[k]) : c.op[k].off()); } else if (a === 0xf) this.nr = v; else if (a === 0x18) this.lf = (16 + (v & 15)) * 2 ** (v >> 4) * 64 / 2 ** 36 * 1; else if (a === 0x19) { if (v & 128) this.pmd = v & 127; else this.amd = v & 127; } else if (a === 0x1b) this.wave = v & 3; else if (a === 1 && v & 2) this.ph = 0; return; }
    const c = this.ch[a & 7]; if (a < 0x40) { switch (a >> 3 & 3) { case 0: c.l = v >> 6 & 1; c.r = v >> 7; c.fb = v >> 3 & 7; c.alg = v & 7; break; case 1: c.kc = v & 127; this.tune(c); break; case 2: c.kf = v >> 2; this.tune(c); break; default: c.pms = v >> 4 & 7; c.ams = v & 3; } return; }
    const o = c.op[MS[a >> 3 & 3]]; switch (a >> 5) { case 2: o.dt = v >> 4 & 7; o.mul = (v & 15) * 2 || 1; this.tune(c); break; case 3: o.tl = v & 127; break; case 4: o.ks = v >> 6; o.ar = v & 31; o.rates(); break; case 5: o.am = v >> 7; o.d1 = v & 31; o.rates(); break; case 6: o.ssg = v >> 6; o.d2 = v & 31; this.tune(c); break; default: o.sl = (v >> 4 === 15 ? 31 : v >> 4) << 5; o.rr = v & 15; o.rates(); }
  }
  private on(o: Op) { const s = o.ssg; o.ssg = 0; o.on(); o.ssg = s; }
  next(): number {
    let l = 0, r = 0; const e = ++this.e3 >= 3; if (e) { this.e3 = 0; this.cnt++; } this.ph += this.lf; if (this.ph >= 1) { this.ph -= 1; this.rnd = Math.random(); } if (++this.lk > 15) { this.lk = 0; const p = this.ph, w = this.wave; this.am = (w === 0 ? 1 - p : w === 1 ? p < .5 ? 1 : 0 : w === 2 ? p < .5 ? 1 - 2 * p : 2 * p - 1 : this.rnd) * this.amd; this.pm = (w === 0 ? p < .5 ? 2 * p : 2 * p - 2 : w === 1 ? p < .5 ? 1 : -1 : w === 2 ? p < .25 ? 4 * p : p < .75 ? 2 - 4 * p : 4 * p - 4 : this.rnd * 2 - 1) * this.pmd / 127; }
    if (this.nr & 128 && ++this.nk >= 32 - (this.nr & 31)) { this.nk = 0; this.noise = this.noise >> 1 | ((this.noise ^ this.noise >> 3) & 1) << 16; }
    for (let i = 0; i < 8; i++) {
      const c = this.ch[i]; if (idle(c)) { c.p1 = c.p2 = 0; continue; } let x: number; const am = c.ams ? this.am * 2 ** c.ams : 0; if (i === 7 && this.nr & 128) { const o = c.op[3], t = o.tl; o.tl = 127; const y = c.alg < 4 ? 0 : voice(c, am); o.tl = t; const g = Math.max(0, 1023 - (o.lvl + (o.tl << 3))) * 4; x = y + (this.noise & 1 ? g : -g); } else x = voice(c, am | 0);
      if (c.l) l += x; if (c.r) r += x; const k = c.pms && this.pmd ? 2 ** (PMS[c.pms] * this.pm / 1200) : 0; for (const o of c.op) { const s = o.ssg; o.ph = o.ph + (k ? o.inc * k >> 1 : o.inc >> 1) & 0xfffff; if (e) { o.ssg = 0; o.env(this.cnt); o.ssg = s; } }
    }
    this.right = r / 32768; return l / 32768;
  }
  voices(): Voice[] { return this.ch.map((c, i) => { const [v, m] = loud(c); return { f: 440 * 2 ** ((((c.kc >> 4) - 4) * 12 + NOTE[c.kc & 15] - 8) / 12) * m / 2 * this.clock / 3579545, v, noise: i === 7 && !!(this.nr & 128) }; }); }
}
