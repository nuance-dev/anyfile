import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { CAP, day, tables, type Sheet } from './kit.ts';
import { Dump, fields } from './sqldump.ts';

interface Toc { id: number; tag: string; desc: string; defn: string; copy: string; state: number; at: number }
/** The compressed backup of PostgreSQL: a list of everything in the database, then each table's rows as text. */
export async function pgdump({ bytes: b }: Input): Promise<Opened> {
  const r = new Reader(b, true, 5), v = r.u8() * 10000 + r.u8() * 100, ver = v + r.u8(), ints = r.u8(), offs = ver >= 10700 ? r.u8() : ints, form = r.u8(); if (ints < 2 || ints > 8 || offs > 8) throw new Error('This backup is damaged.'); if (form !== 1) throw new Error('This backup keeps its rows in other files.');
  const int = () => { const neg = r.u8(); let n = 0; for (let i = 0, m = 1; i < ints; i++, m *= 256) n += r.u8() * m; return neg ? -n : n; }, off = () => { let n = 0; for (let i = 0, m = 1; i < offs; i++, m *= 256) n += r.u8() * m; return n; }, utf = new TextDecoder();
  const str = () => { const n = int(); return n < 0 ? '' : utf.decode(r.bytes(n)); };
  let method = ver >= 11500 ? r.u8() : -1; if (method < 0) method = int() ? 1 : 0; const sec = int(), min = int(), hour = int(), mday = int(), mon = int(), year = int(); int(); void sec; void min; void hour; const base = str(), server = str(); str();
  const count = int(); if (count < 0 || count > b.length) throw new Error('This backup is damaged.'); const toc: Toc[] = [];
  for (let i = 0; i < count; i++) {
    const id = int(); int(); str(); str(); const tag = str(), desc = str(); if (ver >= 11100) int(); const defn = str(); str(); const copy = str(); if (ver >= 10600) str(); if (ver >= 11000) str(); if (ver >= 11400) str(); if (ver >= 11600) int(); str(); if (ver >= 10900) str();
    while (r.left) { const at = r.pos, n = int(); if (n < 0) break; r.seek(at); str(); } const state = r.u8(), at = off(); toc.push({ id, tag, desc, defn, copy, state, at });
  }
  const found = new Map<number, number>(); if (toc.some(t => t.state === 1)) try { while (r.left > ints + 2) { const at = r.pos, type = r.u8(), id = int(); found.set(id, at); let n; if (type === 1) while ((n = int()) > 0) r.skip(n); else if (type === 3) while (int()) while ((n = int()) > 0) r.skip(n); else break; } } catch { /* cut short */ }
  const defs = new Dump(toc.filter(t => t.desc === 'TABLE').map(t => t.defn).join('\n')), sheets: Sheet[] = []; let hurt = false;
  const load = async (t: Toc): Promise<Bytes> => {
    r.seek(t.state === 1 ? found.get(t.id) ?? r.b.length : t.at); if (r.u8() !== 1 || int() !== t.id) throw new Error('lost'); const parts: Bytes[] = []; let n; while (r.left && (n = int()) > 0) parts.push(r.bytes(n)); let len = 0; for (const p of parts) len += p.length; const all = new Uint8Array(len); len = 0; for (const p of parts) { all.set(p, len); len += p.length; }
    if (method === 1) return all.length ? inflate(all, 'deflate') : all; if (method === 2) { const { lz4 } = await import('./unpack.ts'); return lz4(all); } if (method === 3) return (await import('fzstd')).decompress(all); return all;
  };
  for (const t of toc) {
    if (t.desc !== 'TABLE DATA' || !t.copy) continue; const made = new Dump(t.copy.replace(/;?\s*$/, ';\n')), s = [...made.sheets.values()][0]; if (!s) continue;
    try { if (t.state !== 3) { const text = utf.decode(await load(t)); let p = 0; while (p < text.length) { let e = text.indexOf('\n', p); if (e < 0) e = text.length; const l = text.slice(p, e); p = e + 1; if (l === '\\.') break; if (!l && p >= text.length) break; s.total!++; if (s.rows.length <= CAP) s.rows.push(fields(l)); } } } catch { hurt = true; }
    sheets.push(s); defs.sheets.delete(s.name);
  }
  sheets.push(...defs.sheets.values()); const sql = toc.filter(t => t.defn && !/^(ENCODING|STDSTRINGS|SEARCHPATH|DATABASE)$/.test(t.desc)).map(t => t.defn.trim()).join('\n\n') + '\n', schema = { kind: 'text' as const, text: sql, lang: 'sql' };
  const facts = { Database: base || undefined, Made: mon >= 0 && mon < 12 ? day(year + 1900, mon + 1, mday) : undefined, Server: server ? `PostgreSQL ${server.split(' ')[0]}` : undefined, Damage: hurt ? 'Some rows could not be read' : undefined };
  return sheets.length ? tables(sheets, facts, [{ name: 'Schema', view: schema }]) : { view: schema, facts };
}
