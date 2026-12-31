// Fax lines, ITU-T T.6: each line told by how it differs from the one above. One line at a time, because PaperPort wraps every line on its own.
import type { Bytes } from '../../core/types.ts';
import type { Shape } from './jb2.ts';

const W = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100 11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011';
const K = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111 0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101';
const LONG = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111';
const table = (s: string) => { const t = new Int32Array(8192); (s + ' ' + LONG).split(' ').forEach((c, i) => { const run = i < 64 ? i : (i - 63) * 64, n = 1 << 13 - c.length, at = parseInt(c, 2) * n; t.fill(run << 4 | c.length, at, at + n); }); return t; };
const RUN = [table(W), table(K)];

/** Where the colour changes along a line, white first. */
export type Line = number[];
export class Fax {
  /** In bits. */
  p: number; private b: Bytes; private w: number;
  constructor(b: Bytes, w: number, at = 0) { this.b = b; this.w = w; this.p = at * 8; }
  peek(n: number) { const b = this.b, i = this.p >> 3; return ((b[i] ?? 0) << 16 | (b[i + 1] ?? 0) << 8 | (b[i + 2] ?? 0)) >> 24 - n - (this.p & 7) & (1 << n) - 1; }
  private run(c: number) { let t = 0; for (;;) { const e = RUN[c][this.peek(13)]; if (!e || t > this.w + 2560) return -1; this.p += e & 15; t += e >> 4; if (e >> 4 < 64) return t; } }
  /** Null when the bits make no sense. PaperPort never looks back along the line above: every change in it is used once. */
  line(ref: Line, once = false): Line | null {
    const { w } = this, cur: Line = []; let a = -1, c = 0, i = 0; if (this.p >= this.b.length * 8) return null;
    while (a < w) {
      if (!once) { while (i > 0 && ref[i - 1] > a) i--; while (i < ref.length && (ref[i] <= a || (i & 1) !== c)) i++; } const v = this.peek(7), at = Math.max(a, 0); let d: number;
      if (v >> 6) { this.p++; d = 0; } else if (v >> 4 === 3) { this.p += 3; d = 1; } else if (v >> 4 === 2) { this.p += 3; d = -1; } else if (v >> 1 === 3) { this.p += 6; d = 2; } else if (v >> 1 === 2) { this.p += 6; d = -2; } else if (v === 3) { this.p += 7; d = 3; } else if (v === 2) { this.p += 7; d = -3; }
      else if (v >> 4 === 1) { this.p += 3; const r = this.run(c), s = r < 0 ? -1 : this.run(c ^ 1); if (s < 0 || at + r + s > w) return null; cur.push(at + r, a = at + r + s); if (once) while (i < ref.length && ref[i] <= a) i += 2; continue; }
      else if (v >> 3 === 1) { this.p += 4; a = ref[i + 1] ?? w; i += 2; continue; } else return null;
      const n = (ref[i] ?? w) + d; if (n < at || n > w) return null; cur.push(a = n); c ^= 1; if (once) { i++; for (let k = d > 2 ? 2 : d > 0 ? 1 : 0; k > 0 && i < ref.length && a >= ref[i]; k--) i += 2; } if (cur.length > w + 2) return null;
    }
    while (cur.length && cur[cur.length - 1] >= w) cur.pop(); return cur;
  }
}
export const paint = (d: Uint8Array, at: number, w: number, l: Line) => { for (let i = 0; i < l.length; i += 2) d.fill(1, at + l[i], at + (l[i + 1] ?? w)); };

/** The mask of a DjVu page kept as a fax. */
export function mmr(b: Bytes): Shape {
  const f = b[3], w = b[4] << 8 | b[5], h = b[6] << 8 | b[7]; if (b[0] !== 77 || b[1] !== 77 || b[2] !== 82 || !w || !h) throw new Error('This page is damaged');
  const d = new Uint8Array(w * h), strip = f & 2 ? b[8] << 8 | b[9] : h; let y = 0, at = f & 2 ? 10 : 8;
  while (y < h && at < b.length) { let end = b.length; if (f & 2) { const n = (b[at] << 24 | b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3]) >>> 0; at += 4; end = Math.min(end, at + n); } const x = new Fax(b.subarray(at, end), w); let ref: Line = []; for (let n = 0; n < strip && y < h; n++) { const l = x.line(ref); if (!l) break; paint(d, y++ * w, w, l); ref = l; } at = end; if (!strip) break; }
  if (!y) throw new Error('This page is damaged'); if (f & 1) for (let i = 0; i < y * w; i++) d[i] ^= 1; return { w, h, d };
}
