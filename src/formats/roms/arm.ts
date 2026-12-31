// The ARM7TDMI: both of its instruction sets, no wait states.
const ror = (v: number, n: number) => n ? v >>> n | v << 32 - n : v, bits = (v: number) => { let n = 0; while (v) { v &= v - 1; n++; } return n; };
export abstract class Arm {
  r = new Int32Array(16); n = 0; z = 0; c = 0; v = 0; thumb = false; irqOff = false; mode = 0x1f; t = 0; private banks: Record<number, number[]> = {}; private fiq = [0, 0, 0, 0, 0]; private spsr: Record<number, number> = {};
  abstract r8(a: number): number; abstract r16(a: number): number; abstract r32(a: number): number; abstract w8(a: number, v: number): void; abstract w16(a: number, v: number): void; abstract w32(a: number, v: number): void;
  /** Calls into the built-in program of the machine. */
  abstract swi(n: number): void;
  get cpsr() { return (this.n << 31 | this.z << 30 | this.c << 29 | this.v << 28 | (this.irqOff ? 128 : 0) | (this.thumb ? 32 : 0) | this.mode) >>> 0; }
  set cpsr(s: number) { this.n = s >>> 31; this.z = s >>> 30 & 1; this.c = s >>> 29 & 1; this.v = s >>> 28 & 1; this.irqOff = !!(s & 128); this.thumb = !!(s & 32); this.enter(s & 31 | 16); }
  enter(m: number) {
    const k = (x: number) => x === 0x1f ? 0x10 : x, a = k(this.mode), b = k(m); if (a !== b) { const r = this.r; this.banks[a] = [r[13], r[14]]; [r[13], r[14]] = this.banks[b] ?? [r[13], r[14]]; if (a === 0x11 !== (b === 0x11)) for (let i = 0; i < 5; i++) { const x = r[8 + i]; r[8 + i] = this.fiq[i]; this.fiq[i] = x; } } this.mode = m;
  }
  stack(m: number, sp: number) { const o = this.mode; this.enter(m); this.r[13] = sp; this.enter(o); }
  private cond(c: number) { switch (c) { case 0: return !!this.z; case 1: return !this.z; case 2: return !!this.c; case 3: return !this.c; case 4: return !!this.n; case 5: return !this.n; case 6: return !!this.v; case 7: return !this.v; case 8: return !!this.c && !this.z; case 9: return !this.c || !!this.z; case 10: return this.n === this.v; case 11: return this.n !== this.v; case 12: return !this.z && this.n === this.v; case 13: return !!this.z || this.n !== this.v; case 14: return true; default: return false; } }
  private nz(v: number) { this.n = v >>> 31; this.z = v === 0 ? 1 : 0; return v; }
  private add(a: number, b: number, k: number, s: boolean) { const f = (a >>> 0) + (b >>> 0) + k, r = f | 0; if (s) { this.nz(r); this.c = f > 0xffffffff ? 1 : 0; this.v = (~(a ^ b) & (a ^ r)) >>> 31; } return r; }
  private sub(a: number, b: number, k: number, s: boolean) { return this.add(a, ~b, k, s); }
  private so = 0; private shift(kind: number, v: number, n: number, imm: boolean): number {
    this.so = this.c; if (imm && !n) { if (kind === 0) return v; if (kind === 3) { this.so = v & 1; return v >>> 1 | this.c << 31; } n = 32; } if (!n) return v;
    switch (kind) { case 0: if (n > 32) { this.so = 0; return 0; } this.so = v >>> 32 - n & 1; return n === 32 ? 0 : v << n; case 1: if (n > 32) { this.so = 0; return 0; } this.so = v >>> n - 1 & 1; return n === 32 ? 0 : v >>> n; case 2: if (n > 31) { this.so = v >>> 31; return v >> 31; } this.so = v >>> n - 1 & 1; return v >> n; default: n &= 31; v = ror(v, n); this.so = v >>> 31; return v; }
  }
  interrupt(vec: number, m: number, back: number) { const s = this.cpsr; this.enter(m); this.spsr[m] = s; this.r[14] = back; this.irqOff = true; this.thumb = false; this.r[15] = vec; }
  /** r15 holds the address of the instruction about to run; while it runs, reading it gives what the machine would. */
  step() {
    const pc = this.r[15]; if (this.thumb) { this.t += 2; const op = this.r16(pc); this.r[15] = pc + 4; this.jumped = false; this.small(op); if (!this.jumped) this.r[15] = pc + 2; }
    else { this.t += 3; const op = this.r32(pc); if (op >>> 28 !== 14 && !this.cond(op >>> 28)) { this.r[15] = pc + 4; return; } this.r[15] = pc + 8; this.jumped = false; this.full(op); if (!this.jumped) this.r[15] = pc + 4; }
  }
  private jumped = false; jump(a: number) { this.r[15] = this.thumb ? a & ~1 : a & ~3; this.jumped = true; this.t += 2; } private bx(a: number) { this.thumb = !!(a & 1); this.jump(a); }
  private word(a: number) { return ror(this.r32(a & ~3), (a & 3) * 8) | 0; } private half(a: number) { return a & 1 ? ror(this.r16(a & ~1), 8) | 0 : this.r16(a); }
  private alu(op: number, d: number, a: number, b: number, s: boolean, so: number) {
    let r = 0; const lg = s && !(d === 15); switch (op) {
      case 0: case 8: r = a & b; break; case 1: case 9: r = a ^ b; break; case 2: case 10: r = this.sub(a, b, 1, s && (op === 10 || lg)); break; case 3: r = this.sub(b, a, 1, lg); break; case 4: case 11: r = this.add(a, b, 0, s && (op === 11 || lg)); break; case 5: r = this.add(a, b, this.c, lg); break; case 6: r = this.sub(a, b, this.c, lg); break; case 7: r = this.sub(b, a, this.c, lg); break; case 12: r = a | b; break; case 13: r = b; break; case 14: r = a & ~b; break; case 15: r = ~b; }
    if (s && (op < 2 || op === 8 || op === 9 || op > 11) && (lg || op === 8 || op === 9)) { this.nz(r); this.c = so; } if (op > 7 && op < 12) { if (d === 15 && this.spsr[this.mode] !== undefined) this.cpsr = this.spsr[this.mode]; return; } if (d === 15) { if (s && this.spsr[this.mode] !== undefined) this.cpsr = this.spsr[this.mode]; this.jump(r); } else this.r[d] = r;
  }
  private full(op: number) {
    const r = this.r, d = op >> 12 & 15, n = op >> 16 & 15, k = op >> 25 & 7;
    if ((op & 0x0ffffff0) === 0x012fff10) { this.bx(r[op & 15]); return; }
    if (k === 0 && (op & 0x90) === 0x90) {
      const sh = op >> 5 & 3; if (!sh) {
        const m = op & 15, s = op >> 8 & 15; this.t += 3; if ((op & 0x0fc00000) === 0) { let v = Math.imul(r[m], r[s]); if (op & 1 << 21) v = v + r[d] | 0; r[n] = v; if (op & 1 << 20) this.nz(v); return; }
        if ((op & 0x0f800000) === 0x00800000) { let q = op & 1 << 22 ? BigInt(r[m]) * BigInt(r[s]) : BigInt(r[m] >>> 0) * BigInt(r[s] >>> 0); if (op & 1 << 21) q += BigInt(r[n] >>> 0) << 32n | BigInt(r[d] >>> 0); r[d] = Number(BigInt.asIntN(32, q)); r[n] = Number(BigInt.asIntN(32, q >> 32n)); if (op & 1 << 20) { this.n = r[n] >>> 31; this.z = !r[n] && !r[d] ? 1 : 0; } return; }
        if ((op & 0x0fb00ff0) === 0x01000090) { const a = r[n]; if (op & 1 << 22) { const v = this.r8(a); this.w8(a, r[m] & 255); r[d] = v; } else { const v = this.word(a); this.w32(a & ~3, r[m]); r[d] = v; } return; } return;
      }
      const off = op & 1 << 22 ? op >> 4 & 0xf0 | op & 15 : r[op & 15], up = op & 1 << 23 ? off : -off, pre = op & 1 << 24, a = pre ? r[n] + up | 0 : r[n], v = d === 15 ? r[15] + 4 : r[d]; this.t += 2;
      if (op & 1 << 20) { const q = sh === 1 ? this.half(a) : sh === 2 ? this.r8(a) << 24 >> 24 : a & 1 ? this.r8(a) << 24 >> 24 : this.r16(a) << 16 >> 16; if (!pre) r[n] = r[n] + up; else if (op & 1 << 21) r[n] = a; if (d === 15) this.jump(q); else r[d] = q; } else { this.w16(a & ~1, v & 0xffff); if (!pre) r[n] = r[n] + up; else if (op & 1 << 21) r[n] = a; } return;
    }
    if (k < 2) {
      const o = op >> 21 & 15, s = !!(op & 1 << 20); if (!s && o > 7 && o < 12) {
        const spsr = op & 1 << 22; if (!(op & 1 << 21)) { r[d] = spsr ? this.spsr[this.mode] ?? this.cpsr : this.cpsr; return; } const v = k ? ror(op & 255, (op >> 8 & 15) * 2) : r[op & 15]; let m = 0; if (op & 1 << 16) m |= 255; if (op & 1 << 17) m |= 0xff00; if (op & 1 << 18) m |= 0xff0000; if (op & 1 << 19) m |= 0xff000000; if (spsr) this.spsr[this.mode] = (this.spsr[this.mode] ?? 0) & ~m | v & m; else { if (this.mode === 16) m &= 0xf0000000; this.cpsr = (this.cpsr & ~m | v & m & ~32) >>> 0; } return;
      }
      let b: number, a = r[n]; if (k) { const q = (op >> 8 & 15) * 2; b = ror(op & 255, q) | 0; this.so = q ? b >>> 31 : this.c; } else if (op & 16) { this.t++; const m = op & 15; if (n === 15) a += 4; b = this.shift(op >> 5 & 3, m === 15 ? r[15] + 4 : r[m], r[op >> 8 & 15] & 255, false) | 0; } else b = this.shift(op >> 5 & 3, r[op & 15], op >> 7 & 31, true) | 0; this.alu(o, d, a, b, s, this.so); return;
    }
    if (k < 4) { const off = k === 3 ? this.shift(op >> 5 & 3, r[op & 15], op >> 7 & 31, true) : op & 0xfff, up = op & 1 << 23 ? off : -off, pre = op & 1 << 24, a = pre ? r[n] + up | 0 : r[n], by = op & 1 << 22; this.t += 2; if (op & 1 << 20) { const v = by ? this.r8(a) : this.word(a); if (!pre) r[n] = r[n] + up; else if (op & 1 << 21) r[n] = a; if (d === 15) this.jump(v); else r[d] = v; } else { const v = d === 15 ? r[15] + 4 : r[d]; if (by) this.w8(a, v & 255); else this.w32(a & ~3, v); if (!pre) r[n] = r[n] + up; else if (op & 1 << 21) r[n] = a; } return; }
    if (k === 4) {
      const list = op & 0xffff, up = op & 1 << 23, pre = op & 1 << 24, load = op & 1 << 20, wb = op & 1 << 21, c = bits(list) || 16, base = r[n]; let a = up ? base : base - c * 4; const end = up ? base + c * 4 : a; if (up ? pre : !pre) a += 4; const user = op & 1 << 22 && !(load && list & 0x8000), old = this.mode; this.t += c; if (user) this.enter(0x1f); let first = true;
      if (!list) { if (load) this.jump(this.r32(a & ~3)); else this.w32(a & ~3, r[15] + 4); if (wb) r[n] = end; return; } if (load && wb) r[n] = end; for (let i = 0; i < 16; i++) if (list >> i & 1) { if (load) { const v = this.r32(a & ~3); if (i === 15) { if (op & 1 << 22 && this.spsr[this.mode] !== undefined) this.cpsr = this.spsr[this.mode]; this.jump(v); } else r[i] = v; } else { this.w32(a & ~3, i === 15 ? r[15] + 4 : r[i]); if (first && wb) r[n] = end; first = false; } a += 4; } if (user) this.enter(old); return;
    }
    if (k === 5) { if (op & 1 << 24) r[14] = r[15] - 4; this.jump(r[15] + (op << 8 >> 6)); return; } if (k === 7 && op & 1 << 24) this.swi(op >> 16 & 255);
  }
  private small(op: number) {
    const r = this.r, d = op & 7, s = op >> 3 & 7; switch (op >> 12) {
      case 0: case 1: { const k = op >> 11 & 3; if (k < 3) { const v = this.shift(k, r[s], op >> 6 & 31, true) | 0; this.nz(v); this.c = this.so; r[d] = v; } else { const b = op & 0x400 ? op >> 6 & 7 : r[op >> 6 & 7]; r[d] = op & 0x200 ? this.sub(r[s], b, 1, true) : this.add(r[s], b, 0, true); } return; }
      case 2: case 3: { const q = op >> 8 & 7, i = op & 255; switch (op >> 11 & 3) { case 0: r[q] = this.nz(i); return; case 1: this.sub(r[q], i, 1, true); return; case 2: r[q] = this.add(r[q], i, 0, true); return; default: r[q] = this.sub(r[q], i, 1, true); } return; }
      case 4: {
        if (op & 0x800) { r[op >> 8 & 7] = this.r32((r[15] & ~3) + (op & 255) * 4); return; }
        if (op & 0x400) { const m = op >> 3 & 15, q = op & 7 | op >> 4 & 8, k = op >> 8 & 3; if (k === 3) this.bx(r[m]); else if (k === 0) { const v = r[q] + r[m] | 0; if (q === 15) this.jump(v); else r[q] = v; } else if (k === 1) this.sub(r[q], r[m], 1, true); else if (q === 15) this.jump(r[m]); else r[q] = r[m]; return; }
        const a = r[d], b = r[s]; switch (op >> 6 & 15) { case 0: r[d] = this.nz(a & b); return; case 1: r[d] = this.nz(a ^ b); return; case 2: case 3: case 4: case 7: { const k = op >> 6 & 15, v = this.shift(k === 7 ? 3 : k - 2, a, b & 255, false) | 0; this.nz(v); this.c = this.so; r[d] = v; return; } case 5: r[d] = this.add(a, b, this.c, true); return; case 6: r[d] = this.sub(a, b, this.c, true); return; case 8: this.nz(a & b); return; case 9: r[d] = this.sub(0, b, 1, true); return; case 10: this.sub(a, b, 1, true); return; case 11: this.add(a, b, 0, true); return; case 12: r[d] = this.nz(a | b); return; case 13: r[d] = this.nz(Math.imul(a, b)); this.t += 2; return; case 14: r[d] = this.nz(a & ~b); return; default: r[d] = this.nz(~b); } return;
      }
      case 5: { const a = r[s] + r[op >> 6 & 7] | 0; this.t += 2; switch (op >> 9 & 7) { case 0: this.w32(a & ~3, r[d]); return; case 1: this.w16(a & ~1, r[d] & 0xffff); return; case 2: this.w8(a, r[d] & 255); return; case 3: r[d] = this.r8(a) << 24 >> 24; return; case 4: r[d] = this.word(a); return; case 5: r[d] = this.half(a); return; case 6: r[d] = this.r8(a); return; default: r[d] = a & 1 ? this.r8(a) << 24 >> 24 : this.r16(a) << 16 >> 16; } return; }
      case 6: case 7: { const by = op & 0x1000, a = r[s] + (op >> 6 & 31) * (by ? 1 : 4) | 0; this.t += 2; if (op & 0x800) r[d] = by ? this.r8(a) : this.word(a); else if (by) this.w8(a, r[d] & 255); else this.w32(a & ~3, r[d]); return; }
      case 8: { const a = r[s] + (op >> 6 & 31) * 2 | 0; this.t += 2; if (op & 0x800) r[d] = this.half(a); else this.w16(a & ~1, r[d] & 0xffff); return; } case 9: { const q = op >> 8 & 7, a = r[13] + (op & 255) * 4 | 0; this.t += 2; if (op & 0x800) r[q] = this.word(a); else this.w32(a & ~3, r[q]); return; } case 10: r[op >> 8 & 7] = (op & 0x800 ? r[13] : r[15] & ~3) + (op & 255) * 4; return;
      case 11: { if (!(op & 0x400)) { if (!(op & 0xf00)) r[13] += (op & 127) * (op & 128 ? -4 : 4); return; } this.t += 3; const l = op & 255; if (op & 0x800) { let a = r[13]; for (let i = 0; i < 8; i++) if (l >> i & 1) { r[i] = this.r32(a & ~3); a += 4; } let pc = 0; if (op & 256) { pc = this.r32(a & ~3); a += 4; } r[13] = a; if (op & 256) this.jump(pc); } else { let a = r[13] - (bits(l) + (op & 256 ? 1 : 0)) * 4; r[13] = a; for (let i = 0; i < 8; i++) if (l >> i & 1) { this.w32(a & ~3, r[i]); a += 4; } if (op & 256) this.w32(a & ~3, r[14]); } return; }
      case 12: { const q = op >> 8 & 7, l = op & 255; let a = r[q]; this.t += bits(l); if (!l) { if (op & 0x800) this.jump(this.r32(a & ~3)); else this.w32(a & ~3, r[15] + 2); r[q] = a + 64; return; } if (op & 0x800) { for (let i = 0; i < 8; i++) if (l >> i & 1) { r[i] = this.r32(a & ~3); a += 4; } if (!(l >> q & 1)) r[q] = a; } else { const end = a + bits(l) * 4; let first = true; for (let i = 0; i < 8; i++) if (l >> i & 1) { this.w32(a & ~3, r[i]); if (first) r[q] = end; first = false; a += 4; } } return; }
      case 13: { const k = op >> 8 & 15; if (k === 15) this.swi(op & 255); else if (this.cond(k)) this.jump(r[15] + (op << 24 >> 23)); return; } case 14: this.jump(r[15] + (op << 21 >> 20)); return;
      default: if (!(op & 0x800)) r[14] = r[15] + (op << 21 >> 9); else { const a = r[14] + (op & 0x7ff) * 2; r[14] = r[15] - 2 | 1; this.jump(a); }
    }
  }
}
