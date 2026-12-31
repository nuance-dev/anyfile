import { Reader } from '../../core/bytes.ts';
import { near } from '../../core/far.ts';
import type { Bytes, Cell, Far, Input, Opened } from '../../core/types.ts';
import { big, blob, CAP, tables, when, type Sheet } from './kit.ts';

// Bound the temporary buffer for a single record, even for a file read in pieces.
const MAX_RECORD = 64 * 1024 * 1024, MAX_COLUMNS = 32767;
type Val = null | number | bigint | string | Uint8Array;
interface Col { name: string; type: string; key: boolean; virtual: boolean; def: Cell }
interface Table { name: string; root: number; sql: string; cols: Col[]; id: number; keyed: number[] | null }

/** Splits SQL at top-level commas. Quotes, comments and brackets keep theirs. */
export function split(s: string, by = ','): string[] {
  const out: string[] = []; let d = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') { for (i++; i < s.length; i++) if (s[i] === c) { if (s[i + 1] === c) i++; else break; } }
    else if (c === '[') { i = s.indexOf(']', i); if (i < 0) break; }
    else if (c === '-' && s[i + 1] === '-') { i = s.indexOf('\n', i); if (i < 0) break; } else if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i); if (i < 0) break; i++; }
    else if (c === '(') d++; else if (c === ')') d--; else if (c === by && d === 0) { out.push(s.slice(from, i)); from = i + 1; }
  }
  out.push(s.slice(from)); return out.map(x => x.trim()).filter(Boolean);
}
// Keep offsets into the original SQL so a quoted ")" cannot end a key list.
// Mask quoted tokens with non-whitespace to avoid joining unrelated keywords.
const tokens = /('(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)|`(?:[^`]|``)*(?:`|$)|\[[^\]]*(?:\]|$))|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
const bare = (s: string) => s.replace(tokens, (_, q) => q ?? ' ');
const syntax = (s: string) => s.replace(tokens, token => '?'.repeat(token.length));
// SQLite folds ASCII only when matching identifiers.
const fold = (s: string) => s.replace(/[A-Z]/g, c => c.toLowerCase());
/** The name a definition starts with, and what follows it. */
export function named(s: string): [string, string, boolean] {
  s = s.trim(); const m = /^(?:"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\]|'((?:[^']|'')*)'|([^\s(,"'`[]+))/.exec(s); if (!m) return ['', s, false];
  return [m[1]?.replace(/""/g, '"') ?? m[2]?.replace(/``/g, '`') ?? m[3] ?? m[4]?.replace(/''/g, "'") ?? m[5], s.slice(m[0].length).trim(), m[5] === undefined];
}
function columns(sql: string): { cols: Col[]; id: number; keyed: number[] | null } {
  const s = bare(sql), code = syntax(s), a = code.indexOf('('), e = code.lastIndexOf(')'), cols: Col[] = [];
  let pk: string[] = [], descending = false;
  for (const d of split(s.slice(a + 1, e))) {
    const [name, rest, quoted] = named(d);
    if (!quoted && /^(constraint|primary|unique|check|foreign)$/i.test(name)) {
      const p = /\bprimary\s+key\s*\(([^)]*)\)/i.exec(syntax(d));
      if (p && /^(constraint|primary)$/i.test(name)) {
        const end = p.index + p[0].length - 1;
        pk = split(d.slice(end - p[1].length, end)).map(x => fold(named(x)[0]));
      }
      continue;
    }
    const flags = syntax(rest), key = /\bprimary\s+key\b/i.test(flags), gen = /\bas\s*\(/i.test(flags);
    const type = /^[^(]*?(?=\s+(?:constraint|primary|not|null|unique|check|default|collate|references|generated|as)\b|\s*\(|$)/i.exec(rest)?.[0].trim() ?? '';
    const start = /\bdefault\s+/i.exec(flags);
    const dm = start && /^(?:'((?:[^']|'')*)'|([-+]?[\d.]+(?:e[-+]?\d+)?)|(true|false)\b)/i.exec(rest.slice(start.index + start[0].length));
    if (key) { pk = [fold(name)]; descending = /\bprimary\s+key\s+desc\b/i.test(flags); }
    if (cols.length >= MAX_COLUMNS) throw new Error('Too many SQLite columns.');
    cols.push({ name, type, key, virtual: gen && !/\bstored\b/i.test(flags), def: dm ? dm[1]?.replace(/''/g, "'") ?? (dm[2] !== undefined ? +dm[2] : /true/i.test(dm[3]) ? 1 : 0) : null });
  }
  const positions = new Map(cols.map((c, i) => [fold(c.name), i]));
  const keys = pk.map(n => positions.get(n) ?? -1).filter(i => i >= 0);
  const without = /\bwithout\s+rowid\b/i.test(code.slice(e));
  const alias = !without && !descending && keys.length === 1 && /^integer$/i.test(cols[keys[0]].type);
  return { cols, id: alias ? keys[0] : -1, keyed: without ? keys : null };
}

export class Sqlite {
  readonly page: number; readonly use: number; readonly pages: number; tables: Table[] = []; schema: string[] = []; views = 0; hurt = false; wal = 0;
  private f: Far; private budget = Infinity; private log = new Map<number, Bytes>(); private text: TextDecoder; private seen = new Set<number>();
  constructor(b: Bytes | Far, wal?: Bytes | null) {
    const f = this.f = 'get' in b ? b : near(b), r = new Reader(f.get(0, 100), false); if ('get' in b) this.budget = 50_000; if (f.size < 100 || r.str(15) !== 'SQLite format 3') throw new Error('This is not an SQLite database.'); const p = r.seek(16).u16(); this.page = p === 1 ? 65536 : p;
    if (this.page < 512 || this.page & this.page - 1) throw new Error('This database is damaged at the start.');
    if (wal && wal.length > 32) this.replay(wal); const h = this.get(1); this.use = this.page - h[20]; this.pages = Math.ceil(f.size / this.page); if (this.use < 480) throw new Error('This database is damaged at the start.');
    this.text = new TextDecoder(['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][h[59]] ?? 'utf-8');
    const virtual = new Set<string>(), all: { type: string; name: string; root: number; sql: string }[] = [];
    for (const [type, name, , root, sql] of this.walk(1)) { if (typeof type !== 'string' || typeof name !== 'string') continue; all.push({ type, name, root: Number(root ?? 0), sql: typeof sql === 'string' ? sql : '' }); if (type === 'table' && !root) virtual.add(name); }
    for (const t of all) {
      if (t.sql) this.schema.push(t.sql.trim() + ';'); if (t.type === 'view') this.views++; if (t.type !== 'table' || !t.root || !t.sql || /^sqlite_/i.test(t.name)) continue;
      let name = t.name; const own = [...virtual].find(v => t.name.startsWith(v + '_')); // the hidden tables of a full-text or spatial index
      if (own) { const part = t.name.slice(own.length + 1); if (/^(data|idx|docsize|config|segments|segdir|stat|node|parent|rowid|instances|chunks|rowids|info)$/.test(part)) continue; if (part === 'content') name = own; }
      this.tables.push({ name, root: t.root, sql: t.sql, ...columns(t.sql) });
    }
  }
  private replay(w: Bytes) {
    const r = new Reader(w, false); if (r.u32() >>> 1 !== 0x377f0682 >>> 1) return; r.skip(4); if (r.u32() !== this.page) return; r.skip(4); const s1 = r.u32(), s2 = r.u32(), wait = new Map<number, Bytes>();
    for (let p = 32; p + 24 + this.page <= w.length; p += 24 + this.page) { r.seek(p); const n = r.u32(), commit = r.u32(); if (r.u32() !== s1 || r.u32() !== s2) break; wait.set(n, w.subarray(p + 24, p + 24 + this.page)); if (commit) { for (const [k, v] of wait) this.log.set(k, v); this.wal += wait.size; wait.clear(); } }
  }
  private get(n: number): Bytes { const l = this.log.get(n); if (l) return l; const at = (n - 1) * this.page, p = this.f.get(at, this.page); if (n < 1 || p.length < Math.min(this.page, 512)) throw new Error('cut short'); return p; }
  /** Records under a root page in order; for tables the row number comes last. With "count" only says how many are left. */
  private *walk(root: number, tally?: { n: number; from: number; cut?: boolean }): Generator<Val[]> {
    const stack = [{ n: root, i: 0 }]; this.seen.clear(); this.seen.add(root);
    while (stack.length) {
      const top = stack[stack.length - 1]; let p: Bytes; if (tally && tally.n >= tally.from && --this.budget < 0) { tally.cut = true; return; }   // in a huge file the rest is not counted
      try { p = this.get(top.n); } catch { this.hurt = true; stack.pop(); continue; }
      const h = top.n === 1 ? 100 : 0, r = new Reader(p, false, h), type = r.u8(); r.skip(2); const count = r.u16(), inner = type === 5 || type === 2; if (!inner && type !== 13 && type !== 10 || h + 8 + count * 2 > p.length) { this.hurt = true; stack.pop(); continue; }
      const down = (n: number) => { if (this.seen.has(n)) this.hurt = true; else { this.seen.add(n); stack.push({ n, i: 0 }); } };
      if (inner) {
        const i = top.i++; if (i > count) { stack.pop(); continue; }
        try {
          if (type === 2 && i > 0) { const c = r.seek(r.seek(h + 12 + (i - 1) * 2).u16() + 4); if (tally) tally.n++; if (!tally || tally.n <= tally.from) yield this.record(p, c, false); }
          down(i === count ? r.seek(h + 8).u32() : r.seek(r.seek(h + 12 + i * 2).u16()).u32());
        } catch { this.hurt = true; } continue;
      }
      stack.pop(); if (tally && tally.n >= tally.from) { tally.n += count; continue; }
      for (let i = 0; i < count; i++) { if (tally) tally.n++; if (tally && tally.n > tally.from) continue; let v: Val[] | null = null; try { v = this.record(p, r.seek(r.seek(h + 8 + i * 2).u16()), type === 13); } catch { this.hurt = true; } if (v) yield v; }
    }
  }
  private record(p: Bytes, r: Reader, table: boolean): Val[] {
    const size = varint(r), id = table ? varint(r) : 0n, n = Number(size), U = this.use; if (n < 1 || n > MAX_RECORD || n > this.f.size + this.log.size * this.page) throw new Error('damaged');
    const max = table ? U - 35 : Math.floor((U - 12) * 64 / 255) - 23, min = Math.floor((U - 12) * 32 / 255) - 23, k = min + (n - min) % (U - 4), here = n <= max ? n : k <= max ? k : min; let d = r.bytes(here);
    if (here < n) {
      const data = new Uint8Array(n), visited = new Set<number>(); data.set(d);
      let next = r.u32();
      for (let at = here; at < n;) {
        if (!next || visited.has(next)) throw new Error('damaged');
        visited.add(next);
        const q = this.get(next), m = Math.min(U - 4, n - at);
        if (q.length < 4 + m) throw new Error('cut short');
        data.set(q.subarray(4, 4 + m), at); at += m; next = new Reader(q, false).u32();
      }
      if (next) throw new Error('damaged');
      d = data;
    }
    const c = new Reader(d, false), end = Number(varint(c)), types: number[] = [];
    if (end < c.pos || end > d.length) throw new Error('damaged');
    while (c.pos < end) {
      if (types.length >= MAX_COLUMNS) throw new Error('damaged');
      types.push(Number(varint(c)));
    }
    if (c.pos !== end) throw new Error('damaged');
    const out: Val[] = types.map(t => {
      if (t === 0) return null; if (t === 8) return 0; if (t === 9) return 1; if (t === 7) return c.f64(); if (t === 6) { const v = c.v.getBigInt64(c.pos, false); c.skip(8); return big(v) as number | string; }
      if (t === 1) return c.i8(); if (t === 2) return c.i16(); if (t === 3) return c.u24() << 8 >> 8; if (t === 4) return c.i32(); if (t === 5) return c.i16() * 2 ** 32 + c.u32(); if (t < 12) throw new Error('damaged');
      const b = c.bytes(Math.floor((t - 12) / 2)); return t & 1 ? this.text.decode(b) : b;
    });
    if (table) out.push(big(id) as number | string); return out;
  }
  /** One table as rows of plain values. */
  read(t: Table, cap = CAP): { rows: Cell[][]; total: number; cut: boolean } {
    const rows: Cell[][] = [], tally: { n: number; from: number; cut?: boolean } = { n: 0, from: cap };
    const real = t.cols.map((_, i) => i).filter(i => !t.cols[i].virtual), keys = new Set(t.keyed);
    const order = t.keyed ? [...keys, ...real.filter(i => !keys.has(i))] : real;
    for (const v of this.walk(t.root, tally)) {
      const have = t.keyed ? v.length : v.length - 1, row: Cell[] = t.cols.map(c => c.def); order.forEach((c, i) => { if (i < have) { const x = v[i]; row[c] = x instanceof Uint8Array ? (x.length ? blob(x) : "X''") : x as Cell; } });
      if (t.id >= 0) row[t.id] ??= v[v.length - 1] as Cell; rows.push(real.length < t.cols.length ? real.map(i => row[i]) : row);
    }
    return { rows, total: tally.n, cut: !!tally.cut };
  }
  shown(t: Table) { return t.cols.filter(c => !c.virtual); }
}
function varint(r: Reader): bigint { let hi = 0, n = 0; for (let i = 0; i < 6; i++) { const c = r.u8(); hi = hi * 128 + (c & 127); n++; if (c < 128) return BigInt(hi); } let v = BigInt(hi); for (; n < 8; n++) { const c = r.u8(); v = v << 7n | BigInt(c & 127); if (c < 128) return v; } return BigInt.asIntN(64, v << 8n | BigInt(r.u8())); }

const tidy = (s: string) => s.replace(/^Z_?/, '').toLowerCase().replace(/^\d+/, '');
/** Core Data keeps every name in capitals behind a Z and counts time from 2001. */
function core(db: Sqlite): Opened {
  const get = (n: string) => db.tables.find(t => t.name === n), names = new Map<number, string>(); for (const r of db.read(get('Z_PRIMARYKEY')!).rows) names.set(Number(r[0]), String(r[1]));
  const sheets: Sheet[] = [];
  for (const t of db.tables) {
    if (/^(Z_PRIMARYKEY|Z_METADATA|Z_MODELCACHE)$/.test(t.name) || /^(ATRANSACTION|ACHANGE|ATRANSACTIONSTRING)$/.test(t.name)) continue;
    const { rows, total } = db.read(t), cols = db.shown(t), link = /^Z_(\d+)(.*)$/.exec(t.name), ent = cols.findIndex(c => c.name === 'Z_ENT'), kinds = new Set(ent < 0 ? [] : rows.map(r => r[ent]));
    const keep = cols.map((_, i) => i).filter(i => cols[i].name !== 'Z_OPT' && (i !== ent || kinds.size > 1) && !/^Z(_FOK|\d+_)/.test(cols[i].name)), stamp = keep.map(i => /timestamp/i.test(cols[i].type));
    const head = keep.map(i => { const c = cols[i].name, m = /^Z_(\d+)/.exec(c); return c === 'Z_PK' ? 'id' : i === ent ? 'kind' : m && link ? names.get(+m[1]) ?? tidy(c) : tidy(c); });
    const own = [...names.values()].find(n => 'Z' + n.toUpperCase() === t.name) ?? (link ? `${names.get(+link[1]) ?? ''} ${link[2].toLowerCase()}`.trim() : tidy(t.name));
    sheets.push({ name: own, header: true, total: total + 1, rows: [head, ...rows.map(r => keep.map((i, j) => { const v = r[i]; return i === ent ? names.get(Number(v)) ?? v : stamp[j] && typeof v === 'number' ? when((v + 978307200) * 1000) : v; }))] });
  }
  return tables(sheets, { 'Made with': 'Core Data', Damage: db.hurt ? 'Some rows could not be read' : undefined }, [{ name: 'Schema', view: { kind: 'text', text: db.schema.join('\n\n'), lang: 'sql' } }]);
}
export async function sqlite({ name, bytes, far, sibling }: Input): Promise<Opened> {
  const db = new Sqlite(far ?? bytes, await sibling(name + '-wal').catch(() => null)); if (!db.tables.length && !db.schema.length) throw new Error(db.hurt ? 'This database is damaged.' : 'This database is empty.');
  if (db.tables.some(t => t.name === 'Z_PRIMARYKEY') && db.tables.some(t => t.name === 'Z_METADATA')) { try { return core(db); } catch { /* shown as it is stored */ } }
  let cells = 6e6, more = false; const sheets = db.tables.map((t): Sheet => { const cols = db.shown(t), { rows, total, cut } = db.read(t, Math.max(50, Math.min(CAP, Math.floor(cells / Math.max(1, cols.length))))); cells -= rows.length * cols.length; more ||= cut; return { name: t.name, header: true, rows: [cols.map(c => c.name), ...rows], total: total + 1 }; });
  const schema = { kind: 'text' as const, text: db.schema.join('\n\n') + '\n', lang: 'sql' }, facts = { ...(more ? { Rows: 'too many to count here' } : {}), Views: db.views || undefined, 'Not yet merged': db.wal ? 'Includes changes from the -wal file' : undefined, Damage: db.hurt ? 'Some rows could not be read' : undefined };
  return sheets.length ? tables(sheets, facts, [{ name: 'Schema', view: schema }]) : { view: schema, facts };
}
