import type { Bytes } from '../../core/types.ts';

// The code pages a drawing can name, by the number it stores.
const PAGES = ['utf-8', 'windows-1252', 'windows-1252', 'iso-8859-2', 'iso-8859-3', 'iso-8859-4', 'iso-8859-5', 'iso-8859-6', 'iso-8859-7', 'iso-8859-8', 'windows-1254', 'windows-1252', 'windows-1252', 'windows-1250', 'windows-1251', 'windows-1254', 'windows-1252', 'windows-1252', 'windows-1252', 'windows-1256', 'windows-1252', 'windows-1253', 'shift_jis', 'macintosh', 'big5', 'euc-kr', 'euc-kr', 'ibm866', 'windows-1250', 'windows-1251', 'windows-1252', 'gbk', 'windows-1253', 'windows-1254', 'windows-1255', 'windows-1256', 'windows-1257', 'windows-874', 'shift_jis', 'gbk', 'euc-kr', 'big5', 'euc-kr', 'utf-16le', 'windows-1258'];
const MULTI: Record<string, string> = { 1: 'shift_jis', 2: 'big5', 3: 'euc-kr', 4: 'euc-kr', 5: 'gbk' };
const decoder = (e: string) => { try { return new TextDecoder(e); } catch { return new TextDecoder('windows-1252'); } }, utf16 = new TextDecoder('utf-16le');
export const page = (n: number) => decoder(PAGES[n] ?? 'windows-1252');
/** Characters outside the code page are written out: \U+2205, \M+18140. */
export const unescape = (s: string) => s.includes('+') ? s.replace(/\\U\+([\da-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\\M\+([1-5])([\da-f]{4})/gi, (_, c: string, h: string) => decoder(MULTI[c]).decode(new Uint8Array([parseInt(h.slice(0, 2), 16), parseInt(h.slice(2), 16)]))) : s;

const scratch = new DataView(new ArrayBuffer(8));
export type P3 = [number, number, number];
export type P2 = [number, number];
export interface Colour { aci: number; rgb?: number }

/** The bit stream every object is packed in. Lengths and names follow the published specification. */
export class Bits {
  readonly b: Bytes; p: number; end: number; readonly v: number; text: TextDecoder;
  /** Where strings and handles are read; the same stream in older files. */
  s: Bits; h: Bits; ref = 0;
  constructor(b: Bytes, v: number, text: TextDecoder, p = 0, end = b.length * 8) { this.b = b; this.v = v; this.text = text; this.p = p; this.end = Math.min(end, b.length * 8); this.s = this; this.h = this; }
  B() { const p = this.p; if (p >= this.end) throw new RangeError('past the end'); this.p++; return this.b[p >>> 3] >> (7 - (p & 7)) & 1; }
  BB() { return this.B() << 1 | this.B(); }
  RC() { const p = this.p, i = p >>> 3, s = p & 7; if (p + 8 > this.end) throw new RangeError('past the end'); this.p = p + 8; return s ? (this.b[i] << s | this.b[i + 1] >> (8 - s)) & 255 : this.b[i]; }
  RS() { const a = this.RC(); return a | this.RC() << 8; }
  RL() { const a = this.RS(); return (a | this.RS() << 16) >>> 0; }
  RD() { for (let i = 0; i < 8; i++) scratch.setUint8(i, this.RC()); return fine(scratch.getFloat64(0, true)); }
  BS() { const c = this.BB(); return c === 0 ? this.RS() << 16 >> 16 : c === 1 ? this.RC() : c === 2 ? 0 : 256; }
  BL() { const c = this.BB(); if (c === 3) throw new Error('bad number'); return c === 0 ? this.RL() | 0 : c === 1 ? this.RC() : 0; }
  /** A count of things that each take at least `bits`: never more than could be there. */
  count(bits = 1) { const n = this.BL(); if (n < 0 || n * bits > this.end - this.p) throw new RangeError('bad count'); return n; }
  BLL() { const n = this.BB() << 1 | this.B(); let r = 0, m = 1; for (let i = 0; i < n; i++) { r += this.RC() * m; m *= 256; } return r; }
  BD() { const c = this.BB(); if (c === 3) throw new Error('bad number'); return c === 0 ? this.RD() : c === 1 ? 1 : 0; }
  DD(d: number) {
    const c = this.BB(); if (c === 0) return d; if (c === 3) return this.RD(); scratch.setFloat64(0, d, true);
    if (c === 2) { scratch.setUint8(4, this.RC()); scratch.setUint8(5, this.RC()); } for (let i = 0; i < 4; i++) scratch.setUint8(i, this.RC()); return fine(scratch.getFloat64(0, true));
  }
  P2(): P2 { return [this.RD(), this.RD()]; }
  P3(): P3 { return [this.BD(), this.BD(), this.BD()]; }
  D2(): P2 { return [this.BD(), this.BD()]; }
  R3(): P3 { return [this.RD(), this.RD(), this.RD()]; }
  BE(): P3 { return this.v >= 2000 && this.B() ? [0, 0, 1] : this.P3(); }
  BT() { return this.v >= 2000 && this.B() ? 0 : this.BD(); }
  /** A handle, relative ones counted from the object they stand in. */
  H(): number { const c = this.RC(), n = c & 15, k = c >> 4; let r = 0; for (let i = 0; i < n; i++) r = r * 256 + this.RC(); return k === 6 ? this.ref + 1 : k === 8 ? this.ref - 1 : k === 10 ? this.ref + r : k === 12 ? this.ref - r : r; }
  ref_() { return this.h.H(); }
  T() {
    const s = this.s; if (s.p >= s.end) return ''; let n = s.BS() & 0xffff; if (!n) return '';
    if (this.v >= 2007) { if (n * 16 > s.end - s.p) throw new RangeError('bad text'); const o = new Uint8Array(n * 2); for (let i = 0; i < n * 2; i++) o[i] = s.RC(); return utf16.decode(o).replace(/\0+$/, ''); }
    if (n * 8 > s.end - s.p) throw new RangeError('bad text'); const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = s.RC(); while (n && !o[n - 1]) n--; return unescape(this.text.decode(o.subarray(0, n)));
  }
  /** Colour as tables and styles store it. */
  CMC(): Colour { const i = this.BS(); if (this.v < 2004) return { aci: i }; const c = shade(this.BL(), i), f = this.RC(); if (f & 1) this.T(); if (f & 2) this.T(); return c; }
  /** Colour as drawn things store it. */
  ENC(): Colour & { book?: boolean; alpha?: number } {
    const n = this.BS(); if (this.v < 2004) return { aci: n }; const c: Colour & { book?: boolean; alpha?: number } = n & 0x4000 ? { aci: n & 0xfff, book: true } : n & 0x8000 ? shade(this.BL(), n & 0xfff) : { aci: n & 0xfff };
    if (n & 0x2000) { const t = this.BL() >>> 0; if (t >>> 24 === 2 || t >>> 24 === 3) c.alpha = (t & 255) / 255; } return c;
  }
  skip(bits: number) { if (bits < 0 || this.p + bits > this.end) throw new RangeError('past the end'); this.p += bits; }
}
const fine = (v: number) => Number.isFinite(v) ? v : 0;
export function shade(v: number, i = 256): Colour { const k = v >>> 24; return k === 0xc0 ? { aci: 256 } : k === 0xc1 ? { aci: 0 } : k === 0xc3 ? { aci: v & 0xff } : k === 0xc2 || (v & 0xffffff) ? { aci: i, rgb: v & 0xffffff } : { aci: i || 7, rgb: 0 }; }
