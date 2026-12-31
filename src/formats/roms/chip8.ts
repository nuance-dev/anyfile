// CHIP-8 and its two successors: a machine that never existed, made in 1977 so that games could be typed in.
import type { Bytes } from '../../core/types.ts';
import { ramp, type Machine } from './lib.ts';
const FONT = [0xf0, 0x90, 0x90, 0x90, 0xf0, 0x20, 0x60, 0x20, 0x20, 0x70, 0xf0, 0x10, 0xf0, 0x80, 0xf0, 0xf0, 0x10, 0xf0, 0x10, 0xf0, 0x90, 0x90, 0xf0, 0x10, 0x10, 0xf0, 0x80, 0xf0, 0x10, 0xf0, 0xf0, 0x80, 0xf0, 0x90, 0xf0, 0xf0, 0x10, 0x20, 0x40, 0x40, 0xf0, 0x90, 0xf0, 0x90, 0xf0, 0xf0, 0x90, 0xf0, 0x10, 0xf0, 0xf0, 0x90, 0xf0, 0x90, 0x90, 0xe0, 0x90, 0xe0, 0x90, 0xe0, 0xf0, 0x80, 0x80, 0x80, 0xf0, 0xe0, 0x90, 0x90, 0x90, 0xe0, 0xf0, 0x80, 0xf0, 0x80, 0xf0, 0xf0, 0x80, 0xf0, 0x80, 0x80];
const BIG = '3c7ec3c3c3c3c3c37e3c|18385818181818183c3c|3e7fc3060c183060ffff|3c7ec3030e0e03c37e3c|060e1e3666c6ffff0606|ffffc0c0fcfe03c37e3c|3e7ce0c0fcfec3c37e3c|ffff03060c1830606060|3c7ec3c37e7ec3c37e3c|3c7ec3c37f3f03033e7c'.split('|').flatMap(s => s.match(/../g)!.map(h => parseInt(h, 16)));
export type Kind = 'chip8' | 'schip' | 'xochip';

/** Follows the program from its start: which of the three machines it was written for, and whether it is a program at all. */
export function look(b: Bytes): { kind: Kind; good: boolean } {
  const seen = new Set<number>(), todo = [0x200]; let bad = 0, s = false, x = false, steps = 0, draws = 0; const at = (a: number) => a >= 0x200 && a - 0x200 + 1 < b.length ? b[a - 0x200] << 8 | b[a - 0x1ff] : -1;
  while (todo.length && steps < 20000) {
    let p = todo.pop()!; for (;;) {
      if (seen.has(p)) break; seen.add(p); steps++; const o = at(p); if (o < 0) { bad++; break; } const h = o >> 12, n = o & 15, nn = o & 255; let len = 2;
      if (h === 0) { if (o === 0xee) break; if (o === 0xfd) { s = true; break; } if ((o & 0xfff0) === 0xc0 || (o >= 0xfb && o <= 0xff)) s = true; else if ((o & 0xfff0) === 0xd0) x = true; else if (o !== 0xe0) { bad++; break; } }
      else if (h === 1) { todo.push(o & 0xfff); break; } else if (h === 2) todo.push(o & 0xfff); else if (h === 11) break; else if (h === 3 || h === 4 || h === 9 || h === 5 && !n || h === 14 && (nn === 0x9e || nn === 0xa1)) { if ((h === 9) && n) { bad++; break; } todo.push(p + (at(p + 2) === 0xf000 ? 6 : 4)); }
      else if (h === 5) { if (n === 2 || n === 3) x = true; else { bad++; break; } } else if (h === 8) { if (n > 7 && n !== 14) { bad++; break; } } else if (h === 14) { bad++; break; } else if (h === 13) { draws++; if (!n) s = true; }
      else if (h === 15) { if (o === 0xf000) { x = true; len = 4; } else if (nn === 1 || o === 0xf002 || nn === 0x3a) x = true; else if (nn === 0x30 || nn === 0x75 || nn === 0x85) s = true; else if (![7, 10, 0x15, 0x18, 0x1e, 0x29, 0x33, 0x55, 0x65].includes(nn)) { bad++; break; } }
      p += len;
    }
  }
  return { kind: x || b.length > 3584 ? 'xochip' : s ? 'schip' : 'chip8', good: draws > 0 && steps > 6 && bad <= steps / 40 };
}

export class Chip8 implements Machine {
  wide = 128; high = 64; hz = 60; px = new Uint32Array(8192); private m = new Uint8Array(65536 + 16); private v = new Uint8Array(16); private i = 0; private pc = 0x200; private st: number[] = []; private dt = 0; private hi = false; private bit = [new Uint8Array(8192), new Uint8Array(8192)]; private sel = 1; private kind: Kind; private rate: number; private col: Uint32Array; private seed = 12345; private flags = new Uint8Array(16); private key = 0; private n = 0;
  constructor(b: Bytes, kind: Kind) { this.kind = kind; this.m.set(FONT); this.m.set(BIG, 80); this.m.set(b.subarray(0, 65024), 0x200); this.rate = kind === 'chip8' ? 15 : kind === 'schip' ? 60 : 1000; this.col = Uint32Array.from(kind === 'xochip' ? ramp(0x14171c, 0xf2efe6, 0xe4572e, 0xf3a712) : ramp(0x14171c, 0x9fe8b0, 0, 0)); }
  private w16() { return this.m[this.pc] << 8 | this.m[this.pc + 1]; } private skip() { this.pc += this.w16() === 0xf000 ? 4 : 2; }
  private move(dx: number, dy: number) { if (!this.hi) { dx *= 2; dy *= 2; } for (let p = 0; p < 2; p++) if (this.sel >> p & 1) { const o = this.bit[p], n = new Uint8Array(8192); for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) { const X = x - dx, Y = y - dy; if (X >= 0 && X < 128 && Y >= 0 && Y < 64) n[y * 128 + x] = o[Y * 128 + X]; } this.bit[p] = n; } }
  run() {
    const { m, v } = this; if (this.dt) this.dt--; this.n++; let left = this.rate; while (left-- > 0) {
      const o = this.w16(), x = o >> 8 & 15, y = o >> 4 & 15, n = o & 15, nn = o & 255, a = o & 0xfff; this.pc = this.pc + 2 & 0xffff;
      switch (o >> 12) {
        case 0: if (o === 0xe0) { for (let p = 0; p < 2; p++) if (this.sel >> p & 1) this.bit[p].fill(0); } else if (o === 0xee) this.pc = this.st.pop() ?? 0x200; else if ((o & 0xfff0) === 0xc0) this.move(0, n); else if ((o & 0xfff0) === 0xd0) this.move(0, -n); else if (o === 0xfb) this.move(4, 0); else if (o === 0xfc) this.move(-4, 0); else if (o === 0xfd) { this.pc -= 2; left = 0; } else if (o === 0xfe || o === 0xff) { this.hi = o === 0xff; this.bit[0].fill(0); this.bit[1].fill(0); } break;
        case 1: if (a === this.pc - 2) left = 0; this.pc = a; break; case 2: if (this.st.length > 200) this.st.length = 0; this.st.push(this.pc); this.pc = a; break; case 3: if (v[x] === nn) this.skip(); break; case 4: if (v[x] !== nn) this.skip(); break;
        case 5: if (n === 2) { const d = x <= y ? 1 : -1; for (let k = 0; k <= Math.abs(y - x); k++) m[this.i + k & 0xffff] = v[x + k * d]; } else if (n === 3) { const d = x <= y ? 1 : -1; for (let k = 0; k <= Math.abs(y - x); k++) v[x + k * d] = m[this.i + k & 0xffff]; } else if (v[x] === v[y]) this.skip(); break;
        case 6: v[x] = nn; break; case 7: v[x] += nn; break; case 9: if (v[x] !== v[y]) this.skip(); break; case 10: this.i = a; break; case 11: this.pc = a + v[this.kind === 'schip' ? x : 0]; break; case 12: this.seed = Math.imul(this.seed, 1103515245) + 12345 | 0; v[x] = this.seed >>> 16 & nn; break;
        case 8: { let r: number, f = -1; const src = this.kind === 'schip' ? v[x] : v[y]; switch (n) { case 0: r = v[y]; break; case 1: r = v[x] | v[y]; break; case 2: r = v[x] & v[y]; break; case 3: r = v[x] ^ v[y]; break; case 4: r = v[x] + v[y]; f = r > 255 ? 1 : 0; break; case 5: r = v[x] - v[y]; f = r >= 0 ? 1 : 0; break; case 6: r = src >> 1; f = src & 1; break; case 7: r = v[y] - v[x]; f = r >= 0 ? 1 : 0; break; default: r = src << 1; f = src >> 7; } v[x] = r; if (f >= 0) v[15] = f; break; }
        case 13: this.sprite(v[x], v[y], n); if (this.kind === 'chip8') left = Math.min(left, 8); break;
        case 14: if (nn === 0xa1) this.skip(); break;
        default: switch (nn) {
          case 0: this.i = this.w16(); this.pc += 2; break; case 1: this.sel = x; break; case 7: v[x] = this.dt; break; case 0x15: this.dt = v[x]; break; case 0x1e: this.i = this.i + v[x] & 0xffff; break; case 0x29: this.i = (v[x] & 15) * 5; break; case 0x30: this.i = 80 + (v[x] & 15) * 10; break;
          // Nobody is there, so a program that waits for a key gets one now and then.
          case 0x0a: if (this.n - this.key < 150) { this.pc -= 2; left = 0; } else { this.key = this.n; v[x] = 5; } break;
          case 0x33: m[this.i] = v[x] / 100; m[this.i + 1] = v[x] / 10 % 10; m[this.i + 2] = v[x] % 10; break; case 0x55: for (let k = 0; k <= x; k++) m[this.i + k & 0xffff] = v[k]; if (this.kind !== 'schip') this.i = this.i + x + 1 & 0xffff; break; case 0x65: for (let k = 0; k <= x; k++) v[k] = m[this.i + k & 0xffff]; if (this.kind !== 'schip') this.i = this.i + x + 1 & 0xffff; break;
          case 0x75: for (let k = 0; k <= x; k++) this.flags[k] = v[k]; break; case 0x85: for (let k = 0; k <= x; k++) v[k] = this.flags[k];
        }
      }
    }
    const [p, q] = this.bit; for (let i = 0; i < 8192; i++) this.px[i] = this.col[p[i] | q[i] << 1];
  }
  private sprite(x0: number, y0: number, n: number) {
    const S = this.hi ? 1 : 2, W = 128 / S, H = 64 / S, big = !n, wrap = this.kind === 'xochip'; let at = this.i, hit = 0; x0 %= W; y0 %= H; const w = big ? 16 : 8, h = big ? 16 : n;
    for (let p = 0; p < 2; p++) { if (!(this.sel >> p & 1)) continue; const b = this.bit[p]; for (let r = 0; r < h; r++) { const row = big ? this.m[at & 0xffff] << 8 | this.m[at + 1 & 0xffff] : this.m[at & 0xffff]; at += big ? 2 : 1; for (let k = 0; k < w; k++) { if (!(row >> w - 1 - k & 1)) continue; let X = x0 + k, Y = y0 + r; if (wrap) { X %= W; Y %= H; } else if (X >= W || Y >= H) continue; for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) { const q = (Y * S + dy) * 128 + X * S + dx; if (b[q]) hit = 1; b[q] ^= 1; } } } }
    this.v[15] = hit;
  }
}
