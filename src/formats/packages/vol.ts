// A set of files, wherever they came from. Links are followed when read.
import type { Bytes, Entry } from '../../core/types.ts';
import { ascii, Reader } from '../../core/bytes.ts';

export interface F { path: string; size?: number; date?: number; dir?: boolean; link?: string; mode?: number; locked?: boolean; get?: () => Bytes | Promise<Bytes> }
export const tidy = (p: string) => { if (!/^\.?\/|\/$|\/\/|(^|\/)\.\.?(\/|$)/.test(p)) return p; const o: string[] = []; for (const s of p.split('/')) if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); return o.join('/'); };
export class Vol {
  files = new Map<string, F>();
  add(f: F) { f.path = tidy(f.path); if (f.path) this.files.set(f.path, f); return this; }
  merge(v: Vol, under = '') { for (const f of v.files.values()) this.files.set(tidy(under + f.path), { ...f, path: tidy(under + f.path), link: f.link }); return this; }
  entries(): Entry[] { return [...this.files.values()].map(f => ({ path: f.path, ...(f.dir ? { dir: true } : f.size !== undefined ? { size: f.size } : {}), ...(f.date ? { date: f.date } : {}), ...(f.locked ? { encrypted: true } : {}) })); }
  /** Follows links, on the way and at the end. */
  find(path: string, deep = 0): F | undefined {
    path = tidy(path); const f = this.files.get(path); if (f && f.link === undefined) return f; if (deep > 12) return; if (f) return this.find(f.link![0] === '/' ? f.link! : `${path.slice(0, path.lastIndexOf('/') + 1)}${f.link}`, deep + 1);
    for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) { const d = this.files.get(path.slice(0, i)); if (d?.link !== undefined) return this.find(`${d.link[0] === '/' ? '' : path.slice(0, path.lastIndexOf('/', i - 1) + 1)}${d.link}${path.slice(i)}`, deep + 1); }
  }
  async read(path: string): Promise<Bytes> { const f = this.find(path); if (f?.locked) throw new Error('This file is locked.'); if (!f || f.dir) { const l = this.files.get(tidy(path))?.link; if (l !== undefined) return new TextEncoder().encode(l); throw new Error('This file is not in the package.'); } return f.get ? await f.get() : new Uint8Array(); }
  async text(path: string) { try { return new TextDecoder().decode(await this.read(path)); } catch { return ''; } }
  has(p: string) { return !!this.find(p); }
  get list() { return [...this.files.values()]; }
  get total() { let n = 0; for (const f of this.files.values()) n += f.size ?? 0; return n; }
  get count() { let n = 0; for (const f of this.files.values()) if (!f.dir) n++; return n; }
}

const oct = (b: Bytes, at: number, n: number) => { if (b[at] & 0x80) { let v = b[at] & 0x7f; for (let i = 1; i < n; i++) v = v * 256 + b[at + i]; return v; } return parseInt(ascii(b, at, n).replace(/\0.*$/s, '').trim() || '0', 8); };
const utf = new TextDecoder(), name = (b: Bytes, at: number, n: number) => { let e = at; while (e < at + n && b[e]) e++; return utf.decode(b.subarray(at, e)); };
export const isTar = (b: Bytes) => { if (b.length < 512 || !b[0]) return false; const want = oct(b, 148, 8); if (!(want > 0)) return false; let s = 256; for (let i = 0; i < 512; i++) if (i < 148 || i > 155) s += b[i]; return s === want; };
/** tar in all its dialects. meta sees the records that carry extra facts for the next file. */
export function untar(b: Bytes): Vol {
  if (!isTar(b)) throw new Error('This is not the archive it claims to be.'); const v = new Vol(); let p = 0, long = '', link = '', pax: Record<string, string> = {}, all: Record<string, string> = {};
  while (p + 512 <= b.length) {
    if (!b[p]) { p += 512; continue; } const h = b.subarray(p, p + 512); if (!isTar(h)) break; let size = oct(h, 124, 12); const type = h[156] ? String.fromCharCode(h[156]) : '0', body = p + 512; if (!(size >= 0)) break; if (pax.size) size = +pax.size;
    const data = b.subarray(body, body + size); p = body + (/[1-6]/.test(type) && !(type === '1' && size) ? 0 : Math.ceil(size / 512) * 512);
    if (type === 'L') { long = name(data, 0, data.length); continue; } if (type === 'K') { link = name(data, 0, data.length); continue; }
    if (type === 'x' || type === 'g') { const t: Record<string, string> = {}; let q = 0; while (q < data.length) { let e = q; while (e < data.length && data[e] !== 32) e++; const n = +ascii(data, q, e - q); if (!(n > 0)) break; const s = utf.decode(data.subarray(e + 1, q + n - 1)), i = s.indexOf('='); t[s.slice(0, i)] = s.slice(i + 1); q += n; } if (type === 'g') all = { ...all, ...t }; else pax = t; continue; }
    const pre = ascii(h, 257, 5) === 'ustar' && h[263] === 48 ? name(h, 345, 155) : '', path = pax.path || long || (pre ? `${pre}/` : '') + name(h, 0, 100), to = pax.linkpath || link || name(h, 157, 100), date = (pax.mtime ? +pax.mtime : oct(h, 136, 12)) * 1000, mode = oct(h, 100, 8); long = link = ''; pax = {};
    if (type === '5' || path.endsWith('/')) v.add({ path, dir: true, date, mode }); else if (type === '2') v.add({ path, link: to, date, mode }); else if (type === '1') v.add({ path, link: `/${tidy(to)}`, date, mode }); else if (/[07S]/.test(type)) v.add({ path, size, date, mode, get: () => { if (data.length < size) throw new Error('This file is cut short.'); return data; } });
  }
  return v;
}

/** cpio: "new" text headers, the old text ones, and the old binary ones. */
export function uncpio(b: Bytes): Vol {
  const v = new Vol(), hard = new Map<string, F[]>(); let p = 0;
  while (p + 26 <= b.length) {
    const m = ascii(b, p, 6); let path: string, size: number, mode: number, date: number, data: Bytes, id = '';
    if (m === '070701' || m === '070702') { const f = (i: number) => parseInt(ascii(b, p + 6 + i * 8, 8), 16), nl = f(11); size = f(6); mode = f(1); date = f(5); id = `${f(7)}:${f(8)}:${f(0)}`; path = name(b, p + 110, nl); const at = p + Math.ceil((110 + nl) / 4) * 4; data = b.subarray(at, at + size); p = at + Math.ceil(size / 4) * 4; }
    else if (m === '070707') { const f = (i: number, n: number) => parseInt(ascii(b, p + i, n), 8), nl = f(59, 6); size = f(65, 11); mode = f(18, 6); date = f(48, 11); path = name(b, p + 76, nl); const at = p + 76 + nl; data = b.subarray(at, at + size); p = at + size; }
    else if (m === '07070X') break;
    else if (b[p] === 0xc7 && b[p + 1] === 0x71 || b[p] === 0x71 && b[p + 1] === 0xc7) { const le = b[p] === 0xc7, u = (i: number) => le ? b[p + i] | b[p + i + 1] << 8 : b[p + i] << 8 | b[p + i + 1], nl = u(20); size = u(22) * 65536 + u(24); mode = u(6); date = u(16) * 65536 + u(18); path = name(b, p + 26, nl); const at = p + 26 + nl + (nl & 1); data = b.subarray(at, at + size); p = at + size + (size & 1); }
    else { if (!v.files.size && p === 0) throw new Error('This is not the archive it claims to be.'); if (!b[p]) { p++; continue; } break; }
    if (path === 'TRAILER!!!') break; if (!(size >= 0)) break; const kind = mode & 0xf000, f: F = { path, mode, date: date * 1000 };
    if (kind === 0x4000) f.dir = true; else if (kind === 0xa000) f.link = utf.decode(data); else { f.size = size; f.get = () => { if (data.length < size) throw new Error('This file is cut short.'); return data; }; if (id && !size) { const h = hard.get(id); if (h) h.push(f); else hard.set(id, [f]); } else if (id) for (const o of hard.get(id) ?? []) { o.size = size; o.get = f.get; } }
    v.add(f);
  }
  return v;
}

/** ar, the wrapper of .deb. */
export function unar(b: Bytes): { name: string; data: Bytes; date: number }[] { const o: { name: string; data: Bytes; date: number }[] = []; let p = 8; while (p + 60 <= b.length) { const n = ascii(b, p, 16).trim().replace(/\/$/, ''), size = parseInt(ascii(b, p + 48, 10)); if (!(size >= 0)) break; o.push({ name: n, date: parseInt(ascii(b, p + 16, 12)) * 1000, data: b.subarray(p + 60, p + 60 + size) }); p += 60 + size + (size & 1); } return o; }

export function zipVol(z: { list(): { path: string; size: number; date: number; dir: boolean; encrypted: boolean }[]; read(p: string): Promise<Uint8Array> }): Vol { const v = new Vol(); for (const e of z.list()) v.add({ path: e.path, size: e.size, dir: e.dir, date: e.date, locked: e.encrypted, get: () => z.read(e.path) }); return v; }

/** Finds "Name: value" facts, with folded lines, as Debian and its children write them. */
export function control(t: string): Record<string, string> { const o: Record<string, string> = {}; let k = ''; for (const l of t.split(/\r?\n/)) { if (!l.trim()) { if (k) break; continue; } if (/^\s/.test(l)) { if (k) o[k] += `\n${l.trim() === '.' ? '' : l.replace(/^ /, '')}`; continue; } const i = l.indexOf(':'); if (i > 0) { k = l.slice(0, i); o[k] = l.slice(i + 1).trim(); } } return o; }
export { Reader };
