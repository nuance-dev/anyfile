import type { Bytes } from '../../core/types.ts';
import { clean, date, fail, join, latin, u16, u32, type Disk, type F } from './lib.ts';

let jis: TextDecoder | undefined; const sj = (b: Bytes) => { let hi = false; for (const c of b) if (c > 127) hi = true; return hi ? (jis ??= new TextDecoder('shift_jis')).decode(b) : latin(b); };
/** Disks in the MS-DOS manner: Atari ST, MSX, PC, X68000. turn: what to make of a file when it is taken out. */
export function fat(b: Bytes, turn?: (name: string, b: Bytes) => Bytes): Disk {
  let bs = u16(b, 11), spc = b[13], res = u16(b, 14), nf = b[16], root = u16(b, 17), total = u16(b, 19) || u32(b, 32), sf = u16(b, 22);
  const sane = () => [128, 256, 512, 1024, 2048, 4096].includes(bs) && spc > 0 && !(spc & (spc - 1)) && res > 0 && res < 64 && (nf === 1 || nf === 2) && root > 0 && root <= 2048 && sf > 0 && sf < 300 && total * bs <= b.length * 1.1 + 512 * 40 && total > 10;
  if (!sane()) { const n = b.length, m = b[512]; if (n === 1261568) [bs, spc, res, nf, root, total, sf] = [1024, 1, 1, 2, 192, 1232, 2]; else if (b[513] === 255 && b[514] === 255 && m >= 0xf8) [bs, spc, res, nf, root, total, sf] = [512, m === 0xfc || m === 0xfe ? 1 : 2, 1, 2, m === 0xfc || m === 0xfe ? 64 : 112, n / 512, m === 0xf9 ? 3 : m === 0xfe || m === 0xff ? 1 : 2]; if (!sane()) fail(); if (n === 1261568 && b[1024] < 0xf8) fail(); }
  const f0 = res * bs, rd = f0 + nf * sf * bs, d0 = rd + Math.ceil(root * 32 / bs) * bs, cl = spc * bs, count = Math.max(1, (Math.min(total * bs, b.length) - d0) / cl | 0), wide = count >= 4085; if (d0 >= b.length) fail();
  const next = (c: number) => { if (wide) return u16(b, f0 + c * 2); const p = f0 + (c * 3 >> 1), v = u16(b, p); return c & 1 ? v >> 4 : v & 0xfff; }, stop = wide ? 0xfff0 : 0xff0;
  const chain = (c: number, size: number) => { const o: Bytes[] = []; let got = 0; for (let i = 0; i <= count && c >= 2 && c < stop && got < size; i++) { const a = d0 + (c - 2) * cl; if (a >= b.length) break; o.push(b.subarray(a, a + cl)); got += cl; c = next(c); } return join(o, Math.min(size, got)); };
  const files: F[] = []; let label = '', odd = 0, seen = 0; const been = new Set<number>();
  const walk = (d: Bytes, path: string, deep: number) => { let long = ''; for (let e = 0; e + 32 <= d.length; e += 32) { const c0 = d[e], a = d[e + 11]; if (!c0) break; if (c0 === 0xe5) { long = ''; continue; } if (a === 15) { let s = ''; for (const [o, k] of [[1, 5], [14, 6], [28, 2]]) for (let i = 0; i < k; i++) { const v = u16(d, e + o + i * 2); if (v && v !== 0xffff) s += String.fromCharCode(v); } long = s + long; continue; }
      const raw = d.slice(e, e + 11); if (raw[0] === 5) raw[0] = 0xe5; const more = d[e + 12] > 32 && d[e + 13] !== 0 && bs === 1024 ? latin(d, e + 12, 10).replace(/\0.*$/s, '') : '', base = sj(raw.subarray(0, 8)).trimEnd() + more, ext = sj(raw.subarray(8)).trimEnd(); if (a & 8) { if (!path) label = (sj(raw)).trim(); long = ''; continue; }
      if (base === '.' || base === '..') continue; seen++; if ([...raw].some(c => c < 32) || a & 0xc0) { odd++; long = ''; continue; }
      const name = clean(long || base + (ext ? '.' + ext : '')), t = u16(d, e + 22), w = u16(d, e + 24), size = u32(d, e + 28), c = u16(d, e + 26), when = w ? date(1980 + (w >> 9), w >> 5 & 15, w & 31, t >> 11, t >> 5 & 63, (t & 31) * 2) : undefined; long = '';
      if (a & 16) { files.push({ path: path + name, dir: true, size: 0, date: when, read: () => b }); if (!been.has(c) && deep < 30 && c >= 2) { been.add(c); walk(chain(c, 1 << 20), path + name + '/', deep + 1); } } else { if (size > b.length) { odd++; continue; } let got: Bytes | undefined; const make = () => got ??= turn ? turn(name, chain(c, size)) : chain(c, size); files.push({ path: path + name, get size() { return turn && /\.(bas|ldr)$/i.test(name) ? make().length : size; }, date: when, read: make } as F); } } };
  walk(b.subarray(rd, d0), '', 0); if (odd > seen / 3 || (b[f0] < 0xf0 && !seen)) fail(); let used = 0; for (let c = 2; c < count + 2; c++) if (next(c)) used++;
  return { files, label, free: Math.max(0, count - used) * cl };
}
/** An Atari ST disk packed track by track. */
export function msa(b: Bytes): Uint8Array {
  if (b[0] !== 0x0e || b[1] !== 0x0f) fail(); const spt = b[3], sides = b[5] + 1, from = b[7], to = b[9], n = spt * 512; if (!spt || spt > 40 || sides > 2 || to < from || to > 90) fail(); const out = new Uint8Array((to + 1) * sides * n); let p = 10, o = from * sides * n;
  while (p + 2 <= b.length && o < out.length) { const l = b[p] << 8 | b[p + 1], e = Math.min(b.length, p + 2 + l), stop = o + n; p += 2; if (l === n) { out.set(b.subarray(p, e), o); } else for (let i = p; i < e && o < stop;) { if (b[i] === 0xe5) { const c = b[i + 2] << 8 | b[i + 3]; out.fill(b[i + 1], o, Math.min(stop, o + c)); o += c; i += 4; } else out[o++] = b[i++]; } p = e; o = stop; } return out;
}
/** An Atari ST disk with its copy protection kept. Only the ordinary sectors matter here. */
export function stx(b: Bytes): { data: Uint8Array; tracks: number; sides: number } {
  if (latin(b, 0, 4) !== 'RSY\0') fail(); let p = 16; const s: [number, number, number, Bytes][] = []; let spt = 9, sides = 1, tracks = 0;
  for (let k = 0; k < b[10] && p + 16 <= b.length; k++) { const size = u32(b, p), fuzzy = u32(b, p + 4), n = u16(b, p + 8), flags = u16(b, p + 10), t = b[p + 14] & 127, h = b[p + 14] >> 7; let q = p + 16; const base = q + (flags & 1 ? n * 16 : 0) + (flags & 1 ? fuzzy : 0); if (h) sides = 2; tracks = Math.max(tracks, t + 1); if (size < 16) break;
    if (flags & 1) for (let i = 0; i < n && q + 16 <= b.length; i++, q += 16) { const r = b[q + 10], len = 128 << (b[q + 11] & 3), a = base + u32(b, q); if (len === 512 && !(b[q + 14] & 0x10) && r > 0 && r < 12) { s.push([t, h, r, b.subarray(a, a + len)]); if (r > spt) spt = r; } } else for (let i = 0; i < n; i++) { s.push([t, h, i + 1, b.subarray(q + i * 512, q + i * 512 + 512)]); if (i + 1 > spt) spt = i + 1; } p += size; }
  const boot = s.find(x => !x[0] && !x[1] && x[2] === 1)?.[3], bp = boot ? u16(boot, 24) : 0; if (bp > 7 && bp < 12) spt = bp; if (!s.length) fail(); const data = new Uint8Array(Math.max(tracks * sides * spt, boot && u16(boot, 19) < 3400 ? u16(boot, 19) : 0) * 512); for (const [t, h, r, d] of s) if (r <= spt) data.set(d, ((t * sides + h) * spt + r - 1) * 512); return { data, tracks, sides };
}
