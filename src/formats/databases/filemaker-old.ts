import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { CAP, exact, tables } from './kit.ts';

// FileMaker 2 to 6 (.fm, .fp3, .fp5). The same tree of paths as the later files, in smaller blocks and with other codes.
// Layout from the notes of fmptools (MIT) and from real files: version 2 keeps 512 bytes a block and short links.
type Chunk = { path: number[]; key: number; value: Bytes };
const number = (b: Bytes) => b.length === 1 ? b[0] : b.length === 2 ? ((b[0] & 127) << 8 | b[1]) + 128 : b.length === 3 ? ((b[0] & 63) << 16 | b[1] << 8 | b[2]) + 0xc000 : -1;
const KINDS = ['', 'text', 'number', 'date', 'time', 'picture'];

function* blocks(b: Bytes, old: boolean, bad: { n: number }, all: boolean): Generator<Bytes> {
  const size = old ? 512 : 1024, head = old ? 10 : 14, where = (id: number) => (old ? id - 1 : id + 1) * size, r = new Reader(b, false), seen = new Set<number>();
  // When the links lead nowhere, the blocks are read as they lie.
  if (all) { for (let at = size; at + head <= b.length; at += size) { const long = r.seek(at + head - 2).u16(); if (!b[at] && !b[at + 1] && long <= size - head) yield b.subarray(at + head, Math.min(b.length, at + head + long)); } return; }
  for (let id = 2; id > 0 && !seen.has(id);) {
    const at = where(id); seen.add(id); if (at + head > b.length) { bad.n++; return; }
    const long = r.seek(at + head - 2).u16(); if (long > size - head) { bad.n++; return; }
    if (!b[at]) yield b.subarray(at + head, Math.min(b.length, at + head + long));
    id = old ? r.seek(at + 4).u16() : r.seek(at + 6).u32();
  }
}
function* chunks(b: Bytes, old: boolean, bad: { n: number }, all: boolean): Generator<Chunk> {
  for (const p of blocks(b, old, bad, all)) {
    const r = new Reader(p, false); let path: number[] = [];
    try {
      while (r.left > 0) {
        const c = r.u8(); let key = -1, value: Bytes;
        if (c === 0xc0) { path = path.slice(0, -1); continue; }
        if (c > 0xc0 && c < 0xff) { path = [...path, number(r.bytes(c - 0xc0))]; if (path.length > 64) throw new Error('damaged'); continue; }
        if (c === 1 && p[r.pos] === 0xff && p[r.pos + 1] === 5) { r.skip(7); continue; }
        if (c === 0xff) {
          const k = r.u8(); if (!k || k > 0x80) throw new Error('odd');
          if (k >= 0x40) key = k - 0x40; else { const name = r.bytes(k); if (k === 1) key = name[0]; } value = r.bytes(r.u16());
        } else if (c >= 0x80) value = r.bytes(c - 0x80); else if (c >= 0x40 || !c) { key = c && c - 0x40; value = r.bytes(r.u8()); } else { const name = r.bytes(c); if (c === 1) key = name[0]; value = r.bytes(r.u8()); }
        yield { path, key, value };
      }
    } catch { bad.n++; }
  }
}
export function filemakerOld(input: Input, all = false): Opened {
  const { name, bytes: b } = input;
  const made = String.fromCharCode(...b.subarray(542, 542 + Math.min(40, b[541]))), old = b[14] !== 0xc0, bad = { n: 0 }, mac = new TextDecoder('macintosh');
  const text = (v: Bytes) => mac.decode(v).replace(/\r\n?|\x0b/g, '\n').replace(/\x1d/g, ', ').replace(/[\0-\x08\x0e-\x1f]/g, '');
  const cols = new Map<number, { name: string; kind: number; how: number }>(), rows = new Map<number, Map<number, string>>(); let total = 0, pictures = 0;
  const col = (n: number) => { let c = cols.get(n); if (!c) cols.set(n, c = { name: '', kind: 0, how: 0 }); return c; };
  for (const { path: p, key, value } of chunks(b, old, bad, all)) {
    if (p[0] === 3 && p[1] === 5 && p.length === 3) { if (key === 1) col(p[2]).name = text(value).trim(); else if (key === 2 && value.length > 1) { col(p[2]).how = value[0]; col(p[2]).kind = value[1]; } continue; }
    if (p[0] !== 5 || p.length < 2 || p.length > 3 || key < 0) continue;
    let row = rows.get(p[1]); if (!row) { total++; if (rows.size >= CAP) continue; rows.set(p[1], row = new Map()); }
    // A long value has a path of its own, in numbered parts.
    const id = p.length === 3 ? p[2] : key, c = cols.get(id); if (!c || p.length === 3 && !key) continue;
    if (c.kind === 5) { if (!row.has(id)) { row.set(id, 'Picture'); pictures++; } } else row.set(id, (p.length === 3 ? row.get(id) ?? '' : '') + text(value));
  }
  const used = new Set<number>(); for (const r of rows.values()) for (const [k, v] of r) if (v) used.add(k);
  // Sums, and values kept once for the whole file, are not in the records.
  const ids = [...cols.keys()].filter(i => cols.get(i)!.name && (used.has(i) || cols.get(i)!.how < 2)).sort((x, y) => x - y), hidden = [...cols.values()].filter(c => c.name).length - ids.length;
  if (!all && bad.n && (!ids.length || !rows.size)) { try { return filemakerOld(input, true); } catch { /* nothing better that way */ } }
  if (!ids.length) { if (bad.n || all) throw new Error('This database is damaged.'); return { view: { kind: 'text', text: 'This FileMaker file has layouts and scripts, and no fields.' }, facts: { 'Made with': /^Pro \d/.test(made) ? `FileMaker ${made}` : undefined } }; }
  // Numbers such as 01 mark a column of codes, which stays as it was typed.
  const codes = new Set(ids.filter(i => { for (const r of rows.values()) if (/^0\d/.test(r.get(i) ?? '')) return true; return false; }));
  const cell = (v: string | undefined, kind: number): Cell => !v?.trim() ? null : kind === 2 && /^-?(0|[1-9]\d*)?(\.\d+)?$/.test(v) && /\d/.test(v) ? exact(v) : v.trimEnd();
  return tables([{ name: name.replace(/\.(fp[35]|fm|fmp|fp)$/i, ''), header: true, total: total + 1, rows: [ids.map(i => cols.get(i)!.name), ...[...rows.values()].map(r => ids.map(i => cell(r.get(i), codes.has(i) ? 1 : cols.get(i)!.kind)))] }],
    { 'Made with': /^Pro \d/.test(made) ? `FileMaker ${made}` : old ? 'FileMaker Pro 2' : undefined, Pictures: pictures ? `${pictures}, not shown` : undefined, 'Calculated or shared fields': hidden ? `${hidden}, not shown` : undefined, Damage: bad.n ? 'Some parts could not be read' : undefined });
}
