// Master System, Game Gear and SG-1000: a Z80 and one picture chip that grew over the years.
import { Z80 } from '../chip-music/cpu-z80.ts';
import type { Bytes } from '../../core/types.ts';
import { ramp, rgb, sheet, TILE, type Image, type Machine } from './lib.ts';
export const TMS = Uint32Array.from(ramp(0x000000, 0x000000, 0x21c842, 0x5edc78, 0x5455ed, 0x7d76fc, 0xd4524d, 0x42ebf5, 0xfc5554, 0xff7978, 0xd4c154, 0xe6ce80, 0x21b03b, 0xc95bba, 0xcccccc, 0xffffff));

export class Sega8 extends Z80 implements Machine {
  wide = 256; high = 192; hz = 59.92; aspect = 8 / 7; px = new Uint32Array(256 * 192); private rom: Bytes; private kind: 'sms' | 'gg' | 'sg'; private ram = new Uint8Array(0x2000); private cart = new Uint8Array(0x8000); private pg = [0, 1, 2]; private cr = 0; private count: number; private codem: boolean;
  private vram = new Uint8Array(0x4000); private cram = new Uint8Array(64); private reg = new Uint8Array(16); private ad = 0; private code = 0; private latch = -1; private buf = 0; private st = 0; private li = 255; private lp = false; private l = 0; private due = 0; private low = 0; private col = new Uint32Array(32); private vs = 0;
  constructor(rom: Bytes, kind: 'sms' | 'gg' | 'sg') {
    super(); this.rom = rom.length % 0x4000 === 512 ? rom.subarray(512) : rom; this.kind = kind; this.count = Math.max(1, Math.ceil(this.rom.length / 0x4000)); this.sp = 0xdff0; this.im = 1; const r = this.rom, sum = r[0x7fe6] | r[0x7fe7] << 8, neg = r[0x7fe8] | r[0x7fe9] << 8; this.codem = this.count > 2 && sum > 0 && (sum + neg & 0xffff) === 0; if (this.codem) this.pg = [0, 1, 0];
    this.reg.set([0x36, 0x80, 0xff, 0xff, 0xff, 0xff, 0xfb]); this.reg[10] = 255; if (kind === 'sg') this.reg.fill(0); if (kind === 'gg') { this.wide = 160; this.high = 144; this.px = new Uint32Array(160 * 144); this.aspect = 6 / 5; }
  }
  rd(a: number): number { if (a >= 0xc000) return this.ram[a & 0x1fff]; if (a < 0x400 && !this.codem) return this.rom[a] ?? 255; const s = a >> 14; if (s === 2 && this.cr & 8) return this.cart[(this.cr & 4 ? 0x4000 : 0) | a & 0x3fff]; return this.rom[this.pg[s] % this.count * 0x4000 + (a & 0x3fff)] ?? 255; }
  wr(a: number, v: number) { if (a >= 0xc000) { this.ram[a & 0x1fff] = v; if (a >= 0xfffc && this.kind !== 'sg' && !this.codem) { if (a === 0xfffc) this.cr = v; else this.pg[a - 0xfffd] = v; } return; } if (this.codem && !(a & 0x3fff)) this.pg[a >> 14] = v & 63; else if (a >= 0x8000 && this.cr & 8) this.cart[(this.cr & 4 ? 0x4000 : 0) | a & 0x3fff] = v; else if (a === 0xa000 && this.count > 3) this.pg[2] = v; }
  in(p: number): number {
    p &= 255; if (p < 0x40) return p === 0 && this.kind === 'gg' ? 0xc0 : 0xff; if (p < 0x80) return p & 1 ? 0x80 : this.l > 218 ? this.l - 6 : this.l; if (p < 0xc0) { this.latch = -1; if (p & 1) { const s = this.st | 0x1f; this.st = 0; this.lp = false; return s; } const b = this.buf; this.buf = this.vram[this.ad]; this.ad = this.ad + 1 & 0x3fff; return b; } return 0xff;
  }
  out(p: number, v: number) {
    p &= 255; if (p < 0x80 || p >= 0xc0) return; if (!(p & 1)) { this.latch = -1; if (this.code === 3 && this.kind !== 'sg') { const k = this.kind === 'gg' ? 63 : 31; if (this.kind === 'gg') { if (this.ad & 1) { this.cram[this.ad & 62] = this.low; this.cram[this.ad & 63] = v; } else this.low = v; } else this.cram[this.ad & k] = v; } else this.vram[this.ad] = v; this.buf = v; this.ad = this.ad + 1 & 0x3fff; return; }
    if (this.latch < 0) { this.latch = v; this.ad = this.ad & 0x3f00 | v; return; } this.code = v >> 6; this.ad = (v & 63) << 8 | this.latch; if (this.code === 0) { this.buf = this.vram[this.ad]; this.ad = this.ad + 1 & 0x3fff; } else if (this.code === 2) this.reg[v & 15] = this.latch; this.latch = -1;
  }
  private go(n: number) { this.due += n; while (this.due > 0) { if (this.st & 128 && this.reg[1] & 32 || this.lp && this.reg[0] & 16) this.int(); const t = this.t; if (this.halt) { this.t += Math.max(4, this.due); this.due = 0; if (this.iff && (this.st & 128 && this.reg[1] & 32 || this.lp && this.reg[0] & 16)) this.int(); return; } this.step(); this.due -= this.t - t; } }
  run() {
    for (let l = 0; l < 262; l++) {
      this.l = l; if (l === 0) this.vs = this.reg[9]; if (l < 192) { if (this.kind !== 'sg' && this.reg[0] & 4) this.four(l); else this.old(l); }
      if (l <= 192) { if (this.li-- <= 0) { this.li = this.reg[10]; this.lp = true; } } else this.li = this.reg[10]; if (l === 192) this.st |= 128; this.go(228);
    }
  }
  private put(y: number, c: Uint8Array, pal: Uint32Array) { if (this.kind === 'gg') { if (y >= 24 && y < 168) for (let x = 0; x < 160; x++) this.px[(y - 24) * 160 + x] = pal[c[x + 48]]; } else for (let x = 0; x < 256; x++) this.px[y * 256 + x] = pal[c[x]]; }
  private colours() { for (let i = 0; i < 32; i++) { if (this.kind === 'gg') { const v = this.cram[i * 2] | this.cram[i * 2 + 1] << 8; this.col[i] = rgb((v & 15) * 17, (v >> 4 & 15) * 17, (v >> 8 & 15) * 17); } else { const v = this.cram[i]; this.col[i] = rgb((v & 3) * 85, (v >> 2 & 3) * 85, (v >> 4 & 3) * 85); } } return this.col; }
  private four(y: number) {
    const L = LINE, r = this.reg, v = this.vram, bd = 16 | r[7] & 15, col = this.colours(); L.fill(bd); FRONT.fill(0); if (!(r[1] & 64)) { this.put(y, L, col); return; }
    const nt = (r[2] & 14) << 10, sx = r[0] & 64 && y < 16 ? 0 : r[8]; for (let x = 0; x < 256; x++) { const X = x - sx & 255, Y = (y + (r[0] & 128 && x >= 192 ? 0 : this.vs)) % 224, e = nt + (Y >> 3) * 64 + (X >> 3) * 2, w = v[e] | v[e + 1] << 8, ty = w & 0x400 ? 7 - (Y & 7) : Y & 7, s = w & 0x200 ? X & 7 : 7 - (X & 7), p = (w & 511) * 32 + ty * 4, c = v[p] >> s & 1 | (v[p + 1] >> s & 1) << 1 | (v[p + 2] >> s & 1) << 2 | (v[p + 3] >> s & 1) << 3; L[x] = c | (w & 0x800 ? 16 : 0); FRONT[x] = w & 0x1000 && c ? 1 : 0; }
    const sat = (r[5] & 126) << 7, tall = r[1] & 2 ? 16 : 8, big = r[1] & 1; let n = 0; DONE.fill(0); for (let i = 0; i < 64; i++) { const q = v[sat + i]; if (q === 208) break; const row = y - (q + 1 & 255) < -200 ? y - (q - 255) : y - q - 1; if (row < 0 || row >= tall << big) continue; if (++n > 8) { this.st |= 64; break; } const x0 = v[sat + 128 + i * 2] - (r[0] & 8 ? 8 : 0); let t = v[sat + 129 + i * 2] | (r[6] & 4 ? 256 : 0); if (tall === 16) t &= ~1; const p = t * 32 + (row >> big) * 4;
      for (let k = 0; k < 8 << big; k++) { const x = x0 + k; if (x < 0 || x > 255) continue; const s = 7 - (k >> big), c = v[p] >> s & 1 | (v[p + 1] >> s & 1) << 1 | (v[p + 2] >> s & 1) << 2 | (v[p + 3] >> s & 1) << 3; if (!c) continue; if (DONE[x]) { this.st |= 32; continue; } DONE[x] = 1; if (!FRONT[x]) L[x] = 16 | c; } }
    if (r[0] & 32) L.fill(bd, 0, 8); this.put(y, L, col);
  }
  private old(y: number) {
    const L = LINE, r = this.reg, v = this.vram, bd = r[7] & 15; L.fill(bd); if (r[1] & 64) {
      const m1 = r[1] & 16, m2 = r[0] & 2, m3 = r[1] & 8, nt = (r[2] & 15) << 10, row = y >> 3; if (m1) { for (let i = 0; i < 40; i++) { const b = v[(r[4] & 7) << 11 | v[nt + row * 40 + i] << 3 | y & 7]; for (let k = 0; k < 6; k++) L[8 + i * 6 + k] = (b >> 7 - k & 1 ? r[7] >> 4 : 0) || bd; } } else for (let i = 0; i < 32; i++) {
        const t = v[nt + row * 32 + i]; let b: number, c: number; if (m2) { const z = (y >> 6) << 8 | t, pm = (r[4] & 3) << 8 | 255, cm = (r[3] & 127) << 3 | 7; b = v[(r[4] & 4) << 11 | (z & pm) << 3 | y & 7]; c = v[(r[3] & 128) << 6 | (z & cm) << 3 | y & 7]; } else if (m3) { c = v[(r[4] & 7) << 11 | t << 3 | y >> 2 & 7]; b = 0xf0; } else { b = v[(r[4] & 7) << 11 | t << 3 | y & 7]; c = v[r[3] << 6 | t >> 3]; } for (let k = 0; k < 8; k++) L[i * 8 + k] = (b >> 7 - k & 1 ? c >> 4 : c & 15) || bd; }
      if (!m1) { const sat = (r[5] & 127) << 7, big = r[1] & 1, sz = r[1] & 2 ? 16 : 8; let n = 0; DONE.fill(0); for (let i = 0; i < 32; i++) { const q = v[sat + i * 4]; if (q === 208) break; const ro = (y - 1 - (q > 224 ? q - 256 : q)) >> big; if (ro < 0 || ro >= sz) continue; if (++n > 4) break; const a = v[sat + i * 4 + 3], x0 = v[sat + i * 4 + 1] - (a & 128 ? 32 : 0), t = v[sat + i * 4 + 2] & (sz === 16 ? 252 : 255); for (let k = 0; k < sz << big; k++) { const x = x0 + k, z = k >> big; if (x < 0 || x > 255 || DONE[x]) continue; if (v[(r[6] & 7) << 11 | t << 3 | ro + (z > 7 ? 16 : 0)] >> 7 - (z & 7) & 1) { DONE[x] = 1; if (a & 15) L[x] = a & 15; } } } }
    } this.put(y, L, TMS);
  }
  art(): Image | null { const v = this.vram, old = !(this.reg[0] & 4) || this.kind === 'sg', t = old ? TILE.one : TILE.sms, at: number[] = []; for (let i = 0; i < 0x3800; i += t.size) { let on = 0; for (let k = 0; k < t.size; k++) on |= v[i + k]; if (on) at.push(i); } return at.length < 4 ? null : sheet(v, t, at, old ? [TMS[1], TMS[15]] : this.colours()); }
}
const LINE = new Uint8Array(288), FRONT = new Uint8Array(256), DONE = new Uint8Array(256);
