import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { Bits, page } from './bits.ts';

const YEAR: Record<string, number> = { AC1012: 13, AC1013: 13, AC1014: 14, AC1015: 2000, AC1018: 2004, AC1021: 2007, AC1024: 2010, AC1027: 2013, AC1032: 2018 };
export interface Container { v: number; maint: number; text: TextDecoder; header?: Bytes; classes?: Bytes; handles: Bytes; objects: Bytes }
const MOST = 1 << 29;

/** Takes a drawing apart into its sections, whichever way its year packs them. */
export function container(b: Bytes): Container {
  const tag = ascii(b, 0, 6), v = YEAR[tag]; if (!v) throw new Error(/^AC(1\.|2\.|1001|1002|1003|1004|1006|1009|1010)/.test(tag) || /^(MC0|AC1\.)/.test(tag) ? 'This drawing is from AutoCAD release 12 or earlier, which cannot be opened yet.' : 'This is not a drawing.');
  const r = new Reader(b), base = { v, maint: b[11], text: page(r.v.getUint16(0x13, true)) };
  if (v <= 2000) {
    const n = r.seek(0x15).u32(), at: [number, number][] = []; if (n > 32) throw new Error('damaged'); for (let i = 0; i < n; i++) { const k = r.u8(); at[k] = [r.u32(), r.u32()]; }
    const cut = (i: number) => at[i] && at[i][0] < b.length ? b.subarray(at[i][0], at[i][0] + at[i][1]) : undefined, handles = cut(2); if (!handles) throw new Error('no objects'); return { ...base, header: cut(0), classes: cut(1), handles, objects: b };
  }
  const flags = r.v.getUint32(0x18, true); if (flags & 1) throw new Error('This drawing is locked with a password.');
  const get = v === 2007 ? r2007(b) : r2004(b), handles = get('AcDb:Handles'), objects = get('AcDb:AcDbObjects'); if (!handles || !objects) throw new Error('no objects');
  return { ...base, header: get('AcDb:Header'), classes: get('AcDb:Classes'), handles, objects };
}

/* 2004, 2010 and later: pages found through two maps, packed with an LZ77 of their own. */
function r2004(b: Bytes) {
  const h = new Uint8Array(0x6c); let seed = 1; for (let i = 0; i < h.length; i++) { seed = Math.imul(seed, 0x343fd) + 0x269ec3 | 0; h[i] = b[0x80 + i] ^ (seed >> 16 & 255); }
  if (ascii(h, 0, 8) !== 'AcFssFcA') throw new Error('damaged header'); const hr = new Reader(h), f = new Reader(b), mapAt = hr.seek(0x54).u64() + 0x100, infoId = hr.u32();
  const system = (at: number) => { const t = f.seek(at).u32(), size = f.u32(), n = f.u32(), pack = f.u32(); if (t !== 0x41630e3b && t !== 0x4163003b || size > MOST) throw new Error('damaged map'); f.skip(4); const d = f.bytes(n); return pack === 2 ? unpack04(d, new Uint8Array(size)) : d; };
  const pages = new Map<number, number>(), m = new Reader(system(mapAt)); let at = 0x100; while (m.left >= 8) { const id = m.i32(), size = m.u32(); if (id < 0) m.skip(16); else pages.set(id, at); at += size; }
  const infoAt = pages.get(infoId); if (infoAt === undefined) throw new Error('no sections'); const s = new Reader(system(infoAt)), n = s.u32(), out = new Map<string, { size: number; max: number; pack: number; locked: number; pages: { id: number; n: number; start: number }[] }>(); s.skip(16);
  for (let i = 0; i < n && s.left >= 96; i++) { const size = s.u64(), count = s.u32(), max = s.u32(); s.skip(4); const pack = s.u32(); s.skip(4); const locked = s.u32(), name = s.text(64), ps = []; for (let j = 0; j < count; j++) ps.push({ id: s.u32(), n: s.u32(), start: s.u64() }); out.set(name, { size, max, pack, locked, pages: ps }); }
  return (name: string) => {
    const x = out.get(name); if (!x || x.size > MOST || x.max > MOST) return undefined; const data = new Uint8Array(x.size), page = new Uint8Array(x.max);
    // A page that was not stored is all zero; a damaged one leaves its place empty and the rest is still read.
    for (const p of x.pages) { const at = pages.get(p.id); if (at === undefined || p.start >= x.size) continue; try { const mask = 0x4164536b ^ at, head = f.seek(at).bytes(32), hv = new Reader(head), word = (i: number) => (hv.v.getUint32(i * 4, true) ^ mask) >>> 0; if (word(0) !== 0x4163043b) continue; const raw = f.bytes(Math.min(word(2), f.left)), got = x.pack === 2 ? unpack04(raw, page.fill(0)) : raw; data.set(got.subarray(0, Math.min(got.length, x.size - p.start)), p.start); } catch { /* next page */ } }
    return data;
  };
}
function unpack04(s: Bytes, out: Uint8Array): Uint8Array {
  let i = 0, o = 0, op = 0; const n = s.length, next = () => { if (i >= n) throw new RangeError('past the end'); return s[i++]; };
  const long = () => { let t = 0, c = next(); if (c) return c; do { t += 255; c = next(); } while (!c); return t + c; };
  const literal = () => { const c = next(); if (c & 0xf0) { op = c; return 0; } op = 0; if (c) return c + 3; let t = 15, d = next(); while (!d) { t += 255; d = next(); } return t + d + 3; };
  const copy = (k: number) => { const e = Math.min(k, out.length - o, n - i); out.set(s.subarray(i, i + e), o); o += e; i += k; };
  copy(literal());
  while (o < out.length) {
    if (!op) op = next(); if (op === 0x11) break; let len = 0, off = 0, lit = 0; const two = () => { const a = next(); off += a >> 2 | next() << 6; lit = a & 3; };
    if (op >= 0x40) { len = (op >> 4) - 1; off = next() << 2 | op >> 2 & 3; lit = op & 3; } else if (op >= 0x21) { len = op - 0x1e; two(); } else if (op === 0x20) { len = long() + 0x21; two(); } else if (op >= 0x12) { len = (op & 15) + 2; off = 0x3fff; two(); } else if (op === 0x10) { len = long() + 9; off = 0x3fff; two(); } else throw new Error('damaged page');
    op = 0; let from = o - off - 1; if (from < 0) throw new Error('damaged page'); for (const e = Math.min(out.length, o + len); o < e;) out[o++] = out[from++]; copy(lit || literal());
  }
  return out;
}

/* 2007: Reed-Solomon blocks (the check bytes are passed over) and another LZ77. */
const weave = (b: Bytes, at: number, blocks: number, k: number) => { if (at + blocks * 255 > b.length) throw new RangeError('past the end'); const o = new Uint8Array(blocks * k); let p = 0; for (let j = 0; j < blocks; j++) for (let i = 0; i < k; i++) o[p++] = b[at + j + i * blocks]; return o; };
function r2007(b: Bytes) {
  const head = weave(b, 0x80, 3, 239), hr = new Reader(head), n = hr.seek(24).i32(), h = new Reader(n < 0 ? head.subarray(32, 32 - n) : unpack07(head.subarray(32, 32 + n), 0x110)), q = (at: number) => h.seek(at).i64();
  const system = (at: number, packed: number, size: number, factor: number) => { if (size > MOST || packed > MOST || factor > 1e6 || size < 0 || packed < 0) throw new Error('damaged map'); const blocks = Math.ceil((packed + 7 & ~7) * factor / 239), d = weave(b, at, blocks, 239).subarray(0, packed); return packed < size ? unpack07(d, size) : d; };
  const pages = new Map<number, number>(), m = new Reader(system(0x480 + q(0x38), q(0x50), q(0x58), q(0x18))); let at = 0x480; while (m.left >= 16) { const size = m.i64(), id = m.i64(); pages.set(Math.abs(id), at); at += size; }
  const mapAt = pages.get(q(0xc0)); if (mapAt === undefined) throw new Error('no sections'); const s = new Reader(system(mapAt, q(0xb0), q(0xc8), q(0xd8))), out = new Map<string, { size: number; code: number; pages: { start: number; id: number; size: number; packed: number }[] }>();
  while (s.left >= 64) { const size = s.i64(); s.skip(24); const nl = s.i64(); s.skip(8); const code = s.i64(), count = s.i64(); if (nl < 0 || nl > 512 || count < 0 || count * 56 > s.left) break; const name = new TextDecoder('utf-16le').decode(s.bytes(nl)).replace(/\0.*$/, ''), ps = []; for (let i = 0; i < count; i++) { const start = s.i64(); s.skip(8); const id = s.i64(), u = s.i64(), c = s.i64(); s.skip(16); ps.push({ start, id, size: u, packed: c }); } out.set(name, { size, code, pages: ps }); }
  return (name: string) => {
    const x = out.get(name); if (!x || x.size < 0 || x.size > MOST) return undefined; const data = new Uint8Array(x.size);
    for (const p of x.pages) { const at = pages.get(p.id); if (at === undefined || p.start < 0 || p.start >= x.size || p.size < 0 || p.size > MOST || p.packed < 0) continue; try { const blocks = Math.ceil((p.packed + 7 & ~7) / 251), raw = (x.code === 4 ? weave(b, at, blocks, 251) : b.subarray(at, at + p.packed)).subarray(0, p.packed), got = p.packed < p.size ? unpack07(raw, p.size) : raw; data.set(got.subarray(0, x.size - p.start), p.start); } catch { /* next page */ } }
    return data;
  };
}
// Literal runs are stored in small pieces, out of order. Each row: length and place of the pieces, for runs of 1 to 32 bytes.
const PIECES = '1.0|1.1 1.0|1.2 1.1 1.0|4.0|1.4 4.0|1.5 4.1 1.0|2.5 4.1 1.0|8.0|1.8 8.0|1.9 8.1 1.0|2.9 8.1 1.0|4.8 8.0|1.12 4.8 8.0|1.13 4.9 8.1 1.0|2.13 4.9 8.1 1.0|16.0|8.9 1.8 8.0|1.17 16.1 1.0|3.16 16.0|4.16 16.0|1.20 4.16 16.0|2.20 4.16 16.0|3.20 4.16 16.0|8.16 16.0|8.17 1.16 16.0|1.25 8.17 1.16 16.0|2.25 8.17 1.16 16.0|4.24 8.16 16.0|1.28 4.24 8.16 16.0|2.28 4.24 8.16 16.0|1.30 4.26 8.18 16.2 2.0|16.16 16.0';
const ORDER = PIECES.split('|').map(r => r.split(' ').flatMap(p => { const [n, at] = p.split('.').map(Number); return n === 2 ? [at + 1, at] : n === 3 ? [at + 2, at + 1, at] : n === 16 ? [...Array(16)].map((_, i) => at + (i < 8 ? i + 8 : i - 8)) : [...Array(n)].map((_, i) => at + i); }));
function unpack07(s: Bytes, size: number): Uint8Array {
  const out = new Uint8Array(size), n = s.length; let i = 0, o = 0, len = 0, off = 0, op = s[i++]; const next = () => { if (i >= n) throw new RangeError('past the end'); return s[i++]; };
  if (op >> 4 === 2) { i += 2; len = next() & 7; }
  const read = () => {
    switch (op >> 4) {
      case 0: len = (op & 15) + 0x13; off = next(); op = next(); len += op >> 3 & 16; off += ((op & 0x78) << 5) + 1; break;
      case 1: len = (op & 15) + 3; off = next(); op = next(); off += ((op & 0xf8) << 5) + 1; break;
      case 2: off = next(); off |= next() << 8; len = op & 7; if (!(op & 8)) { op = next(); len += op & 0xf8; } else { off++; len += next() << 3; op = next(); len += ((op & 0xf8) << 8) + 0x100; } break;
      default: len = op >> 4; off = op & 15; op = next(); off += ((op & 0xf8) << 1) + 1;
    }
  };
  while (i < n) {
    if (!len) { len = op + 8; if (len === 0x17) { let k = next(); len += k; if (k === 0xff) do { k = next(); k |= next() << 8; len += k; } while (k === 0xffff); } }
    for (let left = Math.min(len, size - o, n - i); left > 0;) { const k = Math.min(32, left), t = ORDER[k - 1]; for (let j = 0; j < k; j++) out[o + j] = s[i + t[j]]; o += k; i += k; left -= k; }
    if (i >= n || o >= size) break; len = 0; op = next(); read();
    for (;;) { let from = o - off; if (from < 0) throw new Error('damaged page'); for (const e = Math.min(size, o + len); o < e;) out[o++] = out[from++]; len = op & 7; if (len || i >= n) break; op = next(); if (op >> 4 === 0) break; if (op >> 4 === 15) op &= 15; read(); }
  }
  return out;
}

/** Handle to place, for every object in the file. */
export function objectMap(m: Bytes): Map<number, number> {
  const out = new Map<number, number>(); let i = 0;
  while (i + 2 <= m.length) {
    const size = m[i] << 8 | m[i + 1], end = Math.min(m.length, i + size); if (size <= 2) break; let h = 0, at = 0, p = i + 2; const byte = () => { if (p >= end) throw new RangeError('past the end'); return m[p++]; };
    try { while (p < end) { let k = 1, c = byte(); let d = 0; while (c & 128) { d += (c & 127) * k; k *= 128; c = byte(); } h += d + c * k; k = 1; d = 0; c = byte(); while (c & 128) { d += (c & 127) * k; k *= 128; c = byte(); } d += (c & 63) * k; at += c & 64 ? -d : d; out.set(h, at); } } catch { /* the next part starts anew */ }
    i += size + 2;
  }
  return out;
}

export interface Class { name: string; entity: boolean }
export function classes(c: Container): Class[] {
  const b = c.classes, out: Class[] = []; if (!b) return out;
  try {
    let at = 16; const size = new Reader(b).seek(16).u32(); at += 4; if (c.v >= 2010 && (c.maint > 3 || c.v >= 2018)) at += 4; const d = b.subarray(at, at + size), r = new Bits(d, c.v, c.text);
    if (c.v >= 2007) { const bits = r.RL(); strings(r, bits); } if (c.v >= 2004) { r.BS(); r.RC(); r.RC(); r.B(); }
    while (r.end - r.p > 20 && out.length < 5000) { const n = r.BS(); r.BS(); r.T(); r.T(); const name = r.T(); r.B(); const kind = r.BS(); if (c.v >= 2004) { r.BL(); r.BS(); r.BS(); r.BL(); r.BL(); } if (n < 500) break; out[n - 500] = { name: name.toUpperCase(), entity: kind === 0x1f2 }; }
  } catch { /* what was read is kept */ }
  return out;
}
/** From 2007 on the words of an object stand together before a mark at its end. */
export function strings(r: Bits, end: number) {
  const s = new Bits(r.b, r.v, r.text, end - 1, end); r.end = Math.min(r.end, end); if (end < 1 || end > r.b.length * 8 || !s.B()) { s.p = s.end; r.s = s; return; }
  s.p = end - 17; let n = s.RS(), at = end - 17; if (n & 0x8000) { s.p = end - 33; n = (n & 0x7fff) + s.RS() * 0x8000; at = end - 33; } if (at - n < 0) { s.p = s.end; r.s = s; return; } s.p = at - n; s.end = at; r.s = s;
}
