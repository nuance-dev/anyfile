import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, crc16, crc32, crcHigh, dosDate, dosName, gather, inner, macName, Msb, Out, slice, sure, unixDate, UNKNOWN, until0, type Item } from './kit.ts';
import { larc, LH, lh1, lzh, type Shape } from './lzh.ts';
import { crushed, distilled, lzw, lzwHashed, rle90, squeeze } from './lzw.ts';

/* LHA and LArc */
const lhaName = (b: Bytes, os: string) => { if (b.every(c => c < 128)) return new TextDecoder().decode(b); for (const e of os === 'A' ? [] : ['utf-8', 'shift_jis']) try { return new TextDecoder(e, { fatal: true }).decode(b); } catch { /* next */ } return new TextDecoder('windows-1252').decode(b); };
export function unlha(m: string, d: Bytes, size: number) {
  if (/lh0|lz4|pm0/.test(m)) return slice(d, 0, size).slice(); if (m === 'lh1') return lh1(d, size); if (LH[m]) return lzh(d, size, LH[m]); if (m === 'lzs' || m === 'lz5') return larc(d, size, m === 'lz5'); return bad(UNKNOWN);
}
export const lha = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, true, at);
  while (r.left > 21 && b[r.pos]) {
    const p = r.pos, m = r.seek(p + 3).str(3), level = b[p + 20]; if (b[p + 2] !== 45 || b[p + 6] !== 45 || level > 3) bad(); r.seek(p + 7); let packed = r.u32(); const size = r.u32(), stamp = r.u32(); let date = level < 2 ? dosDate(stamp) : unixDate(stamp), name: Bytes = new Uint8Array(), dir: Bytes = name, os = ' ', next, crc;
    r.seek(p + 21); if (level < 2) { name = r.bytes(r.u8()); crc = r.u16(); next = p + 2 + b[p]; if (level) { os = String.fromCharCode(r.u8()); r.seek(next - 2); } else if (r.pos < next) os = String.fromCharCode(r.u8()); } else { crc = r.u16(); os = String.fromCharCode(r.u8()); next = level === 2 ? p + (b[p] | b[p + 1] << 8) : 0; if (level === 3) next = p + r.u32(); }
    const word = () => level === 3 ? r.u32() : r.u16();
    if (level) for (let n = word(); n; n = word()) { const w = level === 3 ? 4 : 2; if (n < w + 1) bad(); const t = r.u8(), x = r.bytes(n - 1 - w); if (t === 1) name = x; else if (t === 2) dir = x; else if (t === 0x54 && x.length > 3) date = unixDate(new Reader(x).u32()); else if (t === 0x41 && x.length > 15) date = new Reader(x).seek(8).u64() / 1e4 - 11644473600000; if (level === 1) packed -= n; }
    const data = level === 1 ? r.pos : next, end = data + packed; if (packed < 0 || data <= p) bad(); let path = lhaName(Uint8Array.from([...dir, ...(dir.length && dir[dir.length - 1] !== 255 ? [255] : []), ...name], c => c === 255 ? 47 : c), os).replace(/\\/g, '/'); if (os !== 'M' && os !== ' ') path = path.split('\0')[0]; else path = path.replace(/\0.*/, '');
    const isDir = m === 'lhd'; if (path || !isDir) add({ path, dir: isDir, size: isDir ? undefined : size, date, get: () => { const o = unlha(m, slice(b, data, packed), size); return sure(o, crc16(o) === crc); } }); r.seek(end);
  }
});

/* ARJ */
function fastest(b: Bytes, size: number) {
  const r = new Msb(b), o = new Out(size), num = (lo: number, hi: number) => { let w = lo, plus = 0; while (w < hi && r.bit()) plus += 1 << w++; return plus + r.bits(w); };
  while (o.n < size) { const n = num(0, 7); if (!n) o.put(r.bits(8)); else o.copy(num(9, 13) + 1, n + 2); } return o.done(size);
}
export const arj = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, true, at); let first = true;
  while (r.left > 4) {
    if (r.u16() !== 0xea60) bad(); const n = r.u16(); if (!n) break; const h = new Reader(r.bytes(n)), sum = r.u32(); if (crc32(h.b) !== sum) bad(); for (let x = r.u16(); x; x = r.u16()) r.skip(x + 4);
    if (first) { first = false; continue; } const hs = h.u8(); h.skip(2); const host = h.u8(), flags = h.u8(), method = h.u8(), type = h.u8(); h.skip(1); const stamp = h.u32(), date = host === 2 || host === 8 ? unixDate(stamp) : dosDate(stamp), packed = h.u32(), size = h.u32(), crc = h.u32(); h.seek(hs); const path = dosName(until0(h.b.subarray(hs))), data = r.pos; r.skip(packed); if (type > 3) continue;
    add({ path, dir: type === 3, size: type === 3 ? undefined : size, date, encrypted: !!(flags & 1), get: () => { const d = slice(b, data, packed), o = method === 0 ? d.slice() : method < 4 ? lzh(d, size, LH.arj) : method === 4 ? fastest(d, size) : bad(UNKNOWN); if (flags & 4) bad('This file goes on in the next part of the archive.'); return sure(o, crc32(o) === crc); } });
  }
});

/* Zoo */
export const zoo = (b: Bytes) => gather(add => {
  const r = new Reader(b, true, 24); let p = r.u32();
  for (let k = 0; p && k < 65536; k++) {
    if (r.seek(p).u32() !== 0xfdc4a7dc) bad(); const type = r.u8(), method = r.u8(), next = r.u32(), at = r.u32(), date = dosDate(r.u16() * 65536 + r.u16()), crc = r.u16(), size = r.u32(), packed = r.u32(); if (!next) break; r.skip(2); const gone = r.u8(); r.skip(7); let name = until0(r.bytes(13)), dir: Bytes = new Uint8Array();
    if (type === 2) { const v = r.u16(); if (v > 1) { r.skip(3); const n = r.u8(), d = r.u8(), l = until0(r.bytes(n)); if (n) name = l; dir = until0(r.bytes(d)); } }
    p = next; if (gone) continue; add({ path: (dir.length ? dosName(dir) + '/' : '') + dosName(name), size, date, get: () => { const d = slice(b, at, packed), o = method === 0 ? d.slice() : method === 1 ? lzw(d, new Out(size), { max: 13, first: 258, eof: 257 }).done() : method === 2 ? lzh(d, size, LH.lh5) : bad(UNKNOWN); return sure(o, crc16(o) === crc); } });
  }
});

/* ARC, PAK and the Acorn's Spark */
const acorn = (load: number, exec: number) => load >>> 20 === 0xfff ? ((load & 255) * 2 ** 32 + exec) * 10 - 2208988800000 : undefined;
export const arc = (b: Bytes, at = 0) => gather(add => {
  const r = new Reader(b, true, at), dirs: string[] = [];
  while (r.left > 1) {
    if (r.u8() !== 26) { if (b[r.pos - 1] === 0 || r.pos > at + 1) break; bad(); } const m = r.u8(), kind = m & 127; if (!kind) { if (dirs.pop() === undefined) break; continue; } if (r.left < 20) bad();
    const spark = m > 127, name = (spark ? macName : dosName)(until0(r.bytes(13))).replace(/\//g, spark ? '.' : '/'); if (!name) bad(); const packed = r.u32(), dt = r.u16() * 65536 + r.u16(), crc = r.u16(), size = kind === 1 ? packed : r.u32(); let date = dosDate(dt), type = 0; if (spark) { const load = r.u32(); date = acorn(load, r.u32()) ?? date; type = load >>> 8 & 0xfff; r.skip(4); } const data = r.pos, path = [...dirs, name].join('/');
    if (spark && type === 0xddc && kind === 2 || kind === 30) { add({ path, dir: true, date }); dirs.push(name); continue; } r.skip(packed); if (kind >= 20 && kind < 30) continue;
    add({ path, size, date, get: () => {
      const d = slice(b, data, packed), z = () => new Out(size), late = (o: Out) => rle90(o.done(), size); let o: Uint8Array;
      switch (kind) {
        case 1: case 2: o = d.slice(); break; case 3: o = rle90(d, size); break; case 4: o = squeeze(d, size); break; case 5: o = lzwHashed(d, z(), false).done(); break; case 6: o = late(lzwHashed(d, new Out(), false)); break; case 7: o = late(lzwHashed(d, new Out(), true)); break;
        case 8: o = late(lzw(d, new Out(), { max: d[0], from: 1, grouped: true })); break; case 9: o = lzw(d, z(), { max: 13, grouped: true }).done(); break; case 127: o = lzw(d, z(), { max: d[0], from: 1, grouped: true }).done(); break; case 10: o = crushed(d); break; case 11: o = distilled(d); break; default: return bad(UNKNOWN);
      }
      return sure(o, crc16(o) === crc); } });
  }
});

/* ArcFS, also from the Acorn */
export const arcfs = (b: Bytes) => gather(add => {
  const r = new Reader(b, true, 8), n = r.u32() / 36, base = r.u32(), dirs: string[] = []; r.seek(96);
  for (let i = 0; i < n; i++) {
    const m = r.u8() & 127, name = macName(until0(r.bytes(11))).replace(/\//g, '.'), size = r.u32(), load = r.u32(), exec = r.u32(), attr = r.u32(), packed = r.u32(), info = r.u32(); if (!m) { dirs.pop(); continue; } if (m === 1) continue; const path = [...dirs, name].join('/'), date = acorn(load, exec); if (info >>> 31) { add({ path, dir: true, date }); dirs.push(name); continue; }
    const at = base + (info & 0x7fffffff), bits = attr >>> 8 & 255, crc = attr >>> 16;
    add({ path, size, date, get: () => { const d = slice(b, at, packed); let o: Uint8Array; if (m === 2) o = d.slice(0, size); else if (m === 3) o = rle90(d, size); else if (m === 8) o = rle90(lzw(d, new Out(), { max: bits, grouped: true }).done(), size); else if (m === 127) o = lzw(d, new Out(size), { max: bits, grouped: true }).done(); else return bad(UNKNOWN); return sure(o, !crc || crc16(o) === crc); } });
  }
});

/* SQZ */
const LX = Array.from({ length: 32 }, (_, i) => i < 8 ? 0 : (i >> 2) - 1), DX = Array.from({ length: 32 }, (_, i) => i < 5 || i > 30 ? 0 : i - 3 >> 1), base = (x: number[], from: number) => { let v = from; return x.map(n => { const w = v; v += 1 << n; return w; }); }, LB = base(LX, 0), DB = base(DX, 0);
const SQZ = (m: number): Shape => ({ np: 31, pbit: 5, block: 14, nc: 511, len: m < 3 ? (s, r) => (s < 0x1c0 ? s : (s - 0x1c0) * 2 + r.bits(1) + 0x1c0) - 253 : (s, r) => { const i = s - 256; if (i > 31) bad(); return 3 + LB[i] + r.bits(LX[i]); }, dist: m & 1 ? undefined : (s, r) => s > 31 ? bad() : DB[s] + r.bits(DX[s]) });
export const sqz = (b: Bytes) => gather(add => {
  const r = new Reader(b, true, 8);
  while (r.left) {
    const n = r.u8(); if (!n) break; if (n === 1) { r.skip(2); const k = r.u16(); r.skip(5 + k); continue; } if (n < 18) { r.skip(r.u16()); continue; }
    r.skip(1); const f = r.u8(), m = f & 15, packed = r.u32(), size = r.u32(), date = dosDate(r.u32()), attr = r.u8(), crc = r.u32(), path = dosName(r.bytes(n - 18)), at = r.pos; r.skip(packed);
    add({ path, size, date, dir: !!(attr & 16), get: () => { const d = slice(b, at, packed), o = !m ? d.slice() : m < 5 ? lzh(d, size, SQZ(m)) : bad(UNKNOWN); return sure(o, crc32(o) === crc); } });
  }
});

/* Hyper */
export const hypArchive = (b: Bytes) => gather(add => {
  const r = new Reader(b); while (r.left > 21 && b[r.pos] === 26) {
    r.u8(); const how = r.str(2), version = r.u8(), packed = r.u32(), size = r.u32(), date = dosDate(r.u32()), check = r.u32(); r.u8(); const path = dosName(r.bytes(r.u8())), at = r.pos; r.skip(packed); if (how !== 'HP' && how !== 'ST') bad();
    add({ path, size, date, get: async () => { const d = slice(b, at, packed); let s = 0; for (const c of d) { s = s + c >>> 0; s = (s << 1 | s >>> 31) >>> 0; } if (s !== check) bad(); return how === 'ST' ? d.slice() : (await import('./hyp.ts')).hyp(d, size, version); } });
  }
});

/* HA */
export const haArchive = (b: Bytes) => gather(add => {
  const r = new Reader(b, true, 2), n = r.u16(); for (let i = 0; i < n; i++) {
    const m = r.u8() & 15, packed = r.u32(), size = r.u32(), crc = r.u32(), date = unixDate(r.u32()); const dir = dosName(cstr(r)).replace(/\xff|\u00a0/g, '/'), name = dosName(cstr(r)); r.skip(r.u8()); const at = r.pos; r.skip(packed); if (m === 15) continue;
    add({ path: `${dir}/${name}`, dir: m === 14, size: m === 14 ? undefined : size, date, get: async () => { const d = slice(b, at, packed); if (m > 2) bad(UNKNOWN); const h = await import('./ha.ts'), o = !m ? d.slice() : (m === 1 ? h.asc : h.hsc)(d, size); return sure(o, crc32(o) === crc); } });
  }
});
const cstr = (r: Reader) => { const e = r.b.indexOf(0, r.pos); if (e < 0) bad(); const s = r.b.subarray(r.pos, e); r.pos = e + 1; return s; };

/* One squeezed file, from CP/M and early DOS */
export function squeezed(b: Bytes, name: string): Item[] {
  const r = new Reader(b), two = r.u16() === 0xfffa; let sum = 0; if (!two) sum = r.u16(); const path = dosName(cstr(r)); let date; if (two) { date = Date.parse(dosName(cstr(r)).trim() + ' UTC') || 0; if (date < 0) date = undefined; r.skip(2); sum = r.u16(); r.skip(4); } const d = b.subarray(r.pos), o = squeeze(d); let s = 0; for (const c of o) s = s + c & 0xffff;
  if (!path || !two && s !== sum) bad(); return [{ path: path.trim() || inner(name, /\.\w+$/), size: o.length, date, get: () => o }];
}
/* LBR: a CP/M library */
export const lbr = (b: Bytes) => gather(add => {
  const r = new Reader(b), n = r.seek(14).u16() * 4; for (let i = 1; i < n; i++) {
    r.seek(i * 32); const st = r.u8(); if (st === 255) break; if (st) continue; const nm = r.str(8).trim(), ex = r.str(3).trim(), at = r.u16() * 128, len = r.u16() * 128, crc = r.u16(), d1 = r.u16(), d2 = r.u16(), t1 = r.u16(), t2 = r.u16(), pad = r.u8(), size = Math.max(0, len - (pad < 128 ? pad : 0)), day = d2 || d1, t = d2 ? t2 : t1;
    const it: Item = { path: ex ? `${nm}.${ex}` : nm, size, date: day ? (day + 2921) * 864e5 + ((t >> 11) * 3600 + (t >> 5 & 63) * 60 + (t & 31) * 2) * 1000 : undefined, get: () => { const d = slice(b, at, len); return sure(d.slice(0, size), !crc || crcHigh(d) === crc); } }; add(it);
    if (b[at] === 0x76 && b[at + 1] === 0xff) try { const [q] = squeezed(slice(b, at, len), nm); it.path = q.path; it.size = q.size; it.get = q.get; } catch { /* shown as it is stored */ }
  }
});
/* ICE, a renamed LHarc, and its bare form */
export function ice(b: Bytes, name: string): Item[] { const size = new Reader(b).u32(); if (!size || size > b.length * 60) bad(); const o = lh1(b.subarray(4), size); return [{ path: inner(name, /\.ice$/i), size, get: () => o }]; }
