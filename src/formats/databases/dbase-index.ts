import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { codepage } from './codepage.ts';
import { CAP, when, type Sheet } from './kit.ts';

// The index files beside dBASE tables: .ndx holds one order of the records, .mdx several, each named by a tag. Both are trees of 512-byte pages.
interface Tree { name: string; sort: string; type: string; size: number; item: number; root: number; unique: boolean; down: boolean }
const line = (b: Bytes, at: number, n: number) => { let s = ''; for (let i = at; i < at + n && b[i]; i++) s += String.fromCharCode(b[i]); return s.trim(); };
/** A number packed as dBASE IV does: how far the point sits, sign and count of digits, then two digits a byte. */
const packed = (b: Bytes): number => { const n = b[1] >> 2 & 31; let s = ''; for (let i = 0; i < n; i++) s += b[2 + (i >> 1)] >> (i & 1 ? 0 : 4) & 15; return s ? +`${b[1] & 128 ? '-' : ''}0.${s}e${b[0] - 0x34}` : 0; };

export function dbaseIndex(i: Input): Opened {
  const b = i.bytes, r = new Reader(b), many = i.ext === 'mdx' || b[0] === 2 && b[24] < 2 && b[25] === 0x30, decode = codepage(437), trees: Tree[] = [];
  const tree = (name: string, h: number): Tree => { const how = b[h + 8], t = many ? String.fromCharCode(b[h + 9]) : r.seek(h + 16).u16() ? 'N' : 'C'; return { name, sort: line(b, h + 24, many ? 220 : 488), type: t, size: r.seek(h + 12).u16(), item: r.seek(h + 18).u16(), root: r.seek(h).u32(), unique: many ? !!(how & 0x40) || b[h + 23] === 1 : b[h + 23] === 1, down: many && !!(how & 8) }; };
  if (many) { const n = r.seek(28).u16(), step = b[26] || 32; for (let k = 0; k < Math.min(n, 47); k++) { const at = 544 + k * step, h = r.seek(at).u32() * 512; if (h && h + 512 <= b.length) trees.push(tree(line(b, at + 4, 11), h)); } } else trees.push(tree(i.name.replace(/\.[^.]*$/, ''), 0));
  const page = many ? Math.max(512, r.seek(22).u16()) : 512, head = many ? 8 : 4;
  const keys = (t: Tree) => {
    const rows: Cell[][] = [], seen = new Set<number>(); let total = 0, bad = false;
    const key = (k: Bytes): Cell => { if (t.type === 'C') return decode(k).replace(/\0/g, '').trimEnd() || null; if (many && t.type === 'N') return packed(k); const v = new DataView(k.buffer, k.byteOffset, k.length).getFloat64(0, true); return t.type === 'D' ? v > 1e6 && v < 6e6 ? when((v - 2440588) * 864e5) : null : Number.isFinite(v) ? v : null; };
    const walk = (at: number, deep: number) => {
      if (at + head > b.length || seen.has(at) || deep > 40) { bad = true; return; } seen.add(at);
      const n = r.seek(at).u32(), from = at + head; if (from + n * t.item > Math.min(b.length, at + page)) { bad = true; return; }
      // An inner page has one pointer more than it has keys. In .ndx pages both numbers stand before the key.
      const inner = many ? from + n * t.item + 4 <= at + page && from + n * t.item + 4 <= b.length && r.seek(from + n * t.item).u32() > 0 : r.seek(from).u32() > 0;
      for (let k = 0; k < n + (inner ? 1 : 0); k++) { const e = from + k * t.item; if (e + 4 > b.length) { bad = true; break; } const to = r.seek(e).u32(); if (inner) { if (to) walk(to * 512, deep + 1); } else { total++; if (rows.length < CAP) { const q = e + (many ? 4 : 8); rows.push([key(b.subarray(q, q + t.size)), many ? to : r.seek(e + 4).u32()]); } } }
    };
    if (t.size && t.item >= t.size && t.root) walk(t.root * 512, 0); return { rows, total, bad };
  };
  let bad = false; const list: Cell[][] = [], sheets: Sheet[] = [];
  for (const t of trees) { const k = keys(t); bad ||= k.bad; list.push([t.name, t.sort, ({ C: 'Text', N: 'Number', F: 'Number', D: 'Date' } as Record<string, string>)[t.type] ?? t.type, t.unique ? 'Once each' : null, t.down ? 'Downwards' : null, k.total]); if (k.rows.length) sheets.push({ name: t.name || 'Index', header: true, total: k.total + 1, rows: [['Key', 'Record'], ...k.rows] }); }
  if (!trees.length) throw new Error('This index is damaged.');
  const keep = [0, 1, 2, 3, 4, 5].filter(c => list.some(x => x[c] !== null)), all: Sheet = { name: 'Indexes', header: true, rows: [['Index', 'Sorted by', 'Kind', 'Repeats', 'Order', 'Keys'], ...list].map(x => keep.map(c => x[c])) };
  const count = list.reduce((a, x) => a + Number(x[5]), 0);
  return { view: { kind: 'table', sheets: many ? [all, ...sheets] : sheets.length ? sheets : [all] }, facts: { Keys: count.toLocaleString('en'), 'Sorted by': many ? undefined : trees[0].sort, 'Belongs to': many && line(b, 4, 16) ? `${line(b, 4, 16)}.dbf` : undefined, Damage: bad ? 'Some parts could not be read' : undefined } };
}
