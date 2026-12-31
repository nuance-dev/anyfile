import type { Bytes, Entry, Opened } from '../../core/types.ts';

export const DAMAGED = 'This file is damaged.', LOCKED = 'This file is locked with a password.', UNKNOWN = 'This kind of compression cannot be opened yet.';
export const bad = (why = DAMAGED): never => { throw new Error(why); };

/** Bits from the top of each byte. Reads zeros a little past the end, as the old programs did, then stops. */
export class Msb {
  buf = 0; n = 0; pos: number; readonly b: Bytes; readonly end: number;
  constructor(b: Bytes, pos = 0) { this.b = b; this.pos = pos; this.end = b.length + 16; }
  bit() { if (!this.n) { if (this.pos >= this.end) bad(); this.buf = this.b[this.pos++] ?? 0; this.n = 8; } return this.buf >> --this.n & 1; }
  bits(k: number) { let v = 0; while (k > 0) { if (!this.n) { if (this.pos >= this.end) bad(); this.buf = this.b[this.pos++] ?? 0; this.n = 8; } const t = Math.min(k, this.n); this.n -= t; v = v * (1 << t) + (this.buf >> this.n & (1 << t) - 1); k -= t; } return v; }
  align() { this.n = 0; }
}
/** Bits from the bottom of each byte. */
export class Lsb {
  buf = 0; n = 0; pos: number; readonly b: Bytes; readonly end: number;
  constructor(b: Bytes, pos = 0) { this.b = b; this.pos = pos; this.end = b.length + 16; }
  bit() { if (!this.n) { if (this.pos >= this.end) bad(); this.buf = this.b[this.pos++] ?? 0; this.n = 8; } const v = this.buf & 1; this.buf >>= 1; this.n--; return v; }
  bits(k: number) { let v = 0, m = 1; while (k > 0) { if (!this.n) { if (this.pos >= this.end) bad(); this.buf = this.b[this.pos++] ?? 0; this.n = 8; } const t = Math.min(k, this.n); v += (this.buf & (1 << t) - 1) * m; m *= 1 << t; this.buf >>= t; this.n -= t; k -= t; } return v; }
  align() { this.n = 0; }
}
export interface Bit { bit(): number }

/** Canonical Huffman code from its lengths, read one bit at a time. */
export class Huff {
  private count = new Uint16Array(33); private syms: Uint16Array; readonly only: number;
  constructor(len: ArrayLike<number>, only = -1) {
    this.only = only; const at = new Uint32Array(34); let left = 1;
    for (let i = 0; i < len.length; i++) { if (len[i] > 32) bad(); if (len[i]) this.count[len[i]]++; }
    for (let i = 1; i <= 32; i++) { left = left * 2 - this.count[i]; if (left < 0) bad(); if (left > 1e6) left = 1e6; at[i + 1] = at[i] + this.count[i]; }
    this.syms = new Uint16Array(at[33]); for (let i = 0; i < len.length; i++) if (len[i]) this.syms[at[len[i]]++] = i;
  }
  static one(sym: number) { return new Huff([], sym); }
  read(r: Bit) {
    if (this.only >= 0) return this.only; let code = 0, first = 0, at = 0;
    for (let i = 1; i <= 32; i++) { code |= r.bit(); const c = this.count[i]; if (code - first < c) return this.syms[at + code - first]; at += c; first = first + c << 1; code <<= 1; }
    return bad();
  }
}

/** Output that keeps everything, so any window size is just a distance back. */
export class Out {
  a: Uint8Array; n = 0; readonly max: number; readonly fill: number;
  constructor(max = 1 << 30, fill = 0) { this.max = Math.min(max, 1 << 30); this.fill = fill; this.a = new Uint8Array(Math.min(this.max, 1 << 16)); }
  private grow() { if (this.n >= this.max) bad(); const b = new Uint8Array(Math.min(this.max, Math.max(this.a.length * 2, 1024))); b.set(this.a); this.a = b; }
  put(v: number) { if (this.n >= this.a.length) this.grow(); this.a[this.n++] = v; }
  /** Stops at the limit: a last copy may run over the end of the file. */
  copy(back: number, len: number) { for (let i = 0; i < len && this.n < this.max; i++) { const s = this.n - back; this.put(s < 0 ? this.fill : this.a[s]); } }
  run(v: number, len: number) { for (let i = 0; i < len && this.n < this.max; i++) this.put(v); }
  done(size = -1) { if (size >= 0 && this.n < size) bad(); return this.a.subarray(0, this.n); }
}

const table = (poly: number) => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ poly : c >>> 1; t[i] = c >>> 0; } return t; };
const T32 = table(0xedb88320), T16 = table(0xa001);
export const crc32 = (b: Bytes, c = 0) => { c = ~c; for (let i = 0; i < b.length; i++) c = c >>> 8 ^ T32[(c ^ b[i]) & 255]; return ~c >>> 0; };
export const crc16 = (b: Bytes, c = 0) => { for (let i = 0; i < b.length; i++) c = c >>> 8 ^ T16[(c ^ b[i]) & 255]; return c; };
/** CCITT, high bit first: XMODEM, BinHex, MacBinary. */
export const crcHigh = (b: Bytes, c = 0) => { for (let i = 0; i < b.length; i++) { c ^= b[i] << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1 ^ 0x1021) & 0xffff : c << 1; } return c; };
/** Data if its checksum agrees. */
export const sure = (b: Uint8Array, ok: boolean) => ok ? b : bad();

const day = (y: number, m: number, d: number, h: number, i: number, s: number) => m > 12 || !m || !d || d > 31 || h > 23 || i > 59 ? undefined : Date.UTC(y, m - 1, d, h, i, s);
/** DOS date in the high half, time in the low half. */
export const dosDate = (v: number) => day((v >>> 25) + 1980, v >>> 21 & 15, v >>> 16 & 31, v >>> 11 & 31, v >>> 5 & 63, (v & 31) * 2);
export const macDate = (v: number) => v ? (v - 2082844800) * 1000 : undefined;
export const unixDate = (v: number) => v ? v * 1000 : undefined;

const HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
/** Names from DOS programs: UTF-8 when it is that, else the PC character set. */
export const dosName = (b: Bytes) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return Array.from(b, c => c < 128 ? String.fromCharCode(c) : HIGH[c - 128]).join(''); } };
/** Shift JIS names, claimed only when two characters in a row are Japanese. */
export const japanese = (b: Bytes) => { let run = 0, most = 0; for (let i = 0; i < b.length; i++) { const c = b[i], d = b[i + 1]; if (c < 128) { run = 0; continue; } if (c > 0xa0 && c < 0xe0) { run = 0; continue; } if (c === 0x80 || c === 0xa0 || c > 0xef || !(d >= 0x40 && d <= 0xfc && d !== 0x7f)) return; i++; most = Math.max(most, ++run); } return most > 1 ? new TextDecoder('shift_jis').decode(b) : undefined; };
export const macName = (b: Bytes) => new TextDecoder('macintosh').decode(b);
export const until0 = (b: Bytes) => { const z = b.indexOf(0); return z < 0 ? b : b.subarray(0, z); };

export interface Item extends Entry { get?: () => Bytes | Promise<Bytes> }
/** The view for any list of files. Names are cleaned, repeats numbered, and nothing is unpacked until it is opened. */
export function files(items: Item[], facts: Opened['facts'] = {}): Opened {
  if (!items.length) bad(); const map = new Map<string, Item>(), entries: Entry[] = [];
  const clean = (s: string) => s.replace(/\\/g, '/').replace(/^([a-z]:)?\/+/i, '').replace(/[\x00-\x1f]/g, '').split('/').filter(p => p && p !== '.' && p !== '..').join('/') || 'file', folders = new Set<string>(); for (const it of items) { let p = clean(it.path); for (let i; (i = p.lastIndexOf('/')) > 0 && !folders.has(p = p.slice(0, i));) folders.add(p); }
  for (const raw of items) {
    let path = clean(raw.path); const it = !raw.dir && raw.size === 0 && folders.has(path) ? { ...raw, dir: true } : raw;
    if (map.has(path)) { if (it.dir) continue; const m = /^(.*?)(\.[^./]*)?$/.exec(path)!; let n = 2; while (map.has(`${m[1]} ${n}${m[2] ?? ''}`)) n++; path = `${m[1]} ${n}${m[2] ?? ''}`; }
    map.set(path, it); const e: Entry = { path }; if (it.size !== undefined) e.size = it.size; if (it.dir) e.dir = true; if (it.date) e.date = it.date; if (it.encrypted) e.encrypted = true; entries.push(e);
  }
  return { view: { kind: 'files', entries }, facts, read: !items.some(i => i.get || i.encrypted) ? undefined : async p => { const it = map.get(p); if (!it) return bad(); if (it.encrypted) return bad(LOCKED); if (!it.get) return bad(UNKNOWN); return it.get(); } };
}
/** For readers that stop at the first broken header: keep what was read, unless it was nothing. */
export function gather(fn: (add: (it: Item) => void) => void): Item[] { const out: Item[] = []; try { fn(it => { if (out.push(it) > 500000) bad(); }); } catch (e) { if (!out.length) throw e; } return out; }
/** A name for the one file inside, from the name of the file outside. */
export const inner = (name: string, drop: RegExp, add = '') => { const b = name.split(/[\\/]/).pop()!; return b.replace(drop, '') + (add && b.replace(drop, '').includes('.') ? '' : add) || 'file'; };
export const slice = (b: Bytes, at: number, n: number) => { if (at < 0 || n < 0 || at + n > b.length) bad(); return b.subarray(at, at + n); };
export const find = (b: Bytes, s: string | number[], from = 0, to = b.length) => { const p = typeof s === 'string' ? [...s].map(c => c.charCodeAt(0)) : s; to = Math.min(to, b.length - p.length + 1); outer: for (let i = b.indexOf(p[0], from); i >= 0 && i < to; i = b.indexOf(p[0], i + 1)) { for (let k = 1; k < p.length; k++) if (b[i + k] !== p[k]) continue outer; return i; } return -1; };
export const starts = (b: Bytes, s: string, at = 0) => { for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false; return true; };
