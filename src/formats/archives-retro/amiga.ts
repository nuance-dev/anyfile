import type { Bytes, Opened } from '../../core/types.ts';
import { Adaptive, UPPER } from './lzh.ts';
import { bad, crc16, crc32, files, gather, Huff, inner, LOCKED, Msb, Out, slice, starts, sure, UNKNOWN, until0 } from './kit.ts';
import type { Item } from './kit.ts';

const be32 = (b: Bytes, at: number) => (b[at] << 24 | b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3]) >>> 0, be16 = (b: Bytes, at: number) => b[at] << 8 | b[at + 1];
const le32 = (b: Bytes, at: number) => (b[at + 3] << 24 | b[at + 2] << 16 | b[at + 1] << 8 | b[at]) >>> 0;
export const latin = (b: Bytes) => new TextDecoder('latin1').decode(until0(b));
const room = (n: number) => n > 1 << 28 ? bad() : n;

/** Bits from words of any width, taken from wherever `next` finds them. */
class Words {
  private buf = 0; private n = 0; private next: () => number; private w: number; private low: boolean;
  constructor(next: () => number, w: number, low = false) { this.next = next; this.w = w; this.low = low; }
  set(buf: number, n: number) { this.buf = buf; this.n = n; }
  bit = () => { if (!this.n) { this.buf = this.next(); this.n = this.w; } this.n--; if (!this.low) return this.buf >>> this.n & 1; const v = this.buf & 1; this.buf >>>= 1; return v; };
  bits = (k: number) => { let v = 0; if (this.low) for (let i = 0; i < k; i++) v |= this.bit() << i; else while (k--) v = v << 1 | this.bit(); return v >>> 0; };
  /** First bit read is the highest, whatever the order of the words. */
  top = (k: number) => { let v = 0; while (k--) v = v << 1 | this.bit(); return v >>> 0; };
}
/** One stream eaten from both ends. */
class Ends {
  f: number; e: number; readonly b: Bytes;
  constructor(b: Bytes, f = 0, e = b.length) { this.b = b; this.f = f; this.e = e; }
  byte = () => this.f < this.e ? this.b[this.f++] : bad();
  back = () => this.f < this.e ? this.b[--this.e] : bad();
  be16 = () => this.byte() << 8 | this.byte();
  be32 = () => (this.be16() << 16 | this.be16()) >>> 0;
  back16 = () => { const l = this.back(); return this.back() << 8 | l; };
  back32 = () => { const l = this.back16(); return (this.back16() << 16 | l) >>> 0; };
}
/** Output written from the end to the start. */
class Up {
  a: Uint8Array; at: number;
  constructor(size: number) { this.a = new Uint8Array(room(size)); this.at = size; }
  put(v: number) { if (!this.at) bad(); this.a[--this.at] = v; }
  copy(d: number, n: number) { if (n > this.at || !d || this.at + d > this.a.length) bad(); while (n--) { this.at--; this.a[this.at] = this.a[this.at + d]; } }
}
const go = (o: Out, d: number, n: number) => { if (!d || d > o.n) bad(); o.copy(d, n); };
/** Ones counted up to a limit: the commonest prefix code. */
const ones = (bit: () => number, max: number) => { let n = 0; while (n < max && bit()) n++; return n; };
const steps = (w: number[]) => { let base = 0; return w.map(x => { if (x < 0) base = 0; const n = Math.abs(x), r = [base, n]; base += 2 ** n; return r; }); };
const step = (t: number[][], i: number, bits: (n: number) => number) => t[i][0] + bits(t[i][1]);
const delta = (a: Uint8Array) => { for (let i = 1; i < a.length; i++) a[i] += a[i - 1]; return a; };

// LZX

const EXTRA = Uint8Array.from({ length: 32 }, (_, i) => i < 4 ? 0 : (i >> 1) - 1), BASE = Array.from({ length: 32 }, (_, i) => i < 4 ? i : (2 + (i & 1)) << (i >> 1) - 1);
function unlzx(b: Bytes, size: number) {
  let i = 0; const r = new Words(() => { if (i > b.length + 4) bad(); const v = (b[i] ?? 0) << 8 | (b[i + 1] ?? 0); i += 2; return v; }, 16, true), o = new Out(room(size)), len = new Uint8Array(768); let main: Huff | undefined, near: Huff | undefined, last = 1;
  const read = (from: number, to: number) => {
    const p = new Huff(Array.from({ length: 20 }, () => r.bits(4))), low = from ? 3 : 4;
    for (let k = from; k < to;) { let s = p.read(r), n = 1, v = 0; if (s === 17) n = r.bits(4) + low; else if (s === 18) n = from ? r.bits(6) + 19 : r.bits(5) + 20; else { if (s === 19) { n = r.bits(1) + low; s = p.read(r); if (s > 16) bad(); } v = (len[k] + 17 - s) % 17; } if (k + n > to) bad(); len.fill(v, k, k += n); }
  };
  while (o.n < size) {
    const type = r.bits(3); if (type < 1 || type > 3) bad(); if (type === 3) near = new Huff(Array.from({ length: 8 }, () => r.bits(3)));
    let left = r.bits(8) << 16; left |= r.bits(8) << 8; left |= r.bits(8); if (type !== 1) { read(0, 256); read(256, 768); main = new Huff(len); } if (!main) return bad();
    while (left > 0 && o.n < size) {
      const s = main.read(r); if (s < 256) { o.put(s); left--; continue; }
      const p = s - 256 & 31, l = s - 256 >> 5, x = EXTRA[p]; let d = BASE[p]; d += type === 3 && x > 2 ? (r.bits(x - 3) << 3) + near!.read(r) : r.bits(x); if (d) last = d;
      const n = BASE[l] + r.bits(EXTRA[l]) + 3; o.copy(last, n); left -= n;
    }
  }
  return o.done(size);
}
export function lzx(b: Bytes): Opened {
  if (!starts(b, 'LZX')) bad();
  const items = gather(add => {
    let at = 10, group: { it: Item; at: number; size: number; crc: number }[] = [], total = 0;
    while (at + 31 <= b.length) {
      const h = slice(b, at, 31), nl = h[30], cl = h[14], all = slice(b, at, 31 + nl + cl).slice(), crc = le32(h, 26); all.fill(0, 26, 30); if (crc32(all) !== crc) bad();
      const size = le32(h, 2), packed = le32(h, 6), method = h[11], t = be32(h, 18), f = t >>> 17 & 63, y = f + (f < 8 ? 2034 : f < 30 ? 1970 : f < 58 ? 1976 : 1942); at += 31 + nl + cl;
      const it: Item = { path: latin(all.subarray(31, 31 + nl)), size, date: Date.UTC(y, t >>> 23 & 15, t >>> 27, t >>> 12 & 31, t >>> 6 & 63, t & 63) };
      group.push({ it, at: total, size, crc: le32(h, 22) }); total += size; add(it); if (!packed) { if (!(h[12] & 1)) { it.get = () => new Uint8Array(0); group = []; total = 0; } continue; }
      const from = at, sum = total, end = Math.min(b.length, at + packed); let whole: Bytes | undefined; const get = () => whole ??= method === 0 ? slice(b, from, sum) : method === 2 ? unlzx(b.subarray(from, end), sum) : bad(UNKNOWN);
      for (const g of group) g.it.get = () => { const d = get().slice(g.at, g.at + g.size); return sure(d, d.length === g.size && crc32(d) === g.crc); };
      group = []; total = 0; at += packed;
    }
  });
  return files(items);
}

// DMS: a whole floppy disk, track by track

function rle(b: Bytes, size: number) {
  const o = new Out(size); let i = 0; while (o.n < size) { const c = b[i++]; if (c === undefined) bad(); if (c !== 0x90) { o.put(c); continue; } let n = b[i++]; if (!n) { o.put(0x90); continue; } const v = b[i++]; if (n === 255) { n = be16(b, i); i += 2; } if (v === undefined || o.n + n > size) bad(); o.run(v, n); } return o.done(size);
}
class Dms {
  private t = new Uint8Array(0x4000); private p = [251, 0x3fbe, 0x3fc4, 0]; private tree?: Adaptive; private heavy?: [Huff, Huff]; private last = 0;
  private reset() { this.p = [251, 0x3fbe, 0x3fc4, 0]; this.tree = undefined; this.t.fill(0, 0, 0x3fc8); }
  private code(r: Msb, nb: number, lb: number, max: number) { const n = r.bits(nb); if (!n) return Huff.one(r.bits(nb)); if (n > max) bad(); return new Huff(Array.from({ length: n }, () => r.bits(lb))); }
  track(b: Bytes, mode: number, flags: number, mid: number, size: number) {
    let out: Uint8Array;
    if (!mode) out = slice(b, 0, size).slice(); else if (mode === 1) out = rle(b, size); else {
      const k = Math.min(mode - 2, 3), mask = k === 0 ? 255 : k < 3 ? 0x3fff : mode === 6 ? 0x1fff : 0xfff, r = new Msb(b), o = new Uint8Array(mid + 600), t = this.t; let p = this.p[k], n = 0;
      if (k === 3 && flags & 2) this.heavy = [this.code(r, 9, 5, 510), this.code(r, 5, 4, 20)]; if (k === 2) this.tree ??= new Adaptive(); if (k === 3 && !this.heavy) bad(); const last = mode === 6 ? 14 : 13;
      while (n < mid) {
        let len = 0, d = 0;
        if (k < 2) { if (r.bit()) t[p = p & mask] = o[n++] = r.bits(8); else if (!k) { len = r.bits(2) + 2; d = r.bits(8); } else { len = UPPER.read(r) + 3; d = UPPER.read(r) << 8; d |= r.bits(8); } }
        else { const s = k === 2 ? this.tree!.read(r) : this.heavy![0].read(r); if (s < 256) t[p = p & mask] = o[n++] = s; else { len = s - 253; if (k === 2) { d = UPPER.read(r) << 8; d |= r.bits(8); } else { const c = this.heavy![1].read(r); if (c !== last) this.last = c ? 1 << c - 1 | r.bits(c - 1) : 0; d = this.last; } } }
        if (!len) { p++; continue; } for (let i = 0; i < len; i++, p++) t[p & mask] = o[n++] = t[p - d - 1 & mask];
      }
      this.p[k] = p + [5, 66, 60, 0][k] & mask; out = k < 3 || flags & 4 ? rle(o.subarray(0, n), size) : o.slice(0, size);
    }
    if (!(flags & 1)) this.reset(); return out;
  }
}
export function dms(b: Bytes, name: string): Opened {
  if (!starts(b, 'DMS!') || crc16(slice(b, 4, 50)) !== be16(b, 54)) bad(); if (be16(b, 10) & 2) return files([{ path: inner(name, /\.dms$/i) + '.adf', encrypted: true }]);
  const d = new Dms(), tracks: [number, Uint8Array][] = [], items: Item[] = []; let hurt = 0;
  for (let at = 56; at + 20 <= b.length;) {
    const h = b.subarray(at, at + 20); if (!starts(h, 'TR') || crc16(h.subarray(0, 18)) !== be16(h, 18)) { if (starts(h, 'TR')) hurt++; break; }
    const no = be16(h, 2), packed = be16(h, 6), mid = be16(h, 8), size = be16(h, 10), data = b.subarray(at + 20, at + 20 + packed); at += 20 + packed; if (data.length < packed) { hurt++; break; }
    let out: Uint8Array; try { out = d.track(data, h[13], h[12], mid, size); let s = 0; for (const c of out) s = s + c & 0xffff; if (crc16(data) !== be16(h, 16) || s !== be16(h, 14)) bad(); } catch { hurt++; continue; }
    if (no < 80 && size > 2048) tracks.push([no, out]); else if (size && (no === 80 || no === 0xffff)) items.push({ path: no === 80 ? 'FILE_ID.DIZ' : 'Notes.txt', size: out.length, get: () => out });
  }
  if (tracks.length) {
    const one = tracks.reduce((m, [, t]) => Math.max(m, t.length), 0), disk = new Uint8Array(80 * one); for (const [n, t] of tracks) disk.set(t, n * one); const t = be32(b, 12);
    items.unshift({ path: inner(name, /\.dms$/i) + '.adf', size: disk.length, date: t ? t * 1000 : undefined, get: () => disk });
  }
  const facts: Opened['facts'] = {}; if (tracks.length) facts.Tracks = `${tracks.length} of 80`; if (hurt) facts['Damaged tracks'] = hurt; return files(items, facts);
}

// Single packed files

const flip = (b: Bytes, from: number, to: number, start: number, table: Bytes, size: number, key = 0) => {
  const s = new Ends(b, from, to), r = new Words(() => (s.back32() ^ key) >>> 0, 32, true), o = new Up(size); if (start > 32) bad(); r.top(start);
  for (;;) {
    if (!r.bit()) { let n = 1, t; do n += t = r.top(2); while (t === 3); while (n--) o.put(r.top(8)); } if (!o.at) return o.a;
    const m = r.top(2); let n = m + 2, d; if (m === 3) { d = r.top(r.bit() ? table[3] : 7); let t; do n += t = r.top(3); while (t === 7); } else d = r.top(table[m]); o.copy(d + 1, n);
  }
};
export function pp20(b: Bytes) {
  if (starts(b, 'PX20')) throw new Error(LOCKED); if (!starts(b, 'PP20') || b.length < 16) bad(); const t = b.subarray(4, 8); if (t.some(x => x < 8 || x > 15)) bad(); let n = b.length & ~3; const e = n - 4, size = b[e] << 16 | b[e + 1] << 8 | b[e + 2]; if (!size) bad();
  return flip(b, 8, e, b[e + 3], t, size);
}

function imp(b: Bytes, tail: number) {
  const size = be32(b, 4), end = be32(b, 8); if (!size || end & 1 || end < 12 || end + tail > b.length) bad(); let at = b[end + 16] & 0x80 ? end : end - 1;
  const next = () => { if (at <= 0) bad(); const i = --at; return b[i >= 12 ? i : i < 4 ? end + i + 8 : i < 8 ? end + i : end + i - 8]; }, r = new Words(next, 8), o = new Up(size);
  const h = b[end + 17]; for (let i = 0; i < 7; i++) if (h >> i & 1) { r.set(h >> i + 1, 7 - i); break; }
  const LEN = [6, 10, 10, 18], LB = [[1, 1, 1, 1], [2, 3, 3, 4], [4, 5, 7, 14]]; let lit = be32(b, end + 12);
  for (;;) {
    if (lit > o.at) bad(); while (lit--) o.put(next()); if (!o.at) return o.a;
    const c = ones(r.bit, 5), k = Math.min(c, 3); let n = c + 2; if (n === 6) n += r.bits(3); else if (n === 7) { n = next(); if (!n) bad(); }
    const i = ones(r.bit, 2); lit = (i === 2 ? LEN[k] : i * 2) + r.bits(LB[i][k]); const j = ones(r.bit, 2);
    o.copy(1 + (j ? be16(b, end + 18 + (j - 1) * 8 + k * 2) : 0) + r.bits(b[end + 34 + j * 4 + k]), n);
  }
}
export function imploder(b: Bytes) {
  const add = starts(b, 'IMP!') ? 7 : ({ ATN: 7, BDP: 7, CHF: 0xfe4 } as Record<string, number>)[latin(b.subarray(0, 3))]; if (add === undefined) bad(); const end = be32(b, 8); if (end + 50 > b.length) bad(); let s = add; for (let i = 0; i < end + 46; i += 2) s = s + be16(b, i) >>> 0; if (s !== be32(b, end + 46)) bad(); return imp(b, 50);
}

function crmTree(r: Words, bits: number) { const max = r.bits(4); if (!max) bad(); const n = Array.from({ length: max }, (_, i) => r.bits(Math.min(i + 1, bits))), map: Map<number, number>[] = []; let code = 0; for (let d = 0; d < max; d++) { const m = new Map<number, number>(); map.push(m); code <<= 1; for (let i = 0; i < n[d]; i++) m.set(code++, r.bits(bits)); if (code > 2 << d) bad(); } return () => { let c = 0; for (const m of map) { c = c << 1 | r.bit(); const v = m.get(c); if (v !== undefined) return v; } return bad(); }; }
export function crunch(b: Bytes, isDelta = false) {
  const id = latin(b.subarray(0, 4)); if (!/^Cr[Mm][!2]$/.test(id) || b.length < 24) bad(); const size = be32(b, 6), packed = be32(b, 10); if (!size || packed < 6 || packed + 14 > b.length) bad();
  const at = packed + 8, sh = be16(b, at + 4); if (sh > 16) bad(); const s = new Ends(b, 14, at), r = new Words(s.back, 8, true), o = new Up(size); r.set(be32(b, at) >>> 16 - sh, sh + 16);
  if (id[3] === '2') do { const l = crmTree(r, 9), d = crmTree(r, 4); for (let n = r.bits(16) + 1; n--;) { const c = l(); if (c & 256) { o.put(c); continue; } const k = d(); o.copy((k ? r.bits(k) | 1 << k : r.bits(1)) + 1, c + 3); } } while (r.bit());
  else { const L = steps([1, 2, 4, 8]), D = steps([5, 9, 14]); while (o.at) { if (r.bit()) { o.put(r.bits(8)); continue; } let n = step(L, ones(r.bit, 3), r.bits) + 2; if (n === 23) { n = (r.bit() ? r.bits(5) : r.bits(14)) + 15; while (n--) o.put(r.bits(8)); continue; } if (n > 23) n--; const k = ones(r.bit, 2); o.copy(step(D, k === 0 ? 1 : k === 1 ? 0 : 2, r.bits), n); } }
  if (o.at) bad(); return id[2] === 'm' || isDelta ? delta(o.a) : o.a;
}

const RL = new Map([['00', 4], ['10', 5], ['010', 6], ['011', 7], ['110', 8], ['111', 9]]);
const RD = [[1, 0, 0], [3, 6, 1], [4, 8, 2], [4, 9, 3], [5, 21, 4], [5, 23, 5], [5, 29, 6], [5, 31, 7], [6, 40, 8], [6, 41, 9], [6, 44, 10], [6, 45, 11], [6, 56, 12], [6, 57, 13], [6, 60, 14], [6, 61, 15]];
export function rnc(b: Bytes) {
  const v = b[3]; if (!starts(b, 'RNC') || v !== 1 && v !== 2) bad(); const size = be32(b, 4), packed = be32(b, 8); if (!size || packed + 12 > b.length) bad();
  const modern = packed + 18 <= b.length && crc16(b.subarray(18, 18 + packed)) === be16(b, 14);
  if (!modern) {
    const s = new Ends(b, 12, packed + 12), r = new Words(s.back, 8), o = new Up(size); let db = 12, lb = 10; if (v === 2) { const t = s.back() + 1; db = t & 15; lb = (t >> 4) + 1; } const h = s.back(); for (let i = 0; i < 7; i++) if (h >> i & 1) { r.set(h >> i + 1, 7 - i); break; }
    const W = v === 2 ? [1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16] : [1, 1, 2, 2, 3, 10], L = steps([-0, 0, 1, 2, lb]), D = steps([5, 8, db]);
    for (;;) { let n = 0; for (const w of W) { const x = r.bits(w); n += x; if (x !== 2 ** w - 1) break; } while (n--) o.put(s.back()); if (!o.at) return o.a; const c = step(L, ones(r.bit, 4), r.bits) + 2; let d; if (c !== 2) { const k = ones(r.bit, 2); d = step(D, k === 0 ? 1 : k === 1 ? 0 : 2, r.bits); } else d = r.bit() ? r.bits(9) + 64 : r.bits(6); o.copy(d ? d + c - 1 : 1, c); }
  }
  const s = new Ends(b, 18, packed + 18), o = new Out(room(size)), crc = be16(b, 12), ok = () => { const d = o.done(size); return sure(d, crc16(d) === crc); };
  if (v === 1) {
    const r = new Words(() => { const l = s.byte(); return l | (s.f < s.e ? s.byte() : 0) << 8; }, 16, true), tree = () => new Huff(Array.from({ length: r.bits(5) }, () => r.bits(4))), val = (h: Huff) => { const c = h.read(r); return c < 2 ? c : 1 << c - 1 | r.bits(c - 1); }; r.bits(2);
    for (let k = b[17] || 65536; k-- && o.n < size;) { const l = tree(), d = tree(), n = tree(); const lits = () => { for (let i = val(l); i--;) o.put(s.byte()); }; for (let i = r.bits(16); --i > 0;) { lits(); const back = val(d) + 1; go(o, back, val(n) + 2); } lits(); }
    return ok();
  }
  const r = new Words(s.byte, 8), dist = () => { let c = 0; for (let n = 1; n < 7; n++) { c = c << 1 | r.bit(); const e = RD.find(x => x[0] === n && x[1] === c); if (e) return (e[2] << 8 | s.byte()) + 1; } return bad(); }; r.bits(2);
  for (let k = 0; k < b[17];) {
    const c = ones(r.bit, 4);
    if (c === 0) o.put(s.byte()); else if (c === 2) go(o, s.byte() + 1, 2); else if (c === 3) go(o, dist(), 3);
    else if (c === 1) { let n: number | undefined, q = ''; while (n === undefined && q.length < 4) n = RL.get(q += r.bit()); if (!n) return bad(); if (n < 9) go(o, dist(), n); else for (let i = (r.bits(4) + 3) * 4; i--;) o.put(s.byte()); }
    else { const n = s.byte(); if (n) go(o, dist(), n + 8); else { k++; if (!r.bit()) break; } }
  }
  return ok();
}

// XPK: a wrapper round many small packers

const SQ = [[2, 3, 4, 5, 6, 7, 8, 0], [3, 2, 4, 5, 6, 7, 8, 0], [4, 3, 5, 2, 6, 7, 8, 0], [5, 4, 6, 2, 3, 7, 8, 0], [6, 5, 7, 2, 3, 4, 8, 0], [7, 6, 8, 2, 3, 4, 5, 0], [8, 7, 6, 2, 3, 4, 5, 0]];
type Packer = (b: Bytes, size: number, all: Out, keep: { shr?: Shr }) => Bytes | void | Promise<Bytes>;
const nuke = (b: Bytes, size: number) => {
  const s = new Ends(b), o = new Out(size), a = new Words(s.be16, 16), two = new Words(s.be16, 16), four = new Words(s.be32, 32, true), x = new Words(s.be16, 16), D = steps([4, 6, 8, 9, -4, 7, 9, 11, 13, 14, -5, 7, 9, 11, 13, 14]);
  for (;;) {
    if (!a.bit()) { let n = 0; if (a.bit()) n = 1; else { let t; do { t = two.bits(2); n += t ? 5 - t : 3; } while (!t); } while (n--) o.put(s.back()); } if (o.n >= size) return o.done(size);
    const i = four.bits(4), d = step(D, i, x.bits); let n = i < 4 ? 2 : i < 10 ? 3 : 0; if (!n) { n = two.bits(2); if (n) n = 7 - n; else { n = 6; let t; do { t = four.bits(4); n += t ? 16 - t : 15; } while (!t); } } go(o, d, n);
  }
};
const lazy = (at: number, f: (r: Msb, s: { byte(): number }, o: Out, size: number, b: Bytes) => void): Packer => (b, size) => { const s = new Ends(b, at), r = new Words(s.byte, 8), o = new Out(size); f(r as unknown as Msb, s, o, size, b); return o.done(size); };
const code = (o: Out, size: number, read: () => { n: number; code: number }[], bit: () => number, out: (v: number) => void) => { const m = new Map<number, number>(); read().forEach((c, i) => { if (c.n) m.set(c.code + 2 ** c.n, i); }); while (o.n < size) { let c = 1, v: number | undefined; for (let k = 0; k < 40 && v === undefined; k++) v = m.get(c = c * 2 + bit()); if (v === undefined) bad(); out(v!); } };

class Shr {
  ar = new Uint32Array(999); len = 0; next = 0; shift = 0x80000000; readonly three: boolean;
  constructor(three: boolean) { this.three = three; for (let i = 0; i < 256; i++) this.ar[i + 499] = i < 32 || i > 126 ? 1 : 3; this.sum(); this.add(498, 1); }
  private sum() { for (let i = 498; i; i--) this.ar[i] = this.ar[i * 2] + this.ar[i * 2 + 1]; }
  private add(i: number, by: number) { if (i >= 499) return; const a = this.ar; for (i += 499; i; i >>= 1) a[i] += by; if (a[1] >= 0x2000) { for (i = 499; i < 998; i++) if (a[i]) a[i] = (a[i] >>> 1) + 1; this.sum(); } }
  private scale(a: number, b: number, m: number) { if (!b) bad(); let t, u; if (this.three) { t = Math.floor(65536 / b); u = Math.floor(65536 % b * 65536 / b); } else { const x = a * 65536; t = Math.floor(x / b); u = Math.floor(x % b * 65536 / b); } const lo = m & 0xffff, hi = m >>> 16; return (Math.floor(lo * t % 2 ** 32 / 65536) + (Math.imul(hi, u) >>> 16) + Math.imul(hi, t)) >>> 0; }
  private grow() {
    if (this.next >= 65532) { this.next = Infinity; return; } if (!this.len) { this.next = 1; return; } let v = this.next - 1, k = 0, c = 4; if (v < 48) this.add(v + 256, 1); while (v >= c) { v -= c; c *= 2; k++; }
    if (k >= 14) { this.next = Infinity; return; } if (!v) { if (k < 7) for (let i = 304; i < 308; i++) this.add((k << 2) + i, 1); if (k < 13) for (let i = 332; i < 334; i++) this.add((k << 1) + i, 1); for (const i of [358, 359, 386, 387, 414, 415]) this.add((k << 1) + i, 1); for (const i of [442, 456, 470, 484]) this.add(k + i, 1); }
    this.next = this.next < 49 ? this.next + 1 : this.next === 49 ? 61 : this.next * 2 + 3;
  }
  run(b: Bytes, at: number, size: number, o: Out) {
    const { ar, three } = this, end = o.n + size, s = new Ends(b, at), far = (i: number) => (1 << i + 2) - 1 & ~3; let stream = s.be32();
    const fill = () => { while (this.shift < 0x1000000) { stream = (stream << 8 | s.byte()) >>> 0; this.shift = this.shift << 8 >>> 0; } };
    const symbol = () => {
      if (!(this.shift >>> 16)) bad(); const v = Math.floor(stream / (this.shift >>> 16)) & 0xffff, t = Math.imul(ar[1], v) >>> 16; let i = 1, r = 0; do { i <<= 1; const x = ar[i] + r; if (t >= x) { r = x; i++; } } while (i < 499);
      const raw = three ? this.scale(0, ar[1], this.shift) : 0, at = () => three ? Math.imul(raw, r) >>> 0 : this.scale(r, ar[1], this.shift); let now = at(), guard = 0;
      if (now > stream) while (now > stream) { if (--i < 499) i += 499; r -= ar[i]; now = at(); if (++guard > 1000) bad(); } else { r += ar[i]; while (r < ar[1]) { const c = at(); if (stream < c) break; if (++i >= 998) i -= 499; r += ar[i]; now = c; if (++guard > 1000) bad(); } }
      stream = stream - now >>> 0; this.shift = three ? Math.imul(raw, ar[i]) >>> 0 : this.scale(ar[i], ar[1], this.shift); const by = (ar[1] >>> 10) + 3; i -= 499; this.add(i, by); if (!this.shift) bad(); fill(); return i;
    };
    const bits = (n: number) => { let v = 0; while (n--) { v *= 2; this.shift >>>= 1; if (stream >= this.shift) { v++; stream -= this.shift; } fill(); } return v; };
    while (o.n < end) {
      while (this.len >= this.next) this.grow(); const c = symbol(); if (c < 256) { o.put(c); this.len++; continue; } let n, d;
      if (c < 304) { n = 2; d = c - 255; } else if (c < 332) { const t = c - 304; d = (bits(t >> 2) << 2 | t & 3) + far(t >> 2) + 1; n = 3; } else if (c < 442) { const u = c < 358 ? 332 : c < 386 ? 358 : c < 414 ? 386 : 414, t = c - u; d = (bits((t >> 1) + 1) << 1 | t & 1) + far(t >> 1) + 1; n = u === 332 ? 4 : u === 358 ? 5 : u === 386 ? 6 : 7; }
      else if (c < 498) { const t = c - 442, h = Math.floor(t / 14), m = t % 14; n = bits(h + 2) + far(h) + 8; d = bits(m + 2) + far(m) + 1; } else { n = bits(16); d = bits(16); }
      this.len += n; if (!n || o.n + n > end) bad(); go(o, d, n);
    }
  }
}
const shr = (three: boolean): Packer => (b, size, all, keep) => { if (!b[0] || b[0] > 2) bad(); let at = 1; if (!three) at = b[2] & 0x80 ? 6 : 4; if (b[0] === 1) keep.shr = new Shr(three); else if (!keep.shr) bad(); keep.shr!.run(b, at, size, all); };

const PACK: Record<string, Packer> = {
  NONE: b => b, NUKE: nuke, DUKE: (b, n) => delta(nuke(b, n).slice()), DLTA: b => delta(b.slice()), SHRI: shr(false), SHR3: shr(true), IMPL: b => imp(b, 46), CRM2: b => crunch(b), CRMS: b => crunch(b, true),
  PWPK: (b, size) => { const n = b.length; return flip(b, 0, n - 8, b[n - 1], b.subarray(n - 8, n - 4), size); },
  GZIP: async (b, size) => { const { inflateSync } = await import('fflate'); return inflateSync(b.subarray((b[0] & 15) === 8 && (b[0] << 8 | b[1]) % 31 === 0 ? 2 : 0), { out: new Uint8Array(size) }); },
  BZP2: async (b, size) => (await import('./bzip2.ts')).bunzip2(b, size),
  RLEN: lazy(0, (_, s, o, size) => { while (o.n < size) { let n = s.byte(); if (!n) bad(); if (n < 128) while (n--) o.put(s.byte()); else o.run(s.byte(), 256 - n); } }),
  FAST: (b, size) => { const s = new Ends(b), r = new Words(s.back16, 16), o = new Out(size); while (o.n < size) if (r.bit()) { const v = s.back16(); go(o, v >> 4, 18 - (v & 15)); } else o.put(s.byte()); return o.done(size); },
  LZW2: (b, size) => { const s = new Ends(b), r = new Words(s.be32, 32, true), o = new Out(size); while (o.n < size) if (r.bit()) { const d = 65536 - s.be16(); go(o, d, s.byte() + 4); } else o.put(s.byte()); return o.done(size); },
  MASH: lazy(0, (r, s, o, size) => { const D = steps([5, 7, 9, 10, 11, 12, 13, 14]); while (o.n < size) { let n = ones(() => r.bit(), 6); if (n === 6) { const k = ones(() => r.bit(), 16) + 1; if (k === 17) bad(); n = r.bits(k) + 2 ** k + 4; } while (n--) o.put(s.byte()); let c, d; if (r.bit()) { const k = ones(() => r.bit(), 15) + 1; if (k === 16) bad(); c = r.bits(k) + 2 ** k + 2; d = step(D, r.bits(3), n => r.bits(n)); } else if (r.bit()) { d = step(D, r.bits(3), n => r.bits(n)); c = 3; } else { d = r.bits(9); c = 2; } if (o.n >= size) break; go(o, d, c); } }),
  BLZW: lazy(4, (r, _, o, size, b) => { const max = 1 << Math.min(20, be16(b, 0)), from = new Int32Array(max), last = new Uint8Array(max), stack = new Uint8Array(max + 1); let w = 9, free = 259, prev = r.bits(9), first = prev; o.put(prev); while (o.n < size) { let c = r.bits(w); if (c === 256) bad(); if (c === 257) { w = 9; free = 259; first = prev = r.bits(9); o.put(prev); continue; } if (c === 258) { if (++w > 20) bad(); continue; } const now = c; let n = 0; if (c > free) bad(); if (c === free) { stack[n++] = first; c = prev; } while (c > 258) { if (n > max) bad(); stack[n++] = last[c]; c = from[c]; } first = c; o.put(c); while (n && o.n < size) o.put(stack[--n]); if (free < max) { from[free] = prev; last[free++] = first; } prev = now; } }),
  HUFF: lazy(6, (r, s, o, size) => code(o, size, () => Array.from({ length: 256 }, () => { const n = s.byte() + 1 & 255; if (n > 32) bad(); let c = 0, k = 0; for (; k < n; k += 8) c = c * 256 + s.byte(); return { n, code: Math.floor(c / 2 ** (k - n)) % 2 ** n }; }), () => r.bit(), v => o.put(v))),
  SMPL: lazy(2, (r, _, o, size) => { let a = 0; code(o, size, () => Array.from({ length: 256 }, () => { let n = r.bits(4); if (n === 15) n += r.bits(4); return { n, code: n ? r.bits(n) : 0 }; }), () => r.bit(), v => o.put(a = a + v & 255)); }),
  SQSH: lazy(2, (r, s, o, size) => {
    const bit = () => r.bit(), bits = (n: number) => r.bits(n), L = steps([1, 1, 1, 3, 5]), D = steps([8, 12, 14]); let v = s.byte(), a = 0, z = 0, was = 0; o.put(v);
    while (o.n < size) {
      let w = 0, n = 0, again = false; const hard = () => { if (w === 8) { if (z < 20) n = 1; else { n = 2; z += 8; } } else { n = 5; z += 8; } }, look = (i: number) => { if (was < 2) bad(); w = SQ[was - 2][i - 1]; if (!w) bad(); hard(); };
      if (a >= 8) { if (bit()) { if (was === 8) { w = 8; hard(); } else { w = was; n = 5; z += 8; } } else if (!bit()) again = true; else if (!bit()) look(2); else if (bit()) look(bits(2) + 4); else look(3); } else if (bit()) again = true; else { n = 1; w = 8; }
      if (again) { n = step(L, ones(bit, 4), bits) + 2; if (n >= 3) { if (a) a--; if (n > 3 && a) a--; } const k = bit() ? 1 : bit() ? 2 : 0; go(o, step(D, k, bits) + 1, n); v = o.a[o.n - 1]; }
      else { n = Math.min(n, size - o.n); while (n--) { const x = bits(w); v = v - (x >> w - 1 ? x - 2 ** w : x) & 255; o.put(v); } if (a !== 31) a++; was = w; } z -= z >> 3;
    }
  }),
};
export async function xpk(b: Bytes) {
  if (!starts(b, 'XPKF') || b.length < 44) bad(); const packed = be32(b, 4) + 8, type = latin(b.subarray(8, 12)), size = room(be32(b, 12)), flags = b[32], long = flags & 1 ? 12 : 8; if (flags & 2) throw new Error(LOCKED); if (packed > b.length + 3) bad();
  let x = 0; for (let i = 0; i < 36; i++) x ^= b[i]; if (x) bad(); const f = PACK[type]; if (!f) throw new Error(UNKNOWN);
  const o = new Out(size), keep = {}; let at = flags & 4 ? 38 + be16(b, 36) : 36;
  for (;;) {
    const h = slice(b, at, long), pn = long === 12 ? be32(h, 4) : be16(h, 4), rn = long === 12 ? be32(h, 8) : be16(h, 6); x = 0; for (const c of h) x ^= c; if (x || h[0] === 15) { if (x) bad(); break; }
    const d = slice(b, at + long, pn), to = o.n + rn; if (to > size) bad(); if (rn) { const r = h[0] === 1 ? await f(d, rn, o, keep) : h[0] ? bad() : d; if (r) for (const c of r) o.put(c); if (o.n !== to) bad(); } at += long + (pn + 3 & ~3); if (at >= packed) break;
  }
  const out = o.done(size); for (let i = 0; i < Math.min(16, size); i++) if (out[i] !== b[16 + i]) bad(); return out;
}
