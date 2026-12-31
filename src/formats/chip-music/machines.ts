// The smaller machines: ZX Spectrum and Amstrad (AY), MSX (KSS), Master System (SGC), Game Boy (GBS), Atari 8-bit (SAP), PC Engine (HES).
import { Reader, ascii } from '../../core/bytes.ts';
import { Cpu6502 } from './cpu-6502.ts';
import { Sm83, Z80 } from './cpu-z80.ts';
import { Opl, Opll } from './opl.ts';
import { Ay, Gb, Huc, Out, Pokey, Scc, Sn } from './psg.ts';
import { Blip, RATE, Stream, type Player, type Tune, type Voice } from './sound.ts';

const say = (s: string) => { s = s.trim(); return !s || s === '?' || s === '<?>' ? undefined : s; }, ABC = [[1, .35], [.7, .7], [.35, 1]];
/** An OPLL beside another chip: fed by time, read at our rate. */
class Fm { chip: Opl; private s = new Stream(49715.9); private n = 0; used = false; private clock: number; constructor(clock: number, chip: Opl = new Opll(3579545)) { this.clock = clock; this.chip = chip; } to(t: number) { const w = Math.floor(t * 49715.9 / this.clock); while (this.n < w) { const x = this.chip.next(); this.s.push(x, x); this.n++; } } write(t: number, a: number, v: number) { this.used = true; this.to(t); this.chip.write(a, v); } read(t: number, l: Float32Array, r: Float32Array, n: number, g: number) { this.to(t); while (this.s.want(n) > 0) { const x = this.chip.next(); this.s.push(x, x); this.n++; } this.s.read(l, r, n, g); } }

/* ---- ZXAYEMUL ---- */
class Spectrum extends Z80 implements Player {
  private m: Uint8Array; private o: Out; private ay: Ay; private beep: Blip; private bit = 0; private sel = 0; private end = 0; private clock = 3546900; private frame = 70908; private due = 70908; private cpc = false; private latch = 0;
  constructor(mem: Uint8Array, reg: number, sp: number) { super(); this.m = mem; this.o = new Out(this.clock, true); this.ay = new Ay(this.o, false, ABC, 16); this.beep = new Blip(this.clock); this.r.fill(0); for (const s of [this.r, this.alt]) for (const [k, v] of [[0, 1], [2, 1], [4, 1], [1, 0], [3, 0], [5, 0], [7, 1], [6, 0]]) s[k] = v ? reg >> 8 : reg; this.ix = this.iy = reg; this.i = 3; this.sp = sp; this.pc = 0; }
  rd(a: number) { return this.m[a]; } wr(a: number, v: number) { this.m[a] = v; }
  in(p: number) { return (p & 0xc002) === 0xc000 ? this.ay.r[this.sel & 15] : p >> 8 === 0xf4 ? this.ay.r[this.sel & 15] : 0xff; }
  out(p: number, v: number) {
    const h = p >> 8; if (!(p & 1)) { const b = v >> 4 & 1; if (b !== this.bit) { this.beep.add(this.t, (b - this.bit) * .5); this.bit = b; } }
    if ((p & 0xc002) === 0xc000 && !this.cpc) this.sel = v; else if ((p & 0xc002) === 0x8000 && !this.cpc) this.ay.write(this.t, this.sel, v); else if (h === 0xf4) this.latch = v; else if (h === 0xf6) { const c = v & 0xc0; if (c === 0xc0) { this.sel = this.latch; if (!this.cpc) { this.cpc = true; this.due = Math.min(this.due, this.t + this.frame); } } else if (c === 0x80) this.ay.write(this.t, this.sel, this.latch); }
  }
  run(l: Float32Array, r: Float32Array, n: number) { const to = this.end + n * this.clock / RATE; while (this.t < to) { if (this.t >= this.due) { this.int(); this.due += this.frame; } if (this.halt) this.t = Math.min(Math.ceil(to), Math.max(this.due, this.t + 4)); else this.step(); } this.ay.run(to); this.o.read(l, r, n, .5); this.beep.read(l, n, .35, r); this.end = to; }
  voices() { return this.ay.voices(); }
}
export function ayemul(b: Uint8Array): Tune {
  const r = new Reader(b, false), ptr = (at: number) => { const v = r.v.getInt16(at, false); return v ? at + v : 0; }, str = (at: number) => { if (at <= 0 || at >= b.length || /[A-Za-z]/.test(String.fromCharCode(b[at - 1]))) return undefined; const e = b.indexOf(0, at); return say(new TextDecoder('windows-1252').decode(b.subarray(at, e < 0 ? b.length : e))); }; if (ascii(b, 4, 4) !== 'EMUL') throw new Error('This kind of AY tune cannot be played');
  const artist = str(ptr(12)), misc = str(ptr(14)), songs = b[16] + 1, list = ptr(18), song = (i: number) => { const d = ptr(list + i * 4 + 2); if (!d) throw new Error('This tune is damaged'); return d; };
  return { title: songs === 1 ? str(ptr(list)) : undefined, artist, facts: { Note: misc }, songs, first: Math.min(songs - 1, b[17]), names: Array.from({ length: songs }, (_, i) => str(ptr(list + i * 4))), length: i => { const n = r.v.getUint16(song(i) + 4, false); return n ? n / 50 : undefined; }, fade: 3,
    play: i => { const d = song(i), m = new Uint8Array(65536); m.fill(0xc9, 0, 0x100); m.fill(0xff, 0x100, 0x4000); m[0x38] = 0xfb; const reg = r.v.getUint16(d + 8, false), pts = ptr(d + 10), ad = ptr(d + 12), sp = r.v.getUint16(pts, false); let init = r.v.getUint16(pts + 2, false); const int = r.v.getUint16(pts + 4, false); let p = ad; for (let k = 0; k < 64; k++, p += 6) { const at = r.v.getUint16(p, false); if (!at) break; let len = r.v.getUint16(p + 2, false); const off = ptr(p + 4); if (!init) init = at; len = Math.min(len, 65536 - at, b.length - off); if (len > 0) m.set(b.subarray(off, off + len), at); } m.set(int ? [0xf3, 0xcd, init & 255, init >> 8, 0xed, 0x56, 0xfb, 0x76, 0xcd, int & 255, int >> 8, 0x18, 0xf7] : [0xf3, 0xcd, init & 255, init >> 8, 0xed, 0x5e, 0xfb, 0x76, 0x18, 0xfa]); return new Spectrum(m, reg, sp); }, parts: ['Channel A', 'Channel B', 'Channel C'] };
}

/* ---- MSX and Master System ---- */
const TRAP = 0xffff;
class Kss extends Z80 implements Player {
  private m = new Uint8Array(65536); private banks: Uint8Array[]; private f: KssInfo; private o: Out; private ay = null as Ay | null; private sn = null as Sn | null; private scc: Scc; private scc2: Scc; private fm: Fm; private au: Fm; private as = 0; private sel = 0; private fs = 0; private end = 0; private due = 0; private map = [-1, -1]; private usedScc = false; private clock = 3579545; private per: number;
  constructor(f: KssInfo, song: number) {
    super(); this.f = f; this.o = new Out(this.clock, f.sn); this.per = this.clock / (f.pal ? 50 : 60); if (f.sn) this.sn = new Sn(this.o); else this.ay = new Ay(this.o, false, undefined, 16); this.scc = new Scc(this.o); this.scc2 = new Scc(this.o, true); this.fm = new Fm(this.clock); this.au = new Fm(this.clock, new Opl()); this.banks = f.banks;
    const m = this.m; m.fill(0xc9, 0, 0x4000); m.set([0xd3, 0xa0, 0xf5, 0x7b, 0xd3, 0xa1, 0xf1, 0xc9], 1); m.set([0xd3, 0xa0, 0xdb, 0xa2, 0xc9], 9); m.set([0xc3, 1, 0, 0xc3, 9, 0], 0x93); m.set(f.data.subarray(0, 65536 - f.load), f.load); this.sp = 0xf380; this.r[7] = song & 255; this.r[4] = song >> 8; this.call(f.init, TRAP); this.due = this.per; if (this.ay) this.ay.write(0, 7, 0xb8);
  }
  rd(a: number) { if (a >= 0x8000 && a < 0xc000) { const b = this.banks[this.map[this.f.k8 ? a >> 13 & 1 : 0]]; if (b) return b[this.f.k8 ? a & 0x1fff : a & 0x3fff] ?? 0; if (!this.f.sn && a >= 0x9800 && a < 0x9880 && this.usedScc) return this.scc.peek(a & 127); } return this.m[a]; }
  wr(a: number, v: number) {
    if (this.f.k8 && (a === 0x9000 || a === 0xb000)) { const n = v - this.f.first; this.map[a === 0xb000 ? 1 : 0] = n >= 0 && n < this.banks.length ? n : -1; return; }
    if (!this.f.sn && a >= 0x9800 && a < 0x98a0) { this.usedScc = true; this.scc.write(this.t, a >= 0x9890 ? a - 16 & 255 : a & 255, v); if (this.map[0] >= 0) return; } else if (!this.f.sn && a >= 0xb800 && a < 0xb8b0 && this.f.k8) { a &= 255; if (a < 160) this.scc2.waveAt(this.t, a, v); else this.scc2.write(this.t, a - 32, v); return; }
    this.m[a] = v;
  }
  in(p: number) { p &= 255; return p === 0xa2 ? this.ay?.r[this.sel & 15] ?? 255 : p === 0xc0 ? 0x8e : 255; }
  out(p: number, v: number) { p &= 255; if (p === 0xa0) this.sel = v; else if (p === 0xa1) this.ay?.write(this.t, this.sel, v); else if (p === 0x7c || p === 0xf0) this.fs = v; else if (p === 0x7d || p === 0xf1) this.fm.write(this.t, this.fs, v); else if (p === 0xc0) this.as = v; else if (p === 0xc1) this.au.write(this.t, this.as, v); else if (p === 0x7e || p === 0x7f) this.sn?.write(this.t, v); else if (p === 6) this.sn?.stereo(this.t, v); else if (p === 0xfe && !this.f.k8) { const n = v - this.f.first; this.map[0] = n >= 0 && n < this.banks.length ? n : -1; } }
  run(l: Float32Array, r: Float32Array, n: number) { const to = this.end + n * this.clock / RATE; while (this.t < to) { if (this.pc === TRAP) { if (this.t < this.due) { this.t = Math.min(this.due, to); if (this.t < this.due) break; } this.due += this.per; if (this.due < this.t) this.due = this.t; this.sp = 0xf380; this.call(this.f.play, TRAP); } else { if (this.halt) { this.halt = false; this.t = Math.max(this.t, Math.min(this.due, to)); } this.step(); } } for (const c of [this.ay, this.sn, this.scc, this.scc2]) c?.run(to); this.o.read(l, r, n, .5); for (const f of [this.fm, this.au]) if (f.used) f.read(to, l, r, n, .5); this.end = to; }
  voices() { return [...this.ay?.voices() ?? [], ...this.sn?.voices() ?? [], ...this.scc.voices(), ...this.fm.used ? this.fm.chip.voices() : [], ...this.au.used ? this.au.chip.voices() : []]; }
}
interface KssInfo { load: number; init: number; play: number; data: Uint8Array; banks: Uint8Array[]; first: number; k8: boolean; sn: boolean; pal: boolean }
export function kss(b: Uint8Array): Tune {
  const r = new Reader(b).seek(4), load = r.u16(), len = r.u16(), init = r.u16(), play = r.u16(), first = r.u8(), mode = r.u8(), extra = r.u8(), dev = r.u8(), x = ascii(b, 0, 4) === 'KSSX', at = 16 + (x ? extra : 0), data = b.subarray(at, at + len), k8 = !!(mode & 128), size = k8 ? 0x2000 : 0x4000, banks: Uint8Array[] = []; for (let i = 0; i < (mode & 127) && at + len + i * size < b.length; i++) banks.push(b.subarray(at + len + i * size, at + len + (i + 1) * size)); if (!data.length || !play) throw new Error('This tune is damaged'); if (dev & 4 && !(dev & 2) && first > 3) throw new Error('This tune needs a memory expansion that cannot be played here yet');
  let lo = 0, hi = 255; if (x && extra >= 12) { lo = r.v.getUint16(0x18, true); hi = r.v.getUint16(0x1a, true); if (hi < lo || hi > 255) { lo = 0; hi = 255; } } const known = hi < 255, chips = [dev & 2 ? 'Master System' : 'MSX', dev & 1 ? 'FM' : ''].filter(Boolean).join(', ');
  return { facts: { Machine: chips }, songs: known ? hi - lo + 1 : 1, first: 0, play: s => new Kss({ load, init, play, data, banks, first, k8, sn: !!(dev & 2), pal: !!(dev & 0x40) }, s + lo) };
}

class Sms extends Z80 implements Player {
  private ram = new Uint8Array(0x2000); private rom: Uint8Array; private map: number[]; private o: Out; private sn: Sn; private fm: Fm; private fs = 0; private end = 0; private due: number; private per: number; private clock: number; private f: SgcInfo; private low = new Uint8Array(0x400).fill(0xc9);
  constructor(f: SgcInfo, song: number) { super(); this.f = f; this.clock = f.pal ? 3546895 : 3579545; this.per = this.clock / (f.pal ? 50 : 60); this.due = this.per; this.o = new Out(this.clock, true); this.sn = new Sn(this.o, f.sys === 2 ? 3 : 9, f.sys === 2 ? 15 : 16); this.fm = new Fm(this.clock); this.rom = new Uint8Array(Math.max(0x10000, f.load + f.data.length)); this.rom.set(f.data, f.load); this.map = [...f.map]; for (let i = 1; i < 8; i++) { const p = f.rst[i - 1]; this.low[i * 8] = 0xc3; this.low[i * 8 + 1] = p; this.low[i * 8 + 2] = p >> 8; if (!p) this.low[i * 8] = 0xc9; } this.sp = f.sp; this.r[7] = song; this.call(f.init, 0); }
  rd(a: number) { if (a < 0x400) return this.f.load < 0x400 && a >= this.f.load ? this.rom[a] : this.low[a]; if (this.f.sys === 2) return a >= 0x6000 && a < 0x8000 ? this.ram[a & 0x3ff] : this.rom[a]; if (a < 0xc000) return this.rom[(this.map[1 + (a >> 14)] * 0x4000 + (a & 0x3fff)) % this.rom.length]; return this.ram[a & 0x1fff]; }
  wr(a: number, v: number) { if (this.f.sys === 2) { if (a >= 0x6000 && a < 0x8000) this.ram[a & 0x3ff] = v; return; } if (a >= 0xc000) { this.ram[a & 0x1fff] = v; if (a >= 0xfffc) this.map[a - 0xfffc] = v; } }
  in() { return 0xff; } out(p: number, v: number) { p &= 255; if (this.f.sys === 2 ? p >= 0xe0 : p >= 0x40 && p < 0x80) this.sn.write(this.t, v); else if (p === 6 && this.f.sys === 1) this.sn.stereo(this.t, v); else if (p === 0xf0) this.fs = v; else if (p === 0xf1) this.fm.write(this.t, this.fs, v); }
  run(l: Float32Array, r: Float32Array, n: number) { const to = this.end + n * this.clock / RATE; while (this.t < to) { if (this.pc === 0) { if (this.t < this.due) { this.t = Math.min(this.due, to); if (this.t < this.due) break; } this.due += this.per; if (this.due < this.t) this.due = this.t; this.sp = this.f.sp; this.call(this.f.play, 0); } else { if (this.halt) this.halt = false; this.step(); } } this.sn.run(to); this.o.read(l, r, n, .5); if (this.fm.used) this.fm.read(to, l, r, n, .5); this.end = to; }
  voices() { return [...this.sn.voices(), ...this.fm.used ? this.fm.chip.voices() : []]; }
}
interface SgcInfo { load: number; init: number; play: number; sp: number; rst: number[]; map: number[]; sys: number; pal: boolean; data: Uint8Array }
export function sgc(b: Uint8Array): Tune { const r = new Reader(b).seek(5), pal = r.u8() === 1; r.skip(2); const load = r.u16(), init = r.u16(), play = r.u16(), sp = r.u16(); r.skip(2); const rst = Array.from({ length: 7 }, () => r.u16()), map = [...r.bytes(4)], first = r.u8(), songs = r.u8(); r.skip(2); const sys = r.u8(); r.seek(0x40); const t = () => say(r.text(32, 'windows-1252')), title = t(), artist = t(), rights = t(); return { title, artist, facts: { Rights: rights, Machine: ['Master System', 'Game Gear', 'ColecoVision'][sys] }, songs: songs || 1, first: Math.min(first, songs - 1), play: s => new Sms({ load, init, play, sp, rst, map, sys, pal, data: b.subarray(0xa0) }, s), parts: ['Square 1', 'Square 2', 'Square 3', 'Noise'] }; }

/* ---- Game Boy ---- */
class GameBoy extends Sm83 implements Player {
  private ram = new Uint8Array(0x8000); private io = new Uint8Array(256); private rom: Uint8Array; private bank = 1; private o = new Out(4194304, true); private apu = new Gb(this.o); private end = 0; private due = 0; private f: GbsInfo; private trap = 0xfffe; private x = 1;
  constructor(f: GbsInfo, song: number) { super(); this.f = f; this.rom = new Uint8Array(Math.ceil((f.load + f.data.length) / 0x4000) * 0x4000 || 0x8000); this.rom.set(f.data, f.load); for (let i = 0; i < 8; i++) { const p = f.load + i * 8; this.rom[i * 8] = 0xc3; this.rom[i * 8 + 1] = p; this.rom[i * 8 + 2] = p >> 8; } this.x = f.tac & 128 ? 2 : 1; this.io[6] = f.tma; this.io[7] = f.tac; for (const [a, v] of [[0x16, 0x80], [0x14, 0x77], [0x15, 0xf3], [2, 0], [7, 0], [0x11, 0]]) this.apu.write(0, a, v); this.sp = f.sp; this.r[7] = song; this.call(f.init, this.trap); this.due = this.per(); }
  private per() { const c = this.io[7]; return c & 4 ? [1024, 16, 64, 256][c & 3] * (256 - this.io[6]) : 70224; }
  rd(a: number) { if (a < 0x4000) return this.rom[a]; if (a < 0x8000) return this.rom[(this.bank * 0x4000 + a - 0x4000) % this.rom.length]; if (a >= 0xff00) { if (a >= 0xff10 && a < 0xff40) return this.apu.read(this.t / this.x, a - 0xff10); if (a === 0xff04) return this.t >> 8 & 255; if (a === 0xff44) return this.t / 456 % 154 | 0; if (a < 0xff80) return this.io[a & 255]; return this.ram[a - 0x8000]; } if (a >= 0xe000 && a < 0xfe00) a -= 0x2000; return this.ram[a - 0x8000]; }
  wr(a: number, v: number) { if (a < 0x8000) { if (a >= 0x2000 && a < 0x4000) this.bank = v || 1; return; } if (a >= 0xff00 && a < 0xff80) { this.io[a & 255] = v; if (a >= 0xff10 && a < 0xff40) this.apu.write(this.t / this.x, a - 0xff10, v); return; } if (a >= 0xe000 && a < 0xfe00) a -= 0x2000; this.ram[a - 0x8000] = v; }
  run(l: Float32Array, r: Float32Array, n: number) { const x = this.x, to = this.end + n * 4194304 * x / RATE; while (this.t < to) { if (this.pc === this.trap || this.dead) { if (this.t < this.due || this.dead) { this.t = Math.min(this.dead ? to : this.due, to); if (this.t < this.due || this.dead) break; } const p = this.per() * (this.f.tac & 4 ? 1 : x); this.due += p; if (this.due < this.t) this.due = this.t; this.sp = this.f.sp; this.call(this.f.play, this.trap); } else { if (this.halt) { this.halt = false; this.t = Math.max(this.t, Math.min(this.due, to)); } this.step(); } } this.apu.run(to / x); this.o.read(l, r, n, .25); this.end = to; }
  voices() { return this.apu.voices(); }
}
interface GbsInfo { load: number; init: number; play: number; sp: number; tma: number; tac: number; data: Uint8Array }
export function gbs(b: Uint8Array): Tune { const r = new Reader(b).seek(4), songs = r.u8() || 1, first = r.u8(), load = r.u16(), init = r.u16(), play = r.u16(), sp = r.u16(), tma = r.u8(), tac = r.u8(), t = () => say(r.text(32, 'windows-1252')), title = t(), artist = t(), rights = t(); if (b.length < 0x74 || !init) throw new Error('This tune is damaged'); return { title, artist, facts: { Rights: rights }, songs, first: Math.max(0, Math.min(songs, first) - 1), play: s => new GameBoy({ load, init, play, sp, tma, tac, data: b.subarray(0x70) }, s), parts: ['Square 1', 'Square 2', 'Wave', 'Noise'] }; }

/* ---- Atari 8-bit ---- */
class Atari extends Cpu6502 implements Player {
  private m: Uint8Array; private b: Blip[]; private pk: Pokey[]; private end = 0; private due: number; private per: number; private clock: number; private f: SapInfo; private busy = true; private main = false;
  constructor(f: SapInfo, song: number) {
    super(); this.f = f; this.clock = f.ntsc ? 1789773 : 1773447; this.per = f.fast * 114; this.m = f.mem.slice(); this.b = [new Blip(this.clock)]; if (f.stereo) this.b.push(new Blip(this.clock)); this.pk = this.b.map(b => new Pokey(b, this.clock)); const m = this.m;
    const put = (a: number, s: string) => s.split(' ').forEach((h, i) => m[a + i] = parseInt(h, 16)); if (!m[0xffff]) { put(0xe000, '4c 00 e0'); put(0xe010, 'd8 48 ad 0e d2 10 03 68 40 ea 68 40'); put(0xe020, 'd8 48 8a 48 a9 00 a2 03 dd 40 e0 ca 10 fa ad 0e d2 4a 90 0c 4a 90 0f 68 aa 68 40'); put(0xe050, '6c 16 02'); put(0xe060, '48 a9 ff 8d 0e d2 68 40'); m[0xfffe] = 0x50; m[0xffff] = 0xe0; m[0x216] = 0x60; m[0x217] = 0xe0; } this.trap = 0xe000;
    if (f.type === 'R') { this.due = this.per; return; } this.s = 0xff; this.fi = f.type === 'D' || f.type === 'S' ? 0 : 0; if (f.type === 'C') { this.a = 0x70; this.x = f.music & 255; this.y = f.music >> 8; this.call(f.player + 3, this.trap); this.spin(3e5); this.a = 0; this.x = song; this.call(f.player + 3, this.trap); } else if (f.type === 'S') { this.pc = f.init; m[0x45] = 0; } else { this.a = song; this.call(f.init, this.trap); } this.due = this.t + this.per;
  }
  private trap = 0xe000; private raw = 0;
  private spin(n: number) { const e = this.t + n; while (this.pc !== this.trap && this.t < e && !this.dead) this.step(); }
  rd(a: number) { if (a >= 0xd200 && a < 0xd300) { const k = this.pk[1] && a & 16 ? 1 : 0; if ((a & 15) === 14 && !k) { const v = this.pk[0].read(this.t, 14); return v; } return this.pk[k].read(this.t, a); } if (a >= 0xd400 && a < 0xd500 && (a & 15) === 11) return this.t / 114 % 312 >> 1; if (a === 0xd014) return this.f.ntsc ? 15 : 1; return this.m[a]; }
  wr(a: number, v: number) { if (a >= 0xd200 && a < 0xd300) { this.pk[this.pk[1] && a & 16 ? 1 : 0].write(this.t, a, v); return; } if (a === 0xd40a) { this.t = Math.ceil((this.t + 1) / 114) * 114; return; } if (a >= 0xe000 && !this.f.mem[0xffff] && a >= 0xe000 && a < 0xe070) return; this.m[a] = v; }
  over() { return this.f.type === 'R' && this.raw >= this.f.raw.length; }
  run(l: Float32Array, r: Float32Array, n: number) {
    const to = this.end + n * this.clock / RATE, T = this.f.type; while (this.t < to) {
      if (T === 'R') { this.t = Math.min(this.due, to); if (this.t >= this.due) { for (let i = 0; i < 9 && this.raw < this.f.raw.length; i++) this.pk[0].write(this.t, i, this.f.raw[this.raw++]); this.due += this.per; } continue; }
      if (this.dead) { this.t = to; break; } if (this.pc === this.trap) { const nx = Math.min(to, this.due, this.pk[0].ien & 7 ? this.pk[0].t + this.pk[0].next() + 1 : 1e18); if (nx > this.t) this.t = Math.ceil(nx); } else this.step();
      const p = this.pk[0]; if (p.ien & 7) { p.run(this.t); if (p.irq & p.ien & 7 && !this.fi) this.irq(0xfffe); }
      if (this.t >= this.due) { if (T === 'D') { this.due += this.per; if (this.f.player) { this.push(this.pc >> 8); this.push(this.pc & 255); this.push(this.p & ~16); this.push(0xe0); this.push(0x72 - 1); this.m.set([0x68, 0xa8, 0x68, 0xaa, 0x68, 0x40], 0xe078); const m = this.m; m.set([0x68, 0xa8, 0x68, 0xaa, 0x68, 0x40], 0xe072); this.pull(); this.pull(); this.push(this.a); this.push(this.x); this.push(this.y); this.push(0xe0); this.push(0x71); this.pc = this.f.player; } } else if (T === 'S') { this.due += this.per; this.m[0x45] = this.m[0x45] - 1 & 255; if (!this.m[0x45]) this.m[0xb07b] = this.m[0xb07b] + 1 & 255; } else if (this.pc === this.trap) { this.due += this.per; if (this.due < this.t) this.due = this.t; this.s = 0xff; this.call(this.f.player + (T === 'C' ? 6 : 0), this.trap); } }
    }
    this.pk.forEach((p, i) => { p.run(to); if (this.pk.length === 1) this.b[0].read(l, n, .3, r); else { this.b[i].read(i ? r : l, n, .3); this.b[i].read(i ? l : r, 0); } }); this.end = to;
  }
  voices(): Voice[] { return this.pk.flatMap(p => p.voices()); }
}
interface SapInfo { type: string; init: number; player: number; music: number; fast: number; ntsc: boolean; stereo: boolean; mem: Uint8Array; raw: Uint8Array }
export function sap(b: Uint8Array): Tune {
  let p = 5; const h: Record<string, string> = {}, times: number[] = []; while (p < b.length && b[p] !== 0xff) { const e = b.indexOf(10, p); if (e < 0) throw new Error('This tune is damaged'); const l = ascii(b, p, e - p).trim(), k = l.split(/\s/)[0], v = l.slice(k.length).trim(); p = e + 1; if (k === 'TIME') { const m = /^(\d+):(\d+(?:\.\d+)?)/.exec(v); times.push(m ? +m[1] * 60 + +m[2] : 0); } else if (k) h[k] = v; }
  const T = h.TYPE ?? 'B', mem = new Uint8Array(65536), hx = (s?: string) => s ? parseInt(s, 16) & 0xffff : 0; let raw: Uint8Array = new Uint8Array(); if (T === 'R') raw = b.subarray(p); else { const r = new Reader(b).seek(p); while (r.left > 4) { let a = r.u16(); if (a === 0xffff) a = r.u16(); const e = r.u16(); if (e < a) break; const d = r.bytes(Math.min(r.left, e - a + 1)); mem.set(d, a); } } if (!'BCDSR'.includes(T)) throw new Error('This kind of tune cannot be played');
  const q = (s?: string) => say((s ?? '').replace(/^"|"$/g, '')), songs = Math.max(1, Math.min(255, +(h.SONGS ?? 1) || 1)), ntsc = 'NTSC' in h, f: SapInfo = { type: T, init: hx(h.INIT), player: hx(h.PLAYER), music: hx(h.MUSIC), fast: Math.max(1, +(h.FASTPLAY ?? (T === 'S' ? 78 : ntsc ? 262 : 312)) || 312), ntsc, stereo: 'STEREO' in h, mem, raw };
  return { title: q(h.NAME), artist: q(h.AUTHOR), facts: { Date: q(h.DATE) }, songs, first: Math.min(songs - 1, +(h.DEFSONG ?? 0) || 0), length: s => T === 'R' ? raw.length / 9 * f.fast * 114 / 1773447 : times[s] || undefined, play: s => new Atari(f, s), parts: ['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4', 'Voice 5', 'Voice 6', 'Voice 7', 'Voice 8'] };
}

/* ---- PC Engine ---- */
class PcEngine extends Cpu6502 implements Player {
  private ram = new Uint8Array(0x2000); private rom: Uint8Array; private o = new Out(3579545, true); private psg = new Huc(this.o); private end = 0; private timer = 0; private left = 0; private tOn = false; private mask = 0; private flag = 0; private vb = 119318; private vdcR = 0; private cr = 0; private lat = 0; private last = 0;
  constructor(rom: Uint8Array, mpr: Uint8Array, init: number, song: number) { super(true); this.rom = rom; this.mpr.set(mpr); this.a = song; this.s = 0xff; this.fi = 0; this.call(init, 0x1ffe); }
  rd(a: number) { const b = this.mpr[a >> 13], o = a & 0x1fff; if (b < 0x80) return this.rom[b * 0x2000 + o] ?? 0xff; if (b >= 0xf8 && b < 0xfc) return this.ram[o]; if (b === 0xff) { if (o < 0x400) { if (!(o & 3)) { const v = this.flag & 2 ? 0x20 : 0; this.flag &= ~2; return v; } return 0; } if (o >= 0xc00 && o < 0x1000) return this.left / 1024 & 127; if (o >= 0x1400 && o < 0x1800) return (o & 3) === 2 ? this.mask : (o & 3) === 3 ? this.flag : 0; return 0; } return 0xff; }
  wr(a: number, v: number) { const b = this.mpr[a >> 13], o = a & 0x1fff; if (b >= 0xf8 && b < 0xfc) this.ram[o] = v; else if (b === 0xff) { if (o < 0x400) this.vdc(o & 3, v); else if (o >= 0x800 && o < 0xc00) this.psg.write(this.t / 2, o, v); else if (o >= 0xc00 && o < 0x1000) { if (o & 1) { if (v & 1 && !this.tOn) this.left = (this.timer + 1) * 1024; this.tOn = !!(v & 1); } else this.timer = v & 127; } else if (o >= 0x1400 && o < 0x1800) { if ((o & 3) === 2) this.mask = v & 7; else if ((o & 3) === 3) this.flag &= ~4; } } }
  vdc(p: number, v: number) { if (p === 0) this.vdcR = v & 31; else if (p === 2) this.lat = v; else if (p === 3 && this.vdcR === 5) this.cr = this.lat | v << 8; if (p === 2 && this.vdcR === 5) this.cr = this.cr & 0xff00 | v; }
  run(l: Float32Array, r: Float32Array, n: number) {
    const to = this.end + n * 7159090 / RATE; while (this.t < to) {
      const t0 = this.t; if (this.pc === 0x1ffe) this.t = Math.ceil(Math.min(to, this.vb, this.tOn ? this.t + this.left : 1e18)); else { this.step(); if (!this.fast) this.t += (this.t - t0) * 3; } if (this.t === t0) this.t++;
      if (this.tOn && (this.left -= this.t - t0) <= 0) { this.left += (this.timer + 1) * 1024; this.flag |= 4; } if (this.t >= this.vb) { this.vb += 119318; if (this.cr & 8) this.flag |= 2; }
      if (!this.fi && this.flag & ~this.mask) { const f = this.flag & ~this.mask; if (f & 4) this.irq(0xfffa); else if (f & 2) this.irq(0xfff8); }
    } this.psg.run(to / 2); this.o.read(l, r, n, .4); this.end = to; this.last = to;
  }
  voices() { return this.psg.voices(); }
}
export function hes(b: Uint8Array): Tune {
  const r = new Reader(b).seek(5), first = r.u8(), init = r.u16(), mpr = r.bytes(8).slice(), rom = new Uint8Array(0x100000).fill(0xff); let any = false; while (r.left > 16) { if (r.str(4) !== 'DATA') break; const n = r.u32(), at = r.u32(); r.skip(4); const d = r.bytes(Math.min(n, r.left)); if (at < rom.length) { rom.set(d.subarray(0, rom.length - at), at); any = true; } } if (!any) throw new Error('This tune is damaged');
  return { facts: { Machine: 'PC Engine' }, songs: 1, first: 0, play: s => new PcEngine(rom, mpr, init, first + s & 255), parts: ['Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Wave 5', 'Wave 6'] };
}
