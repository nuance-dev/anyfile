import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export type Value = null | number | string | Uint8Array;
const dec = new TextDecoder(), INT = [0, 1, 2, 3, 4, 6, 8];
/** Reads whole tables out of a small SQLite file. No SQL, no indexes: enough for documents that are databases. */
export class Sqlite {
  readonly b: Bytes; readonly page: number; readonly use: number; readonly app: number; tables = new Map<string, { root: number; cols: string[]; key: string }>();
  constructor(b: Bytes) {
    this.b = b; const r = new Reader(b, false); if (r.str(15) !== 'SQLite format 3') throw new Error('not a database'); const p = r.seek(16).u16(); this.page = p === 1 ? 65536 : p; if (this.page < 512 || this.page & this.page - 1) throw new Error('damaged'); this.use = this.page - b[20]; this.app = r.seek(68).u32();
    for (const [type, name, , root, sql] of this.walk(1)) if (type === 'table' && typeof sql === 'string' && typeof root === 'number') { const body = sql.slice(sql.indexOf('(') + 1).replace(/\([^()]*\)/g, ''), defs = body.split(',').map(s => s.trim()), cols = defs.map(s => /^["'`[]?([\w-]+)/.exec(s)?.[1] ?? '').filter(c => c && !/^(UNIQUE|PRIMARY|FOREIGN|CHECK|CONSTRAINT)$/i.test(c)); this.tables.set(String(name), { root, cols, key: /^["'`[]?([\w-]+)["'`\]]?\s+INTEGER\s+PRIMARY\s+KEY/i.exec(defs.find(d => /INTEGER\s+PRIMARY\s+KEY/i.test(d)) ?? '')?.[1] ?? '' }); }
  }
  *rows(name: string): Generator<Record<string, Value>> { const t = this.tables.get(name); if (!t) return; for (const v of this.walk(t.root)) { const o: Record<string, Value> = {}; t.cols.forEach((c, i) => { o[c] = v[i] ?? null; }); if (t.key) o[t.key] ??= v[v.length - 1]; yield o; } }
  /** Rows of a table as plain lists; the row number comes last. */
  private *walk(root: number): Generator<Value[]> {
    const stack = [root], seen = new Set<number>(), { b, page } = this;
    while (stack.length) {
      const n = stack.pop()!; if (n < 1 || seen.has(n) || (n - 1) * page >= b.length) continue; seen.add(n); const at = (n - 1) * page, h = at + (n === 1 ? 100 : 0), r = new Reader(b, false, h), type = r.u8(); r.skip(2); const count = r.u16(); r.skip(3);
      if (type === 5) { const right = r.u32(), kids: number[] = []; for (let i = 0; i < count; i++) kids.push(r.seek(at + r.seek(h + 12 + i * 2).u16()).u32()); stack.push(right, ...kids.reverse()); continue; } if (type !== 13) throw new Error('damaged');
      for (let i = 0; i < count; i++) {
        r.seek(at + r.seek(h + 8 + i * 2).u16()); const size = this.var(r), id = this.var(r); if (size > b.length) throw new Error('damaged'); const max = this.use - 35, min = Math.floor((this.use - 12) * 32 / 255) - 23, k = min + (size - min) % (this.use - 4), here = size <= max ? size : k <= max ? k : min; let d = r.bytes(here);
        if (here < size) { const full = new Uint8Array(size); full.set(d); let o = here, next = r.u32(); while (next && o < size) { const q = (next - 1) * page; if (q < 0 || q + 4 > b.length) throw new Error('cut short'); const m = Math.min(this.use - 4, size - o); full.set(b.subarray(q + 4, q + 4 + m), o); o += m; next = r.v.getUint32(q); } d = full; }
        const c = new Reader(d, false), end = this.var(c), types: number[] = []; while (c.pos < end) types.push(this.var(c)); c.seek(end);
        const v: Value[] = types.map(t => { if (t === 0) return null; if (t === 7) return c.f64(); if (t === 8) return 0; if (t === 9) return 1; if (t < 7) { if (t >= 5) return t === 6 ? c.i64() : c.i16() * 2 ** 32 + c.u32(); let x = 0; for (let j = 0; j < INT[t]; j++) x = x << 8 | c.u8(); const s = 32 - INT[t] * 8; return x << s >> s; } const m = t - 12 >> 1, raw = c.bytes(m); return t & 1 ? dec.decode(raw) : raw as Uint8Array; }); v.push(id); yield v;
      }
    }
  }
  private var(r: Reader) { let v = 0; for (let i = 0; i < 8; i++) { const c = r.u8(); v = v * 128 + (c & 127); if (c < 128) return v; } return v * 256 + r.u8(); }
}
