// Game Boy and Game Boy Color: enough of the machine to draw what the cartridge draws.
import { Sm83 } from '../chip-music/cpu-z80.ts';
import type { Bytes } from '../../core/types.ts';
import { bgr555, ramp, sheet, TILE, type Image, type Machine } from './lib.ts';
const GREEN = Uint32Array.from(ramp(0xe0f8d0, 0x88c070, 0x346856, 0x081820));

export class Gb extends Sm83 implements Machine {
  wide = 160; high = 144; hz = 59.73; px = new Uint32Array(160 * 144).fill(GREEN[0]); private rom: Bytes; private cgb: boolean; private mbc: number; private bank = 1; private hi = 0; private mode1 = 0; private ram = new Uint8Array(0x20000); private rb = 0; private banks: number;
  private vram = new Uint8Array(0x4000); private vb = 0; private wram = new Uint8Array(0x8000); private wb = 1; private oam = new Uint8Array(160); private hram = new Uint8Array(128); private io = new Uint8Array(128); private ie = 0; private bgp = new Uint8Array(64).fill(255); private obp = new Uint8Array(64); private dbl = false; private div = 0; private tac = 0; private ly = 0; private mode = 0; private win = 0; private due = 0; private hd = -1; private hs = 0; private ht = 0; private line = new Uint8Array(160); private stat = false;
  constructor(rom: Bytes) {
    super(); this.rom = rom; this.cgb = !!(rom[0x143] & 0x80); const t = rom[0x147]; this.mbc = t === 0 || t === 8 || t === 9 ? 0 : t < 4 || t === 0xff ? 1 : t < 7 ? 2 : t >= 0xf && t < 0x14 ? 3 : 5; this.banks = Math.max(2, Math.ceil(rom.length / 0x4000));
    this.r.set(this.cgb ? [0, 0, 0xff, 0x56, 0, 0x0d, 0x80, 0x11] : [0, 0x13, 0, 0xd8, 1, 0x4d, 0xb0, 1]); this.pc = 0x100; this.sp = 0xfffe; this.io[0x40] = 0x91; this.io[0x47] = 0xfc; this.io[0x48] = this.io[0x49] = 0xff;
  }
  rd(a: number): number {
    if (a < 0x4000) return this.rom[this.mode1 && this.mbc === 1 ? (this.hi << 5) % this.banks * 0x4000 + a : a] ?? 255; if (a < 0x8000) return this.rom[(this.bank % this.banks) * 0x4000 + a - 0x4000] ?? 255; if (a < 0xa000) return this.vram[this.vb << 13 | a & 0x1fff]; if (a < 0xc000) return this.mbc === 3 && this.rb > 7 ? 0 : this.ram[(this.rb & 15) << 13 | a & 0x1fff];
    if (a < 0xfe00) return this.wram[(a & 0x1000 ? this.wb << 12 : 0) | a & 0xfff]; if (a < 0xfea0) return this.oam[a - 0xfe00]; if (a < 0xff00) return 0; if (a >= 0xff80) return a === 0xffff ? this.ie : this.hram[a & 127]; const p = a & 127;
    switch (p) { case 0: return this.io[0] | 0xcf; case 4: return this.div >> 8 & 255; case 0x0f: return this.io[15] | 0xe0; case 0x41: return this.io[0x41] & 0x78 | 0x80 | (this.ly === this.io[0x45] ? 4 : 0) | (this.io[0x40] & 128 ? this.mode : 0); case 0x44: return this.ly; case 0x4d: return this.cgb ? (this.dbl ? 0x80 : 0) | this.io[0x4d] & 1 | 0x7e : 255; case 0x4f: return this.cgb ? this.vb | 0xfe : 255; case 0x55: return this.hd < 0 ? 0xff : this.hd; case 0x69: return this.bgp[this.io[0x68] & 63]; case 0x6b: return this.obp[this.io[0x6a] & 63]; case 0x70: return this.cgb ? this.wb : 255; default: return p >= 0x10 && p < 0x40 && p !== 0x26 ? this.io[p] | 0 : this.io[p]; }
  }
  wr(a: number, v: number) {
    if (a < 0x8000) { this.map(a, v); return; } if (a < 0xa000) { this.vram[this.vb << 13 | a & 0x1fff] = v; return; } if (a < 0xc000) { if (!(this.mbc === 3 && this.rb > 7)) this.ram[(this.rb & 15) << 13 | a & 0x1fff] = v; return; } if (a < 0xfe00) { this.wram[(a & 0x1000 ? this.wb << 12 : 0) | a & 0xfff] = v; return; } if (a < 0xfea0) { this.oam[a - 0xfe00] = v; return; } if (a < 0xff00) return; if (a >= 0xff80) { if (a === 0xffff) this.ie = v; else this.hram[a & 127] = v; return; }
    const p = a & 127; switch (p) {
      case 4: this.div = 0; return; case 7: this.tac = v; this.io[7] = v | 0xf8; return; case 0x40: { const was = this.io[0x40]; this.io[0x40] = v; if ((was ^ v) & 128) { this.ly = 0; this.mode = 0; this.win = 0; this.fresh = true; } return; } case 0x44: return; case 0x46: for (let i = 0; i < 160; i++) this.oam[i] = this.rd(v << 8 | i); this.io[p] = v; return;
      case 0x4d: this.io[p] = v & 1; return; case 0x4f: if (this.cgb) this.vb = v & 1; return; case 0x51: this.hs = v << 8 | this.hs & 0xf0; return; case 0x52: this.hs = this.hs & 0xff00 | v & 0xf0; return; case 0x53: this.ht = (v & 31) << 8 | this.ht & 0xf0; return; case 0x54: this.ht = this.ht & 0x1f00 | v & 0xf0; return;
      case 0x55: if (!this.cgb) return; if (this.hd >= 0 && !(v & 128)) { this.hd = -1; return; } if (v & 128) this.hd = v & 127; else { for (let i = 0; i <= (v & 127); i++) this.block(); this.hd = -1; } return;
      case 0x68: case 0x6a: this.io[p] = v; return; case 0x69: case 0x6b: { const pal = p === 0x69 ? this.bgp : this.obp, i = this.io[p - 1]; pal[i & 63] = v; if (i & 128) this.io[p - 1] = 128 | i + 1 & 63; return; } case 0x70: if (this.cgb) this.wb = v & 7 || 1; return; default: this.io[p] = v;
    }
  }
  private fresh = false; private block() { for (let i = 0; i < 16; i++) this.vram[this.vb << 13 | this.ht + i & 0x1fff] = this.rd(this.hs + i & 0xffff); this.hs += 16; this.ht += 16; }
  private map(a: number, v: number) {
    if (this.mbc === 1) { if (a >= 0x2000 && a < 0x4000) this.bank = this.bank & 0x60 | (v & 31 || 1); else if (a >= 0x4000 && a < 0x6000) { this.hi = v & 3; this.bank = this.bank & 31 | (v & 3) << 5; if (this.mode1) this.rb = v & 3; } else if (a >= 0x6000) { this.mode1 = v & 1; this.rb = v & 1 ? this.hi : 0; } }
    else if (this.mbc === 2) { if (a < 0x4000 && a & 0x100) this.bank = v & 15 || 1; } else if (this.mbc === 3) { if (a >= 0x2000 && a < 0x4000) this.bank = v || 1; else if (a >= 0x4000 && a < 0x6000) this.rb = v & 15; }
    else if (this.mbc === 5) { if (a >= 0x2000 && a < 0x3000) this.bank = this.bank & 0x100 | v; else if (a >= 0x3000 && a < 0x4000) this.bank = this.bank & 255 | (v & 1) << 8; else if (a >= 0x4000 && a < 0x6000) this.rb = v & 15; }
  }
  private check() { const s = this.io[0x41], on = !!(this.io[0x40] & 128) && (!!(s & 8 && this.mode === 0) || !!(s & 32 && this.mode === 2) || !!(s & 16 && this.mode === 1) || !!(s & 64 && this.ly === this.io[0x45])); if (on && !this.stat) this.io[15] |= 2; this.stat = on; }
  private go(n: number) {
    this.due += n; const k = this.dbl ? 2 : 1;
    while (this.due > 0) {
      const f = this.ie & this.io[15] & 31; if (f) { if (this.halt) this.halt = false; if (this.ime) { const b = 31 - Math.clz32(f & -f); this.io[15] &= ~(1 << b); this.ime = false; this.push(this.pc); this.pc = 0x40 + b * 8; this.t += 20; } }
      const t = this.t; if (this.dead) { this.due = 0; return; } if (!this.halt && this.rd(this.pc) === 0x10) { this.pc = this.pc + 2 & 0xffff; if (this.io[0x4d] & 1) { this.dbl = !this.dbl; this.io[0x4d] = 0; } this.t += 4; } else this.step();
      const c = this.t - t, was = this.div; this.div = was + c & 0xffff; this.due -= c / k; if (this.tac & 4) { const sh = [10, 4, 6, 8][this.tac & 3]; let n = (was + c >> sh) - (was >> sh); while (n-- > 0) if (++this.io[5] === 0) { this.io[5] = this.io[6]; this.io[15] |= 4; } }
    }
  }
  run() {
    this.fresh = false; for (let l = 0; l < 154; l++) {
      if (!(this.io[0x40] & 128)) { this.go(456); this.ly = 0; if (l < 144 && !this.fresh) this.px.fill(this.cgb ? 0xffffffff : GREEN[0], l * 160, l * 160 + 160); if (this.fresh) { this.fresh = false; l = -1; } continue; }
      this.ly = l; if (l < 144) { this.mode = 2; this.check(); this.go(80); this.mode = 3; this.check(); this.go(172); if (this.io[0x40] & 128) this.draw(l); this.mode = 0; this.check(); if (this.hd >= 0) { this.block(); if (--this.hd < 0) this.hd = -1; } this.go(204); }
      else { if (l === 144) { this.mode = 1; this.io[15] |= 1; this.win = 0; } this.check(); this.go(456); }
      if (this.fresh) { this.fresh = false; if (this.io[0x40] & 128) l = -1; }
      if (++this.guard > 400) break;
    } this.guard = 0;
  }
  private guard = 0;
  private draw(y: number) {
    const io = this.io, c = io[0x40], v = this.vram, L = this.line, o = y * 160, cg = this.cgb, px = this.px, scx = io[0x43], wx = io[0x4b] - 7, inWin = !!(c & 32) && y >= io[0x4a] && wx < 160, pri = PRI;
    for (let x = 0; x < 160; x++) {
      const w = inWin && x >= wx, X = w ? x - wx : x + scx & 255, Y = w ? this.win : y + io[0x42] & 255, m = c & (w ? 64 : 8) ? 0x1c00 : 0x1800, at = m + (Y >> 3) * 32 + (X >> 3), tile = v[at], fl = cg ? v[at | 0x2000] : 0; if (!cg && !(c & 1)) { L[x] = 0; pri[x] = 0; px[o + x] = GREEN[0]; continue; }
      const ty = fl & 64 ? 7 - (Y & 7) : Y & 7, p = (c & 16 ? tile * 16 : 0x1000 + (tile << 24 >> 24) * 16) + ty * 2 | (fl & 8 ? 0x2000 : 0), s = fl & 32 ? X & 7 : 7 - (X & 7), i = v[p] >> s & 1 | (v[p + 1] >> s & 1) << 1; L[x] = i; pri[x] = fl & 128;
      if (cg) { const q = (fl & 7) * 8 + i * 2; px[o + x] = bgr555[(this.bgp[q] | this.bgp[q + 1] << 8) & 0x7fff]; } else px[o + x] = GREEN[io[0x47] >> i * 2 & 3];
    }
    if (inWin) this.win++; if (!(c & 2)) return; const tall = c & 4 ? 16 : 8, on: number[] = []; for (let i = 0; i < 40 && on.length < 10; i++) { const sy = this.oam[i * 4] - 16; if (y >= sy && y < sy + tall) on.push(i); } if (!cg) on.sort((a, b) => this.oam[a * 4 + 1] - this.oam[b * 4 + 1] || a - b);
    for (let k = on.length - 1; k >= 0; k--) {
      const q = on[k] * 4, sx = this.oam[q + 1] - 8, f = this.oam[q + 3]; let row = y - this.oam[q] + 16; if (f & 64) row = tall - 1 - row; const t = tall === 16 ? this.oam[q + 2] & 254 : this.oam[q + 2], p = t * 16 + row * 2 | (cg && f & 8 ? 0x2000 : 0);
      for (let x = 0; x < 8; x++) { const X = sx + x; if (X < 0 || X > 159) continue; const s = f & 32 ? x : 7 - x, i = v[p] >> s & 1 | (v[p + 1] >> s & 1) << 1; if (!i || L[X] && (cg ? c & 1 && (f & 128 || pri[X]) : f & 128)) continue; if (cg) { const z = (f & 7) * 8 + i * 2; px[o + X] = bgr555[(this.obp[z] | this.obp[z + 1] << 8) & 0x7fff]; } else px[o + X] = GREEN[io[f & 16 ? 0x49 : 0x48] >> i * 2 & 3]; }
    }
  }
  art(): Image | null { const at: number[] = []; for (let i = 0; i < (this.cgb ? 0x4000 : 0x1800); i += 16) if ((i & 0x1fff) < 0x1800) at.push(i); const used = at.filter(p => { for (let i = 0; i < 16; i++) if (this.vram[p + i]) return true; return false; }); return used.length < 4 ? null : sheet(this.vram, TILE.gb, used, GREEN); }
}
const PRI = new Uint8Array(160);
