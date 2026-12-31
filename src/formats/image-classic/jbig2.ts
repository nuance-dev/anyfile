import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, bitmap, room, type Pic } from './pix.ts';
import { fax } from './fax.ts';

// ITU-T T.88. One byte per pixel inside, 1 is black.
interface Map1 { w: number; h: number; d: Uint8Array }
let spent = 0; const map = (w: number, h: number, v = 0): Map1 => { if (w < 0 || h < 0 || w * h > 1.5e8 || (spent += w * h) > 1.2e9) bad(`impossible size ${w} x ${h}`); const d = new Uint8Array(w * h); if (v) d.fill(1); return { w, h, d }; };
const QE = [[0x5601, 1, 1, 1], [0x3401, 2, 6, 0], [0x1801, 3, 9, 0], [0x0ac1, 4, 12, 0], [0x0521, 5, 29, 0], [0x0221, 38, 33, 0], [0x5601, 7, 6, 1], [0x5401, 8, 14, 0], [0x4801, 9, 14, 0], [0x3801, 10, 14, 0], [0x3001, 11, 17, 0], [0x2401, 12, 18, 0], [0x1c01, 13, 20, 0], [0x1601, 29, 21, 0], [0x5601, 15, 14, 1], [0x5401, 16, 14, 0], [0x5101, 17, 15, 0], [0x4801, 18, 16, 0], [0x3801, 19, 17, 0], [0x3401, 20, 18, 0], [0x3001, 21, 19, 0], [0x2801, 22, 19, 0], [0x2401, 23, 20, 0], [0x2201, 24, 21, 0], [0x1c01, 25, 22, 0], [0x1801, 26, 23, 0], [0x1601, 27, 24, 0], [0x1401, 28, 25, 0], [0x1201, 29, 26, 0], [0x1101, 30, 27, 0], [0x0ac1, 31, 28, 0], [0x09c1, 32, 29, 0], [0x08a1, 33, 30, 0], [0x0521, 34, 31, 0], [0x0441, 35, 32, 0], [0x02a1, 36, 33, 0], [0x0221, 37, 34, 0], [0x0141, 38, 35, 0], [0x0111, 39, 36, 0], [0x0085, 40, 37, 0], [0x0049, 41, 38, 0], [0x0025, 42, 39, 0], [0x0015, 43, 40, 0], [0x0009, 44, 41, 0], [0x0005, 45, 42, 0], [0x0001, 45, 43, 0], [0x5601, 46, 46, 0]];
const Q = Uint16Array.from(QE, q => q[0]), NM = Uint8Array.from(QE, q => q[1]), NL = Uint8Array.from(QE, q => q[2]), SW = Uint8Array.from(QE, q => q[3]);
class MQ {
  c = 0; a = 0; ct = 0; p = 0; b: Bytes;
  constructor(b: Bytes) { this.b = b; this.c = (b[0] ?? 255) << 16; this.byte(); this.c <<= 7; this.ct -= 7; this.a = 0x8000; }
  byte() { const b = this.b; if ((b[this.p] ?? 255) === 255) { if ((b[this.p + 1] ?? 255) > 0x8f) { this.c += 0xff00; this.ct = 8; } else { this.p++; this.c += b[this.p] << 9; this.ct = 7; } } else { this.p++; this.c += (b[this.p] ?? 255) << 8; this.ct = 8; } }
  bit(cx: Uint8Array, i: number) {
    let s = cx[i] >> 1, m = cx[i] & 1, d: number; const q = Q[s]; this.a -= q;
    if ((this.c >>> 16) < q) { if (this.a < q) { d = m; s = NM[s]; } else { d = m ^ 1; if (SW[s]) m ^= 1; s = NL[s]; } this.a = q; }
    else { this.c -= q << 16; if (this.a & 0x8000) return m; if (this.a < q) { d = m ^ 1; if (SW[s]) m ^= 1; s = NL[s]; } else { d = m; s = NM[s]; } }
    do { if (!this.ct) this.byte(); this.a <<= 1; this.c <<= 1; this.ct--; } while (!(this.a & 0x8000)); cx[i] = s << 1 | m; return d;
  }
}
const OOB = null; type Int = number | null;
class Ints {
  cx = new Map<string, Uint8Array>(); id?: Uint8Array;
  get(q: MQ, k: string): Int { let c = this.cx.get(k); if (!c) this.cx.set(k, c = new Uint8Array(512)); let prev = 1; const bit = () => { const b = q.bit(c!, prev); prev = prev < 256 ? prev << 1 | b : (prev << 1 | b) & 511 | 256; return b; }, bits = (n: number) => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
    const s = bit(), v = !bit() ? bits(2) : !bit() ? bits(4) + 4 : !bit() ? bits(6) + 20 : !bit() ? bits(8) + 84 : !bit() ? bits(12) + 340 : bits(32) + 4436; return s ? v ? -v : OOB : v; }
  sym(q: MQ, len: number) { this.id ??= new Uint8Array(1 << len + 1); let p = 1; for (let i = 0; i < len; i++) p = p << 1 | q.bit(this.id, p); return p - (1 << len); }
}
class Bitsy { p = 0; b: Bytes; constructor(b: Bytes) { this.b = b; } bit() { if (this.p >> 3 >= this.b.length) bad('cut short'); const v = this.b[this.p >> 3] >> 7 - (this.p & 7) & 1; this.p++; return v; } bits(n: number) { let v = 0; while (n--) v = v * 2 + this.bit(); return v; } align() { this.p = this.p + 7 & ~7; } get byte() { return this.p >> 3; } }
// Huffman lines: [low, prefix length, range length, kind] with kind 1 lower, 2 upper, 3 "none".
type Line = [number, number, number, number?]; type Huff = { len: number; code: number; l: Line }[];
const codes = (ls: Line[]): Huff => { const out: Huff = []; let code = 0; const max = ls.reduce((a, l) => Math.max(a, l[1]), 0); for (let n = 1; n <= max; n++) { for (const l of ls) if (l[1] === n) out.push({ len: n, code: code++, l }); code *= 2; } return out; };
const huff = (h: Huff, r: Bitsy): Int => { let c = 0, n = 0, i = 0; while (i < h.length) { while (n < h[i].len) { c = c * 2 + r.bit(); n++; } if (h[i].code === c) { const [lo, , rl, k] = h[i].l; if (k === 3) return OOB; const v = rl ? r.bits(rl) : 0; return k === 1 ? lo - v : lo + v; } i++; } return bad(); };
const STD = ['0,1,4 16,2,8 272,3,16 65808,3,32,2', '0,1,0 1,2,0 2,3,0 3,4,3 11,5,6 75,6,32,2 0,6,0,3', '-256,8,8 0,1,0 1,2,0 2,3,0 3,4,3 11,5,6 -257,8,32,1 75,7,32,2 0,6,0,3', '1,1,0 2,2,0 3,3,0 4,4,3 12,5,6 76,5,32,2', '-255,7,8 1,1,0 2,2,0 3,3,0 4,4,3 12,5,6 -256,7,32,1 76,6,32,2', '-2048,5,10 -1024,4,9 -512,4,8 -256,4,7 -128,5,6 -64,5,5 -32,4,5 0,2,7 128,3,7 256,3,8 512,4,9 1024,4,10 -2049,6,32,1 2048,6,32,2', '-1024,4,9 -512,3,8 -256,4,7 -128,5,6 -64,5,5 -32,4,5 0,4,5 32,5,5 64,5,6 128,4,7 256,3,8 512,3,9 1024,3,10 -1025,5,32,1 2048,5,32,2', '-15,8,3 -7,9,1 -5,8,1 -3,9,0 -2,7,0 -1,4,0 0,2,1 2,5,0 3,6,0 4,3,4 20,6,1 22,4,4 38,4,5 70,5,6 134,5,7 262,6,7 390,7,8 646,6,10 -16,9,32,1 1670,9,32,2 0,2,0,3', '-31,8,4 -15,9,2 -11,8,2 -7,9,1 -5,7,1 -3,4,1 -1,3,1 1,3,1 3,5,1 5,6,1 7,3,5 39,6,2 43,4,5 75,4,6 139,5,7 267,5,8 523,6,8 779,7,9 1291,6,11 -32,9,32,1 3339,9,32,2 0,2,0,3', '-21,7,4 -5,8,0 -4,7,0 -3,5,0 -2,2,2 2,5,0 3,6,0 4,7,0 5,8,0 6,2,6 70,5,5 102,6,5 134,6,6 198,6,7 326,6,8 582,6,9 1094,6,10 2118,7,11 -22,8,32,1 4166,8,32,2 0,2,0,3', '1,1,0 2,2,1 4,4,0 5,4,1 7,5,1 9,5,2 13,6,2 17,7,2 21,7,3 29,7,4 45,7,5 77,7,6 141,7,32,2', '1,1,0 2,2,0 3,3,1 5,5,0 6,5,1 8,6,1 10,7,0 11,7,1 13,7,2 17,7,3 25,7,4 41,8,5 73,8,32,2', '1,1,0 2,3,0 3,4,0 4,5,0 5,4,1 7,3,3 15,6,1 17,6,2 21,6,3 29,6,4 45,6,5 77,7,6 141,7,32,2', '-2,3,0 -1,3,0 0,1,0 1,3,0 2,3,0', '-24,7,4 -8,6,2 -4,5,1 -2,4,0 -1,3,0 0,1,0 1,3,0 2,4,0 3,5,1 5,6,2 9,7,4 -25,7,32,1 25,7,32,2'].map(s => codes(s.split(' ').map(l => l.split(',').map(Number) as unknown as Line)));
const B = (n: number) => STD[n - 1];

type At = [number, number][];
// Template pixels from the top left to the pixel before this one; numbers index the movable ones.
const TPL: (number | [number, number])[][] = [
  [3, [-1, -2], [0, -2], [1, -2], 2, 1, [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], 0, [-4, 0], [-3, 0], [-2, 0], [-1, 0]],
  [[-1, -2], [0, -2], [1, -2], [2, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], 0, [-3, 0], [-2, 0], [-1, 0]],
  [[-1, -2], [0, -2], [1, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], 0, [-2, 0], [-1, 0]],
  [[-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], 0, [-4, 0], [-3, 0], [-2, 0], [-1, 0]]];
const LTP = [0x9b25, 0x0795, 0x00e5, 0x0195];
function generic(q: MQ, cx: Uint8Array, w: number, h: number, t: number, tp: boolean, at: At, skip?: Map1): Map1 {
  const m = map(w, h), px = TPL[t].map(p => typeof p === 'number' ? at[p] : p), n = px.length, d = m.d, pad = 130, S = w + pad * 2, up = 129, buf = new Uint8Array(S * (h + up)), off = px.map(([x, y]) => y * S + x); let ltp = 0;
  for (const [x, y] of px) if (y > 0 || y < -128 || x < -128 || x > 127 || (y === 0 && x >= 0)) bad();
  // Pixels whose right neighbour is also in the template slide along instead of being read again.
  const fresh: [number, number][] = []; let keep = 0; for (let i = 0; i < n; i++) if (i + 1 < n && px[i + 1][1] === px[i][1] && px[i + 1][0] === px[i][0] + 1) keep |= 1 << n - 1 - i; else fresh.push([off[i], n - 1 - i]);
  for (let y = 0; y < h; y++) {
    const r = (y + up) * S + pad; if (tp) { ltp ^= q.bit(cx, LTP[t]); if (ltp) { buf.copyWithin(r, r - S, r - S + w); continue; } }
    let c = 0; for (let i = 0; i < n; i++) c |= buf[r - 1 + off[i]] << n - 1 - i;
    for (let x = 0; x < w; x++) { c = c << 1 & keep; for (let i = 0; i < fresh.length; i++) c |= buf[r + x + fresh[i][0]] << fresh[i][1]; if (skip && skip.d[y * w + x]) continue; buf[r + x] = q.bit(cx, c); }
  }
  for (let y = 0; y < h; y++) d.set(buf.subarray((y + up) * S + pad, (y + up) * S + pad + w), y * w); return m;
}
const get = (m: Map1, x: number, y: number) => x < 0 || y < 0 || x >= m.w || y >= m.h ? 0 : m.d[y * m.w + x];
function refine(q: MQ, cx: Uint8Array, w: number, h: number, t: number, ref: Map1, dx: number, dy: number, tp: boolean, at: At): Map1 {
  const m = map(w, h); let ltp = 0; const a0 = at[0] ?? [-1, -1], a1 = at[1] ?? [-1, -1];
  for (let y = 0; y < h; y++) {
    if (tp) ltp ^= q.bit(cx, t ? 0x80 : 0x100); const v = y - dy;
    for (let x = 0; x < w; x++) { const u = x - dx;
      if (ltp) { const c = get(ref, u, v); let same = true; for (let j = -1; j < 2 && same; j++) for (let i = -1; i < 2; i++) if (get(ref, u + i, v + j) !== c) { same = false; break; } if (same) { m.d[y * w + x] = c; continue; } }
      const c = t ? get(m, x - 1, y) | get(m, x + 1, y - 1) << 1 | get(m, x, y - 1) << 2 | get(m, x - 1, y - 1) << 3 | get(ref, u + 1, v + 1) << 4 | get(ref, u, v + 1) << 5 | get(ref, u + 1, v) << 6 | get(ref, u, v) << 7 | get(ref, u - 1, v) << 8 | get(ref, u, v - 1) << 9
        : get(m, x - 1, y) | get(m, x + 1, y - 1) << 1 | get(m, x, y - 1) << 2 | get(m, x + a0[0], y + a0[1]) << 3 | get(ref, u + 1, v + 1) << 4 | get(ref, u, v + 1) << 5 | get(ref, u - 1, v + 1) << 6 | get(ref, u + 1, v) << 7 | get(ref, u, v) << 8 | get(ref, u - 1, v) << 9 | get(ref, u + 1, v - 1) << 10 | get(ref, u, v - 1) << 11 | get(ref, u + a1[0], v + a1[1]) << 12;
      m.d[y * w + x] = q.bit(cx, c); }
  }
  return m;
}
function mmr(b: Bytes, w: number, h: number): { m: Map1; used: number } { const m = map(w, h); if (!w || !h) return { m, used: 0 }; const t = bitmap(w, h), r = fax(b, t, { k: -1 }); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m.d[y * w + x] = t.d[y * t.stride + (x >> 3)] >> 7 - (x & 7) & 1; return { m, used: r.pos }; }
function blit(to: Map1, s: Map1, X: number, Y: number, op: number) { for (let y = Math.max(0, -Y); y < s.h && y + Y < to.h; y++) { let q = (y + Y) * to.w + Math.max(0, X), p = y * s.w + Math.max(0, -X); const e = y * s.w + Math.min(s.w, to.w - X); for (; p < e; p++, q++) { const v = s.d[p]; to.d[q] = op === 0 ? to.d[q] | v : op === 1 ? to.d[q] & v : op === 2 ? to.d[q] ^ v : op === 3 ? to.d[q] ^ v ^ 1 : v; } } }
const log2 = (n: number) => { let l = 0; while (2 ** l < n) l++; return l; };

interface Text { huff: boolean; refine: boolean; w: number; h: number; n: number; log: number; syms: Map1[]; len: number; ids?: Huff; def: number; op: number; turned: boolean; corner: number; gap: number; rt: number; at: At; tab: Record<string, Huff> }
function text(o: Text, q: MQ | null, r: Bitsy | null, I: Ints, gr: Uint8Array): Map1 {
  const m = map(o.w, o.h, o.def), S = 1 << o.log, num = (k: string): Int => r ? huff(o.tab[k], r) : I.get(q!, k), must = (k: string) => { const v = num(k); return v === OOB ? bad() : v; }; let t = -must('DT') * S, first = 0, n = 0;
  while (n < o.n) {
    t += must('DT') * S; let s = 0, start = true;
    for (;;) {
      if (start) { first += must('FS'); s = first; start = false; } else { const d = num('DS'); if (d === OOB) break; s += d + o.gap; } if (n >= o.n) { break; }
      const T = t + (o.log ? r ? r.bits(o.log) : I.get(q!, 'IT') ?? bad() : 0), id = r ? huff(o.ids!, r)! : I.sym(q!, o.len); let y = o.syms[id]; if (!y) bad(`symbol ${id}`);
      if (o.refine && (r ? r.bit() : I.get(q!, 'RI'))) {
        const dw = must('RDW'), dh = must('RDH'), dx = must('RDX'), dy = must('RDY'); let Q2 = q!, size = 0; if (r) { size = must('RSIZE'); r.align(); Q2 = new MQ(r.b.subarray(r.byte, size ? r.byte + size : undefined)); }
        if (y.w + dw > 65535 || y.h + dh > 65535) bad(); y = refine(Q2, gr, y.w + dw, y.h + dh, o.rt, y, (dw >> 1) + dx, (dh >> 1) + dy, false, o.at); if (r) r.p += (size || Q2.p + 2) * 8;
      }
      const right = o.corner > 1, bottom = !(o.corner & 1), W = y.w, H = y.h; if (!o.turned && right) s += W - 1; if (o.turned && bottom) s += H - 1;
      const X = o.turned ? T : s, Y = o.turned ? s : T; blit(m, y, right ? X - W + 1 : X, bottom ? Y - H + 1 : Y, o.op); if (!o.turned && !right) s += W - 1; if (o.turned && !bottom) s += H - 1; n++;
    }
  }
  return m;
}
interface Dict { syms: Map1[]; gb?: Uint8Array; gr?: Uint8Array }
interface Seg { n: number; type: number; refs: number[]; page: number; len: number; data: Bytes }

export function jbig2(b: Bytes): Pic {
  spent = 0; const r = new Reader(b, false); if (r.u32() !== 0x974a4232) bad(); r.skip(4); const fl = r.u8(); if (!(fl & 2)) r.u32(); const segs: Seg[] = [], seq = fl & 1;
  const head = (): Seg => { const n = r.u32(), f = r.u8(); let c = r.u8(), k = c >> 5; if (k === 7) { r.pos--; k = r.u32() & 0x1fffffff; if (k > b.length) bad(); r.skip(k + 8 >> 3); } const refs: number[] = []; for (let i = 0; i < k; i++) refs.push(n <= 256 ? r.u8() : n <= 65536 ? r.u16() : r.u32()); const page = f & 64 ? r.u32() : r.u8(); return { n, type: f & 63, refs, page, len: r.u32(), data: b.subarray(0, 0) }; };
  const body = (s: Seg) => { if (s.len === 0xffffffff) { const m = r.b[r.pos + 17] & 1, a = m ? 0 : 0xff, z = m ? 0 : 0xac; let e = r.pos + 18; while (e + 1 < b.length && !(b[e] === a && b[e + 1] === z)) e++; s.len = e + 6 - r.pos; const d = b.slice(r.pos, r.pos + s.len); d.set(d.subarray(d.length - 4), 4); s.data = d; } else s.data = b.subarray(r.pos, r.pos + s.len); r.skip(s.len); };
  if (seq) while (r.left >= 11) { const s = head(); body(s); segs.push(s); if (s.type === 51) break; } else { while (r.left >= 11) { const s = head(); segs.push(s); if (s.type === 51) break; } for (const s of segs) body(s); }
  const dict = new Map<number, Dict>(), pats = new Map<number, Map1[]>(), tabs = new Map<number, Huff>(), kept = new Map<number, Map1>(), pages = new Map<number, { m: Map1; def: number; open: boolean; bottom: number }>(); let failed = 0;
  const run = (s: Seg) => {
    const d = new Reader(s.data, false), at = (n: number): At => Array.from({ length: n }, () => [d.i8(), d.i8()]), rest = () => s.data.subarray(d.pos), page = pages.get(s.page);
    const region = () => ({ w: d.u32(), h: d.u32(), x: d.i32(), y: d.i32(), op: d.u8() & 7 });
    const put = (g: { x: number; y: number; op: number }, m: Map1) => { if (s.type === 4 || s.type === 20 || s.type === 36 || s.type === 40) { kept.set(s.n, m); return; } if (!page) bad('no page'); const p = page!; if (p.open && g.y + m.h > p.m.h) { const n = map(p.m.w, g.y + m.h, p.def); n.d.set(p.m.d); p.m = n; } p.bottom = Math.max(p.bottom, g.y + m.h); blit(p.m, m, g.x, g.y, g.op); };
    let ut = 0; const custom = s.refs.map(i => tabs.get(i)).filter(t => !!t), pick = (sel: number, std: number[], user: number) => sel === user ? custom[ut++] ?? bad() : std[sel] ? B(std[sel]) : bad(), inputs = () => s.refs.flatMap(i => dict.get(i)?.syms ?? []);
    if (s.type === 48) { const w = d.u32(); let h = d.u32(); d.skip(8); const f = d.u8(), st = d.u16(), open = h === 0xffffffff; if (open) h = st & 0x7fff; pages.set(s.page, { m: map(w, h, f >> 2 & 1), def: f >> 2 & 1, open, bottom: 0 }); }
    else if (s.type === 50) { if (page?.open) page.bottom = Math.max(page.bottom, d.u32() + 1); }
    else if (s.type === 53) { const f = d.u8(), lo = d.i32(), hi = d.i32(), ps = (f >> 1 & 7) + 1, rs = (f >> 4 & 7) + 1, q = new Bitsy(rest()), ls: Line[] = []; let c = lo; while (c < hi) { const p = q.bits(ps), l = q.bits(rs); ls.push([c, p, l]); c += 2 ** l; } ls.push([lo - 1, q.bits(ps), 32, 1]); ls.push([c, q.bits(ps), 32, 2]); if (f & 1) ls.push([0, q.bits(ps), 0, 3]); tabs.set(s.n, codes(ls)); }
    else if (s.type === 36 || s.type === 38 || s.type === 39) { const g = region(), f = d.u8(), t = f >> 1 & 3; if (f & 1) return put(g, mmr(rest(), g.w, g.h).m); if (f & 16) bad('extended template'); const a = at(t ? 1 : 4); put(g, generic(new MQ(rest()), new Uint8Array(65536), g.w, g.h, t, !!(f & 8), a)); }
    else if (s.type === 40 || s.type === 42 || s.type === 43) { const g = region(), f = d.u8(), a = f & 1 ? [] : at(2), src = s.refs.map(i => kept.get(i)).find(m => m); let ref = src; if (!ref) { if (!page) bad(); ref = map(g.w, g.h); blit(ref, page!.m, -g.x, -g.y, 4); } put(src ? g : { ...g, op: 4 }, refine(new MQ(rest()), new Uint8Array(8192), g.w, g.h, f & 1, ref, 0, 0, !!(f & 2), a)); }
    else if (s.type === 16) { const f = d.u8(), w = d.u8(), h = d.u8(), n = d.u32() + 1, t = f >> 1 & 3; if (n > 65536) bad(); const a: At = [[-w, 0], [-3, -1], [2, -2], [-2, -2]], m = f & 1 ? mmr(rest(), n * w, h).m : generic(new MQ(rest()), new Uint8Array(65536), n * w, h, t, false, a); pats.set(s.n, Array.from({ length: n }, (_, i) => cut(m, i * w, w))); }
    else if (s.type === 20 || s.type === 22 || s.type === 23) {
      const g = region(), f = d.u8(), gw = d.u32(), gh = d.u32(), gx = d.i32(), gy = d.i32(), rx = d.u16(), ry = d.u16(), P = s.refs.map(i => pats.get(i)).find(p => p) ?? bad(), t = f >> 1 & 3, bpp = log2(P.length), m = map(g.w, g.h, f >> 7), pw = P[0].w, ph = P[0].h; if (gw * gh > 1e8) bad(); let skip: Map1 | undefined;
      if (f & 8) { skip = map(gw, gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const X = gx + y * ry + x * rx >> 8, Y = gy + y * rx - x * ry >> 8; if (X + pw <= 0 || X >= g.w || Y + ph <= 0 || Y >= g.h) skip.d[y * gw + x] = 1; } }
      const v = new Uint32Array(gw * gh), q = f & 1 ? null : new MQ(rest()), cx = new Uint8Array(65536); let prev: Map1 | null = null, src = rest(); for (let i = bpp - 1; i >= 0; i--) { let l: Map1; if (q) l = generic(q, cx, gw, gh, t, false, [[t <= 1 ? 3 : 2, -1], [-3, -1], [2, -2], [-2, -2]], skip); else { const x = mmr(src, gw, gh); l = x.m; src = src.subarray(x.used); } if (prev) for (let k = 0; k < l.d.length; k++) l.d[k] ^= prev.d[k]; for (let k = 0; k < l.d.length; k++) v[k] |= l.d[k] << i; prev = l; }
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) blit(m, P[Math.min(v[y * gw + x], P.length - 1)], gx + y * ry + x * rx >> 8, gy + y * rx - x * ry >> 8, f >> 4 & 7); put(g, m);
    }
    else if (s.type === 0) {
      const f = d.u16(), hu = !!(f & 1), agg = !!(f & 2), t = f >> 10 & 3, rt = f >> 12 & 1, DH = hu ? pick(f >> 2 & 3, [4, 5], 3) : null, DW = hu ? pick(f >> 4 & 3, [2, 3], 3) : null, BM = hu ? pick(f >> 6 & 1, [1], 1) : null, AG = hu ? pick(f >> 7 & 1, [1], 1) : null, a = hu ? [] : at(t ? 1 : 4), ra = agg && !rt ? at(2) : [], nex = d.u32(), nnew = d.u32(), ins = inputs(), all = ins.slice(); if (nnew > b.length * 64 || nex > ins.length + nnew) bad();
      const last = f & 256 ? dict.get(s.refs.filter(i => dict.has(i)).pop()!) : undefined, gb = last?.gb?.slice() ?? new Uint8Array(65536), gr = last?.gr?.slice() ?? new Uint8Array(8192), q = hu ? null : new MQ(rest()), z = hu ? new Bitsy(rest()) : null, I = new Ints(), num = (k: string, h: Huff | null) => z ? huff(h!, z) : I.get(q!, k); let len = log2(ins.length + nnew); if (hu) len = Math.max(1, len);
      const flat = agg && hu ? codes(Array.from({ length: Math.min(ins.length + nnew, 1 << len) }, (_, i) => [i, len, 0] as Line)) : undefined; let h = 0, done = 0;
      while (done < nnew) {
        h += num('DH', DH) ?? bad(); let w = 0, tot = 0; const ws: number[] = []; if (h < 0 || h > 65535) bad();
        for (;;) {
          const dw = num('DW', DW); if (dw === OOB) break; if (done >= nnew) bad(); w += dw; tot += w; if (w < 0 || w > 65535) bad();
          if (hu && !agg) { ws.push(w); done++; continue; }
          if (!agg) all.push(generic(q!, gb, w, h, t, false, a));
          else { const n = num('AI', AG) ?? bad();
            if (n > 1) all.push(text({ huff: hu, refine: true, w, h, n, log: 0, syms: all, len, ids: flat, def: 0, op: 0, turned: false, corner: 1, gap: 0, rt, at: ra, tab: { FS: B(6), DS: B(8), DT: B(11), RDW: B(15), RDH: B(15), RDX: B(15), RDY: B(15), RSIZE: B(1) } }, q, z, I, gr));
            else { const id = z ? z.bits(len) : I.sym(q!, len), dx = num('RDX', B(15)) ?? bad(), dy = num('RDY', B(15)) ?? bad(); let Q2 = q!, size = 0; if (z) { size = huff(B(1), z)!; z.align(); Q2 = new MQ(z.b.subarray(z.byte, size ? z.byte + size : undefined)); } all.push(refine(Q2, gr, w, h, rt, all[id] ?? bad(), dx, dy, false, ra)); if (z) z.p += (size || Q2.p + 2) * 8; } }
          done++;
        }
        if (hu && !agg) { const size = huff(BM!, z!)!; z!.align(); const src = z!.b.subarray(z!.byte); let m: Map1; if (size) { m = mmr(src.subarray(0, size), tot, h).m; z!.p += size * 8; } else { m = map(tot, h); const st = tot + 7 >> 3; if (st * h > src.length) bad('cut short'); for (let y = 0; y < h; y++) for (let x = 0; x < tot; x++) m.d[y * tot + x] = src[y * st + (x >> 3)] >> 7 - (x & 7) & 1; z!.p += st * h * 8; } let x = 0; for (const v of ws) { all.push(cut(m, x, v)); x += v; } }
      }
      const out: Map1[] = []; let i = 0, on = false, zero = 0; while (i < all.length) { const n = num('EX', B(1)) ?? bad(); if (n < 0 || i + n > all.length || (n === 0 && ++zero > 4 + all.length)) bad(); if (on) for (let k = 0; k < n; k++) out.push(all[i + k]); i += n; on = !on; } dict.set(s.n, { syms: out, gb: f & 512 ? gb : undefined, gr: f & 512 ? gr : undefined });
    }
    else if (s.type === 4 || s.type === 6 || s.type === 7) {
      const g = region(), f = d.u16(), hu = !!(f & 1), ref = !!(f & 2), hf = hu ? d.u16() : 0, rt = f >> 15, a = ref && !rt ? at(2) : [], n = d.u32(), syms = inputs(); if (n > b.length * 4096) bad(); let gap = f >> 10 & 31; if (gap > 15) gap -= 32; const tab: Record<string, Huff> = {}; let ids: Huff | undefined, z: Bitsy | null = null;
      if (hu) { tab.FS = pick(hf & 3, [6, 7], 3); tab.DS = pick(hf >> 2 & 3, [8, 9, 10], 3); tab.DT = pick(hf >> 4 & 3, [11, 12, 13], 3); tab.RDW = pick(hf >> 6 & 3, [14, 15], 3); tab.RDH = pick(hf >> 8 & 3, [14, 15], 3); tab.RDX = pick(hf >> 10 & 3, [14, 15], 3); tab.RDY = pick(hf >> 12 & 3, [14, 15], 3); tab.RSIZE = pick(hf >> 14 & 1, [1], 1);
        z = new Bitsy(rest()); const rc = codes(Array.from({ length: 35 }, (_, i) => [i, z!.bits(4), 0] as Line)), ls: Line[] = []; while (ls.length < syms.length) { const c = huff(rc, z)!; if (c < 32) ls.push([ls.length, c, 0]); else { const k = c === 32 ? z.bits(2) + 3 : c === 33 ? z.bits(3) + 3 : z.bits(7) + 11, v = c === 32 ? ls[ls.length - 1]?.[1] ?? bad() : 0; for (let i = 0; i < k; i++) ls.push([ls.length, v, 0]); } } z.align(); ids = codes(ls); }
      put(g, text({ huff: hu, refine: ref, w: g.w, h: g.h, n, log: f >> 2 & 3, syms, len: log2(syms.length), ids, def: f >> 9 & 1, op: f >> 7 & 3, turned: !!(f & 64), corner: f >> 4 & 3, gap, rt, at: a, tab }, hu ? null : new MQ(rest()), z, new Ints(), new Uint8Array(8192)));
    }
  };
  for (const s of segs) try { run(s); } catch (e) { failed++; if (segs.length < 3) throw e; }
  const all = [...pages].sort((x, y) => x[0] - y[0]).map(([, p]) => p.open && p.bottom ? { w: p.m.w, h: p.bottom, d: p.m.d.subarray(0, p.m.w * p.bottom) } : p.m).filter(m => m.w && m.h); if (!all.length || failed >= segs.length - 2) bad('no pages');
  const show = (m: Map1) => { const o = room(m.w, m.h); for (let i = 0; i < m.w * m.h; i++) { const v = m.d[i] ? 0 : 255; o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v; o[i * 4 + 3] = 255; } return { w: m.w, h: m.h, rgba: o }; }, facts = { Pages: all.length > 1 ? all.length : undefined, 'Left out': failed ? 'Some damaged parts' : undefined };
  return all.length > 1 ? { w: all[0].w, h: all[0].h, pages: { count: all.length, size: [all[0].w, all[0].h], get: i => { const p = show(all[Math.min(i, all.length - 1)]); return { w: p.w, h: p.h, image: p }; } }, facts } : { ...show(all[0]), facts };
}
const cut = (m: Map1, x: number, w: number): Map1 => { const o = map(w, m.h); for (let y = 0; y < m.h; y++) o.d.set(m.d.subarray(y * m.w + x, y * m.w + x + w), y * w); return o; };
