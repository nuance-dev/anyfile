// Yamaha OPL, OPL2, OPL3 and OPLL, one sample at a time at the chip's own rate.
import type { Voice } from './sound.ts';

const SINE = Uint16Array.from({ length: 256 }, (_, i) => Math.round(-Math.log2(Math.sin((i + .5) * Math.PI / 512)) * 256)), EXP = Int16Array.from({ length: 0x3000 }, (_, i) => Math.floor(4084 * 2 ** (-i / 256)));
const INC = [[0, 1, 0, 1, 0, 1, 0, 1], [0, 1, 0, 1, 1, 1, 0, 1], [0, 1, 1, 1, 0, 1, 1, 1], [0, 1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 2, 1, 1, 1, 2], [1, 2, 1, 2, 1, 2, 1, 2], [1, 2, 2, 2, 1, 2, 2, 2]];
const KSL = [0, 32, 40, 45, 48, 51, 53, 55, 56, 58, 59, 60, 61, 62, 63, 64], KSH = [8, 1, 2, 0], MUL = [1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 20, 24, 24, 30, 30];

class Op {
  am = 0; vib = 0; hold = 0; ksr = 0; mul = 1; ksl = 0; tl = 63; ar = 0; dr = 0; sl = 0; rr = 0; ws = 0; off = -1;
  ph = 0; lvl = 511; st = 3; out = 0; prev = 0; key = 0; ks = 0; kslv = 0; inc = 0;
  /** 0 attack, 1 decay, 2 sustain, 3 release */
  on(bit: number) { if (!this.key) { this.ph = 0; this.st = 0; if (this.ar && this.ar * 4 + this.ks >= 60) { this.lvl = 0; this.st = 1; } } this.key |= bit; }
  release(bit: number) { if (this.key) { this.key &= ~bit; if (!this.key) this.st = 3; } }
  env(clk: number) {
    let r = this.st === 0 ? this.ar : this.st === 1 ? this.dr : this.st === 2 ? (this.hold ? 0 : this.rr) : this.off >= 0 ? this.off : this.rr; if (!r) return; r = Math.min(63, r * 4 + this.ks); const hi = r >> 2, lo = r & 3; let n: number;
    if (hi < 12) { const s = 12 - hi; if (clk & (1 << s) - 1) return; n = INC[lo][clk >> s & 7]; } else n = hi === 15 ? 4 : INC[4 + lo][clk & 7] << hi - 12; if (!n) return;
    if (this.st === 0) { if (hi === 15) this.lvl = 0; else this.lvl += ~this.lvl * n >> 3; if (this.lvl <= 0) { this.lvl = 0; this.st = 1; } } else { this.lvl += n; if (this.lvl > 511) this.lvl = 511; if (this.st === 1 && this.lvl >= this.sl) this.st = 2; }
  }
  wave(p: number, trem: number) {
    p &= 1023; let neg = false, a: number; const q = p & 255, e = this.lvl + (this.tl << 2) + this.kslv + (this.am ? trem : 0);
    switch (this.ws) {
      case 0: a = SINE[p & 256 ? q ^ 255 : q]; neg = p > 511; break; case 1: if (p > 511) return 0; a = SINE[p & 256 ? q ^ 255 : q]; break; case 2: a = SINE[p & 256 ? q ^ 255 : q]; break; case 3: if (p & 256) return 0; a = SINE[q]; break;
      case 4: if (p > 511) return 0; a = SINE[p & 128 ? (p ^ 255) << 1 & 255 : p << 1 & 255]; neg = (p & 256) !== 0; break; case 5: if (p > 511) return 0; a = SINE[p & 128 ? (p ^ 255) << 1 & 255 : p << 1 & 255]; break; case 6: a = 0; neg = p > 511; break; default: neg = p > 511; a = (neg ? p & 511 ^ 511 : p) << 3;
    }
    a += e << 3; if (a >= 0x3000) return 0; return neg ? -EXP[a] : EXP[a];
  }
}
class Ch { f = 0; b = 0; fb = 0; alg = 0; l = 1; r = 1; key = 0; four = 0; }

export class Opl {
  ops = Array.from({ length: 36 }, () => new Op()); ch = Array.from({ length: 18 }, () => new Ch()); right = 0; protected clk = 0; private noise = 1; private tp = 0; private trem = 0; protected bd = 0; private nts = 0; protected n: number; wide = false; reg = new Uint8Array(512); private rhy = [0, 0, 0, 0, 0]; private vibs = 0;
  /** three: OPL3 with eighteen channels and two ears. */
  constructor(three = false) { this.n = three ? 18 : 9; if (three) this.ch.forEach(c => { c.l = c.r = 1; }); }
  static readonly rate = 49715.9;
  private slot(a: number) { const k = a & 31; if (k > 0x15 || (k & 7) > 5) return -1; const g = k >> 3, i = k & 7; return (g * 3 + i % 3) * 2 + (i > 2 ? 1 : 0); }
  write(a: number, v: number) {
    this.reg[a & 511] = v; const hi = a >> 8 & 1, k = a & 255; if (hi && this.n < 18) return;
    if (k < 0x20) { if (hi && k === 5) this.wide = !!(v & 1); else if (hi && k === 4) for (let i = 0; i < 6; i++) this.ch[i % 3 + (i > 2 ? 9 : 0)].four = v >> i & 1; else if (!hi && k === 8) { this.nts = v >> 6 & 1; } return; }
    const g = k & 0xe0;
    if (g === 0xa0 || g === 0xc0) {
      if (k === 0xbd) { if (hi) return; this.bd = v; const p = this.ops, on = v & 32; ([[12, 16], [13, 16], [15, 8], [16, 4], [17, 2], [14, 1]] as const).forEach(([o, m]) => on && v & m ? p[o].on(2) : p[o].release(2)); return; }
      const i = (k & 15) + hi * 9; if ((k & 15) > 8) return; const c = this.ch[i];
      if (k < 0xb0) { c.f = c.f & 0x300 | v; this.tune(i); } else if (k < 0xc0) { c.f = c.f & 255 | (v & 3) << 8; c.b = v >> 2 & 7; this.tune(i); this.keys(i, v >> 5 & 1); } else if (k < 0xd0) { c.fb = v >> 1 & 7; c.alg = v & 1; if (this.wide) { c.l = v >> 4 & 1; c.r = v >> 5 & 1; } else c.l = c.r = 1; } return;
    }
    const s = this.slot(k); if (s < 0) return; const o = this.ops[s + hi * 18];
    if (g === 0x20) { o.am = v >> 7; o.vib = v >> 6 & 1; o.hold = v >> 5 & 1; o.ksr = v >> 4 & 1; o.mul = MUL[v & 15]; this.tune((s >> 1) + hi * 9); } else if (g === 0x40) { o.ksl = v >> 6; o.tl = v & 63; this.tune((s >> 1) + hi * 9); } else if (g === 0x60) { o.ar = v >> 4; o.dr = v & 15; } else if (g === 0x80) { o.sl = (v >> 4 === 15 ? 31 : v >> 4) << 4; o.rr = v & 15; } else o.ws = this.wide ? v & 7 : v & 3;
  }
  protected keys(i: number, on: number) { const c = this.ch[i]; c.key = on; const o = this.ops; if (this.wide && i % 9 >= 3 && i % 9 < 6 && this.ch[i - 3].four) return; const go = (k: number) => { for (const x of [o[k * 2], o[k * 2 + 1]]) on ? x.on(1) : x.release(1); }; go(i); if (this.wide && c.four && i % 9 < 3) go(i + 3); }
  tune(i: number, own = true) {
    const c = this.ch[i]; if (own && this.wide && i % 9 < 3 && c.four) { const d = this.ch[i + 3]; d.f = c.f; d.b = c.b; this.tune(i + 3, false); }
    const ksv = c.b << 1 | c.f >> (9 - this.nts) & 1, kl = Math.max(0, (KSL[c.f >> 6] << 2) - (8 - c.b << 5)); for (const o of [this.ops[i * 2], this.ops[i * 2 + 1]]) { o.ks = o.ksr ? ksv : ksv >> 2; o.kslv = o.ksl ? kl >> KSH[o.ksl] : 0; o.inc = ((c.f << c.b) * o.mul) >> 2; }
  }
  private step(o: Op, c: Ch) { if (o.lvl < 511 || o.st !== 3) o.env(this.clk); if (o.vib && this.vibs) { let d = c.f >> 7 & 7; const p = this.vibs; if (!(p & 3)) d = 0; else if (p & 1) d >>= 1; d >>= this.bd >> 6 & 1 ? 0 : 1; const f = p & 4 ? c.f - d : c.f + d; o.ph += ((f << c.b) * o.mul) >> 2; } else o.ph += o.inc; o.ph &= 0x7ffff; }
  next(): number {
    let l = 0, r = 0; const o = this.ops, tr = this.trem, rh = this.bd & 32 && this.n >= 9;
    for (let i = 0; i < this.n; i++) {
      const c = this.ch[i], a = o[i * 2], b = o[i * 2 + 1]; if (rh && i > 5 && i < 9) continue; if (this.wide && i % 9 >= 3 && i % 9 < 6 && this.ch[i - 3].four) continue; const quad = this.wide && i % 9 < 3 && c.four;
      if (a.lvl > 510 && b.lvl > 510 && a.st === 3 && b.st === 3 && !quad) { a.out = a.prev = 0; continue; }
      const m = this.fb(a, c, tr), t2 = b.ph >> 9; let x: number;
      if (quad) { const d = this.ch[i + 3], e = o[i * 2 + 6], f = o[i * 2 + 7], pe = e.ph >> 9, pf = f.ph >> 9; if (!c.alg && !d.alg) x = f.wave(pf + e.wave(pe + b.wave(t2 + m, tr), tr), tr); else if (c.alg && !d.alg) x = m + f.wave(pf + e.wave(pe + b.wave(t2, tr), tr), tr); else if (!c.alg) x = b.wave(t2 + m, tr) + f.wave(pf + e.wave(pe, tr), tr); else x = m + e.wave(pe + b.wave(t2, tr), tr) + f.wave(pf, tr); this.step(e, d); this.step(f, d); }
      else x = c.alg ? m + b.wave(t2, tr) : b.wave(t2 + m, tr);
      this.step(a, c); this.step(b, c); if (c.l) l += x; if (c.r) r += x;
    }
    if (rh) {
      const c = this.ch[6], a = o[12], b = o[13], m = this.fb(a, c, tr); let x = b.wave((b.ph >> 9) + (c.alg ? 0 : m), tr) * 2; const h = o[14], s = o[15], t = o[16], y = o[17], hp = h.ph >> 9, yp = y.ph >> 9, n = this.noise & 1;
      const q = ((hp >> 2 ^ hp >> 7) | (hp >> 3 ^ yp >> 5) | (yp >> 3 ^ yp >> 5)) & 1, h8 = hp >> 8 & 1; x += (h.wave(q << 9 | (q ^ n ? 0xd0 : 0x34), tr) + s.wave(h8 << 9 | (h8 ^ n) << 8, tr) + t.wave(t.ph >> 9, tr) + y.wave(q << 9 | 0x80, tr)) * 2;
      for (let i = 6; i < 9; i++) { this.step(o[i * 2], this.ch[i]); this.step(o[i * 2 + 1], this.ch[i]); } l += x; r += x;
    }
    this.clk++; this.noise = this.noise >> 1 | ((this.noise ^ this.noise >> 14) & 1) << 22; if (!(this.clk & 63)) { this.tp = (this.tp + 1) % 210; this.trem = (this.tp < 105 ? this.tp : 210 - this.tp) >> (this.bd & 128 ? 2 : 4); this.vibs = this.clk >> 10 & 7; }
    this.right = r / 16384; return l / 16384;
  }
  private fb(a: Op, c: Ch, tr: number) { const v = a.wave((a.ph >> 9) + (c.fb ? a.out + a.prev >> 9 - c.fb : 0), tr); a.prev = a.out; a.out = v; return v; }
  voices(): Voice[] { const v: Voice[] = []; for (let i = 0; i < this.n; i++) { const c = this.ch[i], o = this.ops[i * 2 + 1], drum = i > 5 && i < 9 && this.bd & 32; v.push({ f: drum ? 0 : c.f * Opl.rate / 2 ** (20 - c.b) * (o.mul === 1 ? .5 : 1) * (o.mul > 2 && !c.alg ? o.mul / 2 : 1), v: drum ? 0 : c.key && o.st < 3 && o.lvl < 300 ? Math.max(0, 1 - (o.lvl + o.tl * 4) / 260) : 0 }); } if (this.bd & 32) v[v.length - 1] = { f: 0, v: this.bd & 31 && this.ops.slice(12, 18).some(o => o.key & 2 && o.lvl < 200) ? .7 : 0, noise: true }; return v; }
}

const LL = '71611e17d0780017 13411a0dd8f72313 13019900f2c42123 11610e078d647027 32211e06e1760128 31221605e0710018 21611d0782811107 33212d13b0700007 61611b0664651017 41610b1885f08107 33018311eaef1004 17c12407f8f82212 61500c05d2f54042 01015503e9900302 41418903f1e4c013 0101180fdff86a6d 01010000c8d8a768 05010000f8aa5955'.split(' '), V7 = '03210506e8814227 1341140dd8f62312 11110808fab22012 31610c07a8646127 32211e06e1760128 02010600a3e2f4f4 21611d0782811107 23212217a2720117 3511250040737201 b5010f0fa8a55102 17c12407f8f82212 7123110665741816 0102d305c9950302 61630c0094c033f6 21720d00c1d55606'.split(' '), hex = (s: string) => Uint8Array.from(s.match(/../g)!, x => parseInt(x, 16));
/** YM2413, and the VRC7 which is one with other instruments and no drums. */
export class Opll extends Opl {
  static readonly div = 72; private rom: Uint8Array[]; private own = new Uint8Array(8); private inst = new Uint8Array(9); private vol = new Uint8Array(9); private sus = new Uint8Array(9); private r = new Uint8Array(64); private seven: boolean; private drum = false;
  constructor(_clock: number, seven = false) { super(); this.rom = (seven ? V7 : LL).map(hex); this.seven = seven; this.n = seven ? 6 : 9; this.bd = 0; for (let i = 0; i < 9; i++) this.patch(i); }
  private patch(i: number) {
    const dr = this.drum && i > 5, p = dr ? this.rom[9 + i] : this.inst[i] ? this.rom[this.inst[i] - 1] : this.own, a = this.ops[i * 2], b = this.ops[i * 2 + 1], c = this.ch[i];
    for (const [o, k] of [[a, 0], [b, 1]] as const) { const v = p[k]; o.am = v >> 7; o.vib = v >> 6 & 1; o.hold = v >> 5 & 1; o.ksr = v >> 4 & 1; o.mul = MUL[v & 15]; o.ksl = p[2 + k] >> 6; o.ar = p[4 + k] >> 4; o.dr = p[4 + k] & 15; const s = p[6 + k] >> 4; o.sl = (s === 15 ? 31 : s) << 4; o.rr = p[6 + k] & 15; o.off = this.sus[i] ? 5 : o.hold ? o.rr : 7; }
    a.off = a.hold ? a.rr : 7; a.ksl = [0, 2, 1, 3][a.ksl]; b.ksl = [0, 2, 1, 3][b.ksl]; a.ws = p[3] >> 3 & 1; b.ws = p[3] >> 4 & 1; c.fb = p[3] & 7; a.tl = dr && i > 6 ? this.inst[i] * 4 : p[2] & 63; b.tl = this.vol[i] * 4; if (dr && i > 6) { a.off = a.rr; b.off = b.rr; } this.tune(i);
  }
  write(a: number, v: number) {
    a &= 63; this.r[a] = v; if (a < 8) { this.own[a] = v; for (let i = 0; i < 9; i++) if (!this.inst[i]) this.patch(i); return; }
    if (a === 14 && !this.seven) { const d = !!(v & 32), p = this.ops; if (d !== this.drum) { this.drum = d; for (let i = 6; i < 9; i++) this.patch(i); } this.bd = d ? 32 : 0; ([[12, 16], [13, 16], [15, 8], [16, 4], [17, 2], [14, 1]] as const).forEach(([o, m]) => d && v & m ? p[o].on(2) : p[o].release(2)); return; }
    const i = a & 15; if (i > 8) return; const c = this.ch[i]; if (a >= 0x10 && a < 0x19) { c.f = c.f & 0x200 | v << 1; this.tune(i); } else if (a >= 0x20 && a < 0x29) { c.f = c.f & 0x1fe | (v & 1) << 9; c.b = v >> 1 & 7; const s = v >> 5 & 1; if (s !== this.sus[i]) { this.sus[i] = s; this.patch(i); } this.tune(i); this.keys(i, v >> 4 & 1); } else if (a >= 0x30 && a < 0x39) { this.inst[i] = v >> 4; this.vol[i] = v & 15; this.patch(i); }
  }
}
