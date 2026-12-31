import { Reader, concat } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
export type Value = null | number | string | Uint8Array;
export type Row = Record<string, Value>;

/** Reads whole tables out of a SQLite file. Enough for programs that use one as their document. */
export class Sqlite {
  private readonly r: Reader; private readonly page: number; private readonly use: number; private readonly utf: string; private readonly master: Row[];
  constructor(b: Bytes) {
    this.r = new Reader(b, false); if (this.r.str(15) !== 'SQLite format 3') throw new Error('not a database'); const p = this.r.seek(16).u16(); this.page = p === 1 ? 65536 : p; if (this.page < 512) throw new Error('damaged database'); this.use = this.page - b[20];
    this.utf = ['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][this.r.seek(56).u32()] ?? 'utf-8'; this.master = this.scan(1, ['type', 'name', 'tbl_name', 'rootpage', 'sql']);
  }
  has(t: string) { return this.master.some(m => m.type === 'table' && m.name === t); }
  get tables() { return this.master.filter(m => m.type === 'table').map(m => String(m.name)); }
  /** Every row of a table. Later-added columns that a row lacks are null. */
  rows(t: string): Row[] {
    const m = this.master.find(m => m.type === 'table' && m.name === t); if (!m) return []; const sql = String(m.sql), body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')')), cols: string[] = []; let d = 0, last = 0, key = -1;
    const take = (s: string) => { s = s.trim(); if (!s || /^(primary|unique|check|foreign|constraint)\b/i.test(s)) return; if (/\binteger\s+primary\s+key/i.test(s)) key = cols.length; cols.push(/^["'`[]/.test(s) ? s.slice(1, s.slice(1).search(/["'`\]]/) + 1) : s.split(/[\s(]/)[0]); };
    for (let i = 0; i < body.length; i++) { const c = body[i]; if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && !d) { take(body.slice(last, i)); last = i + 1; } } take(body.slice(last));
    return this.scan(Number(m.rootpage), cols, key);
  }
  private varint() { let x = 0; for (let i = 0; i < 9; i++) { const c = this.r.u8(); if (i === 8) return x * 256 + c; x = x * 128 + (c & 127); if (c < 128) break; } return x; }
  private scan(root: number, cols: string[], key = -1) {
    const out: Row[] = [], seen = new Set<number>(), r = this.r, todo = [root];
    while (todo.length) {
      const n = todo.pop()!, base = (n - 1) * this.page; if (seen.has(n) || n < 1 || base >= r.b.length) continue; seen.add(n); const h = base + (n === 1 ? 100 : 0), kind = r.seek(h).u8(); r.skip(2); const cells = r.u16(), inner = kind === 5; if (kind !== 5 && kind !== 13) continue;
      const at: number[] = []; r.seek(h + (inner ? 12 : 8)); for (let i = 0; i < cells; i++) at.push(base + r.u16());
      if (inner) { const kids = at.map(p => r.seek(p).u32()); kids.push(r.seek(h + 8).u32()); todo.push(...kids.reverse()); continue; }
      for (const p of at) { r.seek(p); const size = this.varint(), id = this.varint(); if (size > r.b.length) continue; try { out.push(this.row(this.body(size), cols, key, id)); } catch { /* a damaged row is left out */ } }
    }
    return out;
  }
  private body(size: number): Bytes {
    const r = this.r, max = this.use - 35; if (size <= max) return r.bytes(size); const min = Math.floor((this.use - 12) * 32 / 255) - 23, k = min + (size - min) % (this.use - 4), here = k <= max ? k : min, parts = [r.bytes(here)]; let left = size - here, next = r.u32();
    while (left > 0 && next) { r.seek((next - 1) * this.page); next = r.u32(); const n = Math.min(left, this.use - 4); parts.push(r.bytes(n)); left -= n; } if (left) throw new Error('cut short'); return concat(parts);
  }
  private row(b: Bytes, cols: string[], key: number, id: number): Row {
    const r = new Reader(b, false), out: Row = {}, vi = () => { let x = 0; for (let i = 0; i < 9; i++) { const c = r.u8(); x = x * 128 + (c & 127); if (c < 128) break; } return x; }, head = vi(), types: number[] = []; while (r.pos < head) types.push(vi()); r.seek(head);
    cols.forEach((c, i) => {
      const t = types[i]; let v: Value = null; if (t === undefined || t === 0) v = null; else if (t === 1) v = r.i8(); else if (t === 2) v = r.i16(); else if (t === 3) v = r.u24() << 8 >> 8; else if (t === 4) v = r.i32(); else if (t === 5) v = r.i16() * 2 ** 32 + r.u32(); else if (t === 6) v = r.i64(); else if (t === 7) v = r.f64(); else if (t === 8) v = 0; else if (t === 9) v = 1;
      else if (t >= 12) { const s = r.bytes(t - 12 >> 1); v = t & 1 ? new TextDecoder(this.utf).decode(s) : s as Uint8Array; } out[c] = i === key && v === null ? id : v;
    }); return out;
  }
}
