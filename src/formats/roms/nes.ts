// Nintendo Entertainment System: processor, picture unit and the common cartridge boards. Sound is left out.
import { Cpu6502 } from '../chip-music/cpu-6502.ts';
import type { Bytes } from '../../core/types.ts';
import { rgb, sheet, TILE, type Image, type Machine } from './lib.ts';
/** The colours come out of the television signal the machine makes: a square wave of some brightness at one of twelve phases. */
export const COLOURS = Uint32Array.from({ length: 64 }, (_, c) => {
  const lo = [.35, .518, .962, 1.55], hi = [1.094, 1.506, 1.962, 1.962], h = c & 15, l = h > 13 ? 1 : c >> 4; let a = lo[l], b = hi[l]; if (h === 0) a = b; if (h > 12) b = a; let y = 0, i = 0, q = 0;
  for (let p = 0; p < 12; p++) { const v = ((h + p) % 12 < 6 ? b : a) - .518, k = Math.PI * (p + 3.6) / 6; const s = v / 1.444 / 12; y += s; i += s * Math.cos(k) * 1.7; q += s * Math.sin(k) * 1.7; }
  const g = (v: number) => Math.max(0, Math.min(255, Math.round(255 * Math.max(0, v) ** (2.2 / 2)))); return rgb(g(y + .946882 * i + .623557 * q), g(y - .274788 * i - .635691 * q), g(y - 1.108545 * i + 1.709007 * q));
});
export const BOARDS: Record<number, string> = { 0: 'NROM', 1: 'MMC1', 2: 'UxROM', 3: 'CNROM', 4: 'MMC3', 5: 'MMC5', 7: 'AxROM', 9: 'MMC2', 10: 'MMC4', 11: 'Color Dreams', 19: 'Namco 163', 24: 'VRC6', 28: 'Action 53', 30: 'UNROM 512', 34: 'BNROM', 66: 'GxROM', 69: 'FME-7', 71: 'Camerica', 85: 'VRC7' };

export class Nes extends Cpu6502 implements Machine {
  wide = 256; high = 224; hz = 60.1; aspect = 8 / 7; px = new Uint32Array(256 * 224); private prg: Bytes; private chr: Uint8Array; private own: boolean; private board: number; private ram = new Uint8Array(0x800); private wram = new Uint8Array(0x2000); private nt = new Uint8Array(0x1000); private pal = new Uint8Array(32); private oam = new Uint8Array(256); private mir: number[];
  private pb = new Int32Array(4); private cb = new Int32Array(8); private v = 0; private tt = 0; private fx = 0; private latch = 0; private ctrl = 0; private mask = 0; private st = 0; private oa = 0; private buf = 0; private due = 0; private sh = 16; private m1 = [12, 0, 0, 0]; private m4 = new Uint8Array([0, 2, 4, 5, 6, 7, 0, 1]); private sel = 0; private ic = 0; private il = 0; private ie = false; private ir = false; private line = new Uint8Array(256); private no = 0; private reg = new Uint8Array(128);
  constructor(prg: Bytes, chr: Bytes, board: number, flags: number, chrRam = 0x2000) {
    super(); this.decimal = false; this.prg = prg; this.own = !chr.length; this.chr = this.own ? new Uint8Array(Math.max(0x2000, chrRam)) : chr.slice(); this.board = board; this.mir = flags & 8 && board !== 30 ? [0, 1, 2, 3] : flags & 1 ? [0, 1, 0, 1] : [0, 0, 1, 1]; if (!prg.length) throw new Error('This cartridge is empty');
    const n = prg.length >> 13; for (let i = 0; i < 4; i++) this.pb[i] = (n > 4 && ![7, 11, 34, 66].includes(board) ? i > 1 ? n - 4 + i : i : i) % Math.max(1, n); if (board === 28) for (let i = 0; i < 4; i++) this.pb[i] = n - 4 + i; for (let i = 0; i < 8; i++) this.cb[i] = i; if (board === 4) this.mmc3(); this.pc = this.rd(0xfffc) | this.rd(0xfffd) << 8;
  }
  rd(a: number): number { if (a < 0x2000) return this.ram[a & 0x7ff]; if (a >= 0x8000) return this.prg[this.pb[a >> 13 & 3] * 0x2000 + (a & 0x1fff)] ?? 0; if (a >= 0x6000) return this.wram[a & 0x1fff]; if (a < 0x4000) return this.ppu(a & 7); return a === 0x4016 || a === 0x4017 ? 0x40 : a === 0x4015 ? 0 : a >> 8; }
  private ppu(r: number) {
    if (r === 2) { const v = this.st | this.buf & 31; this.st &= 0x7f; this.latch = 0; return v; } if (r === 4) return this.oam[this.oa]; if (r !== 7) return 0;
    const a = this.v & 0x3fff; this.v = this.v + (this.ctrl & 4 ? 32 : 1) & 0x7fff; if (a >= 0x3f00) { this.buf = this.vr(a - 0x1000); return this.pal[a & 3 ? a & 31 : a & 15]; } const b = this.buf; this.buf = this.vr(a); return b;
  }
  private vr(a: number) { return a < 0x2000 ? this.chr[(this.cb[a >> 10] * 0x400 + (a & 0x3ff)) % this.chr.length] : this.nt[this.mir[a >> 10 & 3] << 10 | a & 0x3ff]; }
  wr(a: number, v: number) {
    if (a < 0x2000) { this.ram[a & 0x7ff] = v; return; } if (a >= 0x8000) { this.map(a, v); return; } if (a >= 0x6000) { this.wram[a & 0x1fff] = v; if (this.board === 66 || this.board === 11) this.map(a, v); return; } if (a === 0x4014) { for (let i = 0; i < 256; i++) this.oam[this.oa + i & 255] = this.rd(v << 8 | i); this.t += 513; return; } if (a >= 0x5000 && this.board === 28) { this.sel = v; return; } if (a >= 0x4000) return;
    switch (a & 7) {
      case 0: { const nmi = !(this.ctrl & 128) && v & 128 && this.st & 128; this.ctrl = v; this.tt = this.tt & 0x73ff | (v & 3) << 10; if (nmi) this.irq(0xfffa); return; } case 1: this.mask = v; return; case 3: this.oa = v; return; case 4: this.oam[this.oa] = v; this.oa = this.oa + 1 & 255; return;
      case 5: if (this.latch ^= 1) { this.fx = v & 7; this.tt = this.tt & 0x7fe0 | v >> 3; } else this.tt = this.tt & 0xc1f | (v & 7) << 12 | (v & 0xf8) << 2; return; case 6: if (this.latch ^= 1) this.tt = this.tt & 0xff | (v & 63) << 8; else this.v = this.tt = this.tt & 0x7f00 | v; return;
      case 7: { const p = this.v & 0x3fff; this.v = this.v + (this.ctrl & 4 ? 32 : 1) & 0x7fff; if (p >= 0x3f00) this.pal[p & 3 ? p & 31 : p & 15] = v & 63; else if (p >= 0x2000) this.nt[this.mir[p >> 10 & 3] << 10 | p & 0x3ff] = v; else if (this.own) this.chr[(this.cb[p >> 10] * 0x400 + (p & 0x3ff)) % this.chr.length] = v; }
    }
  }
  private p32(n: number) { const k = Math.max(1, this.prg.length >> 13); for (let i = 0; i < 4; i++) this.pb[i] = (n * 4 + i) % k; } private p16(i: number, n: number) { const k = Math.max(1, this.prg.length >> 13); this.pb[i * 2] = n * 2 % k; this.pb[i * 2 + 1] = (n * 2 + 1) % k; } private c8(n: number) { for (let i = 0; i < 8; i++) this.cb[i] = n * 8 + i; } private last() { return (this.prg.length >> 14) - 1; }
  private map(a: number, v: number) {
    switch (this.board) {
      case 1: { if (v & 128) { this.sh = 16; this.m1[0] |= 12; this.mmc1(); return; } const done = this.sh & 1; this.sh = this.sh >> 1 | (v & 1) << 4; if (done) { this.m1[a >> 13 & 3] = this.sh; this.sh = 16; this.mmc1(); } return; }
      case 2: this.p16(0, v); return; case 3: this.c8(v & 15); return; case 7: this.p32(v & 7); this.mir.fill(v >> 4 & 1); return; case 11: this.p32(v & 3); this.c8(v >> 4); return; case 34: this.p32(v & 3); return; case 66: this.p32(v >> 4 & 3); this.c8(v & 3); return; case 71: if (a >= 0xc000) this.p16(0, v & 15); else if (a >= 0x9000 && a < 0xa000) this.mir.fill(v >> 4 & 1); return;
      case 30: this.p16(0, v & 31); this.c8(v >> 5 & 3); return; case 28: { this.reg[this.sel & 0x81] = v; const m = this.reg[0x80], o = this.reg[0x81], i = this.reg[1], size = m >> 4 & 3, k = m >> 2 & 3, mm = m & 3; if (!(this.sel & 0x80) && mm < 2) this.mir.fill(v >> 4 & 1); else if (mm < 2) this.mir.fill(mm); if (mm === 2) this.mir = [0, 1, 0, 1]; if (mm === 3) this.mir = [0, 0, 1, 1]; this.c8(this.reg[0] & 3); const mk = (2 << size) - 1; if (k < 2) { const b = o * 2 & ~mk | i * 2 & mk; this.p16(0, b); this.p16(1, b | 1); } else { const b = o * 2 & ~mk | i & mk; if (k === 2) { this.p16(0, o * 2); this.p16(1, b); } else { this.p16(0, b); this.p16(1, o * 2 + 1); } } return; }
      case 4: switch (a & 0xe001) { case 0x8000: this.sel = v; this.mmc3(); return; case 0x8001: this.m4[this.sel & 7] = v; this.mmc3(); return; case 0xa000: if (this.mir[3] !== 3) this.mir = v & 1 ? [0, 0, 1, 1] : [0, 1, 0, 1]; return; case 0xc000: this.il = v; return; case 0xc001: this.ir = true; return; case 0xe000: this.ie = false; this.no = 0; return; case 0xe001: this.ie = true; } return;
      case 9: case 10: if (a >= 0xa000 && a < 0xb000) { if (this.board === 9) this.pb[0] = v & 15; else this.p16(0, v & 15); } else if (a >= 0xf000) this.mir = v & 1 ? [0, 0, 1, 1] : [0, 1, 0, 1]; else if (a >= 0xb000) { const hi = a >= 0xd000 ? 4 : 0; if (a & 0x1000 && hi === 0 || a >= 0xe000) for (let i = 0; i < 4; i++) this.cb[hi + i] = (v & 31) * 4 + i; } return;
      case 69: if (a < 0xa000) this.sel = v & 15; else if (a < 0xc000) { const s = this.sel, n = this.prg.length >> 13; if (s < 8) this.cb[s] = v; else if (s > 8 && s < 12) this.pb[s - 9] = (v & 63) % n; else if (s === 12) this.mir = [[0, 1, 0, 1], [0, 0, 1, 1], [0, 0, 0, 0], [1, 1, 1, 1]][v & 3]; } return;
    }
  }
  private mmc1() { const [c, a, b, p] = this.m1; this.mir = [[0, 0, 0, 0], [1, 1, 1, 1], [0, 1, 0, 1], [0, 0, 1, 1]][c & 3]; const m = c >> 2 & 3, hi = this.prg.length > 0x40000 ? a & 16 : 0; if (m < 2) this.p32((p & 15 | hi) >> 1); else if (m === 2) { this.p16(0, hi); this.p16(1, p & 15 | hi); } else { this.p16(0, p & 15 | hi); this.p16(1, hi || this.last() < 16 ? Math.min(this.last(), hi | 15) : 15); } if (c & 16) for (let i = 0; i < 4; i++) { this.cb[i] = a * 4 + i; this.cb[i + 4] = b * 4 + i; } else this.c8(a >> 1); }
  private mmc3() { const r = this.m4, s = this.sel, n = this.prg.length >> 13, x = s & 128 ? 4 : 0; this.cb[x] = r[0] & 254; this.cb[x + 1] = r[0] | 1; this.cb[x + 2] = r[1] & 254; this.cb[x + 3] = r[1] | 1; for (let i = 0; i < 4; i++) this.cb[(x ^ 4) + i] = r[2 + i]; const f = s & 64; this.pb[f ? 2 : 0] = r[6] % n; this.pb[1] = r[7] % n; this.pb[f ? 0 : 2] = n - 2; this.pb[3] = n - 1; }
  private go(dots: number) { this.due += dots; while (this.due > 0) { if (this.dead) { this.due = 0; return; } if (this.no && !this.fi) this.irq(0xfffe); const t = this.t; this.step(); this.due -= (this.t - t) * 3; } }
  run() {
    for (let l = 0; l < 240; l++) {
      const on = this.mask & 24; if (on) this.v = this.v & 0x7be0 | this.tt & 0x41f; const hit = this.draw(l); if (hit < 256 && !(this.st & 64)) { this.go(hit + 2); this.st |= 64; this.go(254 - hit); } else this.go(256);
      if (this.mask & 24) { let v = this.v; if ((v & 0x7000) !== 0x7000) v += 0x1000; else { v &= 0xfff; let y = v >> 5 & 31; if (y === 29) { y = 0; v ^= 0x800; } else y = y + 1 & 31; v = v & 0x7c1f | y << 5; } this.v = v; this.clock(); } this.go(85);
    }
    this.go(341); this.st |= 128; this.go(6); if (this.ctrl & 128) this.irq(0xfffa); this.go(341 * 20 - 6); this.st = 0; this.go(280); if (this.mask & 24) { this.v = this.tt; this.clock(); } this.go(61);
  }
  private clock() { if (this.board !== 4) return; if (!this.ic || this.ir) { this.ic = this.il; this.ir = false; } else this.ic--; if (!this.ic && this.ie) this.no = 1; }
  private draw(y: number): number {
    const L = this.line, m = this.mask, out = y >= 8 && y < 232 ? (y - 8) * 256 : -1, p = this.pal, grey = m & 1 ? 0x30 : 0x3f; L.fill(0);
    if (m & 8) { const v0 = this.v, fine = v0 >> 12 & 7, base = (this.ctrl & 16 ? 0x1000 : 0) + fine; let v = v0; for (let k = -this.fx; k < 256; k += 8) { const tile = this.nt[this.mir[v >> 10 & 3] << 10 | v & 0x3ff], at = this.nt[this.mir[v >> 10 & 3] << 10 | 0x3c0 | v >> 4 & 0x38 | v >> 2 & 7] >> (v >> 4 & 4 | v & 2) & 3, lo = this.vr(base + tile * 16), hi = this.vr(base + tile * 16 + 8); for (let i = 0; i < 8; i++) { const x = k + i; if (x >= 0 && x < 256) { const c = lo >> 7 - i & 1 | (hi >> 7 - i & 1) << 1; L[x] = c ? at << 2 | c : 0; } } if ((v & 31) === 31) v = v & ~31 ^ 0x400; else v++; } if (!(m & 2)) L.fill(0, 0, 8); }
    let hit = 999; if (m & 16) { const tall = this.ctrl & 32 ? 16 : 8, S = SPR; S.fill(0); let n = 0; for (let i = 0; i < 64 && n < 8; i++) { const sy = this.oam[i * 4] + 1; let r = y - sy; if (r < 0 || r >= tall) continue; n++; const t = this.oam[i * 4 + 1], f = this.oam[i * 4 + 2], sx = this.oam[i * 4 + 3]; if (f & 128) r = tall - 1 - r; const a = (tall === 16 ? (t & 1) * 0x1000 + ((t & 254) + (r >> 3)) * 16 : (this.ctrl & 8 ? 0x1000 : 0) + t * 16) + (r & 7), lo = this.vr(a), hi = this.vr(a + 8);
      for (let k = 0; k < 8; k++) { const x = sx + k; if (x > 255 || x < 8 && !(m & 4)) continue; const s = f & 64 ? k : 7 - k, c = lo >> s & 1 | (hi >> s & 1) << 1; if (!c) continue; if (i === 0 && L[x] && x < 255 && m & 8) hit = Math.min(hit, x); if (!S[x]) S[x] = 16 | (f & 3) << 2 | c | f & 32 | 64; } }
      for (let x = 0; x < 256; x++) if (S[x] && (!(S[x] & 32) || !L[x])) L[x] = S[x] & 31; }
    if (out >= 0) for (let x = 0; x < 256; x++) this.px[out + x] = COLOURS[p[m & 24 ? L[x] : 0] & grey]; return hit;
  }
  art(): Image | null { const c = this.chr, at: number[] = []; for (let i = 0; i + 16 <= c.length && at.length < 8192; i += 16) at.push(i); const live = this.own ? at.filter(p => { for (let i = 0; i < 16; i++) if (c[p + i]) return true; return false; }) : at, p = this.pal; let k = 0; for (let i = 1; i < 4; i++) if (new Set([p[i * 4 + 1], p[i * 4 + 2], p[i * 4 + 3], p[0]]).size > new Set([p[k * 4 + 1], p[k * 4 + 2], p[k * 4 + 3], p[0]]).size) k = i; const cs = [p[0], p[k * 4 + 1], p[k * 4 + 2], p[k * 4 + 3]]; return live.length < 4 ? null : sheet(c, TILE.nes, live, (new Set(cs).size === 4 ? cs : [0x0f, 0x06, 0x26, 0x36]).map(i => COLOURS[i & 63])); }
}
const SPR = new Uint8Array(256);
