import type { Bytes, Opened, View } from '../../core/types.ts';
import { count, date, decimal, geoMap, placeMap, rowsFor, sheet, span, stamp, time, times, uuid, type Grid, type Val } from './grid.ts';
import { one, segment, WIDTH, type Phys } from './duck-segments.ts';

interface Type { id: number; scale?: number; prec?: number; names?: string[]; kids?: { name: string; type: Type }[]; size?: number; alias?: string }
interface Stats { nulls: boolean; values: boolean; min?: Val; }
interface Piece { rows: number; block: number; at: number; how: number; st: Stats }
interface Col { data: Piece[]; mask?: Col; kids: Col[] }
interface Table { schema: string; name: string; cols: { name: string; type: Type }[]; ptr: bigint; off: number; rows: number }
const NONE = 0xffffffffffffffffn, dec = new TextDecoder();

/** Reads DuckDB's own notation: numbered fields, closed by FF FF, with no word on what an unknown one holds. */
class In {
  p: number; readonly b: Bytes; readonly v: DataView; constructor(b: Bytes, p = 0) { this.b = b; this.p = p; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { if (this.p >= this.b.length) throw new RangeError('past the end'); return this.b[this.p++]; }
  u64() { this.p += 8; return this.v.getBigUint64(this.p - 8, true); }
  int(signed = false): bigint { let r = 0n, k = 0n, c; do { c = this.u8(); r |= BigInt(c & 127) << k; k += 7n; if (k > 140n) throw new RangeError('number'); } while (c & 128); return signed && c & 64 ? r - (1n << k) : r; }
  n(signed = false) { return Number(this.int(signed)); }
  raw() { const n = this.n(); if (this.p + n > this.b.length) throw new RangeError('past the end'); this.p += n; return this.b.subarray(this.p - n, this.p); }
  str() { return dec.decode(this.raw()); }
  peek() { return this.v.getUint16(this.p, true); }
  /** Every field in turn. The reader must know each one, or the whole object cannot be trusted. */
  obj(on: Record<number, () => void>) { for (;;) { const f = this.v.getUint16(this.p, true); this.p += 2; if (f === 0xffff) return; const h = on[f]; if (!h) throw new Error(`field ${f}`); h(); } }
  list<T>(f: () => T): T[] { const n = this.n(); if (n > this.b.length) throw new RangeError('list'); return Array.from({ length: n }, f); }
}
const PHYS: Record<number, Phys> = { 10: 'bool', 11: 'i8', 12: 'i16', 13: 'i32', 14: 'i64', 15: 'i32', 16: 'i64', 17: 'i64', 18: 'i64', 19: 'i64', 20: 'i64', 22: 'f32', 23: 'f64', 24: 'str', 25: 'str', 26: 'blob', 27: 'iv', 28: 'u8', 29: 'u16', 30: 'u32', 31: 'u64', 32: 'i64', 34: 'u64', 35: 'i64', 36: 'blob', 39: 'blob', 49: 'u128', 50: 'i128', 54: 'i128', 60: 'blob' };
const phys = (t: Type): Phys => { if (t.id === 21) { const p = t.prec ?? 18; return p <= 4 ? 'i16' : p <= 9 ? 'i32' : p <= 18 ? 'i64' : 'i128'; } if (t.id === 104) { const n = t.names?.length ?? 0; return n < 256 ? 'u8' : n < 65536 ? 'u16' : 'u32'; } if (t.id === 101 || t.id === 102) return 'u64'; const p = PHYS[t.id]; if (!p) throw new Error(`type ${t.id}`); return p; };

function typeOf(r: In, deep = 0): Type {
  const t: Type = { id: 0 }; if (deep > 30) throw new Error('nested too deep');
  r.obj({ 100: () => { t.id = r.n(); }, 101: () => { if (!r.u8()) return; let kind = 0; const kid = () => { t.kids = [{ name: '', type: typeOf(r, deep + 1) }]; };
    r.obj({ 100: () => { kind = r.n(); }, 101: () => { t.alias = r.str(); }, 200: () => { if (kind === 2) t.prec = r.n(); else if (kind === 3) r.str(); else if (kind === 4 || kind === 9) kid(); else if (kind === 5) t.kids = r.list(() => { const k = { name: '', type: t }; r.obj({ 0: () => { k.name = r.str(); }, 1: () => { k.type = typeOf(r, deep + 1); } }); return k; }); else if (kind === 6) r.n(); else throw new Error(`type info ${kind}`); }, 201: () => { if (kind === 2) t.scale = r.n(); else if (kind === 6) t.names = r.list(() => r.str()); else if (kind === 9) t.size = r.n(); else throw new Error(`type info ${kind}`); } }); } });
  return t;
}
const val = (r: In, p: Phys): Val => { if (p === 'bool') return r.u8() !== 0; if (p === 'f32' || p === 'f64') { r.p += WIDTH[p]; return one(r.v, r.p - WIDTH[p], p); } if (p === 'i128' || p === 'u128') { const hi = r.int(p === 'i128'); return hi << 64n | r.int(); } if (p === 'iv') { const s: Val[] = []; r.obj({ 1: () => { s[0] = r.n(true); }, 2: () => { s[1] = r.n(true); }, 3: () => { s[2] = r.int(true); } }); return s; } return r.int(p[0] === 'i'); };
function statsOf(r: In, t: Type | null): Stats {
  const s: Stats = { nulls: true, values: true }; const max = () => { let has = false, x: Val = null; r.obj({ 100: () => { has = r.u8() !== 0; }, 101: () => { x = val(r, phys(t!)); } }); return has ? x : undefined; };
  r.obj({ 100: () => { s.nulls = r.u8() !== 0; }, 101: () => { s.values = r.u8() !== 0; }, 102: () => { r.n(); }, 103: () => {
    if (!t) return r.obj({}); if (t.id === 101 || t.id === 102 || t.id === 108) return r.obj({ 200: () => { statsOf(r, t.kids![0].type); } }); if (t.id === 100 || t.id === 107) { let i = 0; return r.obj({ 200: () => { r.list(() => statsOf(r, t.kids![i++].type)); } }); }
    const p = phys(t); if (p === 'str' || p === 'blob') return r.obj({ 200: () => { r.raw(); }, 201: () => { r.raw(); }, 202: () => { r.u8(); }, 203: () => { r.u8(); }, 204: () => { r.n(); }, 205: () => { r.raw(); }, 206: () => { r.int(); }, 207: () => { r.int(); } }); r.obj({ 200: () => { s.min = max(); }, 201: () => { max(); }, 202: () => { r.u8(); }, 203: () => { r.u8(); } });
  } }); return s;
}
function colOf(r: In, t: Type | null, deep = 0): Col {
  const c: Col = { data: [], kids: [] }; if (deep > 30) throw new Error('nested too deep');
  r.obj({ 100: () => { c.data = r.list(() => { const d: Piece = { rows: 0, block: -1, at: 0, how: 0, st: { nulls: true, values: true } }; r.obj({ 100: () => { r.n(); }, 101: () => { d.rows = r.n(); }, 102: () => r.obj({ 100: () => { d.block = r.n(true); }, 101: () => { d.at = r.n(); } }), 103: () => { d.how = r.n(); }, 104: () => { d.st = statsOf(r, t); }, 105: () => { if (r.u8()) r.obj({ 1: () => { r.list(() => r.n(true)); } }); }, 106: () => { if (r.u8()) r.n(); } }); return d; }); },
    101: () => { c.mask = colOf(r, null, deep + 1); }, 102: () => { if (t!.id === 100 || t!.id === 107) { let i = 0; c.kids = r.list(() => colOf(r, t!.kids![i++].type, deep + 1)); } else c.kids = [colOf(r, t!.kids![0].type, deep + 1)]; } });
  return c;
}

/** A stored number, in the words of its type. */
const say = (x: Val, t: Type): Val => {
  const n = () => BigInt(x as number | bigint);
  switch (t.id) { case 15: return date(Number(x)); case 16: return time(x, 'us'); case 35: return time(x, 'ns'); case 17: return stamp(x, 's'); case 18: return stamp(x, 'ms'); case 19: return stamp(x, 'us'); case 20: return stamp(x, 'ns'); case 32: return stamp(x, 'us', true); case 34: return time(n() >> 24n, 'us'); case 21: return decimal(n(), t.scale ?? 0); case 104: return t.names![Number(x)] ?? null; case 27: { const q = x as Val[]; return span(Number(q[0]), Number(q[1]), BigInt(q[2] as bigint) * 1000n); }
    case 54: { const h = (BigInt.asUintN(128, n() ^ 1n << 127n)).toString(16).padStart(32, '0'); return uuid(Uint8Array.from(h.match(/../g)!, y => parseInt(y, 16))); } case 36: { const q = x as Bytes; let s = ''; for (let i = 1; i < q.length; i++) s += q[i].toString(2).padStart(8, '0'); return s.slice(q[0]); } } return x;
};

export async function openDuck(b: Bytes): Promise<Opened> {
  const { decompress } = await import('fzstd'), unzip = (x: Bytes, n: number) => decompress(x, new Uint8Array(n));
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length < 12288) throw new Error('This file ends too early.'); if (v.getBigUint64(12, true) < 64n) throw new Error('This database was made by a very early DuckDB and cannot be read here.'); if (v.getBigUint64(20, true) & 1n) throw new Error('This database is encrypted.');
  const head = v.getBigUint64(4096 + 8, true) > v.getBigUint64(8192 + 8, true) ? 4096 : 8192, size = Number(v.getBigUint64(head + 40, true)) || 262144, first = v.getBigUint64(head + 16, true); if (size < 4096 || size > 2 ** 26 || size & size - 1) throw new Error('This database is damaged.');
  const part = Math.floor((size - 8) / 512) * 8, where = (p: bigint) => 12288 + Number(p & 0xffffffffffffffn) * size + 8 + Number(p >> 56n) * part, get = (i: number) => { const p = 12288 + i * size; if (i < 0 || p + 8 >= b.length) throw new RangeError('block past the end'); return b.subarray(p + 8, p + size); };
  const chain = (p: bigint, off = 0, most = 1 << 26): Bytes => { const parts: Bytes[] = [], seen = new Set<bigint>(); let n = 0; while (p !== NONE && !seen.has(p) && n < most) { seen.add(p); const o = where(p); if (o + part > b.length) throw new RangeError('This file ends too early.'); const x = b.subarray(o + (parts.length ? 8 : Math.max(8, off)), o + part); parts.push(x); n += x.length; p = v.getBigUint64(o, true); } const out = new Uint8Array(n); n = 0; for (const x of parts) { out.set(x, n); n += x.length; } return out; };
  if (first === NONE) return { view: { kind: 'table', sheets: [{ name: 'Empty', rows: [] }] }, facts: { Tables: 0 } };

  /* The list of tables. What lies between them (views, rules) may hold any expression, so tables are looked for by their shape. */
  const cat = chain(first), tables: Table[] = [], is = (p: number, s: number[]) => s.every((x, i) => cat[p + i] === x); let broken = 0;
  for (let p = 0; p + 20 < cat.length; p++) {
    if (!is(p, [0x63, 0, 1, 0x64, 0, 1, 0x64, 0, 1])) continue; let q = p + 9; while (q < cat.length && q < p + 4000 && !(is(q, [0xc8, 0]) && cat[q + 2] && (() => { try { const r = new In(cat, q + 2); r.str(); return r.peek() === 0xc9; } catch { return false; } })())) q++;
    try {
      const r = new In(cat, q + 2), name = r.str(); r.p += 2; if (r.peek() !== 100) throw new Error('columns'); r.p += 2; const info = cat.subarray(p, q); let schema = 'main'; for (let i = 9; i + 4 < info.length; i++) if (info[i] === 0x66 && !info[i + 1] && info[i + 2] && i + 3 + info[i + 2] <= info.length && (info[i + 3 + info[i + 2]] ?? 0x69) >= 0x67) { schema = dec.decode(info.subarray(i + 3, i + 3 + info[i + 2])); break; }
      const cols = r.list(() => { const c = { name: '', type: { id: 0 } as Type, real: true }; for (;;) { const f = r.peek(); r.p += 2; if (f === 0xffff) return c; if (f === 100) c.name = r.str(); else if (f === 101) c.type = typeOf(r); else if (f === 102) { while (r.p < cat.length && !(cat[r.p] === 0x67 && !cat[r.p + 1] && cat[r.p + 2] < 2 && cat[r.p + 3] === 0x68 && !cat[r.p + 4] && cat[r.p + 5] < 32)) r.p++; } else if (f === 103) c.real = r.n() === 0; else if (f === 104) r.n(); else if (f === 105) { if (r.u8() && r.b[r.p]) throw new Error('note'); } else if (f === 106) r.list(() => r.obj({ 0: () => { r.str(); }, 1: () => { r.str(); } })); else throw new Error(`field ${f}`); } });
      let t: Table | null = null; for (let i = r.p; i < cat.length - 8 && !t; i++) if (is(i, [0x65, 0, 0x64, 0])) try { const s = new In(cat, i + 4), ptr = s.int(); let off = 0; if (s.peek() === 101) { s.p += 2; off = s.n(); } if (s.peek() !== 0xffff) continue; s.p += 2; if (s.peek() !== 102) continue; s.p += 2; t = { schema, name, cols: cols.filter(c => c.real), ptr, off, rows: s.n() }; p = s.p - 1; } catch { /* not here */ } if (!t) throw new Error('no data'); tables.push(t);
    } catch { broken++; }
  }
  if (!tables.length && broken) throw new Error('The list of tables in this database cannot be read.');

  let left = 0; const grids = tables.map(t => read(t));
  function read(t: Table): Grid {
    const nc = t.cols.length, title = t.schema === 'main' ? t.name : `${t.schema}.${t.name}`, cap = Math.min(rowsFor(nc), Math.max(2000, Math.floor(2e6 / tables.length / nc))), cols: (Val[] | null)[] = t.cols.map(() => []); if (!t.rows || t.ptr === NONE) return { name: title, names: t.cols.map(c => c.name), rows: 0, total: 0, at: () => null };
    const d = chain(t.ptr, t.off), r = new In(d); let p = 0, many = 0; find: for (; p < d.length - 12; p++) { if (d[p] !== 0x64 || d[p + 1] || d[p + 2] || d[p + 3] !== 0x65 || d[p + 4]) continue; try { r.p = p + 5; r.n(); if (r.peek() !== 102) continue; r.p += 2; if (r.n() !== nc || r.peek() !== 100) continue; many = Number(r.v.getBigUint64(p - 8, true)); if (many > 0 && many < 1e6) break find; } catch { /* not here */ } } if (!many) throw new Error('The rows of a table cannot be found.');
    r.p = p; let rows = 0, gone = 0, all = 0; const ptrs = () => r.list(() => { const x = { p: 0n, off: 0 }; r.obj({ 100: () => { x.p = r.int(); }, 101: () => { x.off = r.n(); } }); return x; });
    for (let g = 0; g < many; g++) {
      let n = 0, at: { p: bigint; off: number }[] = [], del: typeof at = []; r.obj({ 100: () => { r.n(); }, 101: () => { n = r.n(); }, 102: () => { at = ptrs(); }, 103: () => { del = ptrs(); }, 104: () => { r.u8(); }, 105: () => { r.list(() => r.int()); }, 106: () => { r.n(); }, 107: () => { r.list(() => r.int()); } }); all += n;
      const dead = new Set<number>(); for (const x of del) deleted(new In(chain(x.p, x.off)), dead); gone += dead.size; if (rows >= cap) continue;
      const take = Math.min(n, cap - rows + dead.size), keep: number[] = []; for (let i = 0; i < take; i++) if (!dead.has(i)) keep.push(i);
      t.cols.forEach((c, i) => { if (!cols[i]) return; try { const x = column(colOf(new In(chain(at[i].p, at[i].off)), c.type), c.type, take); for (const k of keep) cols[i]!.push(x[k] ?? null); } catch { cols[i] = null; left++; } }); rows += keep.length;
    }
    const ok = t.cols.map((_, i) => i).filter(i => cols[i]); return { name: title, names: ok.map(i => t.cols[i].name), rows, total: all - gone, at: (y, x) => cols[ok[x]]![y] };
  }
  /** Rows that were deleted but still lie in the file. */
  function deleted(r: In, out: Set<number>) {
    const n = Number(r.u64()); if (n > 1e5) throw new RangeError('deleted rows'); for (let i = 0; i < n; i++) { const from = Number(r.u64()) * 2048, kind = r.u8(); if (kind === 2) continue; r.u64(); if (kind === 0) { for (let k = 0; k < 2048; k++) out.add(from + k); continue; } if (kind !== 1) throw new Error('deleted rows'); const how = r.u8(); if (how === 0) { for (let k = 0; k < 2048; k++) if (r.b[r.p + (k >> 3)] >> (k & 7) & 1) out.add(from + k); r.p += 256; continue; } const m = r.v.getUint32(r.p, true), set = new Set<number>(); r.p += 4; if (m > 2048 || how > 2) throw new RangeError('deleted rows'); for (let k = 0; k < m; k++, r.p += 2) set.add(r.v.getUint16(r.p, true)); if (how === 1) for (const k of set) out.add(from + k); else for (let k = 0; k < 2048; k++) if (!set.has(k)) out.add(from + k); }
  }
  function pieces(c: Col, t: Phys, n: number): Val[] {
    const out: Val[] = []; for (const d of c.data) { if (out.length >= n) break; const k = Math.min(d.rows, n - out.length); let x: Val[]; if (d.how === 2) x = new Array(k).fill(t === 'mask' ? d.st.values && !d.st.nulls || !d.st.nulls : typeof d.st.min === 'bigint' && Number.isSafeInteger(Number(d.st.min)) ? Number(d.st.min) : d.st.min ?? null); else if (d.how === 14) x = new Array(k).fill(t === 'mask' ? true : null); else x = segment(get(d.block).subarray(d.at), d.how, t, k, get, unzip); for (const y of x) out.push(y); } return out;
  }
  function column(c: Col, t: Type, n: number): Val[] {
    const ok = c.mask ? pieces(c.mask, 'mask', n) : null; let out: Val[];
    if (t.id === 100 || t.id === 107) { const k = c.kids.map((x, i) => column(x, t.kids![i].type, n)); out = Array.from({ length: n }, (_, i) => { if (t.id === 107) return k[Number(k[0][i]) + 1]?.[i] ?? null; return Object.fromEntries(t.kids!.map((f, j) => [f.name, k[j][i]])); }); }
    else if (t.id === 108) { const w = t.size ?? 0, k = column(c.kids[0], t.kids![0].type, n * w); out = Array.from({ length: n }, (_, i) => k.slice(i * w, i * w + w)); }
    else if (t.id === 101 || t.id === 102) { const e = pieces(c, 'u64', n).map(Number), k = column(c.kids[0], t.kids![0].type, e.at(-1) ?? 0); out = e.map((x, i) => { const s = k.slice(i ? e[i - 1] : 0, x); return t.id === 102 ? Object.fromEntries((s as Record<string, Val>[]).filter(Boolean).map(o => [String(o.key), o.value])) : s; }); }
    else { const p = phys(t), raw = pieces(c, p, n); out = raw.map(x => x === null ? null : say(x, t)); }
    if (ok) for (let i = 0; i < n; i++) if (!ok[i]) out[i] = null; return out;
  }
  const shown = grids.filter(g => g.names.length); if (!shown.length) throw new Error('The tables in this database cannot be read.');
  const view = { kind: 'table' as const, sheets: shown.map(sheet) }, big = shown.reduce((a, g) => g.rows > a.rows ? g : a), map = geoMap(big) ?? placeMap(big), all = shown.reduce((a, g) => a + g.total, 0);
  return { view, facts: { Tables: shown.length, Rows: count(all), Times: times(view.sheets), ...(left ? { 'Left out': `${left} columns that cannot be read yet` } : {}), ...(broken ? { Note: `${broken} tables could not be read` } : {}) }, ...(map ? { also: [{ name: 'Map', view: map }] } : {}) };
}
