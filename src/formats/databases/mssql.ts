import { concat, Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { big, CAP, clock, decimal, exact, hex, tables, when, type Sheet } from './kit.ts';
import { codepage, type Decode } from './codepage.ts';
import { cards, held } from './pictures.ts';

const PAGE = 8192, DAY1 = -62135596800000, DAY1900 = -2208988800000;
interface Rec { fixed: Bytes; nulls: Bytes; count: number; vars: { b: Bytes; far: boolean }[] }
interface Phys { col: number; type: number; len: number; prec: number; scale: number; at: number; nul: number; bit: number }
const LCID: Record<number, number> = { 0x419: 1251, 0x422: 1251, 0x402: 1251, 0x42f: 1251, 0x411: 932, 0x804: 936, 0x412: 949, 0x404: 950, 0x408: 1253, 0x41f: 1254, 0x40d: 1255, 0x401: 1256, 0x420: 1256, 0x429: 1256, 0x415: 1250, 0x405: 1250, 0x40e: 1250, 0x41a: 1250, 0x424: 1250, 0x418: 1250, 0x41b: 1250, 0x427: 1257, 0x425: 1257, 0x426: 1257, 0x41e: 874, 0x42a: 1258 };

class Mdf {
  readonly b: Bytes; readonly r: Reader; readonly pages: number; units = new Map<string, number[]>(); hurt = false;
  constructor(b: Bytes) {
    this.b = b; this.r = new Reader(b); this.pages = Math.floor(b.length / PAGE); const { r } = this;
    for (let p = 0; p < this.pages; p++) { const at = p * PAGE; if (b[at + 1] !== 1) continue; const map = Math.max(1, Math.floor(p / 8088) * 8088), free = map * PAGE + 100 + p % 8088; if (map < this.pages && !(b[free] & 0x40)) continue; const k = `${r.seek(at + 24).u32()}:${r.seek(at + 6).u16()}`, l = this.units.get(k); if (l) l.push(p); else this.units.set(k, [p]); }
  }
  /** The live records of one allocation, in the order of its page chain when it has one. */
  *records(key: string): Generator<Rec> {
    const own = this.units.get(key); if (!own) return; const { r } = this, set = new Set(own), order: number[] = [], heads = own.filter(p => { const v = r.seek(p * PAGE + 8).u32(); return !v || !set.has(v); });
    for (const h of heads) for (let p = h; set.has(p); p = r.seek(p * PAGE + 16).u32()) { set.delete(p); order.push(p); } order.push(...set);
    for (const p of order) { const at = p * PAGE, n = r.seek(at + 22).u16(); if (n > 4000) { this.hurt = true; continue; } for (let i = 0; i < n; i++) { const o = r.seek(at + PAGE - 2 - i * 2).u16(); if (o < 96 || o > PAGE - 8) continue; const kind = this.b[at + o] >> 1 & 7; if (kind > 1) continue; try { yield this.record(this.b.subarray(at + o, at + PAGE)); } catch { this.hurt = true; } } }
  }
  private record(x: Bytes): Rec {
    const r = new Reader(x), a = r.u8(); r.skip(1); const end = r.u16(); if (end < 4 || end > x.length) throw new Error('damaged'); r.seek(end); const count = r.u16(), nulls = r.bytes(count + 7 >> 3), vars: Rec['vars'] = [];
    if (a & 0x20) { const n = r.u16(); if (n > 1100) throw new Error('damaged'); const ends = Array.from({ length: n }, () => r.u16()); let p = r.pos; for (const e of ends) { const to = e & 0x7fff; vars.push({ b: x.subarray(p, Math.max(p, to)), far: !!(e & 0x8000) }); p = Math.max(p, to); } } return { fixed: x.subarray(0, end), nulls, count, vars };
  }
  /** A value kept outside its row: a piece, or a tree of pieces. */
  far(page: number, file: number, slot: number, out: Bytes[], depth = 0): void {
    const at = page * PAGE; if (file !== 1 || page >= this.pages || depth > 8 || out.length > 2e5) throw new Error('elsewhere'); const { r, b } = this, o = r.seek(at + PAGE - 2 - slot * 2).u16(), p = at + o; if (o < 96) throw new Error('damaged'); const len = r.seek(p + 2).u16(), type = r.seek(p + 12).u16(), end = Math.min(at + PAGE, p + len);
    if (type === 3) out.push(b.subarray(p + 14, end)); else if (type === 0) out.push(b.subarray(p + 20, Math.min(at + PAGE, p + 20 + r.u16()))); else if (type === 5 || type === 2) { const n = r.seek(p + 16).u16(), from = type === 5 ? 24 : 20, step = type === 5 ? 12 : 16; for (let i = 0; i < n && i < 600; i++) { r.seek(p + from + i * step + step - 8); const q = r.u32(), f = r.u16(); this.far(q, f, r.u16(), out, depth + 1); } } else if (type !== 8) throw new Error('damaged');
  }
  whole(x: Bytes, old: boolean): Bytes { const r = new Reader(x), out: Bytes[] = []; if (old) { r.seek(8); const p = r.u32(), f = r.u16(); this.far(p, f, r.u16(), out); } else for (let at = 12; at + 12 <= x.length; at += 12) { r.seek(at + 4); const p = r.u32(), f = r.u16(); this.far(p, f, r.u16(), out); } return concat(out); }
}
const utf16 = new TextDecoder('utf-16le');
export function mssql({ bytes: b }: Input): Opened {
  if (b.length < 20 * PAGE || b[0] !== 1 || b[1] !== 15) throw new Error('This is not a SQL Server database.'); const db = new Mdf(b), i64 = (x: Bytes, o: number) => new DataView(x.buffer, x.byteOffset).getBigUint64(o, true), u32 = (x: Bytes, o: number) => new Reader(x, true, o).u32(), u16 = (x: Bytes, o: number) => new Reader(x, true, o).u16(), key = (au: bigint) => `${au >> 16n & 0xffffffffn}:${au >> 48n}`;
  const units = new Map<string, bigint>(); for (const { fixed: f } of db.records('7:0')) if (f[12] === 1) units.set(String(i64(f, 13)), i64(f, 4)); if (!units.size) throw new Error('This database is damaged, or older than SQL Server 2005.');
  const sets = new Map<number, { id: string; part: number; packed: number }[]>(); for (const { fixed: f } of db.records('5:0')) { const major = u32(f, 13), minor = u32(f, 17); if (minor > 1) continue; const s = { id: String(i64(f, 4)), part: u32(f, 21), packed: f.length > 39 ? f[39] : 0 }, l = sets.get(major); if (l) l.push(s); else sets.set(major, [s]); }
  const sys = function* (id: number): Generator<Rec> { for (const s of sets.get(id) ?? []) { const au = units.get(s.id); if (au !== undefined) yield* db.records(key(au)); } }, name = (r: Rec) => utf16.decode(r.vars[0]?.b ?? new Uint8Array());
  const spaces = new Map<number, string>(); for (const r of sys(64)) if (r.fixed[4] === 50) spaces.set(u32(r.fixed, 5), name(r));
  const tabs: { id: number; name: string }[] = []; for (const r of sys(34)) { const f = r.fixed; if (f[17] !== 0x55 || f[18] !== 0x20) continue; const s = spaces.get(u32(f, 8)) ?? 'dbo'; tabs.push({ id: u32(f, 4), name: s === 'dbo' ? name(r) : `${s}.${name(r)}` }); }
  const bare = tabs.map(t => t.name.replace(/^.*?\./, '')); if (new Set(bare).size === bare.length) tabs.forEach((t, i) => { t.name = bare[i]; });
  const wanted = new Set(tabs.map(t => t.id)), cols = new Map<number, Map<number, { name: string; cp: number }>>(); for (const r of sys(41)) { const f = r.fixed, id = u32(f, 4); if (!wanted.has(id) || u16(f, 8)) continue; let m = cols.get(id); if (!m) cols.set(id, m = new Map()); m.set(u32(f, 10), { name: name(r), cp: LCID[u32(f, 23) & 0xffff] ?? 1252 }); }
  const need = new Set(tabs.flatMap(t => (sets.get(t.id) ?? []).map(s => s.id))), phys = new Map<string, Phys[]>(); for (const { fixed: f } of db.records('3:0')) { const rs = String(i64(f, 4)); if (!need.has(rs)) continue; const ti = u32(f, 28), type = ti & 255, len = type === 106 || type === 108 ? 0 : ti >>> 8 & 0xffff; let l = phys.get(rs); if (!l) phys.set(rs, l = []); l.push({ col: u32(f, 16), type, len, prec: ti >>> 8 & 255, scale: type === 106 || type === 108 ? ti >>> 16 & 255 : ti >>> 8 & 255, at: u32(f, 44) << 16 >> 16, nul: u32(f, 48) & 0xffff, bit: f[52] }); }
  if (!phys.size) { // the 2005 version keeps the same facts in two tables: which column of the table, and where it lies
    const link = new Map<string, number>(); for (const { fixed: f } of db.records('4:0')) { const rs = String(i64(f, 4)); if (need.has(rs)) link.set(`${rs}:${u32(f, 16)}`, u32(f, 12)); }
    for (const { fixed: f } of db.records('13:0')) { const rs = String(i64(f, 4)), col = link.get(`${rs}:${u32(f, 12)}`); if (col === undefined) continue; let l = phys.get(rs); if (!l) phys.set(rs, l = []); l.push({ col, type: f[22], len: u16(f, 23), prec: f[25], scale: f[26], at: u16(f, 31) << 16 >> 16, nul: u16(f, 37), bit: f[39] }); }
  }
  const decs = new Map<number, Decode>(), dec = (cp: number) => { let d = decs.get(cp); if (!d) decs.set(cp, d = codepage(cp)); return d; }, sheets: Sheet[] = [], shots: { names: string[]; rows: (Cell | Bytes)[][] }[] = []; let packed = 0, cells = 6e6;
  for (const t of tabs.sort((x, y) => x.name < y.name ? -1 : 1)) {
    const kept = new Set((sets.get(t.id) ?? []).flatMap(s => phys.get(s.id)?.map(p => p.col) ?? [])), own = [...cols.get(t.id) ?? []].filter(([id]) => kept.has(id)).sort((x, y) => x[0] - y[0]); if (!own.length) continue; const rows: (Cell | Bytes)[][] = [], cap = Math.max(50, Math.min(CAP, Math.floor(cells / own.length))); let total = 0, tight = false, pics = false;
    for (const s of (sets.get(t.id) ?? []).sort((x, y) => x.part - y.part)) {
      if (s.packed) { tight = true; continue; } const au = units.get(s.id), ph = new Map(phys.get(s.id)?.map(p => [p.col, p])); if (au === undefined) continue;
      for (const r of db.records(key(au))) { total++; if (rows.length < cap) rows.push(own.map(([id, c]) => { const p = ph.get(id); if (!p) return null; let v: Cell | Bytes; try { v = value(db, r, p, dec(c.cp)); } catch (e) { v = String(e).includes('elsewhere') ? '…' : null; if (v === null) db.hurt = true; } if (v instanceof Uint8Array && v.length > 60) pics = true; return v; })); }
    }
    if (tight) packed++; cells -= rows.length * own.length; const names = own.map(([, c]) => c.name); if (pics) shots.push({ names, rows: rows.slice(0, 200) }); sheets.push({ name: t.name, header: true, total: total + 1, rows: [names, ...rows.map(r => r.map(v => v instanceof Uint8Array ? held(v) : v))] });
  }
  return tables(sheets, { Damage: db.hurt ? 'Some values could not be read' : undefined, 'Not shown': packed ? `${packed} compressed table${packed > 1 ? 's' : ''}` : undefined }, cards(shots));
}
function value(db: Mdf, r: Rec, p: Phys, dec: Decode): Cell | Bytes {
  if (p.nul && (p.nul > r.count || r.nulls[p.nul - 1 >> 3] >> (p.nul - 1 & 7) & 1)) return null; let x: Bytes;
  if (p.at < 0) { const v = r.vars[-p.at - 1]; if (!v) return p.type === 104 ? null : ''; x = v.b; if (v.far) x = db.whole(x, p.type === 34 || p.type === 35 || p.type === 99); } else x = r.fixed.subarray(p.at); const q = new Reader(x), units = (n: number, scale: number) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + x[i]; return v / 10 ** scale * 1000; }, tb = (s: number) => s <= 2 ? 3 : s <= 4 ? 4 : 5, sc = Math.min(7, p.scale), date = (o: number) => DAY1 + (x[o] | x[o + 1] << 8 | x[o + 2] << 16) * 864e5;
  switch (p.type) {
    case 48: return x[0]; case 52: return q.i16(); case 56: return q.i32(); case 127: return big(q.v.getBigInt64(0, true)); case 59: return +q.f32().toPrecision(7); case 62: return q.f64(); case 104: return !!(x[0] >> p.bit & 1);
    case 60: return exact(money(q.v.getBigInt64(0, true))); case 122: return exact(money(BigInt(q.i32()))); case 106: case 108: { const n = p.prec <= 9 ? 4 : p.prec <= 19 ? 8 : p.prec <= 28 ? 12 : 16; let v = 0n; for (let i = n; i > 0; i--) v = v << 8n | BigInt(x[i]); return exact(decimal(x[0] ? v : -v, p.scale)); }
    case 61: { const t = q.i32(), d = q.i32(); return when(DAY1900 + d * 864e5 + Math.round(t * 10 / 3)); } case 58: { const m = q.u16(); return when(DAY1900 + q.u16() * 864e5 + m * 6e4); } case 40: return when(date(0)); case 41: return clock(units(tb(sc), sc)); case 42: return when(date(tb(sc)) + units(tb(sc), sc), true);
    case 43: { const n = tb(sc), off = q.seek(n + 3).i16(), s = when(date(n) + units(n, sc) + off * 6e4, true); return `${s} ${off < 0 ? '-' : '+'}${clock(Math.abs(off) * 6e4).slice(0, 5)}`; }
    case 36: { const h = hex(x, 16), f = (a: number, n: number) => h.slice(a, a + n).match(/../g)!.reverse().join(''); return `${f(0, 8)}-${f(8, 4)}-${f(12, 4)}-${h.slice(16, 20)}-${h.slice(20)}`; }
    case 231: case 99: return utf16.decode(x); case 239: return utf16.decode(x.subarray(0, p.len)).trimEnd(); case 167: case 35: return dec(x); case 175: return dec(x.subarray(0, p.len)).trimEnd(); case 173: return x.slice(0, p.len); case 189: return hex(x, 8); case 241: return `XML, ${x.length} bytes`; default: return x;
  }
}
const money = (v: bigint) => { const s = decimal(v, 4); return s.endsWith('0000') ? s.slice(0, -5) : s.replace(/0{1,2}$/, ''); };
