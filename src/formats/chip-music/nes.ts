// Nintendo Entertainment System: its sound chip, the extra chips cartridges added, and the NSF player.
import { Reader } from '../../core/bytes.ts';
import { Cpu6502 } from './cpu-6502.ts';
import { Opll } from './opl.ts';
import { Ay, Out } from './psg.ts';
import { Stream, type Player, type Tune, type Voice } from './sound.ts';

const LEN = [10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14, 12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28, 32, 30], DUTY = [0x40, 0x60, 0x78, 0x9f];
const NOISE = [[4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068], [4, 8, 14, 30, 60, 88, 118, 148, 188, 236, 354, 472, 708, 944, 1890, 3778]], RATE = [[428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 84, 72, 54], [398, 354, 316, 298, 276, 236, 210, 198, 176, 148, 132, 118, 98, 78, 66, 50]];
const PULSE = Float32Array.from({ length: 31 }, (_, i) => i ? 95.88 / (8128 / i + 100) : 0), TND = Float32Array.from({ length: 203 }, (_, i) => i ? 163.67 / (24329 / i + 100) : 0);

export class Apu {
  t = 0; r = new Uint8Array(0x18); private o: Out; private on = 0; private last = 0; private lastR = 0; private pal: number; private clock: number; private read: (a: number) => number;
  private ch = Array.from({ length: 5 }, () => ({ k: 1, i: 0, len: 0, env: 0, e: 0, start: false, sw: 0, reload: false, lin: 0 })); private rng = 1; private fc = 7457; private fs = 0; private dmc = { at: 0, left: 0, buf: -1, sh: 0, bits: 8, lvl: 0, quiet: true }; irq = false; mask = 31; split: boolean;
  constructor(clock: number, o: Out, read: (a: number) => number, pal = false, split = false) { this.clock = clock; this.o = o; this.read = read; this.pal = pal ? 1 : 0; this.split = split; }
  private per(i: number) { return this.r[i * 4 + 2] | (this.r[i * 4 + 3] & 7) << 8; }
  private target(i: number) { const s = this.r[i * 4 + 1], p = this.per(i), d = p >> (s & 7); return s & 8 ? p - d - (i ? 0 : 1) : p + d; }
  private lvl(i: number) { const c = this.ch[i]; if (i < 2) return c.len && this.per(i) >= 8 && this.target(i) <= 2047 && DUTY[this.r[i * 4] >> 6] >> (7 - c.i) & 1 ? this.vol(i) : 0; if (i === 2) return c.i > 15 ? c.i - 16 : 15 - c.i; return i === 3 ? c.len && !(this.rng & 1) ? this.vol(3) : 0 : this.dmc.lvl; }
  private vol(i: number) { const v = this.r[i * 4]; return v & 16 ? v & 15 : this.ch[i].env; }
  status(t: number) { this.run(t); return this.ch.reduce((s, c, i) => s | ((i < 4 ? c.len : this.dmc.left) ? 1 << i : 0), 0); }
  write(t: number, a: number, v: number) {
    this.run(t); if (a > 0x17) return; this.r[a] = v; const i = a >> 2, c = this.ch[i];
    if (a < 16) { if ((a & 3) === 3) { if (this.on >> i & 1) c.len = LEN[v >> 3]; if (i < 2) c.i = 0; c.start = true; if (i === 2) c.reload = true; } if ((a & 3) === 1 && i < 2) c.reload = true; }
    else if (a === 0x11) this.dmc.lvl = v & 127; else if (a === 0x15) { this.on = v; for (let k = 0; k < 4; k++) if (!(v >> k & 1)) this.ch[k].len = 0; if (!(v & 16)) this.dmc.left = 0; else if (!this.dmc.left) this.kick(); } else if (a === 0x17) { this.fs = 0; this.fc = 7457; if (v & 128) this.tick(true, true); }
    this.level();
  }
  private kick() { this.dmc.at = 0xc000 | this.r[0x12] << 6; this.dmc.left = this.r[0x13] * 16 + 1; }
  private tick(q: boolean, h: boolean) {
    if (q) { for (const i of [0, 1, 3]) { const c = this.ch[i], v = this.r[i * 4]; if (c.start) { c.start = false; c.env = 15; c.e = v & 15; } else if (--c.e < 0) { c.e = v & 15; if (c.env) c.env--; else if (v & 32) c.env = 15; } } const t = this.ch[2]; if (t.reload) t.lin = this.r[8] & 127; else if (t.lin) t.lin--; if (!(this.r[8] & 128)) t.reload = false; }
    if (h) { for (let i = 0; i < 4; i++) { const c = this.ch[i]; if (c.len && !(this.r[i * 4] & (i === 2 ? 128 : 32))) c.len--; } for (let i = 0; i < 2; i++) { const c = this.ch[i], s = this.r[i * 4 + 1]; if (--c.sw < 0 || c.reload) { if (c.sw < 0 && s & 128 && s & 7 && this.per(i) >= 8) { const n = this.target(i); if (n <= 2047) { this.r[i * 4 + 2] = n & 255; this.r[i * 4 + 3] = this.r[i * 4 + 3] & 0xf8 | n >> 8; } } c.sw = s >> 4 & 7; c.reload = false; } } }
  }
  private c0 = 0; private c1 = 0; private c2 = 0; private c3 = 0;
  private level() { this.c0 = this.lvl(0); this.c1 = this.lvl(1); this.c2 = this.lvl(2); this.c3 = this.lvl(3); this.mix(); }
  private mix() {
    if (this.split && this.o.r) { const l = PULSE[this.c0 + this.c1], r = TND[3 * this.c2 + 2 * this.c3 + this.dmc.lvl], a = l * .75 + r * .5, b = l * .5 + r * .75; if (a !== this.last) this.o.l.add(this.t, a - this.last); if (b !== this.lastR) this.o.r.add(this.t, b - this.lastR); this.last = a; this.lastR = b; return; }
    const x = PULSE[(this.mask & 1 ? this.c0 : 0) + (this.mask & 2 ? this.c1 : 0)] + TND[3 * this.c2 + 2 * this.c3 + this.dmc.lvl]; if (x !== this.last) { this.o.l.add(this.t, x - this.last); this.o.r?.add(this.t, x - this.last); this.last = x; }
  }
  run(to: number) {
    const ch = this.ch, d = this.dmc; while (this.t < to) {
      let k = Math.min(to - this.t, this.fc); const tri = ch[2].len && ch[2].lin && this.per(2) > 1; for (let i = 0; i < 5; i++) { if (i === 2 && !tri || i < 2 && !ch[i].len) continue; if (ch[i].k < k) k = ch[i].k; } if (k < 1) k = 1; this.t += k; let m = false;
      for (let i = 0; i < 2; i++) if (ch[i].len && (ch[i].k -= k) <= 0) { ch[i].k = (this.per(i) + 1) * 2; ch[i].i = ch[i].i + 1 & 7; const v = this.lvl(i); if (i ? v !== this.c1 : v !== this.c0) { if (i) this.c1 = v; else this.c0 = v; m = true; } }
      if (tri && (ch[2].k -= k) <= 0) { ch[2].k = this.per(2) + 1; ch[2].i = ch[2].i + 1 & 31; this.c2 = this.lvl(2); m = true; }
      if ((ch[3].k -= k) <= 0) { const v = this.r[14]; ch[3].k = NOISE[this.pal][v & 15]; const b = this.rng; this.rng = b >> 1 | ((b ^ b >> (v & 128 ? 6 : 1)) & 1) << 14; const n = this.lvl(3); if (n !== this.c3) { this.c3 = n; m = true; } }
      if ((ch[4].k -= k) <= 0) {
        ch[4].k = RATE[this.pal][this.r[16] & 15]; if (!d.quiet) { const n = d.lvl + (d.sh & 1 ? 2 : -2); if (n >= 0 && n < 128) { d.lvl = n; m = true; } } d.sh >>= 1;
        if (--d.bits <= 0) { d.bits = 8; if (d.left) { d.sh = this.read(d.at); d.at = d.at === 0xffff ? 0x8000 : d.at + 1; d.quiet = false; if (!--d.left) { if (this.r[16] & 64) this.kick(); else if (this.r[16] & 128) this.irq = true; } } else d.quiet = true; }
      }
      if ((this.fc -= k) <= 0) { const five = this.r[0x17] & 128; this.fs++; if (five) { this.fc = this.fs === 3 ? 7458 * 2 : 7457; if (this.fs === 4) { this.tick(true, true); this.fs = 0; } else this.tick(true, this.fs === 2); } else { this.fc = 7457; this.tick(true, !(this.fs & 1)); this.fs &= 3; } this.level(); }
      if (m) this.mix();
    }
  }
  voices(): Voice[] { const ch = this.ch; return [{ f: this.clock / 16 / (this.per(0) + 1), v: ch[0].len && this.per(0) >= 8 ? this.vol(0) / 15 : 0 }, { f: this.clock / 16 / (this.per(1) + 1), v: ch[1].len && this.per(1) >= 8 ? this.vol(1) / 15 : 0 }, { f: this.clock / 32 / (this.per(2) + 1), v: ch[2].len && ch[2].lin ? .7 : 0 }, { f: 0, v: ch[3].len ? this.vol(3) / 15 : 0, noise: true }]; }
}

/* ---- Chips inside cartridges ---- */
class Vrc6 {
  t = 0; private r = new Uint8Array(12); private k = [1, 1, 1]; private i = [0, 0, 0]; private acc = 0; private last = 0; private o: Out; private clock: number; constructor(o: Out, clock: number) { this.o = o; this.clock = clock; }
  write(t: number, a: number, v: number) { this.run(t); this.r[(a >> 12) - 9 << 2 | a & 3] = v; this.level(); }
  private per(i: number) { return this.r[i * 4 + 1] | (this.r[i * 4 + 2] & 15) << 8; }
  private level() { let s = 0; for (let i = 0; i < 2; i++) { const c = this.r[i * 4]; if (this.r[i * 4 + 2] & 128 && (c & 128 || this.i[i] <= (c >> 4 & 7))) s += c & 15; } if (this.r[10] & 128) s += this.acc >> 3; const x = s * .0088; if (x !== this.last) { this.o.l.add(this.t, x - this.last); this.last = x; } }
  run(to: number) { while (this.t < to) { let k = to - this.t; for (let i = 0; i < 3; i++) if (this.r[i * 4 + 2] & 128 && this.k[i] < k) k = this.k[i]; this.t += k; for (let i = 0; i < 3; i++) if (this.r[i * 4 + 2] & 128 && (this.k[i] -= k) <= 0) { this.k[i] = this.per(i) + 1; if (i < 2) this.i[i] = this.i[i] + 1 & 15; else { this.i[2] = (this.i[2] + 1) % 14; if (!this.i[2]) this.acc = 0; else if (!(this.i[2] & 1)) this.acc = this.acc + (this.r[8] & 63) & 255; } } this.level(); } }
  voices(): Voice[] { return [0, 1, 2].map(i => ({ f: this.clock / (i < 2 ? 16 : 14) / (this.per(i) + 1), v: this.r[i * 4 + 2] & 128 ? i < 2 ? (this.r[i * 4] & 15) / 15 : (this.r[8] & 63) / 42 : 0 })); }
}
class N163 {
  t = 0; ram = new Uint8Array(128); private at = 0; private inc = false; private ph = new Float64Array(8); private last = 0; private o: Out; private clock: number; constructor(o: Out, clock: number) { this.o = o; this.clock = clock; }
  addr(v: number) { this.at = v & 127; this.inc = !!(v & 128); } data(t: number, v: number) { this.run(t); this.ram[this.at] = v; if (this.inc) this.at = this.at + 1 & 127; } peek() { const v = this.ram[this.at]; if (this.inc) this.at = this.at + 1 & 127; return v; }
  private get n() { return (this.ram[127] >> 4 & 7) + 1; }
  private f(c: number) { const b = 64 + c * 8, r = this.ram; return r[b] | r[b + 2] << 8 | (r[b + 4] & 3) << 16; }
  run(to: number) { const r = this.ram, n = this.n, D = 15 * n; while (this.t + D <= to) { this.t += D; let s = 0; for (let c = 8 - n; c < 8; c++) { const b = 64 + c * 8, len = 256 - (r[b + 4] & 0xfc), v = r[b + 7] & 15; if (!v) continue; const p = this.ph[c] = (this.ph[c] + this.f(c)) % (len * 65536), i = (p >> 16) + r[b + 6] & 255; s += ((i & 1 ? r[i >> 1] >> 4 : r[i >> 1] & 15) - 8) * v; } const x = s / n * .0045; if (x !== this.last) { this.o.l.add(this.t, x - this.last); this.last = x; } } if (to - this.t > 1e6) this.t = to; }
  voices(): Voice[] { const n = this.n, r = this.ram; return Array.from({ length: 8 }, (_, c) => ({ f: this.f(c) * this.clock / (15 * 65536 * n * (256 - (r[64 + c * 8 + 4] & 0xfc))), v: c >= 8 - n ? (r[64 + c * 8 + 7] & 15) / 15 : 0 })); }
}
class Fds {
  t = 0; private w = new Uint8Array(64); private m = new Uint8Array(64); private r = new Uint8Array(16); private ph = 0; private mp = 0; private mi = 0; private bias = 0; private vol = 0; private mod = 0; private vk = 1; private mk = 1; private last = 0; private o: Out; private clock: number; speed = 0xe8; constructor(o: Out, clock: number) { this.o = o; this.clock = clock; }
  peek(a: number) { return a >= 0x40 && a < 0x80 ? this.w[a - 0x40] : a === 0x90 ? this.vol | 0x40 : a === 0x92 ? this.mod | 0x40 : 0x40; }
  write(t: number, a: number, v: number) {
    this.run(t); if (a >= 0x40 && a < 0x80) { if (this.r[9] & 128) this.w[a - 0x40] = v & 63; return; } a -= 0x80; if (a < 0 || a > 10) return; this.r[a] = v; if (a === 0) { if (v & 128) this.vol = v & 63; this.vk = 8 * ((v & 63) + 1) * this.speed; } if (a === 4) { if (v & 128) this.mod = v & 63; this.mk = 8 * ((v & 63) + 1) * this.speed; } if (a === 5) this.bias = v << 25 >> 25; if (a === 7 && v & 128) this.mp = 0; if (a === 8 && this.r[7] & 128) { this.m[this.mi] = this.m[this.mi + 1 & 63] = v & 7; this.mi = this.mi + 2 & 63; } if (a === 10) this.speed = v || .01; if (a === 3 && v & 128) this.ph = 0;
  }
  private pitch() { const f = this.r[2] | (this.r[3] & 15) << 8; if (!this.mod) return f; let x = this.bias * this.mod, rem = x & 15; x >>= 4; if (rem > 0 && !(x & 128)) x += this.bias < 0 ? -1 : 2; while (x >= 192) x -= 256; while (x < -64) x += 256; x = f * x; rem = x & 63; x >>= 6; if (rem >= 32) x++; return Math.max(0, f + x); }
  run(to: number) {
    const D = 16; while (this.t + D <= to) {
      this.t += D; if (!(this.r[3] & 0xc0)) { if (!(this.r[0] & 128) && (this.vk -= D) <= 0) { this.vk += 8 * ((this.r[0] & 63) + 1) * this.speed; if (this.r[0] & 64) { if (this.vol < 32) this.vol++; } else if (this.vol) this.vol--; } if (!(this.r[4] & 128) && (this.mk -= D) <= 0) { this.mk += 8 * ((this.r[4] & 63) + 1) * this.speed; if (this.r[4] & 64) { if (this.mod < 32) this.mod++; } else if (this.mod) this.mod--; } }
      if (!(this.r[7] & 128)) { this.mp += (this.r[6] | (this.r[7] & 15) << 8) * D; while (this.mp >= 65536) { this.mp -= 65536; const s = this.m[this.mi]; this.mi = this.mi + 1 & 63; if (s === 4) this.bias = 0; else this.bias = this.bias + [0, 1, 2, 4, 0, -4, -2, -1][s] << 25 >> 25; } }
      if (!(this.r[3] & 128) && !(this.r[9] & 128)) this.ph = (this.ph + this.pitch() * D) % (64 * 65536); const x = this.r[3] & 128 ? 0 : (this.w[this.ph >> 16] - 32) * Math.min(32, this.vol) * [36, 24, 17, 14][this.r[9] & 3] / 36 * .000235; if (Math.abs(x - this.last) > 1e-7) { this.o.l.add(this.t, x - this.last); this.last = x; }
    }
  }
  voices(): Voice[] { return [{ f: (this.r[2] | (this.r[3] & 15) << 8) * this.clock / 65536 / 64, v: this.r[3] & 128 ? 0 : Math.min(32, this.vol) / 32 }]; }
}

interface Info { load: number; init: number; play: number; data: Uint8Array; banks: Uint8Array; ntsc: number; palRate: number; pal: number; chips: number }
class Nes extends Cpu6502 implements Player {
  private ram = new Uint8Array(0x800); private wram = new Uint8Array(0x8000); private rom: Uint8Array; private bank = new Int32Array(8); private f: Info; private apu: Apu; private o: Out; private xo: Out; private clock: number; private due = 0; private per: number; private busy = true; private end = 0; private vrc6?: Vrc6; private n163?: N163; private fds?: Fds; private ay?: Ay; private aySel = 0; private mmc5?: Apu; private vrc7?: Opll; private v7 = 0; private ex = new Uint8Array(0x400); private mul = [0, 0]; private bankFds: Uint8Array | null = null;
  constructor(f: Info, song: number) {
    super(); this.decimal = false; this.f = f; const pal = (f.pal & 3) === 1; this.clock = pal ? 1662607 : 1789773; this.per = this.clock * (pal ? f.palRate || 19997 : f.ntsc || 16639) / 1e6; if (this.per < 200) this.per = this.clock / 60;
    this.o = new Out(this.clock); this.xo = new Out(this.clock); this.apu = new Apu(this.clock, this.o, a => this.rd(a), pal); const c = f.chips; if (c & 1) this.vrc6 = new Vrc6(this.xo, this.clock); if (c & 2) this.vrc7 = new Opll(3579545, true); if (c & 4) this.fds = new Fds(this.xo, this.clock); if (c & 8) this.mmc5 = new Apu(this.clock, this.xo, () => 0, pal); if (c & 16) this.n163 = new N163(this.xo, this.clock); if (c & 32) this.ay = new Ay(this.xo, true, undefined, 16);
    const banked = f.banks.some(b => b), pad = banked ? f.load & 0xfff : Math.max(0, f.load - 0x8000); this.rom = new Uint8Array(Math.max(0x8000, Math.ceil((pad + f.data.length) / 4096) * 4096)); this.rom.set(f.data, pad); for (let i = 0; i < 8; i++) this.bank[i] = banked ? f.banks[i] : i;
    if (c & 4) { this.bankFds = new Uint8Array(0x10000); if (banked) for (let i = 0; i < 10; i++) { const b = i < 8 ? f.banks[i] : f.banks[i - 2]; this.bankFds.set(this.rom.subarray(b * 4096, b * 4096 + 4096), i < 8 ? 0x8000 + i * 4096 : 0x6000 + (i - 8) * 4096); } else this.bankFds.set(f.data.subarray(0, 0x10000 - f.load), f.load); this.fds!.write(0, 0x8a, 0xe8); } else if (!banked && f.load < 0x8000 && f.load >= 0x6000) { this.wram.set(f.data.subarray(0, Math.min(f.data.length, 0x8000 - f.load)), f.load - 0x6000); this.rom.fill(0); this.rom.set(f.data.subarray(0x8000 - f.load)); }
    for (let i = 0; i < 0x14; i++) this.wr(0x4000 + i, 0); this.wr(0x4015, 0); this.wr(0x4015, 15); this.wr(0x4017, 0x40); this.s = 0xff; this.a = song; this.x = pal ? 1 : 0; this.call(f.init, 0x5ff5); this.due = this.per;
  }
  rd(a: number) {
    if (a < 0x2000) return this.ram[a & 0x7ff]; if (a >= 0x6000 && this.bankFds) return this.bankFds[a]; if (a >= 0x8000) { const b = this.bank[a - 0x8000 >> 12] * 4096; return this.rom[(b + (a & 4095)) % this.rom.length]; } if (a >= 0x6000) return this.wram[a - 0x6000]; if (a === 0x4015) return this.apu.status(this.t); if (this.fds && a >= 0x4040 && a < 0x4093) { this.fds.run(this.t); return this.fds.peek(a - 0x4000); } if (this.n163 && a >= 0x4800 && a < 0x5000) return this.n163.peek(); if (this.mmc5) { if (a === 0x5205) return this.mul[0] * this.mul[1] & 255; if (a === 0x5206) return this.mul[0] * this.mul[1] >> 8; if (a >= 0x5c00) return this.ex[a & 0x3ff]; if (a === 0x5015) return this.mmc5.status(this.t); } return a === 0x5ff5 ? 0x60 : a >> 8;
  }
  wr(a: number, v: number) {
    if (a < 0x2000) { this.ram[a & 0x7ff] = v; return; } if (a >= 0x4000 && a < 0x4018) { this.apu.write(this.t, a - 0x4000, v); return; } if (a >= 0x5ff6 && a < 0x6000) { if (this.bankFds) { const k = a - 0x5ff0, src = v * 4096; if (src < this.rom.length) this.bankFds.set(this.rom.subarray(src, src + 4096), k * 4096); } else if (a >= 0x5ff8) this.bank[a - 0x5ff8] = v; return; }
    if (this.bankFds && a >= 0x6000 && a < 0xe000) this.bankFds[a] = v; if (this.fds && a >= 0x4040 && a < 0x4093) this.fds.write(this.t, a - 0x4000, v); if (a >= 0x6000 && a < 0x8000) this.wram[a - 0x6000] = v;
    if (this.vrc6 && a >= 0x9000 && a < 0xb003 && (a & 0xfff) < 3) this.vrc6.write(this.t, a, v); if (this.vrc7) { if (a === 0x9010) this.v7 = v; else if (a === 0x9030) { this.sync(this.t); this.vrc7.write(this.v7, v); } } if (this.n163) { if (a >= 0xf800) this.n163.addr(v); else if (a >= 0x4800 && a < 0x5000) this.n163.data(this.t, v); } if (this.ay) { if (a >= 0xc000 && a < 0xe000) this.aySel = v; else if (a >= 0xe000) this.ay.write(this.t, this.aySel, v); }
    if (this.mmc5) { if (a >= 0x5000 && a < 0x5008) this.mmc5.write(this.t, a - 0x5000, v); else if (a === 0x5010 || a === 0x5011) { if (a === 0x5011 && v) this.mmc5.write(this.t, 0x11, v >> 1); } else if (a === 0x5015) this.mmc5.write(this.t, 0x15, v & 3); else if (a === 0x5205 || a === 0x5206) this.mul[a & 1 ? 0 : 1] = v; else if (a >= 0x5c00 && a < 0x5ff6) this.ex[a & 0x3ff] = v; }
  }
  private vs = new Stream(49715.9); private vn = 0;
  private sync(t: number) { if (!this.vrc7) return; const want = Math.floor(t * 49715.9 / this.clock); while (this.vn < want) { const x = this.vrc7.next(); this.vs.push(x, x); this.vn++; } }
  run(l: Float32Array, r: Float32Array, n: number) {
    const to = this.end + n * this.clock / 44100; while (this.t < to) { if (this.busy) { const lim = Math.min(to, this.due > this.t ? this.due : to); while (this.t < lim && this.pc !== 0x5ff5 && !this.dead) this.step(); if (this.pc === 0x5ff5 || this.dead) { this.busy = false; } if (this.t < this.due) { if (!this.busy) this.t = Math.min(this.due, to); continue; } } if (this.t >= this.due) { this.due += this.per; if (!this.busy && !this.dead) { this.s = 0xff; this.call(this.f.play, 0x5ff5); this.busy = true; } else if (this.dead) this.t = Math.min(this.due, to); } else this.t = Math.min(this.due, to); }
    this.apu.run(to); for (const c of [this.vrc6, this.n163, this.fds, this.ay, this.mmc5]) c?.run(to); this.o.read(l, r, n); this.xo.read(l, r, n); if (this.vrc7) { this.sync(to); for (let k = this.vs.want(n); k > 0; k--) { const x = this.vrc7.next(); this.vs.push(x, x); this.vn++; } this.vs.read(l, r, n, .55); } this.end = to;
  }
  voices() { return [...this.apu.voices(), ...this.vrc6?.voices() ?? [], ...this.n163?.voices() ?? [], ...this.fds?.voices() ?? [], ...this.ay?.voices() ?? [], ...this.mmc5?.voices().slice(0, 2) ?? [], ...this.vrc7?.voices() ?? []]; }
}

const CHIPS = ['VRC6', 'VRC7', 'Famicom Disk System', 'MMC5', 'Namco 163', 'Sunsoft 5B'], text = (r: Reader, n: number) => { const s = r.text(n, 'windows-1252').trim(); return s === '<?>' || !s ? undefined : s; };
export function nsf(b: Uint8Array): Tune {
  const r = new Reader(b), f: Info = { load: 0x8000, init: 0x8000, play: 0x8000, data: b, banks: new Uint8Array(8), ntsc: 16639, palRate: 19997, pal: 0, chips: 0 }; let songs = 1, first = 0, title: string | undefined, artist: string | undefined, right: string | undefined, names: string[] = [], times: number[] = [], fades: number[] = [];
  if (r.str(4) === 'NESM') { r.seek(6); songs = r.u8(); first = r.u8() - 1; f.load = r.u16(); f.init = r.u16(); f.play = r.u16(); title = text(r, 32); artist = text(r, 32); right = text(r, 32); f.ntsc = r.u16(); f.banks = r.bytes(8).slice(); f.palRate = r.u16(); f.pal = r.u8(); f.chips = r.u8(); f.data = b.subarray(128); }
  else {
    let ok = false; while (r.left >= 8) { const n = r.u32(), id = r.str(4), at = r.pos; if (n > r.left) { if (id !== 'DATA') break; } const e = Math.min(b.length, at + n); if (id === 'INFO') { f.load = r.u16(); f.init = r.u16(); f.play = r.u16(); f.pal = r.u8(); f.chips = r.u8(); songs = r.u8() || 1; if (n > 9) first = r.u8(); ok = true; } else if (id === 'DATA') f.data = b.subarray(at, e); else if (id === 'BANK') f.banks.set(b.subarray(at, Math.min(e, at + 8))); else if (id === 'RATE') { f.ntsc = r.u16(); if (n > 3) f.palRate = r.u16(); } else if (id === 'auth') { const s = new TextDecoder().decode(b.subarray(at, e)).split('\0'); title = s[0] || undefined; artist = s[1] || undefined; right = s[2] || undefined; } else if (id === 'tlbl') names = new TextDecoder().decode(b.subarray(at, e)).split('\0'); else if (id === 'time') for (let p = at; p + 4 <= e; p += 4) times.push(r.v.getInt32(p, true)); else if (id === 'fade') for (let p = at; p + 4 <= e; p += 4) fades.push(r.v.getInt32(p, true)); else if (id === 'NEND') break; r.seek(e); } if (!ok || f.data === b) throw new Error('Not a complete tune');
  }
  if (!f.data.length || f.load < 0x5000 && !(f.chips & 4) || !songs) throw new Error('This tune is damaged');
  return { title, artist, facts: { Rights: right, 'Extra chip': CHIPS.filter((_, i) => f.chips >> i & 1).join(', ') || undefined }, songs, first: Math.max(0, Math.min(songs - 1, first)), names, length: s => times[s] > 0 ? times[s] / 1000 : undefined, fade: fades[0] > 0 ? fades[0] / 1000 : 0, play: s => new Nes(f, s), parts: ['Square 1', 'Square 2', 'Triangle', 'Noise'] };
}
