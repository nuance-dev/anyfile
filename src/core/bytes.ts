import type { Bytes, Far } from './types.ts';

const latin = new TextDecoder('latin1'), utf8 = new TextDecoder('utf-8');

/** A cursor over bytes. Reading past the end throws, which sends the file to the next candidate. */
export class Reader {
  pos = 0; le: boolean; readonly b: Bytes; readonly v: DataView;
  constructor(b: Bytes, le = true, pos = 0) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); this.le = le; this.pos = pos; }
  get left() { return this.b.length - this.pos; }
  get end() { return this.pos >= this.b.length; }
  private at(n: number) { const p = this.pos; if (!(n >= 0 && p >= 0 && p + n <= this.b.length)) throw new RangeError(`past the end at ${p}`); this.pos += n; return p; }
  seek(p: number) { this.pos = p; return this; }
  skip(n: number) { this.pos += n; return this; }
  align(n: number) { this.pos = Math.ceil(this.pos / n) * n; return this; }
  u8() { return this.b[this.at(1)]; } i8() { return this.v.getInt8(this.at(1)); }
  u16(le = this.le) { return this.v.getUint16(this.at(2), le); } i16(le = this.le) { return this.v.getInt16(this.at(2), le); }
  u24(le = this.le) { const p = this.at(3), b = this.b; return le ? b[p] | b[p + 1] << 8 | b[p + 2] << 16 : b[p] << 16 | b[p + 1] << 8 | b[p + 2]; }
  u32(le = this.le) { return this.v.getUint32(this.at(4), le); } i32(le = this.le) { return this.v.getInt32(this.at(4), le); }
  u64(le = this.le) { return Number(this.v.getBigUint64(this.at(8), le)); } i64(le = this.le) { return Number(this.v.getBigInt64(this.at(8), le)); }
  f32(le = this.le) { return this.v.getFloat32(this.at(4), le); } f64(le = this.le) { return this.v.getFloat64(this.at(8), le); }
  f16(le = this.le) { const h = this.u16(le), s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15); }
  bytes(n: number) { const p = this.at(n); return this.b.subarray(p, p + n); }
  str(n: number) { return latin.decode(this.bytes(n)); }
  /** Fixed-width text, cut at the first NUL. */
  text(n: number, enc = 'utf-8') { const b = this.bytes(n), z = b.indexOf(0); return (enc === 'utf-8' ? utf8 : new TextDecoder(enc)).decode(z < 0 ? b : b.subarray(0, z)); }
  cstr() { if (!(this.pos >= 0 && this.pos <= this.b.length)) throw new RangeError(`past the end at ${this.pos}`); const z = this.b.indexOf(0, this.pos), e = z < 0 ? this.b.length : z, s = utf8.decode(this.b.subarray(this.pos, e)); this.pos = e + 1; return s; }
  varint() { let r = 0, m = 1, c; do { c = this.u8(); r += (c & 127) * m; m *= 128; } while (c & 128); return r; }
}

export const ascii = (b: Bytes, at = 0, n = b.length - at) => latin.decode(b.subarray(at, at + n));

/** Text in whatever encoding it was written in: BOM, then UTF-8, then UTF-16 by shape, then Windows-1252. */
export function decodeText(b: Bytes): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* not UTF-8 */ }
  let even = 0, odd = 0; const n = Math.min(b.length, 4096); for (let i = 0; i < n; i++) if (b[i] === 0) i & 1 ? odd++ : even++;
  if (odd > n / 5) return new TextDecoder('utf-16le').decode(b); if (even > n / 5) return new TextDecoder('utf-16be').decode(b);
  return new TextDecoder('windows-1252').decode(b);
}

export function concat(parts: Bytes[]): Uint8Array { let n = 0; for (const p of parts) n += p.length; const out = new Uint8Array(n); n = 0; for (const p of parts) { out.set(p, n); n += p.length; } return out; }

type Compression = 'gzip' | 'deflate' | 'deflate-raw';
export function inflate(b: Bytes, kind: Compression = 'deflate', max = 1 << 29): Promise<Uint8Array> {
  return inflateParts(b.length, (at, n) => b.subarray(at, at + n), kind, max, true);
}

/** Feed the decoder in pieces so a single write cannot queue the whole expansion.
 * A damaged end can be recovered, but crossing the byte limit always fails. */
async function inflateParts(length: number, get: Far['get'], kind: Compression, max: number, recover: boolean): Promise<Uint8Array> {
  if (!Number.isFinite(max) || max < 0) throw new RangeError('invalid unpacking limit');
  let pos = 0, n = 0;
  const input = new ReadableStream<BufferSource>({ pull(c) {
    if (pos >= length) return c.close();
    const count = Math.min(length - pos, 16384), chunk = get(pos, count);
    if (chunk.length !== count) throw new Error('damaged compressed data');
    c.enqueue(chunk as BufferSource); pos += count;
  } });
  const r = input.pipeThrough(new DecompressionStream(kind)).getReader(), out: Uint8Array[] = [];
  for (;;) {
    let part;
    try { part = await r.read(); } catch (e) { if (!recover || !n) throw e; break; }
    if (part.done) break;
    if (part.value.length > max - n) { await r.cancel().catch(() => {}); throw new RangeError('too big to unpack here'); }
    out.push(part.value); n += part.value.length;
  }
  return concat(out);
}

/** Stored and deflated members with a central directory. Check bounds before
 * asking a disk-backed source for the payload. Data descriptors are allowed. */
export async function readZipEntry(src: Far, f: { at: number; packed: number; size: number; method: number }, end: number, max = 1 << 29): Promise<Uint8Array> {
  if (!Number.isFinite(max) || f.size > max) throw new RangeError('too big to unpack here');
  if (f.at < 0 || f.at + 30 > end || end > src.size || (f.method === 0 && f.packed !== f.size)) throw new Error('damaged ZIP entry');
  const h = new Reader(src.get(f.at, 30));
  if (h.u32() !== 0x04034b50 || h.seek(8).u16() !== f.method) throw new Error('damaged ZIP entry');
  const from = f.at + 30 + h.seek(26).u16() + h.u16();
  if (f.packed > end - from) throw new Error('damaged ZIP entry');
  if (f.method === 0) {
    const raw = src.get(from, f.packed);
    if (raw.length !== f.packed) throw new Error('damaged ZIP entry');
    return raw.slice();
  }
  if (!f.size && !f.packed) return new Uint8Array();
  const data = await inflateParts(f.packed, (at, n) => src.get(from + at, n), 'deflate-raw', f.size, false);
  if (data.length !== f.size) throw new Error('damaged ZIP entry');
  return data;
}

/** A small ZIP reader for the many formats that are ZIP inside. Lists from the central directory, reads on demand. */
export class Zip {
  entries = new Map<string, { path: string; size: number; packed: number; method: number; at: number; date: number; dir: boolean; encrypted: boolean }>();
  private readonly f: Far; private readonly directory: number;
  constructor(b: Bytes | Far) {
    const f = this.f = 'get' in b ? b : { size: b.length, get: (at, n) => b.subarray(at, at + n) }, low = 'get' in b ? Math.max(0, f.size - 66000) : 0; let r = new Reader(f.get(low, f.size - low)), e = r.b.length - 22; while (e >= 0 && r.v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip');
    let n = r.seek(e + 10).u16(), at = r.seek(e + 16).u32(), end = low + e;
    if ((at === 0xffffffff || n === 0xffff) && e >= 20 && r.v.getUint32(e - 20, true) === 0x07064b50) { const z = r.seek(e - 12).u64(), q = new Reader(f.get(z, 56)); n = q.seek(32).u64(); at = q.seek(48).u64(); end = z; }
    if (at > end || end > f.size) throw new Error('damaged ZIP directory');
    this.directory = at;
    r = new Reader(f.get(at, end - at));
    for (let i = 0; i < n && r.left >= 46; i++) {
      if (r.u32() !== 0x02014b50) break; r.skip(4); const flag = r.u16(), method = r.u16(), t = r.u16(), d = r.u16(); r.skip(4); let packed = r.u32(), size = r.u32(); const nl = r.u16(), xl = r.u16(), cl = r.u16(); r.skip(8); let off = r.u32();
      const nb = r.bytes(nl), path = (flag & 0x800 ? utf8.decode(nb) : decodeText(nb)).replace(/\\/g, '/'), xe = r.pos + xl;
      while (r.pos + 4 <= xe) { const id = r.u16(), l = r.u16(), nx = r.pos + l; if (id === 1) { if (size === 0xffffffff) size = r.u64(); if (packed === 0xffffffff) packed = r.u64(); if (off === 0xffffffff) off = r.u64(); } r.seek(nx); }
      r.seek(xe + cl); this.entries.set(path, { path, size, packed, method, at: off, dir: path.endsWith('/'), encrypted: !!(flag & 1), date: Date.UTC((d >> 9) + 1980, (d >> 5 & 15) - 1, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2) });
    }
  }
  has(p: string) { return this.entries.has(p); }
  list() { return [...this.entries.values()]; }
  /** Where the packed bytes of a file begin. */
  start(p: string) { const f = this.entries.get(p); if (!f) throw new Error(`no ${p}`); const r = new Reader(this.f.get(f.at + 26, 4)); return f.at + 30 + r.u16() + r.u16(); }
  /** The bytes of a file as they lie in the archive. */
  packed(p: string) { return this.f.get(this.start(p), this.entries.get(p)!.packed); }
  async read(p: string, max?: number): Promise<Uint8Array> {
    const f = this.entries.get(p); if (!f) throw new Error(`no ${p}`); if (f.encrypted) throw new Error('locked');
    if (f.method === 0 || f.method === 8) return readZipEntry(this.f, f, this.directory, max); throw new Error(`zip method ${f.method}`);
  }
  async text(p: string) { return decodeText(await this.read(p, 1 << 28)); }
}

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A forgiving XML reader that needs no DOM. Tags keep their prefix; find("a:b") or find("b") both work. */
export class Xml {
  tag: string; attr: Record<string, string>; kids: (Xml | string)[] = [];
  constructor(tag: string, attr: Record<string, string> = {}) { this.tag = tag; this.attr = attr; }
  static parse(s: string): Xml {
    // One pass by hand: a pattern for this backtracks for minutes when a damaged file loses a quote.
    const root = new Xml('#root'), stack = [root], open = new Map<string, number>(), n = s.length, ws = (c: number) => c <= 32; let last = 0, i = 0;
    const text = (t: string) => { if (t) stack[stack.length - 1].kids.push(unent(t)); }, past = (t: string, from: number) => { const e = s.indexOf(t, from); return e < 0 ? n : e + t.length; };
    while ((i = s.indexOf('<', i)) >= 0) {
      const c = s[i + 1], from = i; if (c === undefined || ws(s.charCodeAt(i + 1)) || c === '>' || c === '<') { i++; continue; }
      if (c === '!') {
        if (s.startsWith('<!--', i)) i = past('-->', i + 4);
        else if (s.startsWith('<![CDATA[', i)) { text(s.slice(last, from)); const e = s.indexOf(']]>', i); stack[stack.length - 1].kids.push(s.slice(i + 9, e < 0 ? n : e)); last = i = e < 0 ? n : e + 3; continue; }
        else { let d = 0; for (i += 2; i < n; i++) { const x = s[i]; if (x === '"' || x === "'") { const e = s.indexOf(x, i + 1); if (e < 0) break; i = e; } else if (x === '[') d++; else if (x === ']') d--; else if (x === '<' && s.startsWith('<!--', i)) i = past('-->', i) - 1; else if (x === '>' && d <= 0) break; } i = Math.min(n, i + 1); }
        text(s.slice(last, from)); last = i; continue;
      }
      if (c === '?') { text(s.slice(last, from)); last = i = past('?>', i + 2); continue; }
      if (c === '/') { const e = s.indexOf('>', i); if (e < 0) break; text(s.slice(last, from)); const t = s.slice(i + 2, e).trim(); if (open.get(t)) for (;;) { const x = stack.pop()!; open.set(x.tag, open.get(x.tag)! - 1); if (x.tag === t) break; } last = i = e + 1; continue; }
      let j = i + 1; while (j < n && !ws(s.charCodeAt(j)) && s[j] !== '>' && s[j] !== '/') j++;
      const tag = s.slice(i + 1, j), a: Record<string, string> = {}; let shut = false;
      for (;;) {
        while (j < n && (ws(s.charCodeAt(j)) || s[j] === '/')) { shut = s[j] === '/'; j++; }
        if (j >= n || s[j] === '>') break; shut = false; const k = j; while (j < n && !ws(s.charCodeAt(j)) && s[j] !== '=' && s[j] !== '>' && !(s[j] === '/' && s[j + 1] === '>')) j++; const key = s.slice(k, j);
        while (j < n && ws(s.charCodeAt(j))) j++; if (s[j] !== '=') { if (j === k) j++; continue; } j++; while (j < n && ws(s.charCodeAt(j))) j++;
        const q = s[j]; if (q === '"' || q === "'") { const e = s.indexOf(q, j + 1); if (e < 0) { j = Math.max(j + 1, s.indexOf('>', j)); break; } a[key] = unent(s.slice(j + 1, e)); j = e + 1; } else { const v = j; while (j < n && !ws(s.charCodeAt(j)) && s[j] !== '>') j++; a[key] = unent(s.slice(v, j)); }
      }
      text(s.slice(last, from)); const x = new Xml(tag, a); stack[stack.length - 1].kids.push(x); if (!shut) { stack.push(x); open.set(tag, (open.get(tag) ?? 0) + 1); } last = i = Math.min(n, j + 1);
    }
    text(s.slice(last)); return root;
  }
  is(t: string) { return this.tag === t || (!t.includes(':') && this.tag.slice(this.tag.indexOf(':') + 1) === t); }
  get nodes() { return this.kids.filter((k): k is Xml => typeof k !== 'string'); }
  /** First descendant. */
  find(t: string): Xml | undefined { for (const k of this.nodes) { if (k.is(t)) return k; const f = k.find(t); if (f) return f; } }
  all(t: string, out: Xml[] = []): Xml[] { for (const k of this.nodes) { if (k.is(t)) out.push(k); k.all(t, out); } return out; }
  /** Direct children. */
  of(t: string) { return this.nodes.filter(k => k.is(t)); }
  one(t: string) { return this.nodes.find(k => k.is(t)); }
  get text(): string { return this.kids.map(k => typeof k === 'string' ? k : k.text).join(''); }
}
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const unent = (s: string) => s.includes('&') ? s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))) : ENT[e] ?? m) : s;

/** Human size. */
export const size = (n: number) => n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`;
