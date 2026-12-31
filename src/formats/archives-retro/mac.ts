import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, crc16, crc32, crcHigh, gather, Huff, inner, macDate, macName, Msb, Out, slice, starts, sure, UNKNOWN, type Item } from './kit.ts';
import { rle90 } from './lzw.ts';
import { tree, unsit } from './sit.ts';

/** Mac files have two halves. The second one, with icons and sounds and code, is listed beside the first. */
type Add = (it: Item) => void;
const both = (add: Add, it: Omit<Item, 'get'>, dataSize: number, data: Item['get'], resSize: number, res: Item['get']) => { if (dataSize || !resSize) add({ ...it, size: dataSize, get: dataSize ? data : () => new Uint8Array() }); if (resSize) add({ ...it, path: it.path + '.rsrc', size: resSize, get: res }); };
/** Newer programs write UTF-8, older ones the Mac's own letters. */
const eitherName = (b: Bytes) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/\//g, ':'); } catch { return part(b); } };
const part = (b: Bytes) => macName(b).replace(/\//g, ':');

export const sit = (b: Bytes, at = 0) => gather(add => {
  const total = Math.min(b.length - at, new Reader(b, false, at + 6).u32() || Infinity), dirs: string[] = []; let p = at + 22;
  while (p + 112 <= at + total) {
    const h = b.subarray(p, p + 112), r = new Reader(h, false); if (crc16(h.subarray(0, 110)) !== r.seek(110).u16()) bad(); const rm = h[0], dm = h[1], name = part(h.subarray(3, 3 + Math.min(63, h[2]))), date = macDate(r.seek(80).u32()), rs = r.u32(), ds = r.u32(), rp = r.u32(), dp = r.u32(), rc = r.u16(), dc = r.u16(); p += 112;
    const kind = (rm & ~0x90) === 32 || (dm & ~0x90) === 32 ? 1 : (rm & ~0x90) === 33 || (dm & ~0x90) === 33 ? 2 : 0; if (kind === 2) { dirs.pop(); continue; } const path = [...dirs, name].join('/'); if (kind) { dirs.push(name); add({ path, dir: true, date }); continue; }
    const q = p; p += rp + dp; const un = (m: number, from: number, n: number, size: number, crc: number) => () => { const o = unsit(m & 15, slice(b, from, n), size); return sure(o, crc16(o) === crc); };
    both(add, { path, date, encrypted: !!((rm | dm) & 16) }, ds, un(dm, q + rp, dp, ds, dc), rs, un(rm, q, rp, rs, rc));
  }
});
export const sit5 = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, false, at + 82); if (r.u8() !== 5) bad(); const plain = r.u8() & 16; r.skip(4); const off = () => plain ? r.u32() : (r.u32() ^ 0xa5a5a5a5) >>> 0, first = off(); let left = r.u16(); const dirs = new Map<number, string>(); r.seek(at + first);
  for (let i = 0; i < left && r.left > 48; i++) {
    const p = r.pos; if (r.u32() !== 0xa5a5a5a5) bad(); const ver = r.u8(); r.skip(1); const end = p + r.u16(); r.skip(1); const fl = r.u8(); r.skip(4); const date = macDate(r.u32()); r.skip(4); const next = r.u32(), up = off(), nl = r.u16(); r.skip(2); const ds = r.u32(), dp = r.u32(), dc = r.u16(); r.skip(2); const dir = !!(fl & 64); let dm = 0, kids = 0; if (dir) kids = r.u16(); else { dm = r.u8(); r.skip(r.u8()); }
    const name = part(r.bytes(nl)); if (dir && !nl) { if (next) r.seek(at + next); left++; if (left > 1e6 || next && at + next <= p) bad(); continue; } const path = (dirs.has(up) ? dirs.get(up) + '/' : '') + name; r.seek(end); const res = r.u16() & 1; r.skip(ver === 1 ? 34 : 30); let rs = 0, rp = 0, rc = 0, rm = 0; if (res) { rs = r.u32(); rp = r.u32(); rc = r.u16(); r.skip(2); rm = r.u8(); r.skip(r.u8()); }
    if (dir) { dirs.set(p - at, path); left += kids; add({ path, dir: true, date }); if (ds && ds !== 0xffffffff) r.seek(at + ds); continue; }
    const q = r.pos; r.skip(rp + dp); const un = (m: number, from: number, n: number, size: number, crc: number) => async () => { const d = slice(b, from, n), o = !size ? new Uint8Array() : (m & 15) === 14 ? await inflate(d, 'deflate-raw') : unsit(m & 15, d, size); return sure(o, (m & 15) === 15 || crc16(o) === crc); };
    both(add, { path, date, encrypted: !!(fl & 32) }, ds, un(dm, q + rp, dp, ds, dc), rs, un(rm, q, rp, rs, rc));
  }
});

/* Compact Pro */
function cptUnpack(b: Bytes, size: number, lzh: boolean) {
  if (!size) return new Uint8Array(); let d = b;
  if (lzh) {
    const r = new Msb(b), o = new Out(), code = (n: number) => { const len = new Uint8Array(Math.max(n, 512)), k = r.bits(8); if (k * 2 > n) bad(); for (let i = 0; i < k; i++) { const v = r.bits(8); len[i * 2] = v >> 4; len[i * 2 + 1] = v & 15; } return new Huff(len.subarray(0, n)); };
    while (r.pos < b.length) { const a = code(256), l = code(64), f = code(128), from = r.pos; for (let n = 0; n < 0x1fff0;) { if (r.pos >= b.length && !r.n) break; if (r.bit()) { if (r.pos >= b.length && o.n > size * 2) break; o.put(a.read(r)); n += 2; } else { const k = l.read(r), q = f.read(r) << 6 | r.bits(6); if (!q) break; o.copy(q, k); n += 3; } if (r.pos > b.length) break; } r.align(); r.pos += r.pos - from & 1 ? 3 : 2; }
    d = o.done();
  }
  const o = new Out(size); let last = 0, half = false; const put = (v: number) => { if (o.n < size) o.put(v); };
  for (let i = 0; i < d.length && o.n < size;) { let c = half ? 0x81 : d[i++]; half = false; if (c !== 0x81) { put(last = c); continue; } c = d[i++]; if (c === 0x82) { const n = d[i++]; if (n) o.run(last, n - 1); else { put(0x81); put(last = 0x82); } } else if (c === 0x81) { put(last = 0x81); half = true; } else { put(0x81); if (c !== undefined) put(last = c); } }
  return o.done(size);
}
export const compact = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, false, at + 4); r.seek(at + r.u32()); r.skip(4); const n = r.u16(); r.skip(r.u8());
  const walk = (n: number, dir: string, deep: number) => {
    for (let i = 0; i < n; i++) {
      const l = r.u8(), name = part(r.bytes(l & 127)), path = dir + name; if (l & 128) { const k = r.u16(); if (deep > 60) bad(); add({ path, dir: true }); walk(k, path + '/', deep + 1); i += k; continue; }
      r.skip(1); const off = r.u32(); r.skip(12); const date = macDate(r.u32()); r.skip(2); const crc = r.u32(), fl = r.u16(), rs = r.u32(), ds = r.u32(), rp = r.u32(), dp = r.u32(); let res: Uint8Array, data: Uint8Array;
      const run = () => { if (!data) { const x = cptUnpack(slice(b, at + off, rp), rs, !!(fl & 2)), y = cptUnpack(slice(b, at + off + rp, dp), ds, !!(fl & 4)); if ((~crc32(y, crc32(x)) >>> 0) !== crc) bad(); res = x; data = y; } }; both(add, { path, date, encrypted: !!(fl & 1) }, ds, () => (run(), data), rs, () => (run(), res));
    }
  };
  walk(n, '', 0);
});

/* PackIt */
export const packit = (b: Bytes) => gather(add => {
  let p = 0; while (starts(b, 'PMa', p)) {
    const m = b[p + 3]; p += 4; let get: (n: number) => Uint8Array; if (m === 0x67) get = n => { const s = slice(b, p, n); p += n; return s; }; else if (m === 0x34) { const r = new Msb(b, p), t = tree(r); get = n => { const o = new Out(n); for (let i = 0; i < n; i++) o.put(t()); p = r.pos; if (r.pos > b.length + 1) bad(); return o.done(); }; } else return bad(m > 0x34 ? 'This file is locked with a password.' : UNKNOWN);
    const h = get(94), r = new Reader(h, false, 72); r.skip(4); const ds = r.u32(), rs = r.u32(); r.skip(4); const date = macDate(r.u32()); if (crcHigh(h.subarray(0, 92)) !== r.u16() || ds + rs > 1 << 28) bad(); const x = get(ds + rs), c = get(2); if (crcHigh(x) !== (c[0] << 8 | c[1])) bad();
    both(add, { path: part(h.subarray(1, 1 + Math.min(63, h[0]))), date }, ds, () => x.slice(0, ds), rs, () => x.slice(ds));
  }
});

/** One Mac file wrapped for travel. type and maker are the four letters that told the Mac which program to use. */
export interface Fork { name: string; type: string; maker: string; data: Bytes; res: Bytes; date?: number }
export const forks = (f: Fork): Item[] => { const out: Item[] = []; both(it => out.push(it), { path: f.name, date: f.date }, f.data.length, () => f.data.slice(), f.res.length, () => f.res.slice()); return out; };
export function isBinary(b: Bytes) {
  if (b.length < 128 || b[0] || !b[1] || b[1] > 63 || b[74] || b[82]) return false; for (let i = 2; i < 2 + b[1]; i++) if (b[i] < 32) return false; for (let i = 65; i < 73; i++) if (b[i] < 32 && b[i]) return false; const v = new DataView(b.buffer, b.byteOffset, 128), d = v.getUint32(83), r = v.getUint32(87); if (d > 0x7fffffff || r > 0x7fffffff || !(d + r)) return false;
  if (crcHigh(b.subarray(0, 124)) === v.getUint16(124) && v.getUint16(124)) return true; for (let i = 101; i < 126; i++) if (b[i]) return false; return true;
}
export function macbinary(b: Bytes): Fork {
  if (!isBinary(b)) bad(); const r = new Reader(b, false, 65), type = r.str(4), maker = r.str(4), ds = r.seek(83).u32(), rs = r.u32(); r.skip(4); const date = macDate(r.u32()), more = r.seek(120).u16(), up = (n: number) => Math.ceil(n / 128) * 128, at = 128 + up(more < 32768 ? more : 0); if (at + ds > b.length) bad();
  return { name: part(b.subarray(2, 2 + b[1])), type, maker, date, data: slice(b, at, ds), res: b.subarray(at + up(ds), Math.min(b.length, at + up(ds) + rs)) };
}
const SIX = '!"#$%&\'()*+,-012345689@ABCDEFGHIJKLMNPQRSTUVXYZ[`abcdefhijklmpqr';
export function binhex(b: Bytes): Fork {
  const s = new TextDecoder('latin1').decode(b); let i = s.search(/\(This file must be converted/); i = s.indexOf(':', i < 0 ? 0 : i + 40); if (i < 0) bad(); const o = new Out(); let v = 0, n = 0;
  for (i++; i < s.length && s[i] !== ':'; i++) { const c = SIX.indexOf(s[i]); if (c < 0) { if (s.charCodeAt(i) > 32) bad(); continue; } v = v << 6 | c; n += 6; if (n >= 8) { n -= 8; o.put(v >> n & 255); v &= (1 << n) - 1; } }
  const d = rle90(o.done()), r = new Reader(d, false), l = r.u8(), name = part(r.bytes(l)); r.skip(1); const type = r.str(4), maker = r.str(4); r.skip(2); const ds = r.u32(), rs = r.u32(); if (crcHigh(d.subarray(0, r.pos)) !== r.u16()) bad(); const data = r.bytes(ds); if (crcHigh(data) !== r.u16()) bad(); const res = r.bytes(rs); if (crcHigh(res) !== r.u16()) bad(); return { name, type, maker, data, res };
}
export function appleSingle(b: Bytes, outer: string): Fork {
  const r = new Reader(b, false), double = r.u32() === 0x51607, f: Fork = { name: inner(outer, double ? /^(\._|%)|\.adf$/gi : /\.as$/i), type: '', maker: '', data: new Uint8Array(), res: new Uint8Array() }; if (r.u32() > 0x20000) bad(); r.skip(16); const n = r.u16();
  for (let i = 0; i < n; i++) { const id = r.u32(), at = r.u32(), len = r.u32(), d = slice(b, at, len), x = new Reader(d, false); if (id === 1) f.data = d; else if (id === 2) f.res = d; else if (id === 3 && len) f.name = eitherName(d); else if (id === 9 && len >= 8) { f.type = x.str(4); f.maker = x.str(4); } else if (id === 8 && len >= 8) { x.skip(4); const t = x.i32(); if (t > -0x7fffffff) f.date = (t + 946684800) * 1000; } }
  return f;
}

/* ShrinkIt, from the Apple II */
function shkLzw(b: Bytes, size: number, two: boolean) {
  const o = new Out(Math.ceil(size / 4096) * 4096), pre = new Uint16Array(4096), ch = new Uint8Array(4096), st = new Uint8Array(4097); let p = two ? 0 : 2; p++; const mark = b[p++]; let free = 257, old = -1, last = 0, w = 9;
  const un = (at: number, want: number): [Uint8Array, number] => {
    const x = new Out(want); let bit = at * 8; while (x.n < want) { if (free + 1 >= 1 << w && w < 12) w++; if (bit + w > b.length * 8 + 24) bad(); const k = bit >> 3, c = ((b[k] | (b[k + 1] ?? 0) << 8 | (b[k + 2] ?? 0) << 16) >>> (bit & 7)) & (1 << w) - 1; bit += w; if (c === 256) { free = 257; old = -1; w = 9; continue; } if (old < 0) { if (c > 255) bad(); x.put(last = c); old = c; continue; }
      let n = 0, y = c; if (c >= free) { if (c > free) bad(); st[n++] = last; y = old; } while (y > 255) { if (n > 4095) bad(); st[n++] = ch[y]; y = pre[y]; } last = y; x.put(y); while (n) x.put(st[--n]); if (free < 4096) { pre[free] = old; ch[free++] = last; } old = c; }
    return [x.done(), Math.ceil(bit / 8)];
  };
  while (o.n < size) {
    let n = b[p] | b[p + 1] << 8, on, d: Uint8Array; p += 2; const from = p - 2; if (two) { on = n >> 15; n &= 0x1fff; } else on = b[p++]; if (n > 4096 || p >= b.length) bad();
    if (on) { let end = -1; if (two) { end = from + (b[p] | b[p + 1] << 8); p += 2; } else { free = 257; old = -1; w = 9; } const [x, q] = un(p, n); d = x; p = two ? Math.max(end, p) : q; if (two && end < p) bad(); } else { d = slice(b, p, n); p += n; free = 257; old = -1; w = 9; }
    if (n === 4096) for (const v of d) o.put(v); else { const to = o.n + 4096; for (let i = 0; i < d.length && o.n < to; i++) if (d[i] === mark) { o.run(d[i + 1], d[i + 2] + 1); i += 2; } else o.put(d[i]); if (o.n !== to) bad(); }
  }
  if (!two && crcHigh(o.done()) !== (b[0] | b[1] << 8)) bad(); return o.done().slice(0, size);
}
export const shrinkit = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, true, at + 8), n = r.u32(); r.seek(at + 48);
  for (let i = 0; i < n && r.left > 58; i++) {
    const p = r.pos; if (r.u32() !== 0xd846f54e) bad(); r.skip(2); const attr = r.u16(); r.skip(2); const threads = r.u32(); r.skip(2); const sep = String.fromCharCode(r.u8() & 127); r.skip(9); const extra = r.u32(), block = r.u16(), t = r.seek(p + 40).bytes(8), date = t[3] ? Date.UTC(1900 + t[3] + (t[3] < 40 ? 100 : 0), t[5], t[4] + 1, t[2], t[1], t[0]) : undefined; r.seek(p + attr - 2); let nm: Bytes = r.bytes(r.u16()); if (threads > 64) bad();
    const th = Array.from({ length: threads }, () => { const cls = r.u16(), how = r.u16(), kind = r.u16(), crc = r.u16(), size = r.u32(), packed = r.u32(); return { cls, how, kind, crc, size, packed, at: 0 }; }); for (const x of th) { x.at = r.pos; r.skip(x.packed); if (x.cls === 3 && !x.kind) nm = slice(b, x.at, Math.min(x.size, x.packed)); }
    let path = macName(nm.map(c => c & 127)); if (sep !== '/' && sep > ' ') path = path.replace(/\//g, '_').split(sep).join('/');
    for (const x of th) if (x.cls === 2) { const disk = x.kind === 1, size = disk && !x.size ? extra * block : disk && extra * (block || 512) > x.size && block > 16 ? extra * block : x.size; add({ path: path + (disk ? '.po' : x.kind === 2 ? '.rsrc' : ''), size, date, get: () => { const d = slice(b, x.at, x.packed); if (!size) return new Uint8Array(); return x.how === 0 ? d.slice(0, size) : x.how === 2 || x.how === 3 ? shkLzw(d, size, x.how === 3) : bad(UNKNOWN); } }); }
  }
});
/* Binary II: files in a row, each behind a page of facts */
export const binary2 = (b: Bytes) => gather(add => { let p = 0; for (;;) { if (b[p] !== 10 || b[p + 1] !== 71 || b[p + 2] !== 76 || b[p + 18] !== 2) { if (!p) bad(); break; } const size = b[p + 20] | b[p + 21] << 8 | b[p + 22] << 16, dir = b[p + 4] === 15, path = macName(b.subarray(p + 24, p + 24 + b[p + 23])), at = p + 128, d = b[p + 10] | b[p + 11] << 8, y = d >> 9; add({ path, dir, size: dir ? undefined : size, date: d ? Date.UTC(y < 40 ? 2000 + y : 1900 + y, (d >> 5 & 15) - 1, d & 31, b[p + 13] & 31, b[p + 12] & 63) : undefined, get: () => slice(b, at, size).slice() }); const more = b[p + 127]; p = at + (dir ? 0 : Math.ceil(size / 128) * 128); if (!more) break; } });

