import { concat, Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { pictured } from './pictures.ts';
import { CAP, guess, pairs, tables, words, type Sheet } from './kit.ts';

const sheet = (name: string, rows: Cell[][], total: number, head: Cell[] = ['Key', 'Value']): Sheet => ({ name, header: true, rows: [head, ...rows], total: total + 1 });
/** Keys that are not text are often numbers written so that they sort. */
const keyed = (b: Bytes): Cell => { const s = words(b); if (s !== null) return s; return guess(b); };

export function lmdb({ bytes: b }: Input): Opened {
  const r = new Reader(b), meta = (at: number) => { r.seek(at + 16); if (r.u32() !== 0xbeefc0de) return null; r.skip(4 + 16); const page = r.u32(); r.seek(at + 40 + 48); const main = db(at + 40 + 48); r.seek(at + 40 + 96 + 8); return { page, main, tx: r.u64() }; };
  const db = (at: number) => { r.seek(at + 4); const flags = r.u16(); r.skip(2 + 24); return { flags, entries: r.u64(), root: r.u64() }; };
  const m0 = meta(0); let page = m0?.page ?? 4096; if (page < 512 || page > 65536 || page & page - 1) page = 4096; let m1 = null; try { m1 = meta(page); } catch { /* only one */ } const m = m0 && m1 ? m1.tx > m0.tx ? m1 : m0 : m0 ?? m1; if (!m) throw new Error('This database is damaged.'); let hurt = false;
  const walk = function* (root: number): Generator<{ k: Bytes; v: Bytes; f: number }> {
    if (root < 0 || root * page >= b.length) return; const stack = [root], seen = new Set<number>();
    while (stack.length) { const n = stack.pop()!; if (seen.has(n)) continue; seen.add(n); try { yield* leaf(n * page, page, stack); } catch { hurt = true; } }
  };
  const leaf = function* (at: number, size: number, stack: number[]): Generator<{ k: Bytes; v: Bytes; f: number }> {
    r.seek(at + 8); const pad = r.u16(), flags = r.u16(), lower = r.u16(), count = lower - 16 >> 1; if (count < 0 || lower > size) throw new Error('damaged');
    if (flags & 0x20) { for (let i = 0; i < count; i++) yield { k: r.b.subarray(at + 16 + i * pad, at + 16 + (i + 1) * pad), v: new Uint8Array(), f: 0 }; return; }
    const kids: number[] = []; for (let i = 0; i < count; i++) {
      const p = at + r.seek(at + 16 + i * 2).u16(); r.seek(p); const lo = r.u16(), hi = r.u16(), f = r.u16(), kn = r.u16(), k = r.bytes(kn); if (flags & 1) { kids.push(lo + hi * 65536 + f * 2 ** 32); continue; } const n = lo + hi * 65536; if (f & 1) { const o = r.u64() * page + 16; yield { k, v: b.subarray(o, Math.min(b.length, o + n)), f: f & ~1 }; } else yield { k, v: r.bytes(n), f };
    } stack.push(...kids.reverse());
  };
  const seen: [string, Bytes][] = []; const list = (root: number, entries: number) => { const rows: Cell[][] = [], subs: { name: string; root: number; entries: number }[] = []; for (const e of walk(root)) { if (rows.length >= CAP) break; if (seen.length < 5000 && !(e.f & 6)) seen.push([String(keyed(e.k)), e.v]); if (e.f & 2 && !(e.f & 4) && e.v.length >= 48) { const d = db(e.v.byteOffset - b.byteOffset); subs.push({ name: keyed(e.k) as string, ...d }); continue; } if (e.f & 4) { const at = e.v.byteOffset - b.byteOffset, d = e.f & 2 ? walk(db(at).root) : leaf(at, e.v.length, []); for (const x of d) if (rows.length < CAP) rows.push([keyed(e.k), guess(x.k)]); continue; } rows.push([keyed(e.k), guess(e.v)]); } return { rows, subs, entries }; };
  const top = list(m.main.root, m.main.entries), sheets: Sheet[] = []; for (const s of top.subs) { const l = list(s.root, s.entries); sheets.push(sheet(s.name, l.rows, Math.max(l.rows.length, s.entries))); } if (top.rows.length || !sheets.length) sheets.unshift(sheet('Entries', top.rows, Math.max(top.rows.length, m.main.entries - top.subs.length)));
  const o = tables(sheets, { Damage: hurt ? 'Some parts could not be read' : undefined }); o.facts = { Entries: o.facts!.Rows, ...o.facts, Rows: undefined };
  const cards = pictured(seen); return cards ? { view: cards, facts: o.facts, also: [{ name: 'Table', view: o.view }] } : o;
}

export function bolt({ bytes: b }: Input): Opened {
  const r = new Reader(b), meta = (at: number) => { if (at + 80 > b.length || r.seek(at + 16).u32() !== 0xed0cdaed) return null; r.skip(4); const page = r.u32(); r.skip(4); const root = r.u64(); r.skip(24); return { page, root, tx: r.u64() }; }, m0 = meta(0), page = m0?.page ?? 4096, m1 = meta(page), m = m0 && m1 ? m1.tx > m0.tx ? m1 : m0 : m0 ?? m1; if (!m || page < 512) throw new Error('This database is damaged.');
  const sheets: Sheet[] = []; let hurt = false; const seen = new Set<number>();
  const bucket = (name: string, start: number, depth: number) => {
    const rows: Cell[][] = [], subs: [string, number][] = [], stack = [start]; let total = 0;
    while (stack.length) { const at = stack.pop()!; if (at < 0 || seen.has(at) || at + 16 > b.length) { hurt = true; continue; } seen.add(at); try { r.seek(at + 8); const flags = r.u16(), n = r.u16(), kids: number[] = []; for (let i = 0; i < n; i++) { const e = at + 16 + i * 16; r.seek(e); if (flags & 1) { r.skip(8); kids.push(r.u64() * page); continue; } const f = r.u32(), pos = r.u32(), kn = r.u32(), vn = r.u32(), k = r.seek(e + pos).bytes(kn), v = r.bytes(vn); if (f & 1) { const root = new Reader(v).u64(), kid = keyed(k) as string; subs.push([name ? `${name} › ${kid}` : kid, root ? root * page : e + pos + kn + 16]); } else { total++; if (rows.length < CAP) rows.push([keyed(k), guess(v)]); } } stack.push(...kids.reverse()); } catch { hurt = true; } }
    if (name && (rows.length || !subs.length)) sheets.push(sheet(name, rows, total)); if (depth < 12) for (const [n, at] of subs) if (sheets.length < 400) bucket(n, at, depth + 1);
  };
  bucket('', m.root * page, 0); const o = tables(sheets, { Damage: hurt ? 'Some parts could not be read' : undefined }); o.facts = { Buckets: sheets.length, Entries: o.facts!.Rows, Damage: o.facts!.Damage }; return o;
}

export function cdb({ bytes: b }: Input): Opened {
  const r = new Reader(b); let end = b.length, n = 0; for (let i = 0; i < 256; i++) { const p = r.u32(); n += r.u32(); if (p >= 2048 && p < end) end = p; } r.seek(2048); const out: { k: string; v: Cell }[] = []; let total = 0;
  while (r.pos + 8 <= end) { const kn = r.u32(), vn = r.u32(); if (kn + vn > end - r.pos) { if (!total) throw new Error('This database is damaged.'); break; } const k = r.bytes(kn), v = r.bytes(vn); total++; if (out.length < CAP) out.push({ k: guess(k), v: guess(v) }); } return pairs(out, {}, undefined, total);
}

export function gdbm({ bytes: b }: Input): Opened {
  const m = new Reader(b).u32(), le = (m & 0xffffff00) >>> 0 === 0x13579a00, r = new Reader(b, le), magic = r.u32(), wide = magic !== 0x13579acd, off = () => wide ? r.u64() : r.u32(); r.skip(4); const dir = off(), dirSize = r.u32(); r.skip(4); const size = r.u32(), room = r.u32();
  if (size < 64 || size > 1 << 24 || dirSize > b.length || dir + dirSize > b.length || room > size / 16) throw new Error('This database is damaged.'); const at = new Set<number>(); r.seek(dir); for (let i = 0; i < dirSize / (wide ? 8 : 4); i++) at.add(off()); const out: { k: string; v: Cell }[] = []; let total = 0, hurt = false; const head = wide ? 104 : 52, step = wide ? 24 : 20;
  for (const a of at) for (let i = 0; i < room; i++) try { r.seek(a + head + 8 + i * step); const hash = r.i32(); r.skip(4); const p = off(), kn = r.i32(), vn = r.i32(); if (hash === -1 || kn < 0 || vn < 0) continue; r.seek(p); const k = r.bytes(kn), v = r.bytes(vn); total++; if (out.length < CAP) out.push({ k: guess(k), v: guess(v) }); } catch { hurt = true; break; }
  if (total <= CAP) out.sort((a, b) => a.k < b.k ? -1 : 1); /* hash order means nothing to a reader */ return pairs(out, { Damage: hurt ? 'Some parts could not be read' : undefined }, undefined, total);
}

export function berkeley({ bytes: b }: Input): Opened {
  const le = [0x53162, 0x61561, 0x42253, 0x74582].includes(new Reader(b, true, 12).u32()), r = new Reader(b, le), page = r.seek(20).u32(); if (page < 512 || page > 65536 || page & page - 1) throw new Error('This database is damaged.'); if (b[24]) throw new Error('This database is encrypted.'); let hurt = false; type Pair = [Bytes | number, Bytes];
  const long = (p: number, n: number): Bytes => { const parts: Bytes[] = []; let left = n; for (let i = 0; p && left > 0 && i < 1e6; i++) { const at = p * page; r.seek(at + 16); const next = r.u32(); r.skip(2); const d = r.b.subarray(at + 26, at + 26 + Math.min(left, r.u16())); if (!d.length) break; parts.push(d); left -= d.length; p = next; } return concat(parts); };
  const item = (at: number): Bytes | null => { r.seek(at); const n = r.u16(), t = r.u8(); if (t & 0x80) return null; if (t === 1) return r.bytes(n); r.skip(1); const p = r.u32(), len = r.u32(); return t === 3 ? long(p, len) : null; };
  const tree = function* (root: number): Generator<Pair> {
    const stack = [root], seen = new Set<number>(); let rec = 0;
    while (stack.length) { const p = stack.pop()!, at = p * page; if (seen.has(p) || at + 26 > b.length) { hurt = true; continue; } seen.add(p); try {
      const n = r.seek(at + 20).u16(), type = b[at + 25], ix = (i: number) => at + r.seek(at + 26 + i * 2).u16();
      if (type === 3 || type === 4) { const kids: number[] = []; for (let i = 0; i < n; i++) { const e = ix(i); kids.push(r.seek(type === 3 ? e + 4 : e).u32()); } stack.push(...kids.reverse()); }
      else if (type === 5) for (let i = 0; i + 1 < n; i += 2) { const k = item(ix(i)), e = ix(i + 1); if (!k) continue; if ((b[e + 2] & 127) === 2) { for (const [x, y] of tree(r.seek(e + 4).u32())) yield [k, y.length ? y : x as Bytes]; continue; } const v = item(e); if (v) yield [k, v]; }
      else if (type === 6 || type === 12) for (let i = 0; i < n; i++) { const v = item(ix(i)); rec++; if (v) yield [rec, v]; } else hurt = true;
    } catch { hurt = true; } }
  };
  const hash = function* (meta: number): Generator<Pair> {
    const h = meta * page, max = r.seek(h + 72).u32(), spare: number[] = []; r.seek(h + 96); for (let i = 0; i < 32; i++) spare.push(r.u32()); const seen = new Set<number>(); if (max > b.length / page) { hurt = true; return; }
    for (let k = 0; k <= max; k++) for (let p = k + spare[k ? 32 - Math.clz32(k) : 0], first = true; (p || first) && !seen.has(p); first = false) { seen.add(p); const at = p * page; if (at + 26 > b.length) { hurt = true; break; } r.seek(at + 16); const next = r.u32(), n = r.u16(), ix: number[] = [], type = b[at + 25]; if (type !== 13 && type !== 2) break; r.seek(at + 26); for (let i = 0; i < n; i++) ix.push(r.u16()); const get = (i: number): Bytes[] => { const from = ix[i], to = i ? ix[i - 1] : page, t = b[at + from]; if (t === 3) { r.seek(at + from + 4); const q = r.u32(); return [long(q, r.u32())]; } if (t === 4) { r.seek(at + from + 4); return [...tree(r.u32())].map(([x, y]) => y.length ? y : x as Bytes); } const d = b.subarray(at + from + 1, at + to); if (t !== 2) return [d]; const out: Bytes[] = [], q = new Reader(d, le); while (q.left > 4) { out.push(q.bytes(q.u16())); q.skip(2); } return out; }; try { for (let i = 0; i + 1 < n; i += 2) { const [key] = get(i); for (const v of get(i + 1)) yield [key, v]; } } catch { hurt = true; } p = next; }
  };
  const queue = function* (meta: number): Generator<Pair> { const h = meta * page; r.seek(h + 72); const first = r.u32(), cur = r.u32(), len = r.u32(); r.skip(4); const per = r.u32(), step = len + 1 + 3 & ~3; if (!per || len > page) { hurt = true; return; } for (let n = first; n < cur && n - first < 1e7; n++) { const at = (meta + 1 + Math.floor((n - 1) / per)) * page + 28 + (n - 1) % per * step; if (at + step > b.length) { hurt = true; return; } if (b[at] & 1) yield [n, b.subarray(at + 1, at + 1 + len)]; } };
  const read = (meta: number): Generator<Pair> => { const type = b[meta * page + 25]; return type === 9 ? tree(r.seek(meta * page + 88).u32()) : type === 8 ? hash(meta) : type === 10 ? queue(meta) : (function* () { hurt = true; })(); };
  const list = (name: string, meta: number): Sheet => { const rows: Cell[][] = []; let n = 0, num = false; for (const [k, v] of read(meta)) { n++; if (typeof k === 'number') num = true; if (rows.length < CAP) rows.push([typeof k === 'number' ? k : keyed(k), guess(v).trimEnd()]); } if (b[meta * page + 25] === 8 && n <= CAP) rows.sort((x, y) => String(x[0]) < String(y[0]) ? -1 : 1); return sheet(name, rows, n, [num ? 'Record' : 'Key', 'Value']); };
  const kind = { 9: 'Sorted tree', 8: 'Hash table', 10: 'Queue' }[b[25]], many = b[25] === 9 && r.seek(48).u32() & 0x20; const sheets = many ? [...read(0)].slice(0, 500).map(([k, v]) => list(keyed(k as Bytes) as string, new Reader(v, false).u32())) : [list('Entries', 0)];
  const o = tables(sheets, {}); return { ...o, facts: { Entries: o.facts!.Rows, Tables: o.facts!.Tables, Kind: kind, Damage: hurt ? 'Some parts could not be read' : undefined } };
}
