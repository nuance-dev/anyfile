import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

type Value = number | string | null | Bytes;
/** Just enough SQLite to read whole tables in order. */
export class Sqlite {
  private r: Reader; private page: number; private usable: number; private tables = new Map<string, { root: number; cols: string[]; key: number }>();
  constructor(b: Bytes) {
    this.r = new Reader(b, false); this.r.seek(16); const p = this.r.u16(); this.page = p === 1 ? 65536 : p; this.usable = this.page - b[20]; if (b[0] !== 0x53 || this.page < 512) throw new Error('not a database');
    for (const [, row] of this.walk(1, 1e5)) { if (row[0] !== 'table' || typeof row[4] !== 'string') continue; const cols: string[] = []; let key = -1, d = 0, cut = ''; const sql = row[4]; for (const c of sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')')) + ',') { if (c === '(') d++; if (c === ')') d--; if (c === ',' && !d) { const w = cut.trim(); cut = ''; if (!w || /^(foreign|primary|unique|check|constraint)\b/i.test(w)) continue; if (/\binteger\s+primary\s+key\b/i.test(w)) key = cols.length; cols.push(/^["'`[]?([^"'`\]\s]+)/.exec(w)?.[1] ?? w); } else cut += c; } this.tables.set(String(row[1]), { root: Number(row[3]), cols, key }); }
  }
  has(t: string) { return this.tables.has(t); }
  rows(t: string, max = 1e6): Record<string, Value>[] { const d = this.tables.get(t); if (!d) return []; const out: Record<string, Value>[] = []; for (const [id, v] of this.walk(d.root, max)) { const o: Record<string, Value> = {}; d.cols.forEach((c, i) => { o[c] = i === d.key ? id : v[i] ?? null; }); out.push(o); } return out; }
  private int(): number { let v = 0; const r = this.r; for (let i = 0; i < 8; i++) { const c = r.u8(); v = v * 128 + (c & 127); if (c < 128) return v; } return v * 256 + r.u8(); }
  private walk(root: number, max: number) { const out: [number, Value[]][] = [], seen = new Set<number>(); const go = (n: number) => {
    if (seen.has(n) || out.length >= max) return; seen.add(n); const base = (n - 1) * this.page, h = base + (n === 1 ? 100 : 0), r = this.r, kind = r.seek(h).u8(), cells = r.seek(h + 3).u16();
    if (kind === 5) { for (let i = 0; i < cells; i++) go(r.seek(base + r.seek(h + 12 + 2 * i).u16()).u32()); go(r.seek(h + 8).u32()); return; } if (kind !== 13) return;
    for (let i = 0; i < cells && out.length < max; i++) { r.seek(base + r.seek(h + 8 + 2 * i).u16()); const size = this.int(), id = this.int(); if (size > r.b.length) throw new Error('damaged'); const most = this.usable - 35; let body: Bytes; if (size <= most) body = r.bytes(size); else { const min = Math.floor((this.usable - 12) * 32 / 255) - 23, k = min + (size - min) % (this.usable - 4), local = k <= most ? k : min, all = new Uint8Array(size); all.set(r.bytes(local)); let o = local, next = r.u32(), guard = 0; while (next && o < size && guard++ < 1e6) { r.seek((next - 1) * this.page); next = r.u32(); const m = Math.min(size - o, this.usable - 4); all.set(r.bytes(m), o); o += m; } body = all; } out.push([id, this.record(body)]); }
  }; go(root); return out; }
  private record(b: Bytes): Value[] {
    const keep = this.r, r = new Reader(b, false); this.r = r; try { const end = this.int(), types: number[] = []; while (r.pos < end) types.push(this.int()); r.seek(end); return types.map((t): Value => { if (t === 0) return null; if (t === 8 || t === 9) return t - 8; if (t === 7) return r.f64(); if (t === 6) { const v = r.i64(); return v; } if (t < 6) { const n = [0, 1, 2, 3, 4, 6][t]; let v = r.i8(); for (let i = 1; i < n; i++) v = v * 256 + r.u8(); return v; } const n = (t - 12) >> 1, x = r.bytes(n); return t & 1 ? new TextDecoder().decode(x) : x; }); } finally { this.r = keep; }
  }
}
