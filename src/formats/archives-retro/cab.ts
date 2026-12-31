import type { Bytes, Opened } from '../../core/types.ts';
import { bad, dosDate, dosName, files, gather, Huff, inner, japanese, Msb, Out, slice, starts, UNKNOWN, until0 } from './kit.ts';
import type { Item } from './kit.ts';

const u16 = (b: Bytes, at: number) => b[at] | b[at + 1] << 8, u32 = (b: Bytes, at: number) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;

const EXTRA = Uint8Array.from({ length: 50 }, (_, i) => i < 4 ? 0 : Math.min(17, (i >> 1) - 1)), BASE: number[] = [0]; for (let i = 1; i < 50; i++) BASE.push(BASE[i - 1] + 2 ** EXTRA[i - 1]);
/** LZX as cabinets use it: one run of 32 KB frames. */
export function lzx(b: Bytes, size: number, window: number) {
  if (window < 15 || window > 21) bad(); let at = 0, buf = 0, n = 0, dry = 0; const o = new Out(size);
  const word = () => { if (at >= b.length && ++dry > 8) bad(); buf = (b[at] ?? 0) | (b[at + 1] ?? 0) << 8; at += 2; n = 16; };
  const r = { bit: () => { if (!n) word(); return buf >> --n & 1; }, bits: (k: number) => { let v = 0; while (k--) v = v << 1 | r.bit(); return v; } };
  const slots = [30, 32, 34, 36, 38, 42, 50][window - 15], ml = new Uint8Array(256 + slots * 8), ll = new Uint8Array(249); let main: Huff | undefined, len: Huff | undefined, near: Huff | undefined, r0 = 1, r1 = 1, r2 = 1, type = 0, left = 0, whole = 0; const e8 = r.bit() ? r.bits(16) * 65536 + r.bits(16) : 0;
  const read = (a: Uint8Array, i: number, to: number) => { const p = new Huff(Array.from({ length: 20 }, () => r.bits(4))); while (i < to) { let s = p.read(r), k = 1, v = 0; if (s === 17) k = r.bits(4) + 4; else if (s === 18) k = r.bits(5) + 20; else { if (s === 19) { k = r.bits(1) + 4; s = p.read(r); if (s > 16) bad(); } v = (a[i] + 17 - s) % 17; } if (i + k > to) bad(); a.fill(v, i, i += k); } };
  while (o.n < size) {
    const stop = Math.min(size, (Math.floor(o.n / 32768) + 1) * 32768);
    while (o.n < stop) {
      if (!left) {
        if (type === 3 && whole & 1) at++; type = r.bits(3); whole = left = r.bits(16) * 256 + r.bits(8); if (type < 1 || type > 3) bad();
        if (type === 3) { if (n === 0) word(); n = 0; r0 = u32(slice(b, at, 12), 0); r1 = u32(b, at + 4); r2 = u32(b, at + 8); at += 12; }
        else { if (type === 2) near = new Huff(Array.from({ length: 8 }, () => r.bits(3))); read(ml, 0, 256); read(ml, 256, ml.length); main = new Huff(ml); read(ll, 0, 249); len = new Huff(ll); }
      }
      if (type === 3) { const k = Math.min(left, stop - o.n); for (const c of slice(b, at, k)) o.put(c); at += k; left -= k; continue; }
      while (left > 0 && o.n < stop) {
        const s = main!.read(r); if (s < 256) { o.put(s); left--; continue; }
        let l = s - 256 & 7, d; const slot = s - 256 >> 3; if (l === 7) l += len!.read(r); l += 2;
        if (slot === 0) d = r0; else if (slot === 1) { d = r1; r1 = r0; r0 = d; } else if (slot === 2) { d = r2; r2 = r0; r0 = d; } else { const x = EXTRA[slot]; d = BASE[slot] - 2 + (type === 2 && x >= 3 ? r.bits(x - 3) * 8 + near!.read(r) : r.bits(x)); r2 = r1; r1 = r0; r0 = d; }
        if (!d || d > o.n) bad(); o.copy(d, l); left -= l;
      }
      if (left < 0) bad();
    }
    n = 0;
  }
  const a = o.done(size);
  if (e8) for (let f = 0; f < a.length && f < 32768 * 32768; f += 32768) { const end = Math.min(a.length, f + 32768) - 10; for (let i = f; i < end; i++) if (a[i] === 0xe8) { const v = u32(a, i + 1) | 0; if (v >= -i && v < e8) { const w = v >= 0 ? v - i : v + e8; a[i + 1] = w; a[i + 2] = w >> 8; a[i + 3] = w >> 16; a[i + 4] = w >> 24; } i += 4; } }
  return a;
}

class Model {
  sym: Uint16Array; f: Uint16Array; n: number; wait = 4;
  constructor(from: number, n: number) { this.n = n; this.sym = Uint16Array.from({ length: n + 1 }, (_, i) => from + i); this.f = Uint16Array.from({ length: n + 1 }, (_, i) => n - i); }
  age() {
    const { f, sym, n } = this; if (--this.wait) { for (let i = n; i--;) { f[i] >>= 1; if (f[i] <= f[i + 1]) f[i] = f[i + 1] + 1; } return; }
    this.wait = 50; for (let i = 0; i < n; i++) f[i] = f[i] - f[i + 1] + 1 >> 1; for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) if (f[i] < f[j]) { let t = f[i]; f[i] = f[j]; f[j] = t; t = sym[i]; sym[i] = sym[j]; sym[j] = t; } for (let i = n; i--;) f[i] += f[i + 1];
  }
}
const QX = Uint8Array.from({ length: 42 }, (_, i) => i < 2 ? 0 : (i >> 1) - 1), QB = [0]; for (let i = 1; i < 42; i++) QB.push(QB[i - 1] + 2 ** QX[i - 1]);
const QLX = Uint8Array.from({ length: 27 }, (_, i) => i < 6 || i === 26 ? 0 : i - 2 >> 2), QLB = [0]; for (let i = 1; i < 27; i++) QLB.push(QLB[i - 1] + 2 ** QLX[i - 1]);
export function quantum(blocks: { data: Bytes; size: number }[], size: number, window: number) {
  if (window < 10 || window > 21) bad(); const o = new Out(size), w = window * 2, lit = [0, 64, 128, 192].map(i => new Model(i, 64)), m3 = new Model(0, Math.min(w, 24)), m4 = new Model(0, Math.min(w, 36)), mv = new Model(0, w), ml = new Model(0, 27), pick = new Model(0, 7);
  for (const k of blocks) {
    const r = new Msb(k.data); let h = 0xffff, l = 0, c = r.bits(16); const end = o.n + k.size;
    const get = (m: Model) => {
      const { f, sym } = m, range = h - l + 1, v = Math.floor(((c - l + 1) * f[0] - 1) / range) & 0xffff; let i = 1; while (i < m.n && f[i] > v) i++; const s = sym[i - 1]; h = l + Math.floor(f[i - 1] * range / f[0]) - 1; l += Math.floor(f[i] * range / f[0]); for (let j = 0; j < i; j++) f[j] += 8; if (f[0] > 3800) m.age();
      for (;;) { if ((l ^ h) & 0x8000) { if (!(l & 0x4000) || h & 0x4000) break; c ^= 0x4000; l &= 0x3fff; h |= 0x4000; } l = l << 1 & 0xffff; h = (h << 1 | 1) & 0xffff; c = (c << 1 | r.bit()) & 0xffff; } return s;
    };
    const far = (m: Model) => { const s = get(m); return QB[s] + r.bits(QX[s]) + 1; };
    while (o.n < end) { const p = get(pick); if (p < 4) { o.put(get(lit[p])); continue; } let n = p - 1, d; if (p < 6) d = far(p === 4 ? m3 : m4); else { const s = get(ml); n = QLB[s] + r.bits(QLX[s]) + 5; d = far(mv); } if (o.n + n > end || d > o.n) bad(); o.copy(d, n); }
  }
  return o.done(size);
}
const check = (b: Bytes, seed: number) => { let v = seed, i = 0; for (; i + 4 <= b.length; i += 4) v ^= u32(b, i); let t = 0; for (; i < b.length; i++) t = t << 8 | b[i]; return (v ^ t) >>> 0; };

export async function cab(b: Bytes, at = 0): Promise<Opened> {
  const { inflateSync } = await import('fflate'); b = b.subarray(at); if (!starts(b, 'MSCF') || b.length < 36) bad();
  const flags = u16(b, 30), nd = u16(b, 26), nf = u16(b, 28); if (!nd && !nf || nd * 8 > b.length || nf * 16 > b.length) bad(); let p = 36, extraFolder = 0, extraData = 0; if (flags & 4) { p = 40 + u16(b, 36); extraFolder = b[38]; extraData = b[39]; }
  const skip = () => { const z = b.indexOf(0, p); if (z < 0) bad(); p = z + 1; }; if (flags & 1) { skip(); skip(); } if (flags & 2) { skip(); skip(); }
  const folders: { get: () => Uint8Array }[] = [], ways = new Set<string>();
  for (let i = 0; i < nd; i++, p += 8 + extraFolder) {
    const h = slice(b, p, 8), from = u32(h, 0), count = u16(h, 4), type = u16(h, 6); let done: Uint8Array | undefined; ways.add(['Stored', 'MSZIP', 'Quantum', 'LZX'][type & 15] ?? 'Unknown');
    folders.push({ get: () => {
      if (done) return done; const blocks: { data: Bytes; size: number }[] = []; let total = 0; for (let k = 0, q = from; k < count; k++) { const d = slice(b, q, 8), n = u16(d, 4), size = u16(d, 6), data = slice(b, q + 8 + extraData, n), sum = u32(d, 0); if (size > 32768 || sum && check(slice(b, q + 4, 4 + extraData), check(data, 0)) !== sum) bad(); blocks.push({ data, size }); total += size; q += 8 + extraData + n; }
      const way = type & 15, win = type >> 8 & 31; if (way === 2) return done = quantum(blocks, total, win); if (way > 3) return bad(UNKNOWN);
      if (way === 3) { const all = new Uint8Array(blocks.reduce((n, x) => n + x.data.length, 0)); let n = 0; for (const x of blocks) { all.set(x.data, n); n += x.data.length; } return done = lzx(all, total, win); }
      const out = new Uint8Array(total); let n = 0; for (const x of blocks) { if (!way) out.set(slice(x.data, 0, x.size), n); else { if (x.data[0] !== 67 || x.data[1] !== 75) bad(); const d = inflateSync(x.data.subarray(2), { dictionary: out.subarray(Math.max(0, n - 32768), n), out: new Uint8Array(x.size) }); if (d.length !== x.size) bad(); out.set(d, n); } n += x.size; } return done = out;
    } });
  }
  p = u32(b, 16); let split = 0;
  const items = gather(add => { for (let i = 0; i < nf; i++) {
    const h = slice(b, p, 16), size = u32(h, 0), from = u32(h, 4), dir = u16(h, 8); p += 16; const z = b.indexOf(0, p); if (z < 0) bad(); const raw = b.subarray(p, z), utf = u16(h, 14) & 128; p = z + 1; const f = folders[dir]; if (!f) split++;
    const name = utf ? dosName(raw) : japanese(raw) ?? new TextDecoder('windows-1252').decode(raw);
    add({ path: name, size, date: dosDate(u16(h, 10) << 16 | u16(h, 12)), get: () => f ? slice(f.get(), from, size) : bad('The rest of this file is in another cabinet of the set.') });
  } });
  const facts: Opened['facts'] = {}; if (ways.size) facts.Compression = [...ways].join(', '); if (split) facts['Parts elsewhere'] = split; return files(items, facts);
}

/** Files squeezed by COMPRESS.EXE for floppies: SZDD and KWAJ. */
const lzss = (b: Bytes, at: number, size: number, start: number) => { const o = new Out(size < 0 ? 1 << 28 : size), ring = new Uint8Array(4096).fill(32); let w = start; const put = (v: number) => { if (size < 0 || o.n < size) o.put(v); ring[w] = v; w = w + 1 & 4095; }; for (let f = 1; at < b.length && (size < 0 || o.n < size); f >>= 1) { if (f === 1) f = b[at++] | 256; if (f & 1) { if (at < b.length) put(b[at++]); } else { if (at + 1 >= b.length) break; const p = b[at] | (b[at + 1] & 0xf0) << 4, n = (b[at + 1] & 15) + 3; at += 2; for (let i = 0; i < n; i++) put(ring[p + i & 4095]); } } return o.done(size); };
export async function szdd(b: Bytes, name: string): Promise<Item> {
  if (starts(b, 'SZDD\x88\xf0\x27\x33') && b[8] === 65) { const size = u32(b, 10), last = b[9] > 32 && b[9] < 127 ? String.fromCharCode(b[9]) : ''; const short = name.split(/[\\/]/).pop()!; return { path: short.endsWith('_') ? short.slice(0, -1) + (/[a-z]/.test(short) ? last.toLowerCase() : last) : short, size, get: () => lzss(b, 14, size, 4080) }; }
  if (starts(b, 'SZ \x88\xf0\x27\x33\xd1')) { const size = u32(b, 8); return { path: inner(name, /[_$]$/), size, get: () => lzss(b, 12, size, 4078) }; }
  if (!starts(b, 'KWAJ\x88\xf0\x27\xd1')) bad(); const way = u16(b, 8), from = u16(b, 10), flags = u16(b, 12); let p = 14, size: number | undefined, base = '', ext = ''; if (from > b.length) bad();
  if (flags & 1) { size = u32(b, p); p += 4; } if (flags & 2) p += 2; if (flags & 4) p += 2 + u16(b, p); const text = (n: number) => { const t = until0(b.subarray(p, p + n)); p += Math.min(n, t.length + 1); return dosName(t); }; if (flags & 8) base = text(9); if (flags & 16) ext = text(4);
  const data = b.subarray(from); let out: Uint8Array;
  if (way === 0) out = data; else if (way === 1) out = data.map(c => ~c); else if (way === 2) out = lzss(data, 0, size ?? -1, 4078);
  else if (way === 4) { const { inflateSync } = await import('fflate'), o = new Out(size ?? 1 << 28); for (let q = 0; q + 4 < data.length;) { const n = u16(data, q); if (!n) break; if (data[q + 2] !== 67 || data[q + 3] !== 75) bad(); for (const c of inflateSync(slice(data, q + 4, n - 2), { dictionary: o.a.slice(Math.max(0, o.n - 32768), o.n) })) o.put(c); q += n + 2; } out = o.done(size ?? 0); }
  else return bad(UNKNOWN); if (size !== undefined && out.length < size) bad(); if (size !== undefined) out = out.subarray(0, size);
  return { path: base ? base + (ext ? '.' + ext : '') : inner(name, /[_$]$/), size: out.length, get: () => out };
}

/** The packing used by InstallShield 3 and many DOS installers. */
const BL = [11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8, 9, 7, 6, 7, 8, 7, 6, 55, 8, 23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5, 7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11, 8, 11, 9, 12, 8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27, 44, 253, 253, 253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45, 44, 173];
const grow = (r: number[]) => new Huff(r.flatMap(v => Array<number>((v >> 4) + 1).fill(v & 15))), LIT = grow(BL), LEN = grow([2, 35, 36, 53, 38, 23]), DIST = grow([2, 20, 53, 230, 247, 151, 248]), LB = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];
export function implode(b: Bytes, size = -1) {
  if (b[0] > 1 || b[1] < 4 || b[1] > 6) bad(); let at = 2, buf = 0, n = 0; const w = b[1], o = new Out(size < 0 ? 1 << 28 : size), bit = () => { if (!n) { if (at >= b.length + 4) bad(); buf = b[at++] ?? 0; n = 8; } n--; const v = buf & 1; buf >>= 1; return v; }, bits = (k: number) => { let v = 0; for (let i = 0; i < k; i++) v |= bit() << i; return v; }, inv = { bit: () => bit() ^ 1 };
  while (size < 0 || o.n < size) { if (!bit()) { o.put(b[0] ? LIT.read(inv) : bits(8)); continue; } const s = LEN.read(inv), l = LB[s] + bits(LX[s]); if (l === 519) break; const k = l === 2 ? 2 : w, d = (DIST.read(inv) << k) + bits(k) + 1; if (d > o.n) bad(); o.copy(d, l); }
  return o.done(size);
}
export function shieldZ(b: Bytes): Opened {
  if (u32(b, 0) !== 0x8c655d13 || b.length < 255) bad(); const nf = u16(b, 12), nd = u16(b, 49), dirs: string[] = []; if (nd > 4000 || !nf) bad(); let p = u32(b, 41);
  for (let i = 0; i < nd; i++) { const h = slice(b, p, 6); dirs.push(dosName(slice(b, p + 6, u16(h, 4)))); if (u16(h, 2) < 6) bad(); p += u16(h, 2); } p = u32(b, 51);
  return files(gather(add => { for (let i = 0; i < nf; i++) {
    const h = slice(b, p, 30), seg = u16(h, 23), size = u32(h, 3), packed = u32(h, 7), from = u32(h, 11), name = dosName(slice(b, p + 30, h[29])), dir = dirs[u16(h, 1)]; if (seg < 30 || dir === undefined) bad(); p += seg;
    add({ path: dir ? dir + '/' + name : name, size, date: dosDate((u16(h, 15) << 16 | u16(h, 17)) >>> 0), get: () => h[26] || from + packed > b.length ? bad('The rest of this file is on another disk of the set.') : h[25] & 16 ? slice(b, from, packed) : implode(slice(b, from, packed), size) });
  } }));
}
/** InstallShield 5 and later: names live in the header file, contents in the numbered volumes. */
export async function shieldCab(b: Bytes, name: string, near: (name: string) => Promise<Bytes | null>): Promise<Opened> {
  if (!starts(b, 'ISc(')) bad(); const base = name.replace(/\d*\.\w+$/, ''), volumes = new Map<number, Bytes | null>(), here = +(/(\d+)\.cab$/i.exec(name)?.[1] ?? 0); if (here) volumes.set(here, b);
  const volume = async (n: number) => { if (!volumes.has(n)) volumes.set(n, await near(`${base}${n}.cab`) ?? await near(`${base.toUpperCase()}${n}.CAB`)); return volumes.get(n) ?? (n < 2 && u32(b, 20) ? b : null); };
  if (!u32(b, 16)) b = await near(`${base}1.hdr`) ?? b; const v = u32(b, 4), top = v >>> 24, major = top === 1 ? v >> 12 & 15 : top === 2 || top === 4 ? Math.floor((v & 0xffff) / 100) : 0, at = u32(b, 12), size = u32(b, 16); if (!size) bad('This is one volume of an installer. Its list of files is in the matching header file.'); if (at + 0x30 > b.length) bad();
  const t = at + u32(b, at + 12), nd = u32(b, at + 28), nf = u32(b, at + 40), rec = u32(b, at + 44), wide = major >= 17; if (t >= b.length || nd > 1e5 || nf > 1e6) bad(); const { inflateSync } = await import('fflate');
  const text = (o: number) => { let e = t + o; if (wide) { while (e + 1 < b.length && (b[e] || b[e + 1])) e += 2; return new TextDecoder('utf-16le').decode(b.subarray(t + o, e)); } return new TextDecoder('windows-1252').decode(until0(b.subarray(e, e + 1024))); };
  return files(gather(add => { for (let i = 0; i < nf; i++) {
    let name, dir, flags, full, packed, from, vol = 1;
    if (major > 5) { const r = slice(b, t + rec + i * 0x57, 0x57); flags = u16(r, 0); full = u32(r, 2); packed = u32(r, 10); from = u32(r, 18); name = u32(r, 58); dir = u16(r, 62); vol = u16(r, 85); } else { const r = slice(b, t + u32(b, t + (nd + i) * 4), 42); name = u32(r, 0); dir = u16(r, 4); flags = u16(r, 8); full = u32(r, 10); packed = u32(r, 14); from = u32(r, 38); }
    if (flags & 8 || !name) continue; const d = dir < nd ? text(u32(b, t + dir * 4)) : ''; const n = flags & 4 ? packed : full;
    add({ path: (d ? d + '/' : '') + text(name), size: full, get: async () => {
      const v = await volume(vol); if (!v || flags & 1 || from + n > v.length) return bad('The contents are in another file of this installer.'); const x = slice(v, from, n).slice(); if (flags & 2) for (let k = 0; k < x.length; k++) { const c = x[k] ^ 0xd5; x[k] = (c >> 2 | c << 6) - k % 0x47; } if (!(flags & 4)) return x;
      const o = new Out(full); for (let p = 0; p + 2 < x.length && o.n < full;) { const k = u16(x, p); if (!k) bad(); for (const c of inflateSync(slice(x, p + 2, k))) o.put(c); p += k + 2; } return o.done(full);
    } });
  } }));
}
