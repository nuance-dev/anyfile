import { Filter, type File } from './streams.ts';

/* Fax pictures, groups 3 and 4. Codes are written as "bits run". */
const W = '00110101 0 000111 1 0111 2 1000 3 1011 4 1100 5 1110 6 1111 7 10011 8 10100 9 00111 10 01000 11 001000 12 000011 13 110100 14 110101 15 101010 16 101011 17 0100111 18 0001100 19 0001000 20 0010111 21 0000011 22 0000100 23 0101000 24 0101011 25 0010011 26 0100100 27 0011000 28 00000010 29 00000011 30 00011010 31 00011011 32 00010010 33 00010011 34 00010100 35 00010101 36 00010110 37 00010111 38 00101000 39 00101001 40 00101010 41 00101011 42 00101100 43 00101101 44 00000100 45 00000101 46 00001010 47 00001011 48 01010010 49 01010011 50 01010100 51 01010101 52 00100100 53 00100101 54 01011000 55 01011001 56 01011010 57 01011011 58 01001010 59 01001011 60 00110010 61 00110011 62 00110100 63 11011 64 10010 128 010111 192 0110111 256 00110110 320 00110111 384 01100100 448 01100101 512 01101000 576 01100111 640 011001100 704 011001101 768 011010010 832 011010011 896 011010100 960 011010101 1024 011010110 1088 011010111 1152 011011000 1216 011011001 1280 011011010 1344 011011011 1408 010011000 1472 010011001 1536 010011010 1600 011000 1664 010011011 1728';
const B = '0000110111 0 010 1 11 2 10 3 011 4 0011 5 0010 6 00011 7 000101 8 000100 9 0000100 10 0000101 11 0000111 12 00000100 13 00000111 14 000011000 15 0000010111 16 0000011000 17 0000001000 18 00001100111 19 00001101000 20 00001101100 21 00000110111 22 00000101000 23 00000010111 24 00000011000 25 000011001010 26 000011001011 27 000011001100 28 000011001101 29 000001101000 30 000001101001 31 000001101010 32 000001101011 33 000011010010 34 000011010011 35 000011010100 36 000011010101 37 000011010110 38 000011010111 39 000001101100 40 000001101101 41 000011011010 42 000011011011 43 000001010100 44 000001010101 45 000001010110 46 000001010111 47 000001100100 48 000001100101 49 000001010010 50 000001010011 51 000000100100 52 000000110111 53 000000111000 54 000000100111 55 000000101000 56 000001011000 57 000001011001 58 000000101011 59 000000101100 60 000001011010 61 000001100110 62 000001100111 63 0000001111 64 000011001000 128 000011001001 192 000001011011 256 000000110011 320 000000110100 384 000000110101 448 0000001101100 512 0000001101101 576 0000001001010 640 0000001001011 704 0000001001100 768 0000001001101 832 0000001110010 896 0000001110011 960 0000001110100 1024 0000001110101 1088 0000001110110 1152 0000001110111 1216 0000001010010 1280 0000001010011 1344 0000001010100 1408 0000001010101 1472 0000001011010 1536 0000001011011 1600 0000001100100 1664 0000001100101 1728';
const X = '00000001000 1792 00000001100 1856 00000001101 1920 000000010010 1984 000000010011 2048 000000010100 2112 000000010101 2176 000000010110 2240 000000010111 2304 000000011100 2368 000000011101 2432 000000011110 2496 000000011111 2560';
const M = '1 0 011 1 010 -1 000011 2 000010 -2 0000011 3 0000010 -3 0001 10 001 11';   // offsets; 10 pass, 11 horizontal
const table = (s: string) => { const t = new Map<number, number>(), p = s.split(' '); for (let i = 0; i < p.length; i += 2) t.set(parseInt('1' + p[i], 2), +p[i + 1]); return t; };
const TW = table(`${W} ${X}`), TB = table(`${B} ${X}`), TM = table(M);

export interface Fax { k: number; columns: number; rows: number; black1: boolean; align: boolean; eol: boolean }
export class Ccitt extends Filter {
  private readonly o: Fax; private hold = 0; private n = 0; private ref: number[]; private y = 0; private dry = false;
  constructor(src: File, o: Fax) { super(src); this.o = o; if (!(o.columns > 0 && o.columns < 65536)) throw new RangeError('columns'); this.ref = [o.columns, o.columns]; }
  private bit(): number { if (!this.n) { const c = this.src.get(); if (c < 0) { this.dry = true; throw 0; } this.hold = c; this.n = 8; } return this.hold >> --this.n & 1; }
  private code(t: Map<number, number>) { let c = 1; for (let i = 0; i < 13; i++) { c = c << 1 | this.bit(); const v = t.get(c); if (v !== undefined) return v; if (c === 4096 || (c & 4095) === 0 && i > 10) { /* an end-of-line mark */ while (!this.bit()); throw 1; } } throw 0; }
  private run(black: boolean) { let n = 0; for (;;) { const v = this.code(black ? TB : TW); n += v; if (v < 64) return n; } }
  protected step() {
    const { k, columns: w, rows } = this.o; if (rows && this.y >= rows) return false; const cur: number[] = []; let a = 0, black = false, two = k < 0, ok = true;
    for (let tries = 0; tries < 8; tries++) {
      cur.length = 0; a = 0; black = false; ok = true;
      try {
        if (this.o.align) this.n = 0; if (k > 0 && this.eol) { two = !this.bit(); this.eol = false; }
        const ref = this.ref; let i = 0, first = true;
        while (a < w) {
          if (!two) { a += this.run(black); cur.push(Math.min(a, w)); black = !black; continue; }
          const m = this.code(TM); i = black ? 1 : 0; while (i < ref.length && !(ref[i] > a || (first && !i && !ref[0]))) i += 2; const b1 = ref[i] ?? w, b2 = ref[i + 1] ?? w;
          if (m === 10) { a = b2; first = false; } else if (m === 11) { const p = this.run(black), q = this.run(!black); cur.push(Math.min(w, a + p), Math.min(w, a + p + q)); a += p + q; first = false; } else { a = Math.max(a, Math.min(w, b1 + m)); cur.push(a); black = !black; first = false; }
        }
        break;
      } catch (e) { if (e === 1) { this.eol = true; if (k > 0) continue; if (k === 0 && !cur.length) continue; if (k < 0) return false; break; } if (e !== 0) throw e; ok = false; if (this.dry && !cur.length) return false; break; }
    }
    if (!ok && this.dry && !a) return false; const out = new Uint8Array(w + 7 >> 3).fill(this.o.black1 ? 0 : 255); for (let i = 0; i < cur.length; i += 2) for (let x = cur[i], e = cur[i + 1] ?? w; x < e; x++) out[x >> 3] ^= 128 >> (x & 7);
    if (cur[cur.length - 1] !== w) cur.push(w); this.ref = [...cur, w, w]; this.y++; this.add(out); if (!ok && k < 0) this.done = true; return true;
  }
  private eol = false;
  finish() { this.done = true; this.src.finish(); }
}
