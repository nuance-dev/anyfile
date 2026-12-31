// Mega Drive, sold as Genesis: a 68000 with a small Z80 beside it, two planes, a window and 80 sprites.
import { Cpu68k } from '../chip-music/cpu-68k.ts';
import { Z80 } from '../chip-music/cpu-z80.ts';
import type { Bytes } from '../../core/types.ts';
import { rgb, sheet, TILE, type Image, type Machine } from './lib.ts';
const LEVEL = [0, 52, 87, 116, 144, 172, 206, 255], COL = Uint32Array.from({ length: 512 }, (_, v) => rgb(LEVEL[v & 7], LEVEL[v >> 3 & 7], LEVEL[v >> 6]));

class Side extends Z80 {
  ram = new Uint8Array(0x2000); bank = 0; private rom: Bytes; constructor(rom: Bytes) { super(); this.rom = rom; }
  rd(a: number): number { return a < 0x4000 ? this.ram[a & 0x1fff] : a < 0x6000 ? 0 : a >= 0x8000 ? this.rom[this.bank * 0x8000 + (a & 0x7fff)] ?? 255 : 255; }
  wr(a: number, v: number) { if (a < 0x4000) this.ram[a & 0x1fff] = v; else if (a >= 0x6000 && a < 0x6100) this.bank = this.bank >> 1 | (v & 1) << 8; } in() { return 255; } out() { /* nothing there */ }
}
export class Genesis extends Cpu68k implements Machine {
  wide = 320; high = 224; hz = 59.92; aspect?: number; px = new Uint32Array(320 * 240); private rom: Bytes; private ram = new Uint8Array(0x10000); private sram = new Uint8Array(0x10000); private z80: Side; private bus = false; private reset = true; private th = [0x40, 0x40, 0x40]; private region: number;
  private vram = new Uint8Array(0x10000); private cram = new Uint16Array(64); private vs = new Uint16Array(40); private reg = new Uint8Array(32); private ad = 0; private code = 0; private pend = false; private fill = false; private vb = true; private vint = false; private hint = false; private hc = 0; private line = 0; private due = 0; private zdue = 0;
  constructor(rom: Bytes) { super(); this.rom = rom; this.z80 = new Side(rom); const g = String.fromCharCode(...rom.subarray(0x1f0, 0x1f3)).toUpperCase(); this.region = /U|4|F|C/.test(g) || !/[JE18]/.test(g) ? 0xa0 : /J|1/.test(g) ? 0x20 : 0xe0; this.r[15] = this.long(0); this.pc = this.long(4); this.reg[15] = 2; }
  private long(a: number) { return this.r16(a) << 16 | this.r16(a + 2); }
  r8(a: number): number { if (a < 0x400000) return a >= 0x200000 && a >= this.rom.length ? this.sram[a & 0xffff] : this.rom[a] ?? 0; if (a >= 0xe00000) return this.ram[a & 0xffff]; if (a >= 0xa00000 && a < 0xa04000) return this.z80.ram[a & 0x1fff]; if (a >= 0xc00000 && a < 0xc00020) { const w = this.r16(a & ~1); return a & 1 ? w & 255 : w >> 8; } if (a >= 0xa10000 && a < 0xa10020) { const k = a >> 1 & 15; return k === 0 ? this.region : k < 4 ? k === 3 ? 0x7f : this.th[k - 1] & 0x40 ? 0x7f : 0x33 : 0; } if (a === 0xa11100) return this.bus ? 0 : 1; return 0; }
  r16(a: number): number {
    if (a < 0x400000) return a >= 0x200000 && a >= this.rom.length ? this.sram[a & 0xffff] << 8 | this.sram[a + 1 & 0xffff] : (this.rom[a] ?? 0) << 8 | (this.rom[a + 1] ?? 0); if (a >= 0xe00000) return this.ram[a & 0xffff] << 8 | this.ram[a + 1 & 0xffff];
    if (a >= 0xc00000 && a < 0xc00020) { const k = a & 0x1c; if (k < 4) { this.pend = false; let v = 0; const q = this.ad; if (this.code === 0) v = this.vram[q & 0xfffe] << 8 | this.vram[q & 0xfffe | 1]; else if (this.code === 8) v = this.cram[q >> 1 & 63]; else if (this.code === 4) v = this.vs[(q >> 1 & 63) % 40]; this.ad = q + this.reg[15] & 0xffff; return v; } if (k < 8) { this.pend = false; const s = 0x3600 | (this.vint ? 128 : 0) | (this.vb || !(this.reg[1] & 64) ? 8 : 0) | (this.due < 100 ? 4 : 0); return s; } const l = this.line > 0xea ? this.line - 6 : this.line; return (l & 255) << 8 | (488 - this.due) * 180 / 488 & 255; }
    return a === 0xa11100 ? this.bus ? 0 : 0x100 : this.r8(a) << 8 | this.r8(a + 1);
  }
  w8(a: number, v: number) {
    if (a >= 0xe00000) this.ram[a & 0xffff] = v; else if (a >= 0xa00000 && a < 0xa04000) this.z80.ram[a & 0x1fff] = v; else if (a >= 0xa06000 && a < 0xa06100) this.z80.wr(0x6000, v); else if (a >= 0xc00000 && a < 0xc00020) this.w16(a & ~1, v << 8 | v); else if (a >= 0xa10000 && a < 0xa10020) { const k = a >> 1 & 15; if (k > 0 && k < 4) this.th[k - 1] = v; }
    else if (a === 0xa11100) this.bus = !!(v & 1); else if (a === 0xa11200) this.hold(v & 1); else if (a >= 0x200000 && a < 0x210000) this.sram[a & 0xffff] = v;
  }
  private hold(v: number) { if (v && this.reset) { const z = this.z80; z.pc = 0; z.iff = 0; z.im = 0; z.halt = false; } this.reset = !v; }
  w16(a: number, v: number) {
    if (a >= 0xe00000) { this.ram[a & 0xffff] = v >> 8; this.ram[a + 1 & 0xffff] = v; return; } if (a >= 0xc00000 && a < 0xc00020) { if ((a & 0x1c) < 4) this.data(v); else if ((a & 0x1c) < 8) this.ctl(v); return; } if (a === 0xa11100) { this.bus = !!(v & 0x100); return; } if (a === 0xa11200) { this.hold(v & 0x100); return; } if (a >= 0xa00000 && a < 0xa04000) { this.z80.ram[a & 0x1fff] = v >> 8; return; } this.w8(a, v >> 8); this.w8(a + 1, v & 255);
  }
  private data(v: number) {
    this.pend = false; this.store(v); if (this.fill) { this.fill = false; let n = (this.reg[19] | this.reg[20] << 8) || 65536; const b = v >> 8; while (n--) { if ((this.code & 15) === 1) this.vram[this.ad ^ 1] = b; else if ((this.code & 15) === 3) this.cram[this.ad >> 1 & 63] = v; this.ad = this.ad + this.reg[15] & 0xffff; } }
  }
  private store(v: number) { const q = this.ad; switch (this.code & 15) { case 1: if (q & 1) { this.vram[q & 0xfffe] = v; this.vram[q] = v >> 8; } else { this.vram[q] = v >> 8; this.vram[q | 1] = v; } break; case 3: this.cram[q >> 1 & 63] = v; break; case 5: this.vs[(q >> 1 & 63) % 40] = v & 0x7ff; } this.ad = q + this.reg[15] & 0xffff; }
  private ctl(v: number) {
    if (!this.pend) { if ((v & 0xc000) === 0x8000) { const k = v >> 8 & 31; if (k < 24) this.reg[k] = v; this.code = 0; return; } this.pend = true; this.code = this.code & 0x3c | v >> 14; this.ad = this.ad & 0xc000 | v & 0x3fff; return; }
    this.pend = false; this.code = this.code & 3 | v >> 2 & 0x3c; this.ad = this.ad & 0x3fff | (v & 3) << 14; if (!(this.code & 32) || !(this.reg[1] & 16)) return; const mode = this.reg[23] >> 6; let n = (this.reg[19] | this.reg[20] << 8) || 65536;
    if (mode === 2) { this.fill = true; return; } if (mode === 3) { let s = this.reg[21] | this.reg[22] << 8; while (n--) { this.vram[this.ad] = this.vram[s]; s = s + 1 & 0xffff; this.ad = this.ad + this.reg[15] & 0xffff; } return; }
    let s = (this.reg[21] | this.reg[22] << 8 | (this.reg[23] & 127) << 16) * 2; const top = s & 0xfe0000; this.t += Math.min(n * 2, 60000); while (n--) { this.store(this.r16(s)); s = top | s + 2 & 0x1ffff; }
  }
  private spend(n: number) {
    this.due += n; while (this.due > 0) { const t = this.t; if (this.vint && this.reg[1] & 32 && this.im < 6) { this.vint = false; this.exception(30, 6); } else if (this.hint && this.reg[0] & 16 && this.im < 4) { this.hint = false; this.exception(28, 4); } if (this.halt) { this.t += this.due; this.due = 0; return; } this.step(); this.due -= this.t - t; if (this.due < -20000) this.due = -20000; }
  }
  run() {
    const w = this.reg[12] & 1 ? 320 : 256, h = this.reg[1] & 8 ? 240 : 224; if (w !== this.wide || h !== this.high) { this.wide = w; this.high = h; } this.aspect = w === 256 ? 8 / 7 : 32 / 35;
    for (let l = 0; l < 262; l++) {
      this.line = l; if (l === 0) { this.vb = false; this.hc = this.reg[10]; } if (l === h) { this.vb = true; this.vint = true; if (!this.reset) this.z80.int(); }
      if (l < h) { if (--this.hc < 0) { this.hc = this.reg[10]; this.hint = true; } } this.spend(400); if (l < h) this.draw(l); this.spend(88);
      if (!this.bus && !this.reset) { this.zdue += 228; const z = this.z80; while (this.zdue > 0) { const t = z.t; z.step(); this.zdue -= z.t - t; } }
    }
  }
  private draw(y: number) {
    const w = this.wide, o = y * w, r = this.reg, v = this.vram, px = this.px, bg = COL9(this.cram[r[7] & 63]); if (!(r[1] & 64)) { px.fill(bg, o, o + w); return; }
    const OUT = LINE, PR = RANK; OUT.fill(0); PR.fill(0); const W = [32, 64, 64, 128][r[16] & 3], H = [32, 64, 64, 128][r[16] >> 4 & 3], hs = (r[13] & 63) << 10, ho = hs + [0, (y & 7) * 4, (y & 248) * 4, y * 4][r[11] & 3];
    const plane = (nt: number, p: number, from: number, to: number) => {
      const sx = v[ho + p * 2] << 8 | v[ho + p * 2 + 1]; for (let x = from; x < to;) { const sy = this.vs[r[11] & 4 ? ((x >> 4) * 2 + p) % 40 : p], Y = y + sy & H * 8 - 1, X = x - sx & W * 8 - 1, e = nt + ((Y >> 3) * W + (X >> 3)) * 2 & 0xffff, c = v[e] << 8 | v[e + 1], n = Math.min(8 - (X & 7), to - x), row = (c & 0x7ff) * 32 + (c & 0x1000 ? 7 - (Y & 7) : Y & 7) * 4, rank = c & 0x8000 ? 4 : 1, pal = c >> 9 & 0x30;
        for (let i = 0; i < n; i++) { const k = c & 0x800 ? 7 - (X + i & 7) : X + i & 7, b = v[row + (k >> 1)], q = k & 1 ? b & 15 : b >> 4; if (q && PR[x + i] <= rank + (p ? 0 : 1)) { OUT[x + i] = pal | q; PR[x + i] = rank + (p ? 0 : 1); } } x += n; }
    };
    plane((r[4] & 7) << 13, 1, 0, w); let wa = 0, wb = 0; { const wy = (r[18] & 31) * 8, wx = (r[17] & 31) * 16; if (r[18] & 128 ? y >= wy : y < wy) wb = w; else if (r[17] & 128) { wa = Math.min(w, wx); wb = w; } else wb = Math.min(w, wx); }
    const na = (r[2] & 56) << 10; if (wa > 0) plane(na, 0, 0, wa); if (wb < w) plane(na, 0, wb, w);
    if (wb > wa) { const W2 = w === 320 ? 64 : 32, nt = (r[3] & (w === 320 ? 60 : 62)) << 10; for (let x = wa; x < wb; x++) { const e = nt + ((y >> 3) * W2 + (x >> 3)) * 2 & 0xffff, c = v[e] << 8 | v[e + 1], k = c & 0x800 ? 7 - (x & 7) : x & 7, b = v[(c & 0x7ff) * 32 + (c & 0x1000 ? 7 - (y & 7) : y & 7) * 4 + (k >> 1)], q = k & 1 ? b & 15 : b >> 4, rank = c & 0x8000 ? 5 : 2; if (q && PR[x] <= rank) { OUT[x] = c >> 9 & 0x30 | q; PR[x] = rank; } } }
    const st = (r[5] & (w === 320 ? 126 : 127)) << 9; let i = 0, dots = 0, on = 0; HIT.fill(0); for (let n = 0; n < (w === 320 ? 80 : 64); n++) {
      const e = st + i * 8, sy = ((v[e] & 3) << 8 | v[e + 1]) - 128, vh = (v[e + 2] & 3) + 1, hw = (v[e + 2] >> 2 & 3) + 1, next = v[e + 3] & 127; let row = y - sy; if (row >= 0 && row < vh * 8) { const c = v[e + 4] << 8 | v[e + 5], raw = (v[e + 6] & 1) << 8 | v[e + 7], sx = raw - 128; if (!raw && on) break; on++; if (on > (w === 320 ? 20 : 16) || (dots += hw * 8) > w) break; if (c & 0x1000) row = vh * 8 - 1 - row; const rank = c & 0x8000 ? 6 : 3;
        for (let k = 0; k < hw * 8; k++) { const x = sx + k; if (x < 0 || x >= w || HIT[x]) continue; const z = c & 0x800 ? hw * 8 - 1 - k : k, b = v[((c & 0x7ff) + (z >> 3) * vh + (row >> 3)) * 32 + (row & 7) * 4 + ((z & 7) >> 1) & 0xffff], q = z & 1 ? b & 15 : b >> 4; if (!q) continue; HIT[x] = 1; if (PR[x] <= rank) { OUT[x] = c >> 9 & 0x30 | q; PR[x] = rank; } } }
      if (!next) break; i = next; }
    for (let x = 0; x < w; x++) px[o + x] = OUT[x] & 15 ? COL9(this.cram[OUT[x]]) : bg;
  }
  art(): Image | null { const v = this.vram, at: number[] = []; for (let i = 0; i < 0x10000; i += 32) { const p = i >> 13; if (p === (this.reg[4] & 7) || p === (this.reg[2] >> 3 & 7)) continue; let on = 0; for (let k = 0; k < 32; k++) on |= v[i + k]; if (on) at.push(i); } let k = 0, most = 0; for (let p = 0; p < 4; p++) { const n = new Set(this.cram.subarray(p * 16, p * 16 + 16)).size; if (n > most) { most = n; k = p; } } return at.length < 8 ? null : sheet(v, TILE.four, at, Array.from({ length: 16 }, (_, i) => COL9(this.cram[k * 16 + i]))); }
}
const COL9 = (c: number) => COL[c >> 1 & 7 | c >> 2 & 0x38 | c >> 3 & 0x1c0], LINE = new Uint8Array(320), RANK = new Uint8Array(320), HIT = new Uint8Array(320);

/** Copier files hold the odd and the even bytes apart, 16 KB at a time. */
export function straight(b: Bytes): Bytes {
  if (b.length < 1024 || b[8] !== 0xaa || b[9] !== 0xbb || (b.length - 512) % 0x4000) return b; const o = new Uint8Array(b.length - 512); for (let k = 0; k < o.length; k += 0x4000) for (let i = 0; i < 0x2000; i++) { o[k + i * 2 + 1] = b[512 + k + i]; o[k + i * 2] = b[512 + k + 0x2000 + i]; } return o;
}
