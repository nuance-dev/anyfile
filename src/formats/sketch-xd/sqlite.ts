// Reads rows out of a SQLite file. Enough for documents kept in one: whole tables, no indexes, no journal.
import type { Bytes } from '../../core/types.ts';
export type Value = null | number | string | Bytes;
export class Sqlite {
  readonly b: Bytes; readonly v: DataView; readonly page: number; readonly use: number; readonly code: string; tables = new Map<string, { root: number; cols: string[] }>();
  constructor(b: Bytes) {
    this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (String.fromCharCode(...b.subarray(0, 15)) !== 'SQLite format 3') throw new Error('not SQLite');
    const p = this.v.getUint16(16); this.page = p === 1 ? 65536 : p; if (this.page < 512) throw new Error('bad page size'); this.use = this.page - b[20]; this.code = b[59] === 2 ? 'utf-16le' : b[59] === 3 ? 'utf-16be' : 'utf-8';
    for (const r of this.rows(1)) if (r[0] === 'table' && typeof r[3] === 'number') { const sql = String(r[4]), body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')')); this.tables.set(String(r[1]).toLowerCase(), { root: r[3], cols: body.replace(/\([^()]*\)/g, '').split(',').map(c => c.trim().split(/\s+/)[0].replace(/^["'`[]|["'`\]]$/g, '').toLowerCase()) }); }
  }
  private varint(p: number): [number, number] { let r = 0; for (let i = 0; i < 9; i++) { const c = this.b[p + i]; if (c === undefined) throw new RangeError('past the end'); if (i === 8) return [r * 256 + c, p + 9]; r = r * 128 + (c & 127); if (c < 128) return [r, p + i + 1]; } return [r, p + 9]; }
  private *rows(root: number, seen = new Set<number>()): Generator<Value[]> {
    if (seen.has(root) || root < 1 || root * this.page > this.b.length + this.page) return; seen.add(root);
    const at = (root - 1) * this.page, h = root === 1 ? at + 100 : at, kind = this.b[h], n = this.v.getUint16(h + 3), cells = h + (kind === 5 ? 12 : 8);
    if (kind === 5) { for (let i = 0; i < n; i++) yield* this.rows(this.v.getUint32(at + this.v.getUint16(cells + i * 2)), seen); yield* this.rows(this.v.getUint32(h + 8), seen); return; }
    if (kind !== 13) return;
    for (let i = 0; i < n; i++) { let p = at + this.v.getUint16(cells + i * 2), size, id; [size, p] = this.varint(p); [id, p] = this.varint(p); yield this.record(this.payload(p, size), id); }
  }
  private payload(p: number, size: number): Bytes {
    if (size > this.b.length) throw new Error('bad record'); const max = this.use - 35; if (size <= max) return this.b.subarray(p, p + size);
    const min = Math.floor((this.use - 12) * 32 / 255) - 23, k = min + (size - min) % (this.use - 4), here = k <= max ? k : min, out = new Uint8Array(size); out.set(this.b.subarray(p, p + here)); let n = here, next = this.v.getUint32(p + here);
    while (n < size && next) { const q = (next - 1) * this.page, part = this.b.subarray(q + 4, q + 4 + Math.min(this.use - 4, size - n)); if (!part.length) break; out.set(part, n); n += part.length; next = this.v.getUint32(q); }
    return out;
  }
  private record(b: Bytes, id: number): Value[] {
    const s = new Sub(b, this.code), end = s.varint(), types: number[] = []; while (s.p < end) types.push(s.varint()); s.p = end;
    return types.map((t, i) => { const v = s.value(t); return v === null && i === 0 ? id : v; });
  }
  /** Every row of a table, by column name. */
  *all(name: string): Generator<Record<string, Value>> { const t = this.tables.get(name.toLowerCase()); if (t) for (const r of this.rows(t.root)) yield Object.fromEntries(t.cols.map((c, i) => [c, r[i] ?? null])); }
}
class Sub {
  p = 0; readonly b: Bytes; readonly v: DataView; readonly code: string;
  constructor(b: Bytes, code: string) { this.code = code; this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  varint() { let r = 0; for (let i = 0; i < 9; i++) { const c = this.b[this.p++]; if (c === undefined) throw new RangeError('past the end'); r = i === 8 ? r * 256 + c : r * 128 + (c & 127); if (c < 128) break; } return r; }
  value(t: number): Value {
    const p = this.p; if (t === 0) return null; if (t === 8) return 0; if (t === 9) return 1; if (t === 7) { this.p += 8; return this.v.getFloat64(p); }
    if (t < 7) { const n = [0, 1, 2, 3, 4, 6, 8][t]; this.p += n; let r = this.v.getInt8(p); for (let i = 1; i < n; i++) r = r * 256 + this.b[p + i]; return r; }
    const n = t - 12 >> 1; this.p += n; const s = this.b.subarray(p, p + n); return t & 1 ? new TextDecoder(this.code).decode(s) : s;
  }
}
