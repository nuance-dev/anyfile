import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { CAP, exact, tables, type Sheet } from './kit.ts';

// The layout follows the public notes on the format: blocks chained in order, each a small program that builds a tree of paths.
type Path = (number | string)[];
type Chunk = { path: Path; key: number | null; value: Bytes; seg: boolean };
const pathInt = (b: Bytes): number => b.length === 1 ? b[0] & 127 : b.length === 2 ? ((b[0] & 127) << 8 | b[1]) + 128 : b.length === 3 ? (b[1] << 8 | b[2]) + 128 : -1;
const plain = (b: Bytes) => { let n = 0; for (const c of b) n = n * 256 + c; return n; };
/** The payloads of the blocks in reading order. */
function* blocks(b: Bytes): Generator<Bytes> {
  const size = 4096, count = Math.floor(b.length / size), r = new Reader(b, false), next = (i: number) => r.seek(i * size + 8).u32(), prev = (i: number) => r.seek(i * size + 4).u32(), level = (i: number) => b[i * size + 13], seen = new Set<number>(); let i = 2;
  if (count < 3) throw new Error('cut short'); if (b[i * size] || level(i) || prev(i)) for (let k = 1; k < count; k++) if (!b[k * size] && !level(k) && !prev(k) && next(k)) { i = k; break; }
  while (i > 0 && i < count && !seen.has(i)) { seen.add(i); const at = i * size; if (!b[at]) yield b.subarray(at + 20, at + size); i = next(i); }
}
export function* chunks(b: Bytes, bad: { n: number }): Generator<Chunk> {
  let path: Path = []; const push = (x: Bytes) => { path = [...path, x.length <= 3 ? pathInt(x) : String.fromCharCode(...x)]; if (path.length > 64) throw new Error('damaged'); };
  for (const p of blocks(b)) {
    const r = new Reader(p, false); path = []; try { // every block starts again from the root
      while (r.left > 0) {
        let c = r.u8(), pop = false; const out = (key: number | null, value: Bytes, seg = false): Chunk => ({ path, key, value, seg });
        if (c === 0x80 || c === 0x88) continue; if (c >= 0xc0) { c &= 0x3f; pop = true; }
        if (c === 0) { if (!r.left) break; if (p[r.pos] === 0 && !pop) { let z = r.pos; while (z < p.length && !p[z]) z++; if (z === p.length) break; } yield out(null, r.bytes(1)); } else if (c === 1) { const k = r.u8(); yield out(k, r.bytes(1)); } else if (c <= 5) { const k = r.u8(); yield out(k, r.bytes(2 * (c - 1))); } else if (c === 6) { const k = r.u8(); yield out(k, r.bytes(r.u8())); } else if (c === 7) { const k = r.u8(); yield out(k, r.bytes(r.u16()), true); }
        else if (c === 8) yield out(null, r.bytes(2)); else if (c === 0xe && p[r.pos] === 0xff) { r.skip(1); yield out(null, r.bytes(5)); } else if (c === 9) { const k = pathInt(r.bytes(2)); yield out(k, r.bytes(1)); } else if (c <= 0xd) { const k = pathInt(r.bytes(2)); yield out(k, r.bytes(2 * (c - 9))); } else if (c === 0xe) { const k = pathInt(r.bytes(2)); yield out(k, r.bytes(r.u8())); } else if (c === 0xf) { const k = pathInt(r.bytes(2)); yield out(k, r.bytes(r.u16()), true); }
        else if (c === 0x10 || c === 0x11) yield out(null, r.bytes(3 + c - 0x10)); else if (c <= 0x15) yield out(null, r.bytes(1 + 2 * (c - 0x10))); else if (c === 0x16) { const k = plain(r.bytes(3)); yield out(k, r.bytes(r.u8())); } else if (c === 0x17) { const k = plain(r.bytes(3)); yield out(k, r.bytes(r.u16())); } else if (c === 0x18 || c === 0x23) yield out(null, r.bytes(r.u8())); else if (c <= 0x1d && c >= 0x19) { yield out(null, r.bytes(r.u8())); r.skip(c === 0x19 ? 1 : 2 * (c - 0x19)); }
        else if (c === 0x1e || c === 0x1f) { r.bytes(r.u8()); yield out(null, r.bytes(c === 0x1e ? r.u8() : r.u16())); } else if (c === 0x20) { if (p[r.pos] === 0xfe) { r.skip(1); push(r.bytes(8)); } else push(r.bytes(1)); } else if (c === 0x28) push(r.bytes(2)); else if (c === 0x30) push(r.bytes(3)); else if (c === 0x38) push(r.bytes(r.u8())); else if (c === 0x3d || c === 0x40) path = path.slice(0, -1); else throw new Error('odd');
        if (pop) path = path.slice(0, -1);
      }
    } catch { bad.n++; }
  }
}
/** Text squeezed with the old Unicode scheme SCSU, each byte turned over with 5A. */
export function scsu(b: Bytes, key = 0x5a): string {
  const START = [0x80, 0xc0, 0x400, 0x600, 0x900, 0x3040, 0x30a0, 0xff00], FIX = [0, 0x80, 0x100, 0x300, 0x2000, 0x2080, 0x2100, 0x3000], at = (v: number) => v < 0x68 ? v * 0x80 : v < 0xa8 ? v * 0x80 + 0xac00 : ({ 0xf9: 0xc0, 0xfa: 0x250, 0xfb: 0x370, 0xfc: 0x530, 0xfd: 0x3040, 0xfe: 0x30a0, 0xff: 0xff60 } as Record<number, number>)[v] ?? 0;
  const win = START.slice(); let s = '', on = 0, wide = false; const g = (i: number) => (b[i] ?? key) ^ key, put = (c: number) => { s += c <= 0x10ffff ? String.fromCodePoint(c) : ''; };
  for (let i = 0; i < b.length;) {
    const c = g(i++);
    if (wide) { if (c >= 0xe0 && c <= 0xe7) { on = c - 0xe0; wide = false; } else if (c >= 0xe8 && c <= 0xef) { on = c - 0xe8; win[on] = at(g(i++)); wide = false; } else if (c === 0xf0) s += String.fromCharCode(g(i++) << 8 | g(i++)); else if (c === 0xf1) { const h = g(i++) << 8 | g(i++); on = h >> 13; win[on] = 0x10000 + (h & 0x1fff) * 0x80; wide = false; } else s += String.fromCharCode(c << 8 | g(i++)); continue; }
    if (c >= 0x80) put(win[on] + c - 0x80); else if (c >= 0x20 || c === 9 || c === 10 || c === 13 || c === 0) { if (c) s += String.fromCharCode(c); } else if (c <= 8) { const x = g(i++); put(x < 0x80 ? FIX[c - 1] + x : win[c - 1] + x - 0x80); } else if (c === 0xb) { const h = g(i++) << 8 | g(i++); on = h >> 13; win[on] = 0x10000 + (h & 0x1fff) * 0x80; } else if (c === 0xe) s += String.fromCharCode(g(i++) << 8 | g(i++)); else if (c === 0xf) wide = true; else if (c >= 0x10 && c <= 0x17) on = c - 0x10; else if (c >= 0x18) { on = c - 0x18; win[on] = at(g(i++)); }
  } return s;
}
export function filemaker({ bytes: b }: Input): Opened {
  if (String.fromCharCode(...b.subarray(15, 20)) === 'HBAMe') throw new Error('This database is encrypted.'); const text = (x: Bytes) => scsu(x).replace(/\r\n?/g, '\n').replace(/[\0]+/g, '').trimEnd(), bad = { n: 0 };
  interface T { name: string; cols: Map<number, string>; long: Map<number, string>; rows: Map<number, Map<number, string>>; total: number } const all = new Map<number, T>(), get = (n: number) => { let t = all.get(n); if (!t) all.set(n, t = { name: '', cols: new Map(), long: new Map(), rows: new Map(), total: 0 }); return t; };
  const row = (t: T, id: number) => { let r = t.rows.get(id); if (!r) { t.total++; if (t.rows.size >= CAP) return null; t.rows.set(id, r = new Map()); } return r; }, add = (t: T, id: number, col: number, s: string) => { const r = row(t, id); if (r) r.set(col, (r.get(col) ?? '') + s); };
  for (const c of chunks(b, bad)) {
    let p = c.path; const root = p[0]; if (p[0] === 3 && p[1] === 16 && p[2] === 5 && typeof p[3] === 'number' && p[3] >= 128) { if (c.key === 16 && p.length === 4) get(p[3]).name = text(c.value); else if (p[4] === 16 && p.length === 5 && c.key) get(p[3]).name += text(c.value); continue; }
    if (typeof root !== 'number' || root < 128) continue; const t = get(root); p = p.slice(1);
    if (p[0] === 3 && p[1] === 5 && typeof p[2] === 'number') { if (p.length === 3 && c.key === 16) t.cols.set(p[2], text(c.value)); else if (p[3] === 16 && p.length === 4 && c.key) t.cols.set(p[2], (t.long.get(p[2]) ?? '') + text(c.value)), t.long.set(p[2], t.cols.get(p[2])!); continue; }
    if (p[0] !== 5 || typeof p[1] !== 'number') continue; if (p.length === 2) { if (c.key !== null && !c.seg) add(t, p[1], c.key, text(c.value)); else if (c.key === null) row(t, p[1]); } else if (p.length === 3 && typeof p[2] === 'number' && c.key) add(t, p[1], p[2], scsu(c.value));
  }
  const sheets: Sheet[] = [], made = new Reader(b, false, 541).text(1).length ? String.fromCharCode(...b.subarray(542, 542 + Math.min(40, b[541]))) : '';
  for (const [, t] of [...all].sort((x, y) => x[0] - y[0])) { if (!t.cols.size) continue; const ids = [...t.cols.keys()].sort((x, y) => x - y); sheets.push({ name: t.name || 'Table', header: true, total: t.total + 1, rows: [ids.map(i => t.cols.get(i)!), ...[...t.rows.values()].map(r => ids.map((i): Cell => { const v = r.get(i)?.replace(/\r\n?/g, '\n').trimEnd(); return !v ? null : /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) ? exact(v) : v; }))] }); }
  if (!sheets.length) throw new Error('This database is damaged.'); return tables(sheets, { 'Made with': /^Pro \d/.test(made) ? `FileMaker ${made}` : undefined, Damage: bad.n ? 'Some parts could not be read' : undefined });
}
