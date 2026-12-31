// Atari 2600: there is no picture memory, the program draws every line as the beam passes.
import { Cpu6502 } from '../chip-music/cpu-6502.ts';
import type { Bytes } from '../../core/types.ts';
import { rgb, type Machine } from './lib.ts';
const COL = Uint32Array.from({ length: 128 }, (_, i) => { const h = i >> 3, y = .04 + (i & 7) / 7 * .9, a = (180 - 25.7 * (h - 1)) * Math.PI / 180, s = h ? .17 : 0, u = s * Math.cos(a), v = s * Math.sin(a) * 1.25, c = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255))); return i ? rgb(c(y + 1.14 * v), c(y - .395 * u - .581 * v), c(y + 2.03 * u)) : 0xff000000; });
const ROWS = 320, COPIES = [[0], [0, 16], [0, 32], [0, 16, 32], [0, 64], [0], [0, 32, 64], [0]];
export class Atari2600 extends Cpu6502 implements Machine {
  wide = 160; high = 192; hz = 59.92; aspect = 12 / 7; px = new Uint32Array(160 * 256); private rom: Bytes; private ram = new Uint8Array(128); private bank = 0; private kind: string; private e0 = [4, 5, 6, 7]; private extra = new Uint8Array(256); private sc = false; private g = new Uint8Array(64); private pos = [0, 0, 0, 0, 0]; private gr = [0, 0]; private old = [0, 0]; private enb = 0; private cl = 0; private row = 0; private buf = new Uint32Array(160 * ROWS); private vis = new Uint8Array(ROWS); private tv = 0; private tt = 0; private ti = 1024; private done = false; private n = 0; private top = 40; private hb = false; private cx = new Uint8Array(8);
  constructor(rom: Bytes) {
    super(); this.rom = rom; const n = rom.length; this.kind = n <= 4096 ? '' : n === 8192 ? find(rom, [[0x8d, 0xe0, 0x1f], [0x8d, 0xe0, 0x5f], [0xad, 0xe0, 0x1f], [0xad, 0xe9, 0xff], [0xad, 0xed, 0xff], [0xad, 0xf3, 0xbf], [0x0c, 0xe0, 0x1f]]) ? 'E0' : !find(rom, [[0x8d, 0xf8, 0xff], [0xad, 0xf8, 0xff], [0x8d, 0xf9, 0xff], [0xad, 0xf9, 0xff], [0x8d, 0xf8, 0x1f], [0xad, 0xf8, 0x1f], [0x2c, 0xf9, 0xff], [0x2c, 0xf8, 0xff], [0xad, 0xf9, 0x1f]]) && count(rom, 0x85, 0x3f) > 1 ? '3F' : 'F8' : n === 12288 ? 'FA' : n === 16384 ? 'F6' : n === 32768 ? 'F4' : '3F';
    if (n >= 8192 && n <= 32768 && this.kind[0] === 'F') { this.sc = true; for (let b = 0; b < n && this.sc; b += 4096) for (let i = 1; i < 256; i++) if (rom[b + i] !== rom[b]) { this.sc = false; break; } } if (this.kind === 'FA') this.sc = true;
    this.bank = Math.max(0, Math.floor(n / 4096) - 1); this.pc = this.rd(0xfffc) | this.rd(0xfffd) << 8;
  }
  private hot(a: number) { const k = this.kind, h = a & 0xfff; if (k === 'F8' && h > 0xff7 && h < 0xffa) this.bank = h - 0xff8; else if (k === 'F6' && h > 0xff5 && h < 0xffa) this.bank = h - 0xff6; else if (k === 'F4' && h > 0xff3 && h < 0xffc) this.bank = h - 0xff4; else if (k === 'FA' && h > 0xff7 && h < 0xffb) this.bank = h - 0xff8; else if (k === 'E0' && h >= 0xfe0 && h < 0xff8) this.e0[h - 0xfe0 >> 3] = h & 7; }
  rd(a: number): number {
    a &= 0x1fff; if (a & 0x1000) { this.hot(a); const h = a & 0xfff, k = this.kind, m = k === 'FA' ? 256 : 128; if (this.sc && h >= m && h < m * 2) return this.extra[h - m]; if (k === 'E0') return this.rom[(h >= 0xc00 ? 7 : this.e0[h >> 10]) * 1024 + (h & 1023)]; if (k === '3F') return h >= 0x800 ? this.rom[this.rom.length - 0x800 + (h & 0x7ff)] : this.rom[this.lo * 0x800 % this.rom.length + h]; return this.rom[(this.bank * 4096 + h) % this.rom.length]; }
    if (!(a & 0x80)) { const r = a & 15; if (r < 8) { this.catch(); return this.cx[r]; } return r < 12 ? 0 : 0x80; } if (!(a & 0x200)) return this.ram[a & 127]; if (a & 4) { if (a & 1) return this.t - this.tt > this.tv * this.ti ? 0x80 : 0; const d = this.t - this.tt - 1, q = this.tv * this.ti; return d < q ? this.tv - 1 - Math.floor(d / this.ti) & 255 : 255 - (d - q) & 255; } return (a & 3) === 2 ? 0x0b : 0xff;
  }
  private lo = 0;
  wr(a: number, v: number) {
    a &= 0x1fff; if (a & 0x1000) { this.hot(a); if (this.sc && (a & 0xfff) < (this.kind === 'FA' ? 256 : 128)) this.extra[a & 255] = v; return; } if (this.kind === '3F' && a < 0x40) this.lo = v; if (a & 0x80) { if (!(a & 0x200)) this.ram[a & 127] = v; else if ((a & 0x14) === 0x14) { this.ti = [1, 8, 64, 1024][a & 3]; this.tv = v || 256; this.tt = this.t; } return; }
    const r = a & 63; if (r === 2) { this.t = Math.ceil(this.t / 76) * 76; return; } this.catch(); const g = this.g, x = this.cl - 68;
    switch (r) {
      case 0: if (v & 2 && !(g[0] & 2)) this.done = true; g[0] = v; return; case 0x10: case 0x11: this.pos[r - 16] = x < 0 ? 3 : (x + 5) % 160; return; case 0x12: case 0x13: case 0x14: this.pos[r - 16] = x < 0 ? 2 : (x + 4) % 160; return;
      case 0x1b: this.gr[0] = v; this.old[1] = this.gr[1]; return; case 0x1c: this.gr[1] = v; this.old[0] = this.gr[0]; this.enb = g[0x1f]; return; case 0x28: case 0x29: if (g[r] & 2 && !(v & 2)) this.pos[r - 38] = (this.pos[r - 40] + 4) % 160; g[r] = v; return;
      case 0x2a: for (let i = 0; i < 5; i++) { const m = g[0x20 + i] >> 4; this.pos[i] = (this.pos[i] - (m > 7 ? m - 16 : m) + 160) % 160; } if (x < 0) this.hb = true; return; case 0x2b: g.fill(0, 0x20, 0x25); return; case 0x2c: this.cx.fill(0); return; default: g[r] = v;
    }
  }
  private at = 0;
  /** Draws up to where the beam is now. */
  private catch() {
    const to = this.t * 3, g = this.g; let c = this.at; if (to - c > 228 * ROWS) c = to - 228 * ROWS; while (c < to) {
      const x = this.cl - 68; if (x >= 0 && this.row < ROWS) { let col = 0; if (!(g[1] & 2)) { col = this.dot(x); if (x < 8 && this.hb) col = 0; this.vis[this.row]++; } this.buf[this.row * 160 + x] = COL[col >> 1]; }
      if (++this.cl === 228) { this.cl = 0; this.row++; this.hb = false; } c++;
    } this.at = to;
  }
  private dot(x: number) {
    const g = this.g, k = x >> 2, i = k < 20 ? k : g[10] & 1 ? 39 - k : k - 20, pf = i < 4 ? g[13] >> 4 + i & 1 : i < 12 ? g[14] >> 11 - i & 1 : g[15] >> i - 12 & 1; let p0 = 0, p1 = 0, m0 = 0, m1 = 0, bl = 0;
    for (let p = 0; p < 2; p++) { const n = g[4 + p] & 7, b = g[0x25 + p] & 1 ? this.old[p] : this.gr[p], s = n === 5 ? 1 : n === 7 ? 2 : 0; if (b) for (const q of COPIES[n]) { const d = (x - this.pos[p] - q - (s ? 1 : 0) + 320) % 160 >> s; if (d < 8) { if (b >> (g[11 + p] & 8 ? d : 7 - d) & 1) { if (p) p1 = 1; else p0 = 1; } } } if (g[0x1d + p] & 2 && !(g[0x28 + p] & 2)) for (const q of COPIES[n]) { const d = (x - this.pos[2 + p] - q + 320) % 160; if (d < 1 << (g[4 + p] >> 4 & 3)) { if (p) m1 = 1; else m0 = 1; } } }
    if ((g[0x27] & 1 ? this.enb : g[0x1f]) & 2 && (x - this.pos[4] + 160) % 160 < 1 << (g[10] >> 4 & 3)) bl = 1; const cx = this.cx; if (m0) { if (p1) cx[0] |= 128; if (p0) cx[0] |= 64; if (pf) cx[4] |= 128; if (bl) cx[4] |= 64; } if (m1) { if (p0) cx[1] |= 128; if (p1) cx[1] |= 64; if (pf) cx[5] |= 128; if (bl) cx[5] |= 64; } if (p0) { if (pf) cx[2] |= 128; if (bl) cx[2] |= 64; if (p1) cx[7] |= 128; } if (p1) { if (pf) cx[3] |= 128; if (bl) cx[3] |= 64; } if (bl && pf) cx[6] |= 128; if (m0 && m1) cx[7] |= 64;
    const a = p0 || m0, b = p1 || m1; if (g[10] & 4) return pf || bl ? g[8] : a ? g[6] : b ? g[7] : g[9]; return a ? g[6] : b ? g[7] : bl ? g[8] : pf ? g[10] & 2 ? g[6 + (k < 20 ? 0 : 1)] : g[8] : g[9];
  }
  run() {
    this.done = false; const end = this.t + 76 * ROWS; while (!this.done && this.t < end && !this.dead) this.step(); this.catch(); const rows = Math.min(this.row, ROWS); this.n++;
    if (this.n < 90 && rows > 180) { let a = 0, b = rows - 1; while (a < b && !this.vis[a]) a++; while (b > a && !this.vis[b]) b--; const h = Math.max(192, Math.min(240, b - a + 1)); this.top = a; this.high = h; }
    this.px.fill(COL[0]); this.px.set(this.buf.subarray(this.top * 160, Math.min(rows, this.top + this.high) * 160)); this.row = 0; this.vis.fill(0);
  }
}
const find = (b: Bytes, s: number[][]) => { for (let i = 0; i + 3 < b.length; i++) for (const q of s) if (b[i] === q[0] && b[i + 1] === q[1] && b[i + 2] === q[2]) return true; return false; }, count = (b: Bytes, x: number, y: number) => { let n = 0; for (let i = 0; i + 1 < b.length; i++) if (b[i] === x && b[i + 1] === y) n++; return n; };
