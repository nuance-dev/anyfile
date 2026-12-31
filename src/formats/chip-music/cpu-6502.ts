// The 6502 with its undocumented instructions, and the HuC6280 that grew out of it.
const OPS = 'ADC AND ASL BCC BCS BEQ BIT BMI BNE BPL BRK BVC BVS CLC CLD CLI CLV CMP CPX CPY DEC DEX DEY EOR INC INX INY JMP JSR LDA LDX LDY LSR NOP ORA PHA PHP PLA PLP ROL ROR RTI RTS SBC SEC SED SEI STA STX STY TAX TAY TSX TXA TXS TYA SLO RLA SRE RRA SAX LAX DCP ISB ANC ALR ARR SBX KIL JMI ASA ROA LSA RRR LAS SHX SHY AHX BRA STZ TSB TRB PHX PLX PHY PLY INA DEA RMB SMB BBR BBS TAM TMA CSL CSH ST0 ST1 ST2 SXY SWX SAY CLA CLX CLY BSR SET TST TII TDD TIN TIA TAI JIX'.split(' ');
const O = Object.fromEntries(OPS.map((o, i) => [o, i])) as Record<string, number>;
const M = { imp: 0, imm: 1, zp: 2, zpx: 3, zpy: 4, abs: 5, abx: 6, aby: 7, izx: 8, izy: 9, rel: 10, izp: 11 };
const table = (huc: boolean) => {
  const op = new Uint8Array(256).fill(O.NOP), mode = new Uint8Array(256), cyc = new Uint8Array(256).fill(2), set = (c: number, o: string, m: number, t: number) => { op[c] = O[o]; mode[c] = m; cyc[c] = t; };
  const alu = [M.izx, M.zp, M.imm, M.abs, M.izy, M.zpx, M.aby, M.abx], time: Record<number, number> = { [M.imm]: 2, [M.zp]: 3, [M.zpx]: 4, [M.zpy]: 4, [M.abs]: 4, [M.abx]: 4, [M.aby]: 4, [M.izx]: 6, [M.izy]: 5, [M.izp]: 5 }, rmw: Record<number, number> = { [M.zp]: 5, [M.zpx]: 6, [M.abs]: 6, [M.abx]: 7, [M.aby]: 7, [M.izx]: 8, [M.izy]: 8 };
  const store = (m: number) => m === M.abx || m === M.aby ? 5 : m === M.izy ? 6 : time[m];
  'ORA AND EOR ADC STA LDA CMP SBC'.split(' ').forEach((o, i) => alu.forEach((m, j) => set(i << 5 | j << 2 | 1, o, m, o === 'STA' ? store(m) : time[m])));
  'ASL ROL LSR ROR STX LDX DEC INC'.split(' ').forEach((o, i) => { const y = o === 'STX' || o === 'LDX', c = (m: number) => o === 'STX' ? store(m) : o === 'LDX' ? time[m] : rmw[m]; set(i << 5 | 6, o, M.zp, c(M.zp)); set(i << 5 | 14, o, M.abs, c(M.abs)); set(i << 5 | 22, o, y ? M.zpy : M.zpx, c(M.zpx)); if (o !== 'STX') set(i << 5 | 30, o, y ? M.aby : M.abx, c(M.abx)); });
  set(0x0a, 'ASA', 0, 2); set(0x2a, 'ROA', 0, 2); set(0x4a, 'LSA', 0, 2); set(0x6a, 'RRR', 0, 2); set(0xa2, 'LDX', M.imm, 2);
  const list = (s: string) => s.split(' ').forEach(x => { const [c, o, m, t] = x.split(':'); set(parseInt(c, 16), o, ({ i: M.imm, z: M.zp, x: M.zpx, y: M.zpy, a: M.abs, X: M.abx, Y: M.aby, r: M.rel, n: M.imp, p: M.izp, q: M.izx, w: M.izy } as Record<string, number>)[m], +t); });
  list('00:BRK:n:7 20:JSR:a:6 40:RTI:n:6 60:RTS:n:6 4c:JMP:a:3 6c:JMI:a:5 10:BPL:r:2 30:BMI:r:2 50:BVC:r:2 70:BVS:r:2 90:BCC:r:2 b0:BCS:r:2 d0:BNE:r:2 f0:BEQ:r:2 08:PHP:n:3 28:PLP:n:4 48:PHA:n:3 68:PLA:n:4 18:CLC:n:2 38:SEC:n:2 58:CLI:n:2 78:SEI:n:2 98:TYA:n:2 b8:CLV:n:2 d8:CLD:n:2 f8:SED:n:2 88:DEY:n:2 a8:TAY:n:2 c8:INY:n:2 e8:INX:n:2 8a:TXA:n:2 9a:TXS:n:2 aa:TAX:n:2 ba:TSX:n:2 ca:DEX:n:2 ea:NOP:n:2 24:BIT:z:3 2c:BIT:a:4 84:STY:z:3 8c:STY:a:4 94:STY:x:4 a0:LDY:i:2 a4:LDY:z:3 ac:LDY:a:4 b4:LDY:x:4 bc:LDY:X:4 c0:CPY:i:2 c4:CPY:z:3 cc:CPY:a:4 e0:CPX:i:2 e4:CPX:z:3 ec:CPX:a:4');
  if (!huc) {
    'SLO RLA SRE RRA SAX LAX DCP ISB'.split(' ').forEach((o, i) => alu.forEach((m, j) => { if (m === M.imm) return; const y = o === 'SAX' || o === 'LAX', mm = y && m === M.zpx ? M.zpy : y && m === M.abx ? M.aby : m; set(i << 5 | j << 2 | 3, o, mm, y ? (o === 'SAX' ? store(mm) : time[mm]) : rmw[mm]); }));
    list('0b:ANC:i:2 2b:ANC:i:2 4b:ALR:i:2 6b:ARR:i:2 8b:LAX:i:2 ab:LAX:i:2 cb:SBX:i:2 eb:SBC:i:2 04:NOP:z:3 44:NOP:z:3 64:NOP:z:3 0c:NOP:a:4 80:NOP:i:2 82:NOP:i:2 89:NOP:i:2 c2:NOP:i:2 e2:NOP:i:2 9c:SHY:X:5 9e:SHX:Y:5 9f:AHX:Y:5 93:AHX:w:6 9b:AHX:Y:5 bb:LAS:Y:4');
    for (const c of [0x14, 0x34, 0x54, 0x74, 0xd4, 0xf4]) set(c, 'NOP', M.zpx, 4); for (const c of [0x1c, 0x3c, 0x5c, 0x7c, 0xdc, 0xfc]) set(c, 'NOP', M.abx, 4); for (let c = 2; c < 256; c += 16) if (c !== 0x82 && c !== 0xa2 && c !== 0xc2 && c !== 0xe2) set(c, 'KIL', 0, 2);
  } else {
    for (let i = 0; i < 8; i++) { set(i << 4 | 7, i < 8 ? 'RMB' : 'SMB', M.zp, 7); set(i << 4 | 0x87, 'SMB', M.zp, 7); set(i << 4 | 15, 'BBR', M.zp, 6); set(i << 4 | 0x8f, 'BBS', M.zp, 6); } 'ORA AND EOR ADC STA LDA CMP SBC'.split(' ').forEach((o, i) => set(i << 5 | 0x12, o, M.izp, 7));
    list('80:BRA:r:4 64:STZ:z:4 74:STZ:x:4 9c:STZ:a:5 9e:STZ:X:5 04:TSB:z:6 0c:TSB:a:7 14:TRB:z:6 1c:TRB:a:7 da:PHX:n:3 fa:PLX:n:4 5a:PHY:n:3 7a:PLY:n:4 1a:INA:n:2 3a:DEA:n:2 89:BIT:i:2 34:BIT:x:4 3c:BIT:X:5 7c:JIX:a:7 53:TAM:i:5 43:TMA:i:4 54:CSL:n:3 d4:CSH:n:3 03:ST0:i:5 13:ST1:i:5 23:ST2:i:5 02:SXY:n:3 22:SWX:n:3 42:SAY:n:3 62:CLA:n:2 82:CLX:n:2 c2:CLY:n:2 44:BSR:r:8 f4:SET:n:2 83:TST:z:7 a3:TST:x:7 93:TST:a:8 b3:TST:X:8 73:TII:n:17 c3:TDD:n:17 d3:TIN:n:17 e3:TIA:n:17 f3:TAI:n:17');
  }
  return { op, mode, cyc };
};
const NMOS = table(false), HUC = table(true);

export abstract class Cpu6502 {
  a = 0; x = 0; y = 0; s = 0xfd; pc = 0; fc = 0; fv = 0; fd = 0; fi = 1; fn = 0; fz = 1; t = 0; dead = false; mpr = new Uint8Array([0xff, 0xf8, 0, 0, 0, 0, 0, 0]); fast = true; decimal = true;
  private T: ReturnType<typeof table>; private huc: boolean; private zp: number;
  constructor(huc = false) { this.huc = huc; this.T = huc ? HUC : NMOS; this.zp = huc ? 0x2000 : 0; }
  abstract rd(a: number): number; abstract wr(a: number, v: number): void; vdc?(p: number, v: number): void;
  get p() { return (this.fn & 0x80) | (this.fv ? 0x40 : 0) | 0x20 | (this.fd ? 8 : 0) | (this.fi ? 4 : 0) | (this.fz ? 0 : 2) | this.fc; }
  set p(v: number) { this.fn = v & 0x80; this.fv = v & 0x40; this.fd = v & 8; this.fi = v & 4; this.fz = v & 2 ? 0 : 1; this.fc = v & 1; }
  push(v: number) { this.wr(this.zp + 0x100 + this.s, v); this.s = this.s - 1 & 255; }
  pull() { this.s = this.s + 1 & 255; return this.rd(this.zp + 0x100 + this.s); }
  private w(a: number) { return this.rd(a) | this.rd(a + 1 & 0xffff) << 8; }
  irq(vec: number, brk = 0) { this.push(this.pc >> 8); this.push(this.pc & 255); this.push(this.p & ~0x10 | brk); this.fi = 4; if (this.huc) this.fd = 0; this.pc = this.w(vec); this.t += brk ? 0 : 7; }
  /** Ready to run a subroutine; it is over when pc reaches back. */
  call(at: number, back: number) { this.push(back - 1 >> 8); this.push(back - 1 & 255); this.pc = at; }
  private adc(v: number) {
    if (this.fd && this.decimal) { let lo = (this.a & 15) + (v & 15) + this.fc; if (lo > 9) lo += 6; let r = (this.a & 0xf0) + (v & 0xf0) + (lo > 15 ? 16 : 0) + (lo & 15); this.fz = this.a + v + this.fc & 255; this.fn = r; this.fv = ~(this.a ^ v) & (this.a ^ r) & 0x80; if (r > 0x9f) r += 0x60; this.fc = r > 255 ? 1 : 0; this.a = r & 255; return; }
    const r = this.a + v + this.fc; this.fv = ~(this.a ^ v) & (this.a ^ r) & 0x80; this.fc = r > 255 ? 1 : 0; this.a = this.fn = this.fz = r & 255;
  }
  private sbc(v: number) {
    if (this.fd && this.decimal) { const c = 1 - this.fc, b = this.a - v - c; let lo = (this.a & 15) - (v & 15) - c, hi = (this.a >> 4) - (v >> 4); if (lo < 0) { lo -= 6; hi--; } if (hi < 0) hi -= 6; this.fv = (this.a ^ v) & (this.a ^ b) & 0x80; this.fc = b < 0 ? 0 : 1; this.fn = this.fz = b & 255; this.a = (hi << 4 | lo & 15) & 255; return; }
    this.adc(v ^ 255);
  }
  private cmp(r: number, v: number) { this.fc = r >= v ? 1 : 0; this.fn = this.fz = r - v & 255; }
  private br(yes: boolean | number, a: number) { if (yes) { this.t += this.huc ? 2 : (a ^ this.pc) & 0xff00 ? 2 : 1; this.pc = a; } }
  private block(op: number) {
    let s = this.w(this.pc), d = this.w(this.pc + 2), n = this.w(this.pc + 4) || 0x10000, k = 0; this.pc = this.pc + 6 & 0xffff; this.t += n * 6;
    while (n--) { this.wr(d, this.rd(s)); if (op === 112 /* TAI */) s += k ? -1 : 1; else s += op === 109 /* TDD */ ? -1 : 1; if (op === 111 /* TIA */) d += k ? -1 : 1; else if (op !== 110 /* TIN */) d += op === 109 /* TDD */ ? -1 : 1; k ^= 1; s &= 0xffff; d &= 0xffff; }
  }
  step() {
    const c = this.rd(this.pc), op = this.T.op[c]; let ea = 0; this.pc = this.pc + 1 & 0xffff; this.t += this.T.cyc[c]; const Z = this.zp, im = op === 107 /* TST */ ? this.rd(this.pc++) : 0;
    switch (this.T.mode[c]) {
      case 1 /* imm */: ea = this.pc; this.pc = this.pc + 1 & 0xffff; break;
      case 2 /* zp */: ea = Z + this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; break;
      case 3 /* zpx */: ea = Z + (this.rd(this.pc) + this.x & 255); this.pc = this.pc + 1 & 0xffff; break;
      case 4 /* zpy */: ea = Z + (this.rd(this.pc) + this.y & 255); this.pc = this.pc + 1 & 0xffff; break;
      case 5 /* abs */: ea = this.w(this.pc); this.pc = this.pc + 2 & 0xffff; break;
      case 6 /* abx */: { const b = this.w(this.pc); this.pc = this.pc + 2 & 0xffff; ea = b + this.x & 0xffff; if ((b ^ ea) & 0xff00 && this.T.cyc[c] === 4) this.t++; break; }
      case 7 /* aby */: { const b = this.w(this.pc); this.pc = this.pc + 2 & 0xffff; ea = b + this.y & 0xffff; if ((b ^ ea) & 0xff00 && this.T.cyc[c] === 4) this.t++; break; }
      case 8 /* izx */: { const z = this.rd(this.pc) + this.x & 255; this.pc = this.pc + 1 & 0xffff; ea = this.rd(Z + z) | this.rd(Z + (z + 1 & 255)) << 8; break; }
      case 11 /* izp */: { const z = this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; ea = this.rd(Z + z) | this.rd(Z + (z + 1 & 255)) << 8; break; }
      case 9 /* izy */: { const z = this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; const b = this.rd(Z + z) | this.rd(Z + (z + 1 & 255)) << 8; ea = b + this.y & 0xffff; if ((b ^ ea) & 0xff00 && this.T.cyc[c] === 5) this.t++; break; }
      case 10 /* rel */: { const d = this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; ea = this.pc + (d < 128 ? d : d - 256) & 0xffff; break; }
    }
    let v: number;
    switch (op) {
      case 29 /* LDA */: this.a = this.fn = this.fz = this.rd(ea); break; case 30 /* LDX */: this.x = this.fn = this.fz = this.rd(ea); break; case 31 /* LDY */: this.y = this.fn = this.fz = this.rd(ea); break;
      case 47 /* STA */: this.wr(ea, this.a); break; case 48 /* STX */: this.wr(ea, this.x); break; case 49 /* STY */: this.wr(ea, this.y); break;
      case 34 /* ORA */: this.a = this.fn = this.fz = this.a | this.rd(ea); break; case 1 /* AND */: this.a = this.fn = this.fz = this.a & this.rd(ea); break; case 23 /* EOR */: this.a = this.fn = this.fz = this.a ^ this.rd(ea); break;
      case 0 /* ADC */: this.adc(this.rd(ea)); break; case 43 /* SBC */: this.sbc(this.rd(ea)); break;
      case 17 /* CMP */: this.cmp(this.a, this.rd(ea)); break; case 18 /* CPX */: this.cmp(this.x, this.rd(ea)); break; case 19 /* CPY */: this.cmp(this.y, this.rd(ea)); break;
      case 6 /* BIT */: v = this.rd(ea); this.fn = v; this.fv = v & 0x40; this.fz = v & this.a; break;
      case 2 /* ASL */: v = this.rd(ea); this.fc = v >> 7; this.wr(ea, this.fn = this.fz = v << 1 & 255); break; case 32 /* LSR */: v = this.rd(ea); this.fc = v & 1; this.wr(ea, this.fn = this.fz = v >> 1); break;
      case 39 /* ROL */: v = this.rd(ea) << 1 | this.fc; this.fc = v >> 8; this.wr(ea, this.fn = this.fz = v & 255); break; case 40 /* ROR */: v = this.rd(ea) | this.fc << 8; this.fc = v & 1; this.wr(ea, this.fn = this.fz = v >> 1); break;
      case 70 /* ASA */: this.fc = this.a >> 7; this.a = this.fn = this.fz = this.a << 1 & 255; break; case 72 /* LSA */: this.fc = this.a & 1; this.a = this.fn = this.fz = this.a >> 1; break;
      case 71 /* ROA */: v = this.a << 1 | this.fc; this.fc = v >> 8; this.a = this.fn = this.fz = v & 255; break; case 73 /* RRR */: v = this.a | this.fc << 8; this.fc = v & 1; this.a = this.fn = this.fz = v >> 1; break;
      case 24 /* INC */: this.wr(ea, this.fn = this.fz = this.rd(ea) + 1 & 255); break; case 20 /* DEC */: this.wr(ea, this.fn = this.fz = this.rd(ea) - 1 & 255); break;
      case 25 /* INX */: this.x = this.fn = this.fz = this.x + 1 & 255; break; case 26 /* INY */: this.y = this.fn = this.fz = this.y + 1 & 255; break; case 21 /* DEX */: this.x = this.fn = this.fz = this.x - 1 & 255; break; case 22 /* DEY */: this.y = this.fn = this.fz = this.y - 1 & 255; break;
      case 50 /* TAX */: this.x = this.fn = this.fz = this.a; break; case 51 /* TAY */: this.y = this.fn = this.fz = this.a; break; case 53 /* TXA */: this.a = this.fn = this.fz = this.x; break; case 55 /* TYA */: this.a = this.fn = this.fz = this.y; break; case 52 /* TSX */: this.x = this.fn = this.fz = this.s; break; case 54 /* TXS */: this.s = this.x; break;
      case 9 /* BPL */: this.br(!(this.fn & 0x80), ea); break; case 7 /* BMI */: this.br(this.fn & 0x80, ea); break; case 11 /* BVC */: this.br(!this.fv, ea); break; case 12 /* BVS */: this.br(this.fv, ea); break; case 3 /* BCC */: this.br(!this.fc, ea); break; case 4 /* BCS */: this.br(this.fc, ea); break; case 8 /* BNE */: this.br(this.fz, ea); break; case 5 /* BEQ */: this.br(!this.fz, ea); break;
      case 13 /* CLC */: this.fc = 0; break; case 44 /* SEC */: this.fc = 1; break; case 15 /* CLI */: this.fi = 0; break; case 46 /* SEI */: this.fi = 4; break; case 16 /* CLV */: this.fv = 0; break; case 14 /* CLD */: this.fd = 0; break; case 45 /* SED */: this.fd = 8; break;
      case 27 /* JMP */: this.pc = ea; break; case 69 /* JMI */: this.pc = this.rd(ea) | this.rd(this.huc ? ea + 1 & 0xffff : ea & 0xff00 | ea + 1 & 255) << 8; break; case 113 /* JIX */: this.pc = this.w(ea + this.x & 0xffff); break;
      case 28 /* JSR */: v = this.pc - 1 & 0xffff; this.push(v >> 8); this.push(v & 255); this.pc = ea; break; case 42 /* RTS */: v = this.pull(); this.pc = (v | this.pull() << 8) + 1 & 0xffff; break;
      case 41 /* RTI */: this.p = this.pull(); v = this.pull(); this.pc = v | this.pull() << 8; break; case 10 /* BRK */: this.pc = this.pc + 1 & 0xffff; this.irq(this.huc ? 0xfff6 : 0xfffe, 0x10); break;
      case 35 /* PHA */: this.push(this.a); break; case 36 /* PHP */: this.push(this.p | 0x10); break; case 37 /* PLA */: this.a = this.fn = this.fz = this.pull(); break; case 38 /* PLP */: this.p = this.pull(); break;
      case 56 /* SLO */: v = this.rd(ea); this.fc = v >> 7; v = v << 1 & 255; this.wr(ea, v); this.a = this.fn = this.fz = this.a | v; break; case 57 /* RLA */: v = this.rd(ea) << 1 | this.fc; this.fc = v >> 8; v &= 255; this.wr(ea, v); this.a = this.fn = this.fz = this.a & v; break;
      case 58 /* SRE */: v = this.rd(ea); this.fc = v & 1; v >>= 1; this.wr(ea, v); this.a = this.fn = this.fz = this.a ^ v; break; case 59 /* RRA */: v = this.rd(ea) | this.fc << 8; this.fc = v & 1; v >>= 1; this.wr(ea, v); this.adc(v); break;
      case 60 /* SAX */: this.wr(ea, this.a & this.x); break; case 61 /* LAX */: this.a = this.x = this.fn = this.fz = this.rd(ea); break; case 62 /* DCP */: v = this.rd(ea) - 1 & 255; this.wr(ea, v); this.cmp(this.a, v); break; case 63 /* ISB */: v = this.rd(ea) + 1 & 255; this.wr(ea, v); this.sbc(v); break;
      case 64 /* ANC */: this.a = this.fn = this.fz = this.a & this.rd(ea); this.fc = this.a >> 7; break; case 65 /* ALR */: v = this.a & this.rd(ea); this.fc = v & 1; this.a = this.fn = this.fz = v >> 1; break; case 66 /* ARR */: v = this.a & this.rd(ea); this.a = this.fn = this.fz = v >> 1 | this.fc << 7; this.fc = this.a >> 6 & 1; this.fv = (this.a >> 6 ^ this.a >> 5) & 1; break;
      case 67 /* SBX */: v = (this.a & this.x) - this.rd(ea); this.fc = v >= 0 ? 1 : 0; this.x = this.fn = this.fz = v & 255; break; case 74 /* LAS */: this.a = this.x = this.s = this.fn = this.fz = this.rd(ea) & this.s; break; case 75 /* SHX */: this.wr(ea, this.x & (ea >> 8) + 1); break; case 76 /* SHY */: this.wr(ea, this.y & (ea >> 8) + 1); break; case 77 /* AHX */: this.wr(ea, this.a & this.x & (ea >> 8) + 1); break;
      case 68 /* KIL */: this.dead = true; this.pc = this.pc - 1 & 0xffff; break;
      case 78 /* BRA */: this.br(1, ea); break; case 105 /* BSR */: v = this.pc - 1 & 0xffff; this.push(v >> 8); this.push(v & 255); this.pc = ea; break; case 79 /* STZ */: this.wr(ea, 0); break;
      case 80 /* TSB */: v = this.rd(ea); this.fn = v; this.fv = v & 0x40; this.wr(ea, this.fz = v | this.a); break; case 81 /* TRB */: v = this.rd(ea); this.fn = v; this.fv = v & 0x40; this.wr(ea, this.fz = v & ~this.a); break;
      case 82 /* PHX */: this.push(this.x); break; case 84 /* PHY */: this.push(this.y); break; case 83 /* PLX */: this.x = this.fn = this.fz = this.pull(); break; case 85 /* PLY */: this.y = this.fn = this.fz = this.pull(); break; case 86 /* INA */: this.a = this.fn = this.fz = this.a + 1 & 255; break; case 87 /* DEA */: this.a = this.fn = this.fz = this.a - 1 & 255; break;
      case 88 /* RMB */: this.wr(ea, this.rd(ea) & ~(1 << (c >> 4))); break; case 89 /* SMB */: this.wr(ea, this.rd(ea) | 1 << (c >> 4 & 7)); break;
      case 90 /* BBR */: case 91 /* BBS */: { const d = this.rd(this.pc); this.pc = this.pc + 1 & 0xffff; const bit = this.rd(ea) >> (c >> 4 & 7) & 1; if (bit === (op === 91 /* BBS */ ? 1 : 0)) { this.t += 2; this.pc = this.pc + (d < 128 ? d : d - 256) & 0xffff; } break; }
      case 92 /* TAM */: v = this.rd(ea); for (let i = 0; i < 8; i++) if (v >> i & 1) this.mpr[i] = this.a; break; case 93 /* TMA */: v = this.rd(ea); for (let i = 0; i < 8; i++) if (v >> i & 1) this.a = this.mpr[i]; break;
      case 94 /* CSL */: this.fast = false; break; case 95 /* CSH */: this.fast = true; break; case 96 /* ST0 */: this.vdc?.(0, this.rd(ea)); break; case 97 /* ST1 */: this.vdc?.(2, this.rd(ea)); break; case 98 /* ST2 */: this.vdc?.(3, this.rd(ea)); break;
      case 99 /* SXY */: v = this.x; this.x = this.y; this.y = v; break; case 100 /* SWX */: v = this.a; this.a = this.x; this.x = v; break; case 101 /* SAY */: v = this.a; this.a = this.y; this.y = v; break; case 102 /* CLA */: this.a = 0; break; case 103 /* CLX */: this.x = 0; break; case 104 /* CLY */: this.y = 0; break;
      case 107 /* TST */: v = this.rd(ea); this.fn = v; this.fv = v & 0x40; this.fz = v & im; break; case 108 /* TII */: case 109 /* TDD */: case 110 /* TIN */: case 111 /* TIA */: case 112 /* TAI */: this.block(op); break;
      case 106 /* SET */: { // the next instruction works on memory at X instead of A
        const at = this.zp + this.x, keep = this.a; this.a = this.rd(at); this.step(); this.wr(at, this.a); this.a = keep; break; }
    }
  }
}
