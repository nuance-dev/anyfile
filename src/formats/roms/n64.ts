// Nintendo 64: the main processor and the picture it leaves in memory. Games that hand their drawing to the graphics chip stay dark here.
import { Mips } from './mips.ts';
import type { Bytes } from '../../core/types.ts';
import { rgb, w32, x5, type Machine } from './lib.ts';
/** Three byte orders are about: big endian (z64), swapped in pairs (v64) and swapped in fours (n64). */
export function order(b: Bytes): Bytes { if (b[0] === 0x80) return b; const o = new Uint8Array(b.length & ~3), k = b[0] === 0x37 ? 1 : 3; for (let i = 0; i < o.length; i++) o[i] = b[i ^ k]; return o; }
export class N64 extends Mips implements Machine {
  wide = 320; high = 240; hz = 60; px = new Uint32Array(640 * 480); private ram = new DataView(new ArrayBuffer(0x800000)); private rom: DataView; private vi = new Int32Array(16); private pi = new Int32Array(16); private mi = 0; private mm = 0; private sp = new DataView(new ArrayBuffer(0x2000)); private line = 0;
  constructor(b: Bytes) { super(true); const c = new Uint8Array(b.length + 3 & ~3); c.set(b); this.rom = new DataView(c.buffer); const at = w32(b, 8) & 0x7fffff, m = new Uint8Array(this.ram.buffer); m.set(b.subarray(0x1000, Math.min(b.length, 0x101000, 0x1000 + m.length - at)), at); this.go(w32(b, 8) | 0); this.r[29] = 0xa4001ff0 | 0; this.top[29] = -1; this.cop0[12] = 0x34000000; this.ram.setInt32(0x318, 0x800000); new Uint8Array(this.sp.buffer).set(b.subarray(0, 0x1000)); }
  r32(a: number): number { a &= 0x1ffffffc; if (a < 0x800000) return this.ram.getInt32(a); if (a >= 0x10000000 && a < 0x1fc00000) { const o = a - 0x10000000; return o + 4 <= this.rom.byteLength ? this.rom.getInt32(o) : 0; } if (a >= 0x4000000 && a < 0x4002000) return this.sp.getInt32(a - 0x4000000); if (a >= 0x4400000 && a < 0x4400040) return (a & 63) === 16 ? this.line * 2 : this.vi[a >> 2 & 15]; if (a === 0x4300008) return this.mi; if (a === 0x430000c) return this.mm; if (a >= 0x4600000 && a < 0x4600040) return (a & 63) === 16 ? 0 : this.pi[a >> 2 & 15]; if (a === 0x4040010) return 1; return 0; }
  r16(a: number) { return this.r32(a) >> (a & 2 ? 0 : 16) & 0xffff; } r8(a: number) { return this.r32(a) >> (3 - (a & 3)) * 8 & 255; }
  w32(a: number, v: number) {
    a &= 0x1ffffffc; if (a < 0x800000) { this.ram.setInt32(a, v); return; } if (a >= 0x4000000 && a < 0x4002000) { this.sp.setInt32(a - 0x4000000, v); return; } if (a >= 0x4400000 && a < 0x4400040) { if ((a & 63) === 16) this.mi &= ~8; else this.vi[a >> 2 & 15] = v; return; } if (a === 0x430000c) { for (let i = 0; i < 6; i++) { if (v >> i * 2 & 1) this.mm &= ~(1 << i); if (v >> i * 2 & 2) this.mm |= 1 << i; } return; }
    if (a >= 0x4600000 && a < 0x4600040) { const k = a >> 2 & 15; if (k === 4) { this.mi &= ~16; return; } this.pi[k] = v; if (k === 3) { const d = this.pi[0] & 0x7ffffe, s = (this.pi[1] & 0x1fffffff) - 0x10000000, n = Math.min((v & 0xffffff) + 1, this.rom.byteLength - s, 0x800000 - d); if (s >= 0 && n > 0) new Uint8Array(this.ram.buffer).set(new Uint8Array(this.rom.buffer, s, n), d); this.mi |= 16; } }
  }
  w16(a: number, v: number) { const p = a & 0x1fffffff; if (p < 0x7fffff) this.ram.setInt16(p & ~1, v); } w8(a: number, v: number) { const p = a & 0x1fffffff; if (p < 0x800000) this.ram.setInt8(p, v); }
  trap() { this.dead = true; }
  run() {
    for (let l = 0; l < 263; l++) { this.line = l; const end = this.t + 1500; if (l === (this.vi[3] & 1023) >> 1) this.mi |= 8; while (this.t < end) { if (this.dead) return; if (this.mi & this.mm && (this.cop0[12] & 0x403) === 0x401) { this.cop0[14] = this.late ? this.pc - 4 : this.pc; this.cop0[13] = 0x400; this.cop0[12] |= 2; this.go(0x80000180 | 0); } this.step(); } this.cop0[9] = this.t >> 1; }
    const type = this.vi[0] & 3, w = this.vi[2] & 0xfff; if (type < 2 || w < 64 || w > 640) return; const lines = ((this.vi[10] & 1023) - (this.vi[10] >> 16 & 1023)) / 2, h = Math.max(120, Math.min(480, Math.round(lines * (this.vi[13] & 0xfff) / 1024) || 240)), o = this.vi[1] & 0x7fffff; if (w !== this.wide || h !== this.high) { this.wide = w; this.high = h; } if (o + w * h * (type === 3 ? 4 : 2) > 0x800000) return;
    for (let i = 0; i < w * h; i++) if (type === 3) { const v = this.ram.getUint32(o + i * 4); this.px[i] = rgb(v >>> 24, v >> 16 & 255, v >> 8 & 255); } else { const v = this.ram.getUint16(o + i * 2); this.px[i] = rgb(x5(v >> 11), x5(v >> 6 & 31), x5(v >> 1 & 31)); }
  }
}
