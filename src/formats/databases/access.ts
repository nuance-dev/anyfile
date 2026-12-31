import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { CAP, big, clock, decimal, exact, hex, tables, when, type Sheet } from './kit.ts';
import { codepage } from './codepage.ts';
import { cards, held } from './pictures.ts';

interface Col { name: string; type: number; id: number; slot: number; at: number; len: number; scale: number; fixed: boolean }
interface Table { page: number; count: number; cols: Col[]; pages: number[] }
type Value = Cell | Bytes; const ZERO = -2209161600000, utf16 = new TextDecoder('utf-16le');
/** The first page is stirred with RC4 and a key that every Access file shares. */
function rc4(key: number[], x: Bytes) { const s = Uint8Array.from({ length: 256 }, (_, i) => i), out = x.slice(); for (let i = 0, j = 0; i < 256; i++) { j = j + s[i] + key[i % key.length] & 255; [s[i], s[j]] = [s[j], s[i]]; } for (let n = 0, i = 0, j = 0; n < out.length; n++) { i = i + 1 & 255; j = j + s[i] & 255; [s[i], s[j]] = [s[j], s[i]]; out[n] ^= s[s[i] + s[j] & 255]; } return out; }

class Jet {
  b: Bytes; r: Reader; old: boolean; size: number; ansi: (b: Bytes) => string; made: number | null = null;
  constructor(b: Bytes) {
    if (b.length < 6144) throw new Error('This database is damaged.'); this.b = b; this.r = new Reader(b); this.old = !b[0x14]; this.size = this.old ? 2048 : 4096;
    const h = new Reader(rc4([0xc7, 0xda, 0x39, 0x6b], b.subarray(0x18, 0x18 + (this.old ? 126 : 128)))); this.ansi = codepage(h.seek(0x3c - 0x18).u16() || 1252); if (!this.old) this.made = h.seek(0x72 - 0x18).f64();
    if (b[2 * this.size] !== 2) throw new Error(b.length > 2 * this.size ? 'This database is locked with a password, or damaged.' : 'This database is damaged.');
  }
  text(x: Bytes): string {
    if (this.old) return this.ansi(x); if (x[0] !== 0xff || x[1] !== 0xfe) return utf16.decode(x); // FF FE: one byte a letter, until a zero turns that off or on
    let s = '', p = 2, thin = true; while (p < x.length) { let e = p; if (thin) { while (e < x.length && x[e]) e++; for (let i = p; i < e; i += 4096) s += String.fromCharCode(...x.subarray(i, Math.min(e, i + 4096))); p = e + 1; } else { while (e + 1 < x.length && x[e]) e += 2; s += utf16.decode(x.subarray(p, e)); p = e + 1; } thin = !thin; } return s;
  }
  /** A row and its flags: 8000 deleted, 4000 moved to another page. */
  slot(page: number, row: number): { at: number; end: number; flags: number } { const top = page * this.size, n = top + (this.old ? 8 : 12), raw = this.r.seek(n + 2 + row * 2).u16(), end = row ? this.r.seek(n + row * 2).u16() & 0x1fff : this.size, at = raw & 0x1fff; if (at > end || end > this.size) throw new Error('damaged'); return { at: top + at, end: Math.min(this.b.length, top + end), flags: raw & 0xc000 }; }
  row(pointer: number) { const s = this.slot(pointer >>> 8, pointer & 255); return this.b.subarray(s.at, s.end); }
  /** Memos and objects: here, in one row elsewhere, or in a chain of rows. */
  long(x: Bytes): Bytes {
    const r = new Reader(x), n = r.u32(), len = n & 0xffffff; let p = r.u32(); if (n >>> 31) return x.subarray(12, 12 + len); if (n & 0x40000000) return this.row(p).subarray(0, len);
    const out: Bytes[] = [], seen = new Set<number>(); let have = 0; while (p && have < len && !seen.has(p)) { seen.add(p); const d = this.row(p); if (d.length < 5) break; p = new Reader(d).u32(); out.push(d.subarray(4)); have += d.length - 4; } const all = new Uint8Array(Math.min(have, len)); let at = 0; for (const d of out) { const k = d.subarray(0, all.length - at); all.set(k, at); at += k.length; } return all;
  }
  map(x: Bytes): number[] { const r = new Reader(x), out: number[] = [], most = Math.ceil(this.b.length / this.size), bits = (m: Bytes, from: number) => { for (let i = 0; i < m.length; i++) if (m[i]) for (let k = 0; k < 8; k++) if (m[i] >> k & 1 && from + i * 8 + k < most) out.push(from + i * 8 + k); }; if (!r.u8()) bits(x.subarray(5), r.u32()); else for (let i = 0; r.left >= 4; i++) { const p = r.u32(); if (p && this.b[p * this.size] === 5) bits(this.b.subarray(p * this.size + 4, (p + 1) * this.size), i * (this.size - 4) * 8); } return out; }
  table(page: number): Table {
    const parts: Bytes[] = [], seen = new Set<number>(); for (let p = page; p && !seen.has(p);) { seen.add(p); const at = p * this.size; if (this.b[at] !== 2) throw new Error('damaged'); parts.push(this.b.subarray(seen.size > 1 ? at + 8 : at, at + this.size)); p = this.r.seek(at + 4).u32(); }
    const d = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of parts) { d.set(x, o); o += x.length; }
    const r = new Reader(d), J = this.old, count = r.seek(J ? 12 : 16).u32(), n = r.seek(J ? 25 : 45).u16(), real = r.seek(J ? 31 : 51).u32(), used = r.seek(J ? 35 : 55).u32(), start = (J ? 43 : 63) + real * (J ? 8 : 12), step = J ? 18 : 25, cols: Col[] = []; let name = start + n * step;
    for (let i = 0; i < n; i++) { const c = start + i * step, len = J ? r.seek(name).u8() : r.seek(name).u16(); name += J ? 1 : 2; cols.push({ type: d[c], id: r.seek(c + (J ? 1 : 5)).u16(), slot: r.u16(), scale: d[c + 12], fixed: !!(d[c + (J ? 13 : 15)] & 1), at: r.seek(c + (J ? 14 : 21)).u16(), len: r.u16(), name: this.text(d.subarray(name, name + len)) }); name += len; }
    return { page, count, cols: cols.sort((x, y) => x.id - y.id), pages: this.map(this.row(used)) };
  }
  *rows(t: Table): Generator<Value[]> {
    for (const p of t.pages) { const at = p * this.size; if (this.b[at] !== 1 || this.r.seek(at + 4).u32() !== t.page) continue; const n = this.r.seek(at + (this.old ? 8 : 12)).u16(); if (n > this.size / 2) continue;
      for (let i = 0; i < n; i++) { let s; try { s = this.slot(p, i); if (s.flags & 0x8000) continue; if (s.flags) { const to = this.r.seek(s.at).u32(); s = this.slot(to >>> 8, to & 255); } } catch { continue; } if (s.end - s.at > 2) { const v = this.record(t, this.b.subarray(s.at, s.end)); if (v) yield v; } } }
  }
  record(t: Table, x: Bytes): Value[] | null {
    const J = this.old, r = new Reader(x), n = J ? r.u8() : r.u16(), mask = x.length - (n + 7 >> 3), off: number[] = []; if (mask < 1) return null; let vars = 0;
    if (t.cols.some(c => !c.fixed)) try {
      if (J) { vars = x[mask - 1]; let jumps = x.length - 1 >> 8; const p = mask - 1 - jumps - 1; if ((p - vars) / 256 < jumps) jumps--; for (let i = 0, k = 0; i <= vars; i++) { while (k < jumps && i === x[mask - 2 - k]) k++; off.push(x[p - i] + k * 256); } }
      else { vars = r.seek(mask - 2).u16(); for (let i = 0; i <= vars; i++) off.push(r.seek(mask - 4 - i * 2).u16()); }
    } catch { return null; }
    return t.cols.map(c => {
      const set = c.id < n && !!(x[mask + (c.id >> 3)] >> (c.id & 7) & 1); if (c.type === 1) return set; if (!set) return null; const from = c.fixed ? c.at + (J ? 1 : 2) : c.slot < vars ? off[c.slot] : -1, to = c.fixed ? from + c.len : off[c.slot + 1]; if (from < 0 || to < from || to > x.length) return null;
      try { return this.value(c, x.subarray(from, to)); } catch { return null; }
    });
  }
  value(c: Col, x: Bytes): Value {
    const r = new Reader(x); switch (c.type) {
      case 2: return r.u8(); case 3: return r.i16(); case 4: case 0x12: return r.i32(); case 5: { const s = decimal(new DataView(x.buffer, x.byteOffset).getBigInt64(0, true), 4); return exact(s.includes('.') ? s.replace(/\.?0+$/, '') : s); }
      case 6: return +r.f32().toPrecision(7); case 7: return r.f64(); case 8: return date(r.f64()); case 9: return x.length ? held(x) : null; case 10: return this.text(x) || null; case 11: { const l = this.long(x); return l.length ? l : null; } case 12: return this.text(this.long(x)).replace(/\r\n?/g, '\n') || null;
      case 15: { const h = hex(Uint8Array.of(x[3], x[2], x[1], x[0], x[5], x[4], x[7], x[6], ...x.subarray(8, 16))); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; }
      case 16: { let v = 0n; r.skip(1); for (let i = 0; i < 4; i++) v = v << 32n | BigInt(r.u32()); const s = decimal(x[0] & 128 ? -v : v, c.scale); return exact(s.includes('.') ? s.replace(/\.?0+$/, '') : s); }
      case 19: return big(new DataView(x.buffer, x.byteOffset).getBigInt64(0, true)); case 20: { const s = String.fromCharCode(...x), d = +s.slice(0, 19), n = +s.slice(20, 32); return Number.isFinite(d + n) ? when(-62135596800000 + (d - 1) * 864e5 + n * 1000) : null; } default: return held(x);
    }
  }
}
/** Days since the end of 1899. A time on day zero is only a time. */
const date = (d: number) => { const t = Math.round(ZERO + Math.trunc(d) * 864e5 + Math.abs(d % 1) * 864e5); return !Number.isFinite(d) ? null : t >= ZERO && t < ZERO + 864e5 ? clock(Math.round((t - ZERO) / 1000) * 1000) : when(Math.round(t / 1000) * 1000); };

export function access({ bytes }: Input): Opened {
  const db = new Jet(bytes), read = (t: Table, most = CAP) => { const out: Value[][] = []; for (const v of db.rows(t)) { out.push(v); if (out.length >= most) break; } return out; };
  const list = db.table(2), at = (n: string) => list.cols.findIndex(c => c.name === n), [id, name, type, flags] = ['Id', 'Name', 'Type', 'Flags'].map(at); if (id < 0 || name < 0 || type < 0) throw new Error('This database is damaged.');
  const all = read(list).filter(v => v[type] === 1).map(v => ({ name: String(v[name]), page: (v[id] as number) & 0xffffff, own: !((v[flags] as number) & 0x80000002) && !/^(MSys|~TMP|f_[0-9A-F]{32}_)/.test(String(v[name])) }));
  // Attachments and lists of values stand in hidden tables of their own, one row for each item.
  const items = new Map<string, Map<number, string>>(), inner = all.find(t => t.name === 'MSysComplexColumns');
  if (inner) try { const t = db.table(inner.page), k = (n: string) => t.cols.findIndex(c => c.name === n); for (const v of read(t)) try { const flat = db.table((v[k('FlatTableID')] as number) & 0xffffff), show = flat.cols.findIndex(c => c.name === 'FileName' || /^value$/i.test(c.name)), key = flat.cols.findIndex(c => c.name.startsWith('_') && c.name.length > 20 || c.name === `_${v[k('ColumnName')]}`), m = new Map<number, string>(); if (show < 0 || key < 0) continue; for (const f of read(flat)) { const n = f[key] as number, s = f[show]; if (s !== null) m.set(n, m.has(n) ? `${m.get(n)}, ${s}` : String(s)); } items.set(`${(v[k('ConceptualTableID')] as number) & 0xffffff}/${v[k('ColumnName')]}`, m); } catch { /* this column stays empty */ } } catch { /* no such columns */ }
  const sheets: Sheet[] = [], lost: string[] = [], shots: { names: string[]; rows: Value[][] }[] = []; let cells = 6e6, short = false;
  for (const { name, page } of all.filter(t => t.own).sort((x, y) => x.name.localeCompare(y.name))) try {
    const t = db.table(page), most = Math.max(50, Math.min(CAP, Math.floor(cells / Math.max(1, t.cols.length)))), rows = read(t, most), names = t.cols.map(c => c.name); cells -= rows.length * t.cols.length; if (rows.length < Math.min(most, t.count)) short = true;
    t.cols.forEach((c, i) => { if (c.type === 0x12) { const m = items.get(`${page}/${c.name}`); for (const v of rows) v[i] = m?.get(v[i] as number) ?? null; } }); if (t.cols.some(c => c.type === 11)) shots.push({ names, rows: rows.slice(0, 200) });
    sheets.push({ name, header: true, rows: [names, ...rows.map(v => v.map(x => x instanceof Uint8Array ? held(x) : x))], total: Math.max(rows.length < most ? 0 : t.count, rows.length) + 1 });
  } catch { lost.push(name); }
  if (!sheets.length && lost.length) throw new Error('This database is damaged.');
  return tables(sheets, { Created: db.made && db.made > 30000 && db.made < 80000 ? when(ZERO + Math.floor(db.made) * 864e5)?.slice(0, 10) : undefined, 'Could not read': lost.join(', ') || undefined, Damage: short ? 'Some rows could not be read' : undefined }, cards(shots));
}
