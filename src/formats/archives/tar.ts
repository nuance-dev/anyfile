// tar, in the dialects of old Unix, POSIX, GNU and pax.
import { near } from '../../core/far.ts';
import type { Bytes, Entry, Far } from '../../core/types.ts';
import { type Arc, Shelf, tidy } from './arc.ts';

interface Item extends Entry { at: number; link?: string; parts?: [number, number][] }
const octal = (b: Bytes, p: number, n: number) => { if (b[p] & 128) { let v = b[p] & 127; for (let i = 1; i < n; i++) v = v * 256 + b[p + i]; return v; } let s = ''; for (let i = 0; i < n; i++) { const c = b[p + i]; if (c === 0) { if (s.trim()) break; continue; } s += String.fromCharCode(c); } return parseInt(s.trim(), 8) || 0; };
const text = (b: Bytes) => { const z = b.indexOf(0), t = z < 0 ? b : b.subarray(0, z); try { return new TextDecoder('utf-8', { fatal: true }).decode(t); } catch { return new TextDecoder('latin1').decode(t); } };
/** The header holds the sum of itself, which no other file does by chance. */
export function isTar(b: Bytes, p = 0) { if (p + 512 > b.length || !b[p]) return false; let n = 0, m = 0; for (let i = 0; i < 512; i++) { const c = i >= 148 && i < 156 ? 32 : b[p + i]; n += c; m += c << 24 >> 24; } const s = octal(b, p + 148, 8); return s > 0 && (s === n || s === m); }

export function tar(file: Bytes | Far): Arc {
  const src = 'get' in file ? file : near(file), end = src.size, at0 = (p: number) => src.get(p, 512), full512 = (p: number) => { const h = at0(p); return h.length === 512 && isTar(h); }, shelf = new Shelf<Item>(); let p = 0, long = '', to = '', pax: Record<string, string> = {}, all: Record<string, string> = {}, cut = false; if (!full512(0)) throw new Error('not a tar');
  while (p + 512 <= end) {
    const h = at0(p); if (!h[0]) { if (!h.some(c => c)) { p += 512; if (full512(p)) continue; if (at0(p).some(c => c)) break; p += 512; if (!full512(p)) break; continue; } }
    if (!isTar(h)) { cut = true; break; }
    const kind = String.fromCharCode(h[156] || 48), k = { ...all, ...pax }, size = k.size ? +k.size : octal(h, 124, 12); let at = p + 512; const room = Math.ceil(size / 512) * 512, body = /[LKxgX]/.test(kind) && size < 1e8 ? src.get(at, size) : new Uint8Array(); if (!(size >= 0) || size > 2 ** 50) { cut = true; break; }
    if (kind === 'L') { long = text(body); p = at + room; continue; } if (kind === 'K') { to = text(body); p = at + room; continue; }
    if (kind === 'x' || kind === 'g' || kind === 'X') { const o: Record<string, string> = {}, dec = new TextDecoder(); for (let i = 0; i < body.length;) { const sp = body.indexOf(32, i), n = sp < 0 ? 0 : +dec.decode(body.subarray(i, sp)); if (!(n > sp - i)) break; const s = dec.decode(body.subarray(sp + 1, i + n - 1)), e = s.indexOf('='); if (e > 0) o[s.slice(0, e)] = s.slice(e + 1); i += n; } if (kind === 'g') all = { ...all, ...o }; else pax = o; p = at + room; continue; }
    const ustar = text(h.subarray(257, 262)) === 'ustar', gnu = h[263] === 32, pre = ustar && !gnu ? text(h.subarray(345, 500)) : '';
    const name = k['GNU.sparse.name'] || k.path || long || (pre ? pre + '/' : '') + text(h.subarray(0, 100)), link = k.linkpath || to || text(h.subarray(157, 257)), date = (k.mtime ? parseFloat(k.mtime) : octal(h, 136, 12)) * 1000; let path = tidy(name), full = size, parts: [number, number][] | undefined;
    if (kind === 'S' && gnu) { parts = []; full = octal(h, 483, 12); for (let i = 0; i < 4; i++) { const n = octal(h, 386 + i * 24 + 12, 12); if (n) parts.push([octal(h, 386 + i * 24, 12), n]); } let more = h[482]; while (more && at + 512 <= end) { const m = at0(at); for (let i = 0; i < 21; i++) { const n = octal(m, i * 24 + 12, 12); if (n) parts.push([octal(m, i * 24, 12), n]); } more = m[504]; at += 512; } }
    if (k['GNU.sparse.realsize'] && k['GNU.sparse.major'] === '1') { full = +k['GNU.sparse.realsize']; parts = []; let i = at; const line = () => { let s = ''; for (let c; i < at + size && (c = src.get(i, 1)[0]) !== 10; i++) s += String.fromCharCode(c); i++; return +s; }; for (let n = line(); n-- > 0 && i < at + size;) parts.push([line(), line()]); const skip = Math.ceil((i - at) / 512) * 512; p += skip; at += skip; p -= skip; }
    const dir = kind === '5' || kind === 'D' || path.endsWith('/'); if (dir && !path.endsWith('/')) path += '/';
    if (/[01257SD]/.test(kind) || !/[346AVNM]/.test(kind)) { if (at + (kind === '0' || kind === '7' ? size : 0) > end) cut = true; shelf.add({ path, size: dir ? undefined : kind === '1' || kind === '2' ? undefined : full, dir, date, at, link: kind === '1' ? tidy(link) : kind === '2' ? join(path, link) : undefined, parts }); }
    p = (p + 512) + room + (kind === 'S' && gnu ? at - p - 512 : 0); long = to = ''; pax = {};
  }
  for (const e of shelf.list) if (e.link !== undefined) { const t = shelf.map.get(e.link); e.size = t && !t.link ? t.size : t || shelf.map.has(e.link + '/') ? undefined : 0; }
  if (!shelf.map.size) throw new Error('empty or damaged');
  return { files: shelf.list, cut, read(path) {
    let e = shelf.get(path); for (let i = 0; e.link !== undefined; i++) { const t = shelf.map.get(e.link); if (!t || t.dir || i > 20) return new TextEncoder().encode(e.link); e = t; }
    if (e.dir) throw new Error('a folder'); if (!e.parts) return src.get(e.at, e.size!).slice(); if (e.size! > 5e8) throw new Error('too big to unpack here'); const o = new Uint8Array(e.size!); let q = e.at; for (const [at, n] of e.parts) { if (at + n > o.length) break; o.set(src.get(q, n), at); q += n; } return o;
  } };
}
const join = (from: string, to: string) => { if (to[0] === '/') return to.slice(1); const p = from.split('/').slice(0, -1); for (const s of to.split('/')) if (s === '..') p.pop(); else if (s && s !== '.') p.push(s); return p.join('/'); };
