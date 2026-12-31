// PC Engine, sold as TurboGrafx-16: a quick 6502 and a picture chip with one plane and 64 large sprites.
import { Cpu6502 } from '../chip-music/cpu-6502.ts';
import type { Bytes } from '../../core/types.ts';
import { rgb, sheet, type Image, type Machine, type Tile } from './lib.ts';
const COL = Uint32Array.from({ length: 512 }, (_, v) => rgb((v >> 3 & 7) * 255 / 7, (v >> 6 & 7) * 255 / 7, (v & 7) * 255 / 7));
const WORDS: Tile = { w: 8, h: 8, size: 32, depth: 4, read(b, at, o) { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const s = 7 - x; o[y * 8 + x] = b[at + y * 2] >> s & 1 | (b[at + y * 2 + 1] >> s & 1) << 1 | (b[at + 16 + y * 2] >> s & 1) << 2 | (b[at + 17 + y * 2] >> s & 1) << 3; } } };
export class Pce extends Cpu6502 implements Machine {
  wide = 256; high = 224; hz = 59.83; aspect = 8 / 7; px = new Uint32Array(512 * 242); private rom: Bytes; private ram = new Uint8Array(0x8000); private map = new Uint8Array(128); private vram = new Uint16Array(0x8000); private sat = new Uint16Array(256); private vce = new Uint16Array(512); private ca = 0; private vr = new Uint16Array(32); private sel = 0; private rb = 0; private st = 0; private left = 0; private tr = 0; private ton = false; private mask = 0; private flag = 0; private due = 0; private yo = 0; private dma = false; private clk = 0; private joy = 0;
  constructor(rom: Bytes) {
    super(true); this.rom = rom.length % 8192 === 512 ? rom.subarray(512) : rom; const n = Math.max(1, Math.ceil(this.rom.length / 8192)); for (let i = 0; i < 128; i++) this.map[i] = n === 48 ? (i < 64 ? i % 32 : 32 + i % 16) : n === 64 ? (i < 64 ? i : 32 + i % 32) : i % n;
    this.mpr.fill(0); this.mpr[7] = 0; this.fast = false; this.pc = this.rd(0xfffe) | this.rd(0xffff) << 8; this.vr[11] = 31; this.vr[12] = 0xf02; this.vr[13] = 239;
  }
  rd(a: number): number {
    const b = this.mpr[a >> 13], o = a & 0x1fff; if (b < 0x80) return this.rom[this.map[b] * 8192 + o] ?? 255; if (b >= 0xf8 && b < 0xfc) return this.ram[(b & 3) << 13 | o]; if (b !== 0xff) return 255; if (o < 0x400) { switch (o & 3) { case 0: { const s = this.st; this.st = 0; this.flag &= ~2; return s; } case 2: return this.rb & 255; case 3: { const v = this.rb >> 8; if (this.sel === 2) { this.vr[1] += this.inc(); this.rb = this.vram[this.vr[1] & 0x7fff]; } return v; } } return 0; }
    if (o < 0x800) { if ((o & 7) === 4) return this.vce[this.ca] & 255; if ((o & 7) === 5) { const v = this.vce[this.ca] >> 8 | 0xfe; this.ca = this.ca + 1 & 511; return v; } return 255; } if (o >= 0xc00 && o < 0x1000) return this.left >> 10 & 127; if (o >= 0x1000 && o < 0x1400) return this.joy & 2 ? 0xb0 : 0xbf; if (o >= 0x1400 && o < 0x1800) return (o & 3) === 2 ? this.mask : (o & 3) === 3 ? this.flag : 0; return 0;
  }
  private inc() { return [1, 32, 64, 128][this.vr[5] >> 11 & 3]; }
  wr(a: number, v: number) {
    const b = this.mpr[a >> 13], o = a & 0x1fff; if (b >= 0xf8 && b < 0xfc) { this.ram[(b & 3) << 13 | o] = v; return; } if (b !== 0xff) return; if (o < 0x400) { this.vdc(o & 3, v); return; }
    if (o < 0x800) { switch (o & 7) { case 0: this.clk = v & 3; return; case 2: this.ca = this.ca & 256 | v; return; case 3: this.ca = this.ca & 255 | (v & 1) << 8; return; case 4: this.vce[this.ca] = this.vce[this.ca] & 256 | v; return; case 5: this.vce[this.ca] = this.vce[this.ca] & 255 | (v & 1) << 8; this.ca = this.ca + 1 & 511; } return; }
    if (o >= 0xc00 && o < 0x1000) { if (o & 1) { if (v & 1 && !this.ton) this.left = (this.tr + 1) * 1024; this.ton = !!(v & 1); } else this.tr = v & 127; } else if (o >= 0x1000 && o < 0x1400) this.joy = v; else if (o >= 0x1400 && o < 0x1800) { if ((o & 3) === 2) this.mask = v & 7; else if ((o & 3) === 3) this.flag &= ~4; }
  }
  vdc(p: number, v: number) {
    if (p === 0) { this.sel = v & 31; return; } if (p < 2) return; const r = this.vr, k = this.sel; if (k === 2) { if (p === 2) this.lo = v; else { if (r[0] < 0x8000) this.vram[r[0]] = this.lo | v << 8; r[0] += this.inc(); } return; } r[k] = p === 2 ? r[k] & 0xff00 | v : r[k] & 255 | v << 8; if (k === 1 && p === 3) this.rb = this.vram[r[1] & 0x7fff]; if (k === 8) this.yo = r[8];
    if (k === 18 && p === 3) { const sd = r[15] & 4 ? -1 : 1, dd = r[15] & 8 ? -1 : 1; let n = r[18] + 1; while (n--) { if (r[17] < 0x8000) this.vram[r[17]] = this.vram[r[16] & 0x7fff]; r[16] += sd; r[17] += dd; } this.st |= 16; if (r[15] & 2) this.flag |= 2; } if (k === 19 && p === 3) this.dma = true;
  }
  private lo = 0;
  private go(n: number) { this.due += n; while (this.due > 0) { const f = this.flag & ~this.mask; if (f && !this.fi) { if (f & 4) this.irq(0xfffa); else if (f & 2) this.irq(0xfff8); } const t = this.t; this.step(); const c = (this.t - t) * (this.fast ? 1 : 4); this.due -= c; if (this.ton && (this.left -= c) <= 0) { this.left += (this.tr + 1) * 1024; this.flag |= 4; } } }
  run() {
    const r = this.vr; let w = Math.min(512, ((r[11] & 127) + 1) * 8); if (w < 128) w = 256; const h = Math.max(192, Math.min(242, (r[13] & 511) + 1)); if (w !== this.wide || h !== this.high) { this.wide = w; this.high = h; this.px.fill(COL[0]); } this.aspect = w > 400 ? 4 / 7 : w > 300 ? 6 / 7 : 8 / 7;
    for (let l = 0; l < 263; l++) { if (l === 0) this.yo = r[8]; if (r[5] & 4 && (r[6] & 1023) === l + 64) { this.st |= 4; this.flag |= 2; } if (l === h) { if (r[5] & 8) { this.st |= 32; this.flag |= 2; } if (this.dma || r[15] & 16) { for (let i = 0; i < 256; i++) this.sat[i] = this.vram[r[19] + i & 0x7fff]; this.dma = false; if (r[15] & 1) { this.st |= 8; this.flag |= 2; } } } this.go(300); if (l < h) this.draw(l); this.go(155); this.yo++; }
  }
  private draw(y: number) {
    const r = this.vr, v = this.vram, w = this.wide, o = y * w, px = this.px, B = LINE; B.fill(0);
    if (r[5] & 128) { const W = [32, 64, 128, 128][r[9] >> 4 & 3], H = r[9] & 64 ? 64 : 32, Y = this.yo & H * 8 - 1, row = (Y >> 3) * W; for (let x = 0; x < w; x++) { const X = x + r[7] & W * 8 - 1, e = v[row + (X >> 3)], p = (e & 0xfff) * 16 + (Y & 7) & 0x7fff, s = 7 - (X & 7), a = v[p], b = v[p + 8 & 0x7fff], c = a >> s & 1 | (a >> s + 8 & 1) << 1 | (b >> s & 1) << 2 | (b >> s + 8 & 1) << 3; if (c) B[x] = e >> 12 << 4 | c; } }
    if (r[5] & 64) { S.fill(0); for (let i = 0; i < 64; i++) { const q = i * 4, f = this.sat[q + 3], hh = [16, 32, 64, 64][f >> 12 & 3], ww = f & 256 ? 32 : 16, sy = (this.sat[q] & 1023) - 64; let row = y - sy; if (row < 0 || row >= hh) continue; const sx = (this.sat[q + 1] & 1023) - 32; if (f & 0x8000) row = hh - 1 - row; let n = this.sat[q + 2] >> 1 & 1023; if (ww === 32) n &= ~1; if (hh === 32) n &= ~2; else if (hh === 64) n &= ~6; n += (row >> 4) * 2;
      for (let k = 0; k < ww; k++) { const x = sx + k; if (x < 0 || x >= w || S[x]) continue; const z = f & 0x800 ? ww - 1 - k : k, p = (n + (z >> 4)) * 64 + (row & 15) & 0x7fff, s = 15 - (z & 15), c = v[p] >> s & 1 | (v[p + 16] >> s & 1) << 1 | (v[p + 32] >> s & 1) << 2 | (v[p + 48] >> s & 1) << 3; if (!c) continue; S[x] = 1; if (f & 128 || !B[x]) B[x] = 256 | (f & 15) << 4 | c; } } }
    for (let x = 0; x < w; x++) px[o + x] = COL[this.vce[B[x]]];
  }
  art(): Image | null { const b = new Uint8Array(this.vram.buffer), at: number[] = []; for (let i = 0; i < b.length; i += 32) { let on = 0; for (let k = 0; k < 32; k++) on |= b[i + k]; if (on) at.push(i); } return at.length < 8 ? null : sheet(b, WORDS, at, Array.from({ length: 16 }, (_, i) => COL[this.vce[i]])); }
}
const LINE = new Uint16Array(512), S = new Uint8Array(512);
