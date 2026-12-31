// Readers for sewing machine files. All of them say the same few things (needle down, move, cut, next colour) in different bytes. Units are 0.1 mm, y down.
import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { expand } from './expand.ts';
import { hex, type Rgb } from './cloth.ts';
import { BROTHER, HUSCHART, JANOME, SEWCHART, SHVCHART, type Thread } from './threads.ts';

export const STITCH = 0, JUMP = 1, TRIM = 2, COLOR = 3, SEQUIN = 4;
const MAX = 4e6;
export class Pattern {
  op: number[] = []; xs: number[] = []; ys: number[] = []; x = 0; y = 0; threads: Thread[] = []; name = ''; hoop = ''; note = '';
  private seat = new Map<number, number>(); private at = 0; private used = false;
  private put(o: number) { if (this.op.length > MAX) throw new Error('This design is too large.'); this.op.push(o); this.xs.push(this.x); this.ys.push(this.y); }
  stitch(dx: number, dy: number) { this.x += dx; this.y += dy; this.used = true; this.put(STITCH); }
  jump(dx: number, dy: number) { this.x += dx; this.y += dy; this.put(JUMP); }
  to(x: number, y: number, o = STITCH) { this.x = x; this.y = y; if (o === STITCH) this.used = true; this.put(o); }
  trim() { this.put(TRIM); }
  sequin(dx: number, dy: number) { this.x += dx; this.y += dy; this.put(SEQUIN); }
  /** Next colour; with n, the thread on that needle, which may come back later. */
  color(n?: number) { if (n === undefined) { if (this.used) this.at++; } else { if (!this.seat.size && this.used) this.seat.set(-1, 0); if (!this.seat.has(n)) this.seat.set(n, this.seat.size); this.at = this.seat.get(n)!; } this.put(COLOR); this.xs[this.xs.length - 1] = this.at; }
  /** The thread at place i of the list. */
  paint(i: number) { this.at = i; this.put(COLOR); this.xs[this.xs.length - 1] = i; }
  get count() { let n = 0; for (const o of this.op) if (o === STITCH) n++; return n; }
}
const s8 = (v: number) => v << 24 >> 24;
const thread = (n: number): Thread => ({ c: [n >> 16 & 255, n >> 8 & 255, n & 255] });
const label = (b: Bytes) => { const m = /LA:([^\r\n\x1a]*)/.exec(ascii(b, 0, Math.min(b.length, 512))); return m ? m[1].trim() : ''; };

/* Tajima: 3 bytes, balanced ternary */
function tajima(b: Bytes, p: Pattern, at: number) {
  let good = 0, all = 0; for (let i = at + 2; i < b.length && all < 3000; i += 3, all++) if ((b[i] & 3) === 3) good++; if (!all || good < all * .9 - 2) throw new Error('not a stitch file');
  let sequins = false; const T = (v: number, a: number, c: number) => (v >> a & 1) - (v >> c & 1);
  for (let i = at; i + 2 < b.length; i += 3) {
    const a = b[i], c = b[i + 1], d = b[i + 2];
    const x = T(a, 0, 1) + 9 * T(a, 2, 3) + 3 * T(c, 0, 1) + 27 * T(c, 2, 3) + 81 * T(d, 2, 3), y = -(T(a, 7, 6) + 9 * T(a, 5, 4) + 3 * T(c, 7, 6) + 27 * T(c, 5, 4) + 81 * T(d, 5, 4));
    if ((d & 0xf3) === 0xf3) break; if ((d & 0xc3) === 0xc3) { if (x || y) p.jump(x, y); p.color(); } else if ((d & 0x43) === 0x43) { p.jump(x, y); sequins = !sequins; } else if ((d & 0x83) === 0x83) sequins ? p.sequin(x, y) : p.jump(x, y); else p.stitch(x, y);
  }
}
/* Two signed bytes, 0x80 announces a command: Melco, Janome, Elna and others */
function pairs(b: Bytes, p: Pattern, at: number, cmd: (c: number, i: number) => number) {
  for (let i = at; i + 1 < b.length;) { if (b[i] !== 0x80) { p.stitch(s8(b[i]), -s8(b[i + 1])); i += 2; } else { const n = cmd(b[i + 1], i + 2); if (n < 0) break; i += n; } }
}
const melco = (b: Bytes, p: Pattern, at: number) => pairs(b, p, at, (c, i) => {
  if (i + 1 >= b.length) return -1; const x = s8(b[i]), y = -s8(b[i + 1]);
  if (c === 0x80) p.trim(); else if (c === 2) p.stitch(x, y); else if (c === 4) p.jump(x, y); else if (c === 1) { p.color(); if (x || y) p.jump(x, y); } else return -1; return 4;
});
const janome = (b: Bytes, p: Pattern, at: number, stops: boolean[] = []) => { let n = 0; pairs(b, p, at, (c, i) => {
  if (i + 1 >= b.length) return -1; const x = s8(b[i]), y = -s8(b[i + 1]);
  if (c === 2 || c === 4) p.jump(x, y); else if (c === 1) { if (!stops[++n]) p.color(); if (x || y) p.jump(x, y); } else return -1; return 4;
}); };
/* Three bytes with a control byte of flags: x, y are lengths, the signs sit in the control byte */
interface Trio { c: number; x: number; y: number; sx: number; sy: number; up?: boolean }
function trios(b: Bytes, at: number, t: Trio, on: (ctrl: number, x: number, y: number) => boolean) { for (let i = at; i + 2 < b.length; i += 3) { const c = b[i + t.c], x = b[i + t.x], y = t.up ? b[i + t.y] : -b[i + t.y]; if (!on(c, c & t.sx ? -x : x, c & t.sy ? -y : y)) break; } }
const barudan = (b: Bytes, p: Pattern, at: number) => trios(b, at, { c: 0, x: 2, y: 1, sx: 0x20, sy: 0x40 }, (c, x, y) => {
  const k = c & 31; if (k <= 5) { if (k < 2 || x || y) k & 1 ? p.jump(x, y) : p.stitch(x, y); return true; } if (k >= 0x18) return false;
  if (k < 8) p.trim(); else if (k > 8) p.color(k - 8); if (x || y) p.jump(x, y); return true;
});

/* Brother */
function pecStitches(b: Bytes, p: Pattern, at: number) {
  let i = at; const n12 = (v: number) => (v & 0xfff) << 20 >> 20, n7 = (v: number) => v > 63 ? v - 128 : v;
  for (;;) {
    if (i + 1 >= b.length) break; let a = b[i++], c = b[i++]; if (a === 0xff && c === 0) break; if (a === 0xfe && c === 0xb0) { i++; p.color(); continue; }
    let x: number, y: number, jump = false, trim = false; if (a & 0x80) { trim = !!(a & 0x20); jump = !!(a & 0x10); x = n12(a << 8 | c); if (i >= b.length) break; c = b[i++]; } else x = n7(a);
    if (c & 0x80) { trim ||= !!(c & 0x20); jump ||= !!(c & 0x10); if (i >= b.length) break; y = n12(c << 8 | b[i++]); } else y = n7(c);
    if (trim) p.trim(); jump || trim ? p.jump(x, y) : p.stitch(x, y);
  }
}
function pec(b: Bytes, p: Pattern, at: number, own: Thread[]) {
  const r = new Reader(b, true, at + 3), name = r.str(16).trim(); if (name && !p.name) p.name = name; const n = (r.seek(at + 48).u8() + 1) & 255, idx = r.bytes(n);
  if (own.length >= n) p.threads = own; else { const seen = new Map<number, Thread>(), left = [...own]; p.threads = [...idx].map(i => { i %= 65; let t = seen.get(i); if (!t) seen.set(i, t = left.shift() ?? BROTHER[i]); return t; }); }
  pecStitches(b, p, at + 528);
}
function pes(b: Bytes, p: Pattern) {
  const v = +ascii(b, 4, 4), r = new Reader(b, true, 8), at = r.u32(), own: Thread[] = [], str = () => r.text(r.u8(), 'windows-1252');
  try { if (v >= 40) { r.skip(4); p.name = str(); str(); str(); str(); str();
    if (v >= 50) { if (v >= 90) { r.skip(14); p.hoop = str(); r.skip(v >= 100 ? 38 : 30); } else r.skip(v >= 80 ? 38 : v >= 60 ? 36 : 24); str(); r.skip(v >= 90 ? 34 : v >= 80 ? 26 : 24);
      if (!r.u16() && !r.u16() && !r.u16()) { const n = r.u16(); for (let i = 0; i < n && i < 500; i++) { const code = str(), c = r.u24(false); r.skip(5); const name = str(), brand = str(); str(); own.push({ c: [c >> 16, c >> 8 & 255, c & 255], name, code, brand }); } } } } } catch { own.length = 0; /* the stitches carry their own colours */ }
  pec(b, p, at, own);
}

/* Husqvarna Viking and Pfaff */
function hus(b: Bytes, p: Pattern, vip: boolean) {
  const r = new Reader(b, true, 4), n = r.u32(), k = r.u32(); if (n > MAX || k > 1000) throw new Error('damaged'); r.skip(8); const at = [r.u32(), r.u32(), r.u32()]; r.skip(10);
  if (vip) { r.skip(4); const raw = r.bytes(k * 4), out = new Uint8Array(k * 4); let prev = 0; for (let i = 0; i < out.length; i++) { out[i] = raw[i] ^ VIP[i % VIP.length] ^ prev; prev = raw[i]; } p.threads = Array.from({ length: k }, (_, i) => ({ c: [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]] as Rgb })); }
  else p.threads = Array.from({ length: k }, () => HUSCHART[r.u16()] ?? HUSCHART[0]);
  if (!(at[0] < at[1] && at[1] < at[2] && at[2] < b.length)) throw new Error('damaged'); const c = expand(b.subarray(at[0], at[1]), n), x = expand(b.subarray(at[1], at[2]), n), y = expand(b.subarray(at[2]), n), m = Math.min(c.length, x.length, y.length);
  for (let i = 0; i < m; i++) { const dx = s8(x[i]), dy = -s8(y[i]); if (c[i] === 0x80) p.stitch(dx, dy); else if (c[i] === 0x81) p.jump(dx, dy); else if (c[i] === 0x84) { p.color(); if (dx || dy) p.jump(dx, dy); } else if (c[i] === 0x88) { p.trim(); if (dx || dy) p.jump(dx, dy); } else break; }
}
// The table that scrambles colours in VIP files, as published by the libembroidery project (zlib licence).
const VIP = Uint8Array.from('2e82e46f38a9dcc67bb628acfdaa8a4e762ef0e4251b8a684e92b9b495f03eeff74024183931bbe153a81fb13a07fbcbe60081500e40e12c73500d91d60a5dd68bb862ae4700535ab780aa28f75d705e2c0b98e3a0986047899b82fb40c9b4000e686a1e0985c05381d19889afe8854fe3698903a12e8fcfed919f581ed6843c0927bdf4c390c0511b2b63bcb93d404d626fe08cf55d08fd3d5036d7c9c943e42dcb95b6f40deac2fd663f5ebd69062a0319472bdf38ea4f804995b2d6f99a75f4d89b1db0a469dba921796fd8de33fe9f04e59a6b9b7383627cb96676f25bc95efc74aa6cf1cd93cee98053033b974b3976c2c156cb70fd3b3e5257815d568d5190d476d7d516026df24de10e964fa13aa0605964041ae467b6ed3f7420551ffb23929153c865ab9d51d673de01b180b7c0d6801c2e3c8363eebc3325e20e7a67de3f7114499c92930d269a0edaed6fa4890c1bf0a1dfe19e3c0478e4ab6dff9cafcac788179ce5b7336ddced8f6c181d7106b1c5e2cf137781c5b70a140a6b4026a088d1626ab35012b99bb5839b37'.match(/../g)!, h => parseInt(h, 16));
function vp3(b: Bytes, p: Pattern) {
  const r = new Reader(b, false, 6), skip = () => { r.skip(r.u16()); }; skip(); r.skip(7); skip(); r.skip(32); const cx = r.i32() / 100, cy = -r.i32() / 100; r.skip(27); skip(); r.skip(24); skip(); const n = r.u16(), str = () => { const l = r.u16(); return r.text(l); };
  for (let i = 0; i < n; i++) {
    r.skip(3); const len = r.u32(), end = r.pos + len, x0 = r.i32() / 100, y0 = -r.i32() / 100; if (i) p.color(); p.to(x0 + cx, y0 + cy, JUMP);
    const k = r.u8(); r.skip(1); let c = 0; for (let j = 0; j < k; j++) { c = r.u24(); r.skip(3); } r.skip(2); const code = str(), name = str(), brand = str(); p.threads.push({ ...thread(c), code, name, brand });
    r.skip(18); const e = Math.min(end, b.length); let q = r.pos; while (q + 1 < e) { const x = b[q], y = b[q + 1]; q += 2; if (x !== 0x80) p.stitch(s8(x), s8(y)); else if (y === 1 && q + 5 < e) { r.seek(q); p.stitch(r.i16(), r.i16()); q += 6; } else if (y === 3) p.trim(); }
    if (end >= b.length || end <= r.pos - 1 && i + 1 < n) break; r.seek(end);
  }
}
function shv(b: Bytes, p: Pattern) {
  const r = new Reader(b, false, 0x56); p.name = r.text(r.u8()); const w = r.u8(), h = r.u8(); r.skip(4 + Math.ceil(h / 2) * w); const n = r.u8(); r.skip(18); const many: number[] = []; for (let i = 0; i < n; i++) { many.push(r.u32()); p.threads.push(SHVCHART[r.u8() % SHVCHART.length]); r.skip(9); }
  let k = 0, since = 0, jump = false; while (r.left > 1) { const x = r.u8(), y = r.u8(); if (since >= (many[k] ?? Infinity)) { p.color(); since = 0; k++; } since++; if (x === 0x80) { if (y === 3) continue; if (y === 2) { jump = false; continue; } if (y === 1) { since += 2; if (r.left < 4) break; p.jump(r.i16(), r.i16()); jump = true; continue; } } jump ? p.jump(s8(x), s8(y)) : p.stitch(s8(x), s8(y)); }
}

/* Singer */
function xxx(b: Bytes, p: Pattern) {
  const n = new Reader(b, true, 0x27).u16(), v = new DataView(b.buffer, b.byteOffset, b.length); let i = 0x100;
  while (i + 1 < b.length) { const a = b[i];
    if (a === 0x7d || a === 0x7e) { if (i + 5 > b.length) break; const x = v.getInt16(i + 1, true), y = -v.getInt16(i + 3, true); a === 0x7d ? p.stitch(x, y) : p.jump(x, y); i += 5; continue; }
    if (a !== 0x7f) { p.stitch(s8(a), -s8(b[i + 1])); i += 2; continue; }
    const c = b[i + 1], x = s8(b[i + 2]), y = -s8(b[i + 3]); i += 4; if (c === 1) p.jump(x, y); else if (c === 3) { p.trim(); if (x || y) p.jump(x, y); } else if (c === 8 || (c >= 0x0a && c <= 0x17) || c === 9) p.color(); else break; }
  i += 2; for (let k = 0; k < n && i + 4 <= b.length; k++, i += 4) p.threads.push(thread(v.getUint32(i, false) & 0xffffff)); if (p.threads.every(t => !(t.c[0] | t.c[1] | t.c[2]))) p.threads = [];
}
/* Pfaff on the PC: absolute 24-bit positions with a fraction byte, sixths of a millimetre */
function pcs(b: Bytes, p: Pattern) {
  const r = new Reader(b, true, 2), n = r.u16(); if (n > 256) throw new Error('damaged'); for (let i = 0; i < n; i++) { p.threads.push(thread(r.u24(false))); r.skip(1); } const total = r.u16(); if (!total) throw new Error('This design has no stitches.');
  while (r.left >= 9) { const i = r.i32(), j = r.i32(), c = r.u8(), x = i / 153.6, y = -j / 153.6; if (!c) { if (!i && !j && r.left < 9) break; p.to(x, y); } else if (c & 1) p.paint(i >> 24 ? 0 : (i & 255)); else if (c & 4) p.to(x, y, JUMP); else break; }
}
const PCM = '000000 000080 0000ff 008080 00ffff 800080 ff00ff 800000 ff0000 008000 00ff00 808000 ffff00 808080 c0c0c0 ffffff'.split(' ');
function pcm(b: Bytes, p: Pattern) {
  const r = new Reader(b, false, 2), n = r.u16(); if (n > 256) throw new Error('damaged'); r.skip(n * 2 + 2); p.threads = PCM.map(h => ({ c: hex(h) }));
  while (r.left >= 9) { const i = r.i32(), j = r.i32(), c = r.u8(), x = i / 153.6, y = -j / 153.6; if (!c) { if (!i && !j && r.left < 9) break; p.to(x, y); } else if (c & 1) p.paint(i & 15); else if (c & 4) p.to(x, y, JUMP); else break; }
}

/* Factory machines */
function ksm(b: Bytes, p: Pattern) {
  let cut = false, long = false; trios(b, 0x200, { c: 2, x: 1, y: 0, sx: 0x40, sy: 0x20 }, (c, x, y) => { const k = c & 31, moved = x || y;
    if (k === 0x17) long = true; if (moved) { if (k === 0x18 || k === 0x19) { p.stitch(x, y); } else long || cut ? p.jump(x, y) : p.stitch(x, y); }
    if (k === 0x18 || k === 0x19) { long = cut = false; } else if (k === 7 || k === 0x13) { p.trim(); cut = true; } else if ((k >= 0x0b && k <= 0x12) || k === 0x1d || k === 0x1e) { p.color(k > 0x12 ? k - 0x16 : k - 0x0a); cut = true; } else if (k === 8) return false; return true; });
}
function bro(b: Bytes, p: Pattern) {
  p.name = new Reader(b, true, 3).text(8); const v = new DataView(b.buffer, b.byteOffset, b.length); let i = 0x100, first = true;
  while (i + 1 < b.length) { if (b[i] !== 0x80) { p.stitch(s8(b[i]), -s8(b[i + 1])); i += 2; continue; } const c = b[i + 2]; i += 3; if (c === 0) continue; if (c === 2 || c === 0xe0 || i + 4 > b.length) break; const x = v.getInt16(i, true), y = -v.getInt16(i + 2, true); i += 4;
    if (c === 0x7e) p.jump(x, y); else if (c === 3) first ? p.jump(x, y) : p.stitch(x, y); else if (c > 0xe0 && c < 0xf0) { p.color(c - 0xe0); p.jump(x, y); } else break; first = false; }
}
function emd(b: Bytes, p: Pattern) { pairs(b, p, 0x30, (c, i) => { if (c === 0x80) { if (i + 1 >= b.length) return -1; p.jump(s8(b[i]), -s8(b[i + 1])); return 4; } if (c === 0x2a) p.color(); else if (c === 0xad || c === 0x90) p.trim(); else if (c !== 0x7d) return -1; return 2; }); }
function tbf(b: Bytes, p: Pattern) {
  p.name = ascii(b, 0x83, 16).trim(); const order = b.subarray(0x10a, 0x20a), all: Thread[] = []; for (let i = 0x20e; b[i] === 0x45 && i + 4 < 0x600; i += 5) all.push(thread(b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3])); let k = 0; const used: Thread[] = [], seat = new Map<number, number>();
  const next = (n: number) => { if (!seat.has(n)) { seat.set(n, used.length); used.push(all[n - 1] ?? { c: [90, 90, 90] }); } p.color(n); };
  trios(b, 0x600, { c: 2, x: 0, y: 1, sx: 0, sy: 0 }, (c, x, y) => { const dx = s8(x), dy = -s8(-y); if (c === 0x80) p.stitch(dx, dy); else if (c === 0x81) { const n = order[k++]; if (n) next(n); } else if (c === 0x90) dx || dy ? p.jump(dx, dy) : p.trim(); else if (c === 0x86) p.trim(); else if (c !== 0x40) return false; return true; }); p.threads = used;
}
function zsk(b: Bytes, p: Pattern) {
  let i = 0; const list = new Map<number, Thread>(); while (b[i] === 0xf0 && i + 3 < b.length) { const n = b[i + 1] << 8 | b[i + 2]; if (b[i + 3] === 2 && n > 20) list.set(b[i + 5], { ...thread(b[i + 6] << 16 | b[i + 7] << 8 | b[i + 8]), name: ascii(b, i + 9, 14).trim() }); if (i === 0) p.name = /[\x21-\x7e][\x20-\x7e]*/.exec(ascii(b, 5, 40).trim())?.[0] ?? ''; i += 3 + n; }
  if (!i) throw new Error('not a ZSK file'); const seen: Thread[] = [list.get(1) ?? { c: [90, 90, 90] }], seat = new Set([1]); p.color(1);
  trios(b, i, { c: 0, x: 1, y: 2, sx: 8, sy: 4 }, (c, x, y) => { const k = c & ~0x0c; if (!k) p.stitch(x, y); else if (k & 0x20) { if (Math.abs(x) === 255) return false; const n = Math.abs(y); if (!x && n) { if (!seat.has(n)) { seat.add(n); seen.push(list.get(n) ?? { c: [90, 90, 90] }); } p.color(n); } else p.trim(); } else if (k & 2) p.jump(x, y); else return false; return true; }); p.threads = list.size ? seen : [];
}

/* Quilting: whole-cloth lines drawn by a longarm machine */
function qli(b: Bytes, p: Pattern) { let pen = false; for (const m of ascii(b).matchAll(/^(VS|VP|VE|VM|VU|VJ)\s*(-?\d+)?,?\s*(-?\d+)?/gm)) { if (m[1] === 'VE') pen = false; else if (m[2] !== undefined && m[3] !== undefined) { p.to(+m[2] * .254, -m[3] * .254, pen || m[1] === 'VS' ? STITCH : JUMP); pen = true; } } }

export async function readStitches(id: string, b: Bytes): Promise<Pattern> {
  const p = new Pattern(), r = new Reader(b);
  switch (id) {
    case 'dst': tajima(b, p, 512); p.name = label(b); for (const m of ascii(b, 0, 512).matchAll(/TC:\s*#?([\da-f]{6})\s*,([^,\r]*),([^,\r]*)/gi)) p.threads.push({ c: hex(m[1]), name: m[2].trim(), code: m[3].trim() }); break;
    case 'tap': tajima(b, p, 0); break;
    case 'exp': melco(b, p, 0); break;
    case 'stx': melco(b, p, r.seek(20).u32()); break;
    case 'pes': b[1] === 0x50 && b[3] === 0x43 ? pec(b, p, 8, []) : pes(b, p); break;
    case 'pec': pec(b, p, 8, []); break;
    case 'jef': { const at = r.u32(); r.seek(24); const n = r.u32(); if (n > 500) throw new Error('damaged'); r.seek(116); const idx = Array.from({ length: n }, () => Math.abs(r.i32())); p.threads = idx.filter(i => i).map(i => JANOME[i % JANOME.length]); janome(b, p, at, idx.map(i => !i)); break; }
    case 'sew': { const n = r.u16(); if (n > 500) throw new Error('damaged'); for (let i = 0; i < n; i++) p.threads.push(SEWCHART[r.u16() % SEWCHART.length]); janome(b, p, 0x1d78); break; }
    case 'hus': hus(b, p, false); break;
    case 'vip': hus(b, p, true); break;
    case 'vp3': vp3(b, p); break;
    case 'shv': shv(b, p); break;
    case 'xxx': xxx(b, p); break;
    case 'pcs': case 'pcd': case 'pcq': pcs(b, p); break;
    case 'pcm': pcm(b, p); break;
    case 'dsb': p.name = label(b); barudan(b, p, 512); break;
    case 'u01': barudan(b, p, 256); break;
    case 'dsz': p.name = label(b); trios(b, 512, { c: 2, x: 1, y: 0, sx: 0x40, sy: 0x20 }, (c, x, y) => { const k = c & 31; if (!k) p.stitch(x, y); else if (k === 1) p.jump(x, y); else if (c === 0x9b) p.trim(); else if (c >= 0x83 && c <= 0x9a) p.color(c - 0x83 >> 1); else if (c !== 0x82) return false; return true; }); break;
    case 'ksm': ksm(b, p); break;
    case '10o': trios(b, 0, { c: 0, x: 2, y: 1, sx: 0x20, sy: 0x40 }, (c, x, y) => { const k = c & 31; if (!k) p.stitch(x, y); else if (k === 0x10) p.jump(x, y); else if (c === 0x85) p.color(); else if (c === 0x81) p.trim(); else return c === 0x8a || c === 0x82; return true; }); break;
    case 'toyota-101': for (let i = 0; i + 3 < b.length; i += 4) { const c = b[i], m = (v: number) => v > 128 ? 128 - v : v, x = m(b[i + 2]), y = -m(b[i + 3]); if (c === 0x1f) break; const k = c & 15; if (k === 1) p.stitch(x, y); else if (k === 3) p.jump(x, y); else if (k === 2) p.trim(); else if (k === 4) p.color(); else break; } break;
    case 'inb': trios(b, 0x2000, { c: 2, x: 0, y: 1, sx: 0x40, sy: 0x20 }, (c, x, y) => { const k = c & 15; if (!k) p.stitch(x, y); else if (k === 1) { p.color(); if (x || y) p.jump(x, y); } else if (k === 2) p.jump(x, y); else return false; return true; }); break;
    case 'sunstar': trios(b, 0xa0, { c: 2, x: 0, y: 1, sx: 0x40, sy: 0x10, up: true }, (c, x, y) => { const k = c & 0x0f; if (k === 0) p.stitch(x, y); else if (k === 2) p.jump(x, y); else if (k === 1) p.color(); else return false; return true; }); break;
    case 'bro': bro(b, p); break;
    case 'elna': emd(b, p); break;
    case 'tbf': tbf(b, p); break;
    case 'zsk': zsk(b, p); break;
    case 'qli': qli(b, p); break;
    default: throw new Error(`no reader for ${id}`);
  }
  return p;
}
