// The Z80, and its Game Boy cousin at the end. Opcodes are taken apart by their bit fields.
const SZ = Uint8Array.from({ length: 256 }, (_, i) => (i & 0xa8) | (i ? 0 : 0x40)), PAR = Uint8Array.from({ length: 256 }, (_, i) => { let p = i; p ^= p >> 4; p ^= p >> 2; p ^= p >> 1; return p & 1 ? 0 : 4; });
const B = 0, C = 1, D = 2, E = 3, H = 4, L = 5, F = 6, A = 7;
const T0 = [4, 10, 7, 6, 4, 4, 7, 4, 4, 11, 7, 6, 4, 4, 7, 4];

export abstract class Z80 {
  r = new Uint8Array(8); alt = new Uint8Array(8); ix = 0; iy = 0; sp = 0; pc = 0; i = 0; rr = 0; iff = 0; im = 0; halt = false; t = 0; private ei = false; private xy = 0;
  abstract rd(a: number): number; abstract wr(a: number, v: number): void; abstract in(p: number): number; abstract out(p: number, v: number): void;
  get hl() { return this.r[H] << 8 | this.r[L]; } set hl(v: number) { this.r[H] = v >> 8; this.r[L] = v; } get bc() { return this.r[B] << 8 | this.r[C]; } set bc(v: number) { this.r[B] = v >> 8; this.r[C] = v; } get de() { return this.r[D] << 8 | this.r[E]; } set de(v: number) { this.r[D] = v >> 8; this.r[E] = v; }
  get af() { return this.r[A] << 8 | this.r[F]; } set af(v: number) { this.r[A] = v >> 8; this.r[F] = v; }
  private n() { const v = this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; return v; } private nn() { const l = this.n(); return l | this.n() << 8; } private w(a: number) { return this.rd(a) | this.rd(a + 1 & 0xffff) << 8; } private ww(a: number, v: number) { this.wr(a, v & 255); this.wr(a + 1 & 0xffff, v >> 8); }
  push(v: number) { this.sp = this.sp - 1 & 0xffff; this.wr(this.sp, v >> 8); this.sp = this.sp - 1 & 0xffff; this.wr(this.sp, v & 255); } pop() { const v = this.w(this.sp); this.sp = this.sp + 2 & 0xffff; return v; }
  call(at: number, back: number) { this.push(back); this.pc = at; this.halt = false; }
  int(bus = 0xff) { if (!this.iff || this.ei) return false; this.iff = 0; this.halt = false; this.t += 13; this.push(this.pc); this.pc = this.im === 2 ? this.w(this.i << 8 | bus) : 0x38; return true; }
  nmi() { this.halt = false; this.push(this.pc); this.pc = 0x66; this.iff = 0; this.t += 11; }
  private hx() { return this.xy === 1 ? this.ix : this.xy === 2 ? this.iy : this.hl; } private sx(v: number) { v &= 0xffff; if (this.xy === 1) this.ix = v; else if (this.xy === 2) this.iy = v; else this.hl = v; }
  private mem() { if (!this.xy) return this.hl; const d = this.n(); this.t += 8; return (this.xy === 1 ? this.ix : this.iy) + (d < 128 ? d : d - 256) & 0xffff; }
  private g(k: number) { if (k === 6) return this.rd(this.hl); if (this.xy && (k === 4 || k === 5)) { const v = this.hx(); return k === 4 ? v >> 8 : v & 255; } return this.r[k]; }
  private s(k: number, v: number) { v &= 255; if (k === 6) this.wr(this.hl, v); else if (this.xy && (k === 4 || k === 5)) { const x = this.hx(); this.sx(k === 4 ? v << 8 | x & 255 : x & 0xff00 | v); } else this.r[k] = v; }
  private rp(p: number) { return p === 0 ? this.bc : p === 1 ? this.de : p === 2 ? this.hx() : this.sp; } private srp(p: number, v: number) { v &= 0xffff; if (p === 0) this.bc = v; else if (p === 1) this.de = v; else if (p === 2) this.sx(v); else this.sp = v; }
  private cc(y: number) { const f = this.r[F]; return ((y >> 1 === 0 ? f & 0x40 : y >> 1 === 1 ? f & 1 : y >> 1 === 2 ? f & 4 : f & 0x80) !== 0) === !!(y & 1); }
  private alu(y: number, v: number) {
    const r = this.r, a = r[A]; let x: number;
    switch (y) {
      case 0: case 1: x = a + v + (y ? r[F] & 1 : 0); r[F] = SZ[x & 255] | (x >> 8 & 1) | (a ^ v ^ x) & 16 | ((~(a ^ v) & (a ^ x) & 0x80) >> 5); r[A] = x; break;
      case 2: case 3: x = a - v - (y === 3 ? r[F] & 1 : 0); r[F] = SZ[x & 255] | (x >> 8 & 1) | 2 | (a ^ v ^ x) & 16 | (((a ^ v) & (a ^ x) & 0x80) >> 5); r[A] = x; break;
      case 4: x = r[A] = a & v; r[F] = SZ[x] | PAR[x] | 16; break; case 5: x = r[A] = a ^ v; r[F] = SZ[x] | PAR[x]; break; case 6: x = r[A] = a | v; r[F] = SZ[x] | PAR[x]; break;
      default: x = a - v; r[F] = SZ[x & 255] & ~0x28 | (x >> 8 & 1) | 2 | (a ^ v ^ x) & 16 | (((a ^ v) & (a ^ x) & 0x80) >> 5) | v & 0x28;
    }
  }
  private rot(y: number, v: number) { const c = this.r[F] & 1; let o: number, x: number; switch (y) { case 0: o = v >> 7; x = v << 1 | o; break; case 1: o = v & 1; x = v >> 1 | o << 7; break; case 2: o = v >> 7; x = v << 1 | c; break; case 3: o = v & 1; x = v >> 1 | c << 7; break; case 4: o = v >> 7; x = v << 1; break; case 5: o = v & 1; x = v >> 1 | v & 0x80; break; case 6: o = v >> 7; x = v << 1 | 1; break; default: o = v & 1; x = v >> 1; } x &= 255; this.r[F] = SZ[x] | PAR[x] | o; return x; }
  step() {
    if (this.halt) { this.t += 4; return; } this.ei = false; this.xy = 0; let op = this.n(); this.rr++;
    while (op === 0xdd || op === 0xfd) { this.xy = op === 0xdd ? 1 : 2; this.t += 4; op = this.n(); }
    if (op === 0xcb) { this.cb(); return; } if (op === 0xed) { this.xy = 0; this.ed(); return; }
    const r = this.r, x = op >> 6, y = op >> 3 & 7, z = op & 7, p = y >> 1, q = y & 1; let v: number, a: number;
    if (x === 1) { if (op === 0x76) { this.halt = true; this.t += 4; return; } if (z === 6) { a = this.mem(); r[y] = this.rd(a); this.t += 7; } else if (y === 6) { a = this.mem(); this.wr(a, r[z]); this.t += 7; } else { this.s(y, this.g(z)); this.t += 4; } return; }
    if (x === 2) { if (z === 6) { this.alu(y, this.rd(this.mem())); this.t += 7; } else { this.alu(y, this.g(z)); this.t += 4; } return; }
    if (x === 0) {
      this.t += T0[op & 15];
      switch (z) {
        case 0: if (y === 0) return; if (y === 1) { const s = this.af; this.af = this.alt[A] << 8 | this.alt[F]; this.alt[A] = s >> 8; this.alt[F] = s; return; } v = this.n(); v = v < 128 ? v : v - 256; if (y === 2) { r[B]--; this.t += 4; if (r[B]) { this.pc = this.pc + v & 0xffff; this.t += 5; } } else if (y === 3) { this.pc = this.pc + v & 0xffff; this.t += 8; } else { this.t += 3; if (this.cc(y - 4)) { this.pc = this.pc + v & 0xffff; this.t += 5; } } return;
        case 1: if (!q) { this.srp(p, this.nn()); return; } { const h = this.hx(), o = this.rp(p), s = h + o; r[F] = r[F] & 0xc4 | s >> 16 | (h ^ o ^ s) >> 8 & 16 | s >> 8 & 0x28; this.sx(s); } return;
        case 2: if (p < 2) { a = p ? this.de : this.bc; if (q) r[A] = this.rd(a); else this.wr(a, r[A]); return; } a = this.nn(); this.t += p === 2 ? 9 : 6; if (p === 2) { if (q) this.sx(this.w(a)); else this.ww(a, this.hx()); } else if (q) r[A] = this.rd(a); else this.wr(a, r[A]); return;
        case 3: this.srp(p, this.rp(p) + (q ? -1 : 1)); return;
        case 4: case 5: { a = 0; if (y === 6) { a = this.mem(); v = this.rd(a); this.t += 7; } else v = this.g(y); const n = z === 4 ? v + 1 & 255 : v - 1 & 255; r[F] = r[F] & 1 | SZ[n] | (z === 4 ? ((v & 15) === 15 ? 16 : 0) | (v === 0x7f ? 4 : 0) : 2 | ((v & 15) === 0 ? 16 : 0) | (v === 0x80 ? 4 : 0)); if (y === 6) this.wr(a, n); else this.s(y, n); return; }
        case 6: if (y === 6) { a = this.mem(); if (this.xy) this.t -= 3; this.wr(a, this.n()); this.t += 3; } else this.s(y, this.n()); return;
        default: switch (y) {
          case 0: v = r[A] >> 7; r[A] = r[A] << 1 | v; r[F] = r[F] & 0xc4 | v | r[A] & 0x28; return; case 1: v = r[A] & 1; r[A] = r[A] >> 1 | v << 7; r[F] = r[F] & 0xc4 | v | r[A] & 0x28; return; case 2: v = r[A] >> 7; r[A] = r[A] << 1 | r[F] & 1; r[F] = r[F] & 0xc4 | v | r[A] & 0x28; return; case 3: v = r[A] & 1; r[A] = r[A] >> 1 | (r[F] & 1) << 7; r[F] = r[F] & 0xc4 | v | r[A] & 0x28; return;
          case 4: { const f = r[F], o = r[A]; let d = 0, c = f & 1; if (f & 16 || (o & 15) > 9) d = 6; if (c || o > 0x99) { d |= 0x60; c = 1; } r[A] = f & 2 ? o - d : o + d; r[F] = SZ[r[A]] | PAR[r[A]] | f & 2 | c | (o ^ r[A]) & 16; return; }
          case 5: r[A] ^= 255; r[F] = r[F] & 0xc5 | 0x12 | r[A] & 0x28; return; case 6: r[F] = r[F] & 0xc4 | 1 | r[A] & 0x28; return; default: r[F] = r[F] & 0xc4 | (r[F] & 1 ? 16 : 1) | r[A] & 0x28; return;
        }
      }
    }
    switch (z) {
      case 0: this.t += 5; if (this.cc(y)) { this.pc = this.pop(); this.t += 6; } return;
      case 1: if (!q) { v = this.pop(); this.t += 10; if (p === 3) this.af = v; else this.srp(p, v); return; } if (p === 0) { this.pc = this.pop(); this.t += 10; } else if (p === 1) { this.t += 4; const s = this.alt; for (const k of [B, C, D, E, H, L]) { v = r[k]; r[k] = s[k]; s[k] = v; } } else if (p === 2) { this.pc = this.hx(); this.t += 4; } else { this.sp = this.hx(); this.t += 6; } return;
      case 2: a = this.nn(); this.t += 10; if (this.cc(y)) this.pc = a; return;
      case 3: switch (y) { case 0: this.pc = this.nn(); this.t += 10; return; case 2: v = this.n(); this.t += 11; this.out(r[A] << 8 | v, r[A]); return; case 3: v = this.n(); this.t += 11; r[A] = this.in(r[A] << 8 | v); return; case 4: v = this.w(this.sp); this.ww(this.sp, this.hx()); this.sx(v); this.t += 19; return; case 5: v = this.de; this.de = this.hl; this.hl = v; this.t += 4; return; case 6: this.iff = 0; this.t += 4; return; default: this.iff = 1; this.ei = true; this.t += 4; return; }
      case 4: a = this.nn(); this.t += 10; if (this.cc(y)) { this.push(this.pc); this.pc = a; this.t += 7; } return;
      case 5: if (!q) { this.push(p === 3 ? this.af : this.rp(p)); this.t += 11; } else { a = this.nn(); this.push(this.pc); this.pc = a; this.t += 17; } return;
      case 6: this.alu(y, this.n()); this.t += 7; return; default: this.push(this.pc); this.pc = y * 8; this.t += 11; return;
    }
  }
  private cb() {
    const m = this.xy; let a = 0; if (m) { const d = this.n(); a = (m === 1 ? this.ix : this.iy) + (d < 128 ? d : d - 256) & 0xffff; this.t += 8; } const op = this.n(), x = op >> 6, y = op >> 3 & 7, z = op & 7; this.xy = 0; if (!m && z === 6) a = this.hl; const inm = m || z === 6; let v = inm ? this.rd(a) : this.r[z]; this.t += inm ? x === 1 ? 12 : 15 : 8;
    if (x === 1) { const b = v & 1 << y; this.r[F] = this.r[F] & 1 | 16 | (b ? b & 0x80 : 0x44) | v & 0x28; return; } v = x === 0 ? this.rot(y, v) : x === 2 ? v & ~(1 << y) : v | 1 << y; if (inm) this.wr(a, v); if (z !== 6) this.r[z] = v;
  }
  private ed() {
    const op = this.n(), r = this.r, x = op >> 6, y = op >> 3 & 7, z = op & 7, p = y >> 1, q = y & 1; let v: number; this.t += 8; if (x === 1) switch (z) {
      case 0: v = this.in(this.bc); if (y !== 6) r[y] = v; r[F] = r[F] & 1 | SZ[v] | PAR[v]; this.t += 4; return; case 1: this.out(this.bc, y === 6 ? 0 : r[y]); this.t += 4; return;
      case 2: { const h = this.hl, o = this.rp(p), c = r[F] & 1, s = q ? h + o + c : h - o - c; this.hl = s & 0xffff; r[F] = s >> 8 & 0xa8 | ((s & 0xffff) ? 0 : 0x40) | (s >> 16 & 1) | (h ^ o ^ s) >> 8 & 16 | (q ? ((~(h ^ o) & (h ^ s) & 0x8000) >> 13) : 2 | (((h ^ o) & (h ^ s) & 0x8000) >> 13)); this.t += 7; return; }
      case 3: v = this.nn(); this.t += 12; if (q) this.srp(p, this.w(v)); else this.ww(v, this.rp(p)); return; case 4: v = r[A]; r[A] = 0; this.alu(2, v); return; case 5: this.pc = this.pop(); this.iff = 1; this.t += 6; return; case 6: this.im = [0, 0, 1, 2][y & 3]; return;
      default: switch (y) { case 0: this.i = r[A]; this.t++; return; case 1: this.rr = r[A]; this.t++; return; case 2: r[A] = this.i; r[F] = r[F] & 1 | SZ[r[A]] | (this.iff ? 4 : 0); this.t++; return; case 3: r[A] = this.rr; r[F] = r[F] & 1 | SZ[r[A]] | (this.iff ? 4 : 0); this.t++; return; case 4: case 5: { const m = this.rd(this.hl), a = r[A]; if (y === 4) { this.wr(this.hl, m >> 4 | (a & 15) << 4); r[A] = a & 0xf0 | m & 15; } else { this.wr(this.hl, m << 4 & 255 | a & 15); r[A] = a & 0xf0 | m >> 4; } r[F] = r[F] & 1 | SZ[r[A]] | PAR[r[A]]; this.t += 10; return; } default: return; }
    }
    if (x === 2 && z < 4 && y > 3) {
      const d = y & 1 ? -1 : 1, rep = y > 5; this.t += 8; let again = false; if (z === 0) { v = this.rd(this.hl); this.wr(this.de, v); this.hl = this.hl + d; this.de = this.de + d; this.bc = this.bc - 1; r[F] = r[F] & 0xc1 | (this.bc ? 4 : 0); again = !!this.bc; }
      else if (z === 1) { v = this.rd(this.hl); const s = r[A] - v & 255; this.hl = this.hl + d; this.bc = this.bc - 1; r[F] = r[F] & 1 | SZ[s] & 0xc0 | 2 | (r[A] ^ v ^ s) & 16 | (this.bc ? 4 : 0); again = !!this.bc && !!s; }
      else { if (z === 2) { v = this.in(this.bc); this.wr(this.hl, v); r[B]--; } else { v = this.rd(this.hl); r[B]--; this.out(this.bc, v); } this.hl = this.hl + d; r[F] = SZ[r[B]] | 2; again = !!r[B]; }
      if (rep && again) { this.pc = this.pc - 2 & 0xffff; this.t += 5; }
    }
  }
}

/** The Game Boy processor. t counts 4 MHz clocks. */
export abstract class Sm83 {
  r = new Uint8Array(8); sp = 0; pc = 0; t = 0; ime = false; halt = false; dead = false;
  abstract rd(a: number): number; abstract wr(a: number, v: number): void;
  private n() { const v = this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; return v; } private nn() { const l = this.n(); return l | this.n() << 8; }
  push(v: number) { this.sp = this.sp - 1 & 0xffff; this.wr(this.sp, v >> 8); this.sp = this.sp - 1 & 0xffff; this.wr(this.sp, v & 255); } pop() { const l = this.rd(this.sp), h = this.rd(this.sp + 1 & 0xffff); this.sp = this.sp + 2 & 0xffff; return l | h << 8; }
  call(at: number, back: number) { this.push(back); this.pc = at; this.halt = false; }
  private g(k: number) { return k === 6 ? (this.t += 4, this.rd(this.r[H] << 8 | this.r[L])) : this.r[k]; } private s(k: number, v: number) { if (k === 6) { this.t += 4; this.wr(this.r[H] << 8 | this.r[L], v & 255); } else this.r[k] = v; }
  private rp(p: number) { return p === 3 ? this.sp : this.r[p * 2] << 8 | this.r[p * 2 + 1]; } private srp(p: number, v: number) { if (p === 3) this.sp = v & 0xffff; else { this.r[p * 2] = v >> 8; this.r[p * 2 + 1] = v; } }
  private cc(y: number) { return !!(this.r[F] & (y & 2 ? 16 : 128)) === !!(y & 1); }
  private alu(y: number, v: number) { const r = this.r, a = r[A]; let x: number; switch (y) { case 0: case 1: x = a + v + (y ? r[F] >> 4 & 1 : 0); r[A] = x; r[F] = (r[A] ? 0 : 128) | (a ^ v ^ x) << 1 & 32 | x >> 4 & 16; return; case 4: r[A] = a & v; r[F] = (r[A] ? 0 : 128) | 32; return; case 5: r[A] = a ^ v; r[F] = r[A] ? 0 : 128; return; case 6: r[A] = a | v; r[F] = r[A] ? 0 : 128; return; default: x = a - v - (y === 3 ? r[F] >> 4 & 1 : 0); r[F] = (x & 255 ? 0 : 128) | 64 | (a ^ v ^ x) << 1 & 32 | (x < 0 ? 16 : 0); if (y !== 7) r[A] = x; } }
  private rot(y: number, v: number) { const c = this.r[F] >> 4 & 1; let o = 0, x = 0; switch (y) { case 0: o = v >> 7; x = v << 1 | o; break; case 1: o = v & 1; x = v >> 1 | o << 7; break; case 2: o = v >> 7; x = v << 1 | c; break; case 3: o = v & 1; x = v >> 1 | c << 7; break; case 4: o = v >> 7; x = v << 1; break; case 5: o = v & 1; x = v >> 1 | v & 128; break; case 6: x = v >> 4 | v << 4; break; default: o = v & 1; x = v >> 1; } x &= 255; this.r[F] = (x ? 0 : 128) | o << 4; return x; }
  step() {
    if (this.halt) { this.t += 4; return; } const op = this.n(), r = this.r, x = op >> 6, y = op >> 3 & 7, z = op & 7, p = y >> 1, q = y & 1; let v: number; this.t += 4;
    if (x === 1) { if (op === 0x76) this.halt = true; else this.s(y, this.g(z)); return; } if (x === 2) { this.alu(y, this.g(z)); return; }
    if (x === 0) switch (z) {
      case 0: if (y === 0) return; if (y === 1) { v = this.nn(); this.wr(v, this.sp & 255); this.wr(v + 1 & 0xffff, this.sp >> 8); this.t += 16; return; } if (y === 2) { this.pc = this.pc + 1 & 0xffff; return; } v = this.n(); this.t += 4; if (y === 3 || this.cc(y)) { this.pc = this.pc + (v < 128 ? v : v - 256) & 0xffff; this.t += 4; } return;
      case 1: if (!q) { this.srp(p, this.nn()); this.t += 8; return; } { const h = this.rp(2), o = this.rp(p), s = h + o; r[F] = r[F] & 128 | ((h & 4095) + (o & 4095) > 4095 ? 32 : 0) | s >> 12 & 16; this.srp(2, s & 0xffff); this.t += 4; } return;
      case 2: { const a = p < 2 ? this.rp(p) : this.rp(2); this.t += 4; if (q) r[A] = this.rd(a); else this.wr(a, r[A]); if (p > 1) this.srp(2, a + (p === 2 ? 1 : -1) & 0xffff); return; }
      case 3: this.srp(p, this.rp(p) + (q ? -1 : 1) & 0xffff); this.t += 4; return;
      case 4: v = this.g(y); this.s(y, v + 1); r[F] = r[F] & 16 | (v === 255 ? 128 : 0) | ((v & 15) === 15 ? 32 : 0); return; case 5: v = this.g(y); this.s(y, v - 1); r[F] = r[F] & 16 | 64 | (v === 1 ? 128 : 0) | ((v & 15) === 0 ? 32 : 0); return; case 6: this.t += 4; this.s(y, this.n()); return;
      default: if (y < 4) { r[A] = this.rot(y, r[A]); r[F] &= 16; return; } if (y === 4) { let a = r[A], c = r[F] & 16; if (r[F] & 64) { if (r[F] & 32) a -= 6; if (c) a -= 0x60; } else { if (c || a > 0x99) { a += 0x60; c = 16; } if (r[F] & 32 || (a & 15) > 9) a += 6; } r[A] = a; r[F] = r[F] & 64 | c | (r[A] ? 0 : 128); return; } if (y === 5) { r[A] ^= 255; r[F] |= 96; return; } r[F] = r[F] & 128 | (y === 6 ? 16 : ~r[F] & 16); return;
    }
    switch (z) {
      case 0: if (y < 4) { this.t += 4; if (this.cc(y)) { this.pc = this.pop(); this.t += 12; } return; } v = this.n(); this.t += 8; if (y === 4) { this.wr(0xff00 | v, r[A]); return; } if (y === 6) { r[A] = this.rd(0xff00 | v); return; } { const d = v < 128 ? v : v - 256; r[F] = ((this.sp & 15) + (v & 15) > 15 ? 32 : 0) | ((this.sp & 255) + v > 255 ? 16 : 0); if (y === 5) this.sp = this.sp + d & 0xffff; else this.srp(2, this.sp + d & 0xffff); this.t += 4; } return;
      case 1: if (!q) { v = this.pop(); this.t += 8; if (p === 3) { r[A] = v >> 8; r[F] = v & 0xf0; } else this.srp(p, v); return; } if (p < 2) { this.pc = this.pop(); this.t += 12; if (p) this.ime = true; } else if (p === 2) this.pc = this.rp(2); else { this.sp = this.rp(2); this.t += 4; } return;
      case 2: if (y < 4) { v = this.nn(); this.t += 8; if (this.cc(y)) { this.pc = v; this.t += 4; } return; } if (y === 4) { this.wr(0xff00 | r[C], r[A]); this.t += 4; return; } if (y === 6) { r[A] = this.rd(0xff00 | r[C]); this.t += 4; return; } v = this.nn(); this.t += 12; if (y === 5) this.wr(v, r[A]); else r[A] = this.rd(v); return;
      case 3: if (y === 0) { this.pc = this.nn(); this.t += 12; } else if (y === 1) { v = this.n(); const k = v & 7, b = v >> 3 & 7; this.t += 4; if (v < 64) this.s(k, this.rot(b, this.g(k))); else if (v < 128) r[F] = r[F] & 16 | 32 | (this.g(k) >> b & 1 ? 0 : 128); else this.s(k, v < 192 ? this.g(k) & ~(1 << b) : this.g(k) | 1 << b); } else if (y === 6) this.ime = false; else if (y === 7) this.ime = true; else this.dead = true; return;
      case 4: if (y > 3) { this.dead = true; return; } v = this.nn(); this.t += 8; if (this.cc(y)) { this.push(this.pc); this.pc = v; this.t += 12; } return;
      case 5: if (!q) { this.push(p === 3 ? r[A] << 8 | r[F] : this.rp(p)); this.t += 12; } else if (p === 0) { v = this.nn(); this.push(this.pc); this.pc = v; this.t += 20; } else this.dead = true; return;
      case 6: this.alu(y, this.n()); this.t += 4; return; default: this.push(this.pc); this.pc = y * 8; this.t += 12;
    }
  }
}
