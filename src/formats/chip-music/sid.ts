// Commodore 64: the SID chip, just enough of the machine around it, and the PSID and RSID files that run on it.
import { Reader } from '../../core/bytes.ts';
import { Cpu6502 } from './cpu-6502.ts';
import { RATE, Stream, type Player, type Tune, type Voice } from './sound.ts';

const RATES = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251], STEP = 8;
const fall = (l: number) => l > 93 ? 1 : l > 54 ? 2 : l > 26 ? 4 : l > 14 ? 8 : l > 6 ? 16 : 30;

export class Sid {
  r = new Uint8Array(32); t = 0; private v = Array.from({ length: 3 }, () => ({ acc: 0, sh: 0x7ffff8, env: 0, st: 2, rc: 0, ec: 0, wrap: 0, w: 0, hold: 0 })); private old: boolean; private clock: number; out: Stream; private lp = 0; private bp = 0; private g = 0; private k = 1; private a1 = 0; rate: number;
  /** old: the 6581 of the first machines; otherwise the 8580. */
  constructor(clock: number, old: boolean) { this.clock = clock; this.old = old; this.rate = clock / STEP; this.out = new Stream(this.rate); this.tune(); }
  private tune() { const fc = this.r[21] & 7 | this.r[22] << 3, res = this.r[23] >> 4, f = this.old ? 210 + 17800 / (1 + Math.exp((1250 - fc) / 190)) : 30 + fc * 5.8; this.g = Math.tan(Math.PI * Math.min(f, this.rate * .45) / this.rate); this.k = this.old ? 1 / (.707 + res / 15) : 2 ** ((4 - res) / 8); this.a1 = 1 / (1 + this.g * (this.g + this.k)); }
  read(t: number, a: number) { this.run(t); return a === 27 ? this.v[2].w >> 4 : a === 28 ? this.v[2].env : a === 25 || a === 26 ? 255 : 0; }
  write(t: number, a: number, x: number) {
    this.run(t); const o = this.r[a]; this.r[a] = x; if (a > 20) { if (a < 24) this.tune(); return; }
    if (a % 7 === 4) { const v = this.v[a / 7 | 0]; if (x & 1 && !(o & 1)) v.st = 0; else if (!(x & 1) && o & 1) v.st = 2; if (x & 8) { v.acc = 0; v.sh = 0x7ffff8; } }
  }
  run(to: number) {
    const V = this.v, R = this.r, dt = STEP;
    while (this.t + dt <= to) {
      this.t += dt; for (let i = 0; i < 3; i++) {
        const v = V[i], b = i * 7, c = R[b + 4], f = R[b] | R[b + 1] << 8; v.wrap = -1; if (!(c & 8)) { const p = v.acc, n = p + f * dt; if (!(p & 0x800000) && (n & 0x800000) || n > 0x17fffff) v.wrap = f ? ((n & 0xffffff) - 0x800000 & 0xffffff) / f : -1; if (((p ^ n) & 0x80000) && (n & 0x80000 || f * dt > 0x80000)) v.sh = (v.sh << 1 | (v.sh >> 22 ^ v.sh >> 17) & 1) & 0x7fffff; v.acc = n & 0xffffff; }
        // Loudness: a 15-bit counter that only matches exactly, which is why notes sometimes start late on the real thing.
        const ad = R[b + 5], sr = R[b + 6]; let left = dt; while (left > 0) { const per = RATES[v.st === 0 ? ad >> 4 : v.st === 1 ? ad & 15 : sr & 15], gap = v.rc < per ? per - v.rc : per + 0x7fff - v.rc; if (gap > left) { v.rc += left; if (v.rc > 0x7fff) v.rc -= 0x7fff; break; } left -= gap; v.rc = 0; if (v.st === 0) { v.ec = 0; if (v.env < 255) v.env++; if (v.env === 255) v.st = 1; } else if (++v.ec >= fall(v.env)) { v.ec = 0; if (v.st === 1) { if (v.env !== (sr >> 4) * 17 && v.env > 0) v.env--; } else if (v.env) v.env--; } }
      }
      for (let i = 0; i < 3; i++) if (R[i * 7 + 4] & 2) { const s = V[(i + 2) % 3]; if (s.wrap >= 0 && s.wrap <= dt) V[i].acc = (R[i * 7] | R[i * 7 + 1] << 8) * s.wrap & 0xffffff; }
      let dry = 0, wet = 0; const filt = R[23], vol = R[24] & 15; for (let i = 0; i < 3; i++) {
        const v = V[i], b = i * 7, c = R[b + 4], a = v.acc >> 12; let w = 0xfff; if (c & 0x10) { const x = c & 4 ? v.acc ^ V[(i + 2) % 3].acc : v.acc; w &= (x & 0x800000 ? ~a : a) << 1 & 0xfff; } if (c & 0x20) w &= a; if (c & 0x40) w &= a >= ((R[b + 2] | R[b + 3] << 8) & 0xfff) || c & 8 ? 0xfff : 0;
        if (c & 0x80) { const s = v.sh; const n = (s >> 20 & 1) << 11 | (s >> 18 & 1) << 10 | (s >> 14 & 1) << 9 | (s >> 11 & 1) << 8 | (s >> 9 & 1) << 7 | (s >> 5 & 1) << 6 | (s >> 2 & 1) << 5 | (s & 1) << 4; w &= n; } if (!(c & 0xf0)) { w = v.hold; if (v.hold > 0) v.hold = v.hold * .9999; } else { const k = c >> 4 & 7; if (k === 3 || k > 4) w &= this.old ? w >> 1 & w << 1 : w >> 1 | w >> 2; v.hold = w; } v.w = w;
        const x = (w - (this.old ? 0x380 : 0x800)) * v.env / 522240 + (this.old ? .13 : .01); if (filt >> i & 1) wet += x; else if (i < 2 || !(R[24] & 0x80)) dry += x;
      }
      const v3 = wet - this.lp, v1 = this.a1 * (this.bp + this.g * v3), v2 = this.lp + this.g * v1; this.bp = 2 * v1 - this.bp; this.lp = 2 * v2 - this.lp; const m = R[24]; if (m & 0x10) dry += v2; if (m & 0x20) dry += v1 * (this.old ? 1 : 1); if (m & 0x40) dry += wet - this.k * v1 - v2;
      const y = (dry + .2) * vol / 15; this.out.push(y, y);
    }
  }
  voices(): Voice[] { return this.v.map((v, i) => { const b = i * 7, c = this.r[b + 4]; return { f: (this.r[b] | this.r[b + 1] << 8) * this.clock / 16777216, v: c & 0xf0 && !(c & 8) ? v.env / 255 * (this.r[24] & 15) / 15 : 0, noise: (c & 0xf0) === 0x80 }; }); }
}

class Cia {
  t = 0; private la = [0xffff, 0xffff]; private c = [0xffff, 0xffff]; private cr = [0, 0]; mask = 0; flag = 0; private set = 0;
  run(to: number) { let d = to - this.t; this.t = to; if (d <= 0) return; const under = this.tick(0, d); this.tick(1, (this.cr[1] & 0x60) === 0x40 ? under : (this.cr[1] & 0x60) ? 0 : d); }
  private tick(i: number, d: number) { if (!(this.cr[i] & 1) || !d) return 0; this.c[i] -= d; let n = 0; if (this.c[i] < 0) { const p = this.la[i] + 1; n = Math.ceil(-this.c[i] / p); if (this.cr[i] & 8) { n = 1; this.cr[i] &= ~1; this.c[i] = this.la[i]; } else this.c[i] += n * p; this.flag |= 1 << i; } return n; }
  /** Clocks until an interrupt it was asked for. */
  next() { let n = 1e9; for (let i = 0; i < 2; i++) if (this.cr[i] & 1 && this.mask >> i & 1) n = Math.min(n, i && (this.cr[1] & 0x60) === 0x40 ? this.c[0] + this.c[1] * (this.la[0] + 1) + 1 : this.c[i] + 1); return n; }
  get due() { return this.flag & this.mask & 31; }
  read(t: number, a: number) { this.run(t); if (a >= 4 && a < 8) { const v = this.c[a - 4 >> 1]; return a & 1 ? v >> 8 & 255 : v & 255; } if (a === 13) { const f = this.flag | (this.due ? 128 : 0); this.flag = 0; return f; } if (a > 13) return this.cr[a - 14]; return a < 2 ? 0xff : 0; }
  write(t: number, a: number, v: number) { this.run(t); if (a >= 4 && a < 8) { const i = a - 4 >> 1; this.la[i] = a & 1 ? this.la[i] & 255 | v << 8 : this.la[i] & 0xff00 | v; if (a & 1 && !(this.cr[i] & 1)) this.c[i] = this.la[i]; } else if (a === 13) this.mask = v & 128 ? this.mask | v & 31 : this.mask & ~v; else if (a > 13) { const i = a - 14; if (v & 16) this.c[i] = this.la[i]; this.cr[i] = v & ~16; this.set = v; } }
  get latch() { return this.la[0]; }
}

const TRAP = 0xe5cd;
class C64 extends Cpu6502 implements Player {
  private m = new Uint8Array(65536); private rom = new Uint8Array(0x2000); private c1 = new Cia(); private c2 = new Cia(); private sid: Sid[]; private at: number[]; private clock: number; private frame: number; private line: number; private end = 0; private due = 0; private per = 0; private play: number; private rsid: boolean; private busy = true; private ras = 0; private rasOn = 0; private vf = 0; private nmiOld = false; private cia: boolean; private nextRas = 1e18;
  constructor(f: Info, song: number) {
    super(); this.clock = f.ntsc ? 1022727 : 985248; this.line = f.ntsc ? 65 : 63; this.frame = this.line * (f.ntsc ? 263 : 312); this.sid = f.at.map((_, i) => new Sid(this.clock, f.old[i])); this.at = f.at; this.play = f.play; this.rsid = f.rsid || !f.play; this.cia = f.cia(song);
    const k = this.rom, put = (a: number, s: string) => s.split(' ').forEach((h, i) => k[a - 0xe000 + i] = parseInt(h, 16)); k.fill(0x60); put(0xe5cd, '4c cd e5'); put(0xea31, '4c 7e ea'); put(0xea7e, 'ad 0d dc 68 a8 68 aa 68 40'); put(0xff48, '48 8a 48 98 48 ba bd 04 01 29 10 f0 03 6c 16 03 6c 14 03'); put(0xfe43, '78 6c 18 03'); put(0xfe47, '48 8a 48 98 48 ad 0d dd 4c 81 ea'); put(0xfffa, '43 fe e2 fc 48 ff');
    const m = this.m; m[0] = 0x2f; m[1] = 0x37; m[0x314] = 0x31; m[0x315] = 0xea; m[0x316] = 0x66; m[0x317] = 0xfe; m[0x318] = 0x47; m[0x319] = 0xfe; m[0x2a6] = f.ntsc ? 0 : 1; m.set(this.rom.subarray(0x1ffa), 0xfffa); m.set(f.data.subarray(0, 65536 - f.load), f.load); m[0x3ff0] = 0;
    this.c1.write(0, 4, f.ntsc ? 0x95 : 0x25); this.c1.write(0, 5, f.ntsc ? 0x42 : 0x40); if (this.rsid || this.cia) { this.c1.write(0, 13, 0x81); this.c1.write(0, 14, 0x11); } for (const s of this.sid) s.write(0, 24, 15);
    if (!f.rsid) { const top = Math.max(f.init, f.load + f.data.length - 1); m[1] = f.init >= 0xe000 || f.play >= 0xe000 ? 0x35 : f.init >= 0xd000 ? 0x34 : top >= 0xa000 || f.play >= 0xa000 ? 0x36 : 0x37; }
    this.a = this.x = this.y = song; this.s = 0xff; this.fi = this.rsid ? 0 : 4; this.call(f.init, TRAP); this.per = this.frame; this.due = this.per;
  }
  rd(a: number) { const b = this.m[1]; if (a >= 0xe000 && b & 2) return this.rom[a - 0xe000]; if (a >= 0xd000 && a < 0xe000 && b & 3) return b & 4 ? this.io(a) : 0; return this.m[a]; }
  private io(a: number) {
    if (a < 0xd400) { const r = a & 63, l = Math.floor(this.t / this.line) % (this.frame / this.line); return r === 0x11 ? this.m[0xd011] & 127 | l >> 1 & 128 : r === 0x12 ? l & 255 : r === 0x19 ? this.vf | (this.vf & this.rasOn ? 0xf0 : 0x70) : r === 0x1a ? this.rasOn | 0xf0 : this.m[0xd000 | r]; }
    for (let i = this.at.length - 1; i >= 0; i--) if (i ? a >= this.at[i] && a < this.at[i] + 32 : a < 0xd800) return this.sid[i].read(this.t, a & 31); if (a >= 0xdc00) return a < 0xdd00 ? this.c1.read(this.t, a & 15) : a < 0xde00 ? this.c2.read(this.t, a & 15) : 0; return this.m[a];
  }
  wr(a: number, v: number) {
    if (a < 0xd000 || a >= 0xe000 || !(this.m[1] & 3) || !(this.m[1] & 4)) { this.m[a] = v; return; }
    if (a < 0xd400) { const r = a & 63; if (r === 0x19) this.vf &= ~v; else { this.m[0xd000 | r] = v; if (r === 0x1a) this.rasOn = v & 15; if (r === 0x11 || r === 0x12 || r === 0x1a) this.aim(); } return; }
    for (let i = this.at.length - 1; i >= 0; i--) if (i ? a >= this.at[i] && a < this.at[i] + 32 : a < 0xd800) { this.sid[i].write(this.t, a & 31, v); return; } if (a >= 0xdc00) { if (a < 0xdd00) this.c1.write(this.t, a & 15, v); else if (a < 0xde00) this.c2.write(this.t, a & 15, v); } else this.m[a] = v;
  }
  private aim() { this.ras = (this.m[0xd012] | (this.m[0xd011] & 128) << 1) * this.line; if (!(this.rasOn & 1)) { this.nextRas = 1e18; return; } const base = Math.floor(this.t / this.frame) * this.frame + this.ras; this.nextRas = base > this.t ? base : base + this.frame; }
  run(l: Float32Array, r: Float32Array, n: number) {
    const to = this.end + n * this.clock / RATE;
    while (this.t < to) {
      if (this.dead) { this.t = to; break; }
      if (this.pc === TRAP) { // nothing to do until something calls
        this.busy = false; let next = to; if (this.rsid) { this.c1.run(this.t); this.c2.run(this.t); next = Math.min(next, this.nextRas, this.t + this.c1.next(), this.t + this.c2.next()); } else next = Math.min(next, this.due); if (next > this.t) this.t = Math.ceil(next);
        if (!this.rsid && this.t >= this.due) { this.per = this.cia ? (this.c1.latch || 65535) + 1 : this.frame; if (this.per < 400) this.per = this.frame; this.due += this.per; if (this.due < this.t) this.due = this.t + this.per; this.s = 0xff; this.a = 0; this.call(this.play, TRAP); this.busy = true; }
      } else this.step();
      if (this.rsid) { if (this.t >= this.nextRas) { this.vf |= 1; this.nextRas += this.frame; if (this.nextRas < this.t) this.aim(); } this.c1.run(this.t); this.c2.run(this.t); const nmi = !!this.c2.due; if (nmi && !this.nmiOld) this.irq(0xfffa); this.nmiOld = nmi; if (!this.fi && (this.c1.due || this.vf & this.rasOn & 1)) this.irq(0xfffe); }
    }
    this.sid.forEach((s, i) => { s.run(to); while (s.out.want(n) > 0) { s.run(s.t + STEP); } if (this.sid.length === 1) s.out.read(l, r, n); else { const a = new Float32Array(n), b = new Float32Array(n); s.out.read(a, b, n); const p = i === 0 ? .75 : i === 1 ? .25 : .5; for (let j = 0; j < n; j++) { l[j] += a[j] * p; r[j] += b[j] * (1 - p); } } }); this.end = to;
  }
  voices() { return this.sid.flatMap(s => s.voices()); }
}

interface Info { load: number; init: number; play: number; data: Uint8Array; rsid: boolean; ntsc: boolean; old: boolean[]; at: number[]; cia(song: number): boolean }
export function sid(b: Uint8Array): Tune {
  if (!/^[PR]SID$/.test(String.fromCharCode(...b.subarray(0, 4)))) throw new Error('This is not a Commodore 64 tune');
  const r = new Reader(b, false), kind = r.str(4), ver = r.u16(), at = r.u16(); let load = r.u16(), init = r.u16(); const play = r.u16(), songs = Math.max(1, Math.min(256, r.u16())), first = r.u16(), speed = r.u32(), t = (n: number) => { const s = r.text(n, 'windows-1252').trim(); return s && s !== '<?>' ? s : undefined; }, title = t(32), artist = t(32), year = t(32); let flags = 0, two = 0, three = 0; if (ver >= 2 && at >= 0x7c) { flags = r.u16(); r.skip(2); two = r.u8(); three = r.u8(); }
  let data = b.subarray(at); if (!load) { load = data[0] | data[1] << 8; data = data.subarray(2); } if (!data.length) throw new Error('This tune is damaged'); if (!init) init = load; if (kind === 'RSID' && flags & 2) throw new Error('This tune needs the BASIC of a real Commodore 64');
  const model = (s: number) => (flags >> s & 3) !== 2, where = [0xd400]; for (const x of [two, three]) if (x >= 0x42 && !(x & 1)) where.push(0xd000 | x << 4); const rsid = kind === 'RSID', f: Info = { load, init, play: rsid ? 0 : play, data, rsid, ntsc: (flags >> 2 & 3) === 2, old: [model(4), flags >> 6 & 3 ? model(6) : model(4), flags >> 8 & 3 ? model(8) : model(4)], at: where, cia: s => !!(speed >> Math.min(31, s) & 1) };
  return { title, artist, facts: { Released: year, Chip: `${f.old[0] ? 'MOS 6581' : 'MOS 8580'}${where.length > 1 ? ` × ${where.length}` : ''}` }, songs, first: Math.max(0, Math.min(songs - 1, first - 1)), play: s => new C64(f, s), parts: ['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4', 'Voice 5', 'Voice 6', 'Voice 7', 'Voice 8', 'Voice 9'] };
}
