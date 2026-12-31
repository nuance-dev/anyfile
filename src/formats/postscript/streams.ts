import type { Bytes } from '../../core/types.ts';

/** A PostScript file. Bytes are made only when asked for: what follows the data in the same file must stay unread. */
export class File {
  buf: Bytes; pos = 0; end: number; open = true; src?: File;
  constructor(b: Bytes = new Uint8Array(0)) { this.buf = b; this.end = b.length; }
  /** Makes at least one more byte, or says there are none. */
  protected more(_need: number): boolean { return false; }
  get() { return this.pos < this.end || (this.open && this.more(1)) ? this.buf[this.pos++] : -1; }
  peek() { return this.pos < this.end || (this.open && this.more(1)) ? this.buf[this.pos] : -1; }
  back() { this.pos--; }
  read(n: number): Bytes { while (this.end - this.pos < n && this.open && this.more(n - (this.end - this.pos))); const e = Math.min(this.end, this.pos + n), b = this.buf.subarray(this.pos, e); this.pos = e; return b; }
  all(max = 1 << 28): Bytes { let need = 4096; while (this.open && this.end - this.pos < max && this.more(need)) need = Math.min(1 << 20, need * 2); const b = this.buf.subarray(this.pos, this.end); this.pos = this.end; return b; }
  /** After the last byte that was wanted: step over the end mark, if it is right there. */
  finish() { /* plain files have none */ }
  close() { this.open = false; this.pos = this.end; }
}

export abstract class Filter extends File {
  protected out = new Uint8Array(512); declare src: File; protected done = false;
  constructor(src: File) { super(); this.src = src; this.buf = this.out; this.end = 0; }
  protected room(n: number) {
    if (this.end + n <= this.out.length) return; const live = this.end - this.pos;
    if (live + n <= this.out.length >> 1 && this.pos > 0) { this.out = this.out.slice(this.pos, this.pos + this.out.length); if (this.out.length < live + n) { const b = new Uint8Array((live + n) * 2); b.set(this.out.subarray(0, live)); this.out = b; } }
    else { const b = new Uint8Array(Math.max(1024, (live + n) * 2)); b.set(this.out.subarray(this.pos, this.end)); this.out = b; }
    this.buf = this.out; this.pos = 0; this.end = live;
  }
  protected put(c: number) { if (this.end >= this.out.length) this.room(1); this.out[this.end++] = c; }
  protected add(b: Bytes) { this.room(b.length); this.out.set(b, this.end); this.end += b.length; }
  /** One unit of work; false at the end of the data. */
  protected abstract step(need: number): boolean;
  protected more(need: number) { const want = this.end - this.pos + need; if (this.done) return false; let got = false; while (this.end - this.pos < want) { if (!this.step(want - (this.end - this.pos))) { this.done = true; break; } got = true; } return got && this.end > this.pos; }
  finish() { if (!this.done) { const p = this.pos, e = this.end; let n = 0; while (n++ < 64 && this.step(1)); this.pos = p; this.end = Math.max(e, p); this.done = true; } this.src.finish(); }
}

const space = (c: number) => c === 32 || (c >= 9 && c <= 13) || c === 0;
export class Hex extends Filter {
  protected step() { let hi = -1; for (;;) { const c = this.src.get(); if (c < 0 || c === 62) { if (hi >= 0) this.put(hi << 4); this.done = true; return hi >= 0; } const v = hexv(c); if (v < 0) continue; if (hi < 0) hi = v; else { this.put(hi << 4 | v); return true; } } }
  finish() { if (this.done) return; while (space(this.src.peek())) this.src.get(); if (this.src.peek() === 62) this.src.get(); this.done = true; }
}
export const hexv = (c: number) => c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;

export class A85 extends Filter {
  private tail = -1;
  protected step(): boolean { if (!this.group()) return false; const s = this.src; if (s.constructor === File) { if (this.tail < s.pos) { const t = s.buf.indexOf(126, s.pos); this.tail = t < 0 ? Infinity : t; } if (this.tail - s.pos < 24) while (this.group()); } return true; } // printers read ahead: programs leave the last few characters behind
  private group() {
    let v = 0, n = 0; if (this.done) return false;
    for (;;) {
      const c = this.src.get();
      if (c === 126 || c < 0) { if (c === 126) { while (space(this.src.peek())) this.src.get(); if (this.src.peek() === 62) this.src.get(); } this.done = true; if (n < 2) return false; for (let i = n; i < 5; i++) v = v * 85 + 84; for (let i = 0; i < n - 1; i++) this.put(Math.floor(v / 2 ** (24 - 8 * i)) & 255); return true; }
      if (c === 122 && n === 0) { this.put(0); this.put(0); this.put(0); this.put(0); return true; }
      if (c < 33 || c > 117) continue; v = v * 85 + c - 33; if (++n === 5) { this.put(Math.floor(v / 16777216) & 255); this.put(v >>> 16 & 255); this.put(v >>> 8 & 255); this.put(v & 255); return true; }
    }
  }
  finish() { if (this.done) return; for (let i = 0; i < 4096; i++) { const c = this.src.peek(); if (c === 126) { this.src.get(); while (space(this.src.peek())) this.src.get(); if (this.src.peek() === 62) this.src.get(); break; } if (!(space(c) || (c >= 33 && c <= 117) || c === 122)) break; this.src.get(); } this.done = true; }
}

export class RunLength extends Filter {
  protected step() { const n = this.src.get(); if (n < 0 || n === 128) return false; if (n < 128) { const b = this.src.read(n + 1); this.add(b); return b.length > 0; } const c = this.src.get(); if (c < 0) return false; this.room(257 - n); for (let i = 0; i < 257 - n; i++) this.out[this.end++] = c; return true; }
  finish() { if (!this.done) { if (this.src.peek() === 128) this.src.get(); this.done = true; } this.src.finish(); }
}

export class Lzw extends Filter {
  private bits = 0; private n = 0; private w = 9; private next = 258; private prev = -1; private readonly early: number;
  private readonly pre = new Int16Array(4097); private readonly ch = new Uint8Array(4097); private readonly len = new Uint16Array(4097);
  constructor(src: File, early = 1) { super(src); this.early = early; for (let i = 0; i < 256; i++) { this.ch[i] = i; this.len[i] = 1; } }
  private code() { while (this.n < this.w) { const c = this.src.get(); if (c < 0) return 257; this.bits = (this.bits << 8 | c) & 0xffffff; this.n += 8; } this.n -= this.w; return this.bits >> this.n & (1 << this.w) - 1; }
  protected step() {
    let c = this.code(); while (c === 256) { this.w = 9; this.next = 258; this.prev = -1; c = this.code(); } if (c === 257) return false;
    if (c > this.next || (c === this.next && this.prev < 0)) return false; let k = c === this.next ? this.prev : c; const n = this.len[k], extra = c === this.next ? 1 : 0; this.room(n + extra);
    for (let i = this.end + n - 1; i >= this.end; i--) { this.out[i] = this.ch[k]; k = this.pre[k]; } const first = this.out[this.end]; if (extra) this.out[this.end + n] = first;
    if (this.prev >= 0 && this.next < 4096) { this.pre[this.next] = this.prev; this.ch[this.next] = first; this.len[this.next] = this.len[this.prev] + 1; this.next++; }
    this.end += n + extra; this.prev = c; const t = this.next + this.early; this.w = t >= 2048 ? 12 : t >= 1024 ? 11 : t >= 512 ? 10 : 9; return true;
  }
}

/* Inflate that never reads past its own end. */
type Huff = { count: Uint16Array; sym: Uint16Array };
const huff = (l: Uint8Array | number[]): Huff => { const count = new Uint16Array(16), at = new Uint16Array(16), sym = new Uint16Array(l.length); for (const x of l) count[x]++; count[0] = 0; for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1]; l.forEach((x, i) => { if (x) sym[at[x]++] = i; }); return { count, sym }; };
const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
export class Flate extends Filter {
  private hold = 0; private n = 0; private mode = -1; private last = false; private left = 0; private lit!: Huff; private dist!: Huff; private win = new Uint8Array(32768); private wp = 0;
  private bits(k: number) { while (this.n < k) { const c = this.src.get(); if (c < 0) throw 0; this.hold |= c << this.n; this.n += 8; } const v = this.hold & (1 << k) - 1; this.hold >>>= k; this.n -= k; return v; }
  private sym(h: Huff) { let code = 0, first = 0, at = 0; for (let i = 1; i < 16; i++) { code |= this.bits(1); const c = h.count[i]; if (code - c < first) return h.sym[at + code - first]; at += c; first = first + c << 1; code <<= 1; } throw 0; }
  private emit(c: number) { this.win[this.wp] = c; this.wp = this.wp + 1 & 32767; this.put(c); }
  protected step() { try { return this.go(); } catch (e) { if (e === 0) return false; throw e; } }
  private go(): boolean {
    if (this.mode === -1) { this.src.get(); this.src.get(); this.mode = 0; }
    if (this.mode === 0) {
      if (this.last) { this.n = 0; for (let i = 0; i < 4; i++) this.src.get(); return false; }
      this.last = !!this.bits(1); const t = this.bits(2);
      if (t === 0) { this.hold = this.n = 0; const a = this.src.get(), b = this.src.get(); this.src.get(); this.src.get(); this.left = a | b << 8; this.mode = 1; }
      else if (t === 1) { const l = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280); this.lit = huff(l); this.dist = huff(new Uint8Array(30).fill(5)); this.mode = 2; }
      else if (t === 2) { const nl = this.bits(5) + 257, nd = this.bits(5) + 1, nc = this.bits(4) + 4, cl = new Uint8Array(19), O = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]; for (let i = 0; i < nc; i++) cl[O[i]] = this.bits(3); const h = huff(cl), l = new Uint8Array(nl + nd); for (let i = 0; i < nl + nd;) { const s = this.sym(h); if (s < 16) l[i++] = s; else { const v = s === 16 ? l[i - 1] : 0; let r = s === 16 ? 3 + this.bits(2) : s === 17 ? 3 + this.bits(3) : 11 + this.bits(7); while (r-- && i < nl + nd) l[i++] = v; } } this.lit = huff(l.subarray(0, nl)); this.dist = huff(l.subarray(nl)); this.mode = 2; }
      else return false;
    }
    if (this.mode === 1) { if (!this.left) { this.mode = 0; return true; } const b = this.src.read(Math.min(this.left, 4096)); if (!b.length) return false; for (const c of b) this.emit(c); this.left -= b.length; return true; }
    const s = this.sym(this.lit); if (s < 256) { this.emit(s); return true; } if (s === 256) { this.mode = 0; return true; }
    if (s > 285) return false; const len = LB[s - 257] + this.bits(LX[s - 257]), d = this.sym(this.dist); if (d > 29) return false; const back = DB[d] + this.bits(DX[d]); for (let i = 0; i < len; i++) this.emit(this.win[this.wp - back & 32767]); return true;
  }
}

/** PNG and TIFF predictors after Flate and LZW. */
export class Predict extends Filter {
  private prev: Uint8Array; private readonly bpp: number; private readonly row: number; private readonly p: number; private readonly colors: number; private readonly bits: number;
  constructor(src: File, p: number, colors: number, bits: number, columns: number) { super(src); this.p = p; this.colors = colors; this.bits = bits; this.bpp = Math.max(1, colors * bits >> 3); this.row = Math.min(1 << 24, colors * bits * columns + 7 >> 3); this.prev = new Uint8Array(this.row); }
  protected step() {
    let t = 2; if (this.p >= 10) { t = this.src.get(); if (t < 0) return false; } const got = this.src.read(this.row); if (!got.length) return false; const r = new Uint8Array(this.row), n = this.bpp, u = this.prev; r.set(got);
    if (this.p < 10) { if (this.bits === 8) for (let i = this.colors; i < r.length; i++) r[i] += r[i - this.colors]; }
    else for (let i = 0; i < r.length; i++) { const a = i >= n ? r[i - n] : 0, b = u[i], c = i >= n ? u[i - n] : 0; if (t === 1) r[i] += a; else if (t === 2) r[i] += b; else if (t === 3) r[i] += a + b >> 1; else if (t === 4) { const q = a + b - c, x = Math.abs(q - a), y = Math.abs(q - b), z = Math.abs(q - c); r[i] += x <= y && x <= z ? a : y <= z ? b : c; } }
    this.prev = r; this.add(r); return true;
  }
}

export class SubFile extends Filter {
  private count: number; private readonly eod: Bytes; private readonly keep: boolean;
  constructor(src: File, count: number, eod: Bytes) { super(src); this.count = count; this.eod = eod; this.keep = eod.length > 0 && count > 0; }
  protected step(need: number): boolean {
    const e = this.eod; if (!e.length) { if (this.count <= 0) { const b = this.src.read(Math.max(1, need)); if (!b.length) return false; this.add(b); return true; } const b = this.src.read(Math.min(this.count, Math.max(1, need))); this.count -= b.length; this.add(b); return b.length > 0; }
    // The end mark is searched for with a tail held back.
    const c = this.src.get(); if (c < 0) { if (this.tail.length) { this.add(new Uint8Array(this.tail)); this.tail = []; return true; } return false; }
    this.tail.push(c); if (this.tail.length < e.length) return this.step(need);
    if (this.tail.every((v, i) => v === e[i])) { if (this.count-- <= 0 || (this.keep && this.count === 0)) { if (this.keep) this.add(new Uint8Array(this.tail)); this.tail = []; this.done = true; return this.keep; } this.add(new Uint8Array(this.tail)); this.tail = []; return true; }
    this.put(this.tail.shift()!); return true;
  }
  private tail: number[] = [];
}

export class Eexec extends Filter {
  private r: number; private hex = false; private begun = false; private readonly skip: number;
  constructor(src: File, r = 55665, skip = 4) { super(src); this.r = r; this.skip = skip; }
  private raw() { if (!this.hex) return this.src.get(); let h = -1; for (;;) { const c = this.src.get(); if (c < 0) return -1; const v = hexv(c); if (v < 0) { if (space(c)) continue; return -1; } if (h < 0) h = v; else return h << 4 | v; } }
  private one() { const c = this.raw(); if (c < 0) return -1; const p = c ^ this.r >> 8; this.r = (c + this.r) * 52845 + 22719 & 65535; return p; }
  protected step() {
    if (!this.begun) { this.begun = true; const s = this.src; if (this.r === 55665) while (space(s.peek())) s.get(); const h: number[] = []; for (let i = 0; i < 4; i++) h.push(s.get()); s.pos -= h.filter(v => v >= 0).length; this.hex = h.every(c => hexv(c) >= 0 || space(c)); for (let i = 0; i < this.skip; i++) this.one(); }
    const c = this.one(); if (c < 0) return false; this.put(c); return true;
  }
  finish() { /* closefile leaves the source where it is */ }
}

/** Takes a whole JPEG from the source. The picture is only decoded when someone reads samples from it. */
export class Dct extends Filter {
  jpeg?: Bytes; std = true; private readonly decode: (b: Bytes) => Bytes;
  constructor(src: File, decode: (b: Bytes) => Bytes) { super(src); this.decode = decode; }
  raw(): Bytes {
    if (this.jpeg) return this.jpeg; const o: number[] = [], s = this.src, g = () => { const c = s.get(); if (c < 0) throw 0; o.push(c); return c; };
    try { while (space(s.peek())) s.get(); g(); g(); for (;;) { let c = g(); if (c !== 0xff) continue; while ((c = g()) === 0xff); if (c === 0xd9) break; if (c === 0 || c === 1 || (c >= 0xd0 && c <= 0xd8)) continue; const n = g() << 8 | g(); for (let i = 2; i < n; i++) g(); } } catch (e) { if (e !== 0) throw e; }
    return this.jpeg = new Uint8Array(o);
  }
  protected step() { if (this.done) return false; this.add(this.decode(this.raw())); this.done = true; return true; }
  finish() { this.raw(); this.done = true; this.src.finish(); }
}

/** A procedure or string that gives data again and again. */
export class Feed extends Filter { private readonly next: () => Bytes; constructor(next: () => Bytes) { super(new File()); this.next = next; } protected step() { const b = this.next(); if (!b.length) return false; this.add(b); return true; } finish() { /* nothing */ } }
