import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { plot, type Sheet } from './frame.ts';
import { decoder } from './frame.ts';

/** Origin projects: a run of sized blocks, one pair for each worksheet column or matrix. */
export function opj(b: Bytes): Opened {
  const r = new Reader(b), first = ascii(b, 0, 80), line = first.slice(0, first.indexOf('\n')); if (/^CPYUA/.test(line)) throw new Error('This newer kind of Origin project cannot be read yet.'); if (!/^CPYA /.test(line)) throw new Error('This Origin project is damaged.'); r.seek(line.length + 1);
  const block = (): Bytes | null => { const n = r.u32(); if (r.u8() !== 10) throw new Error('This Origin project is damaged.'); if (!n) return null; const x = r.bytes(n); if (r.u8() !== 10) throw new Error('This Origin project is damaged.'); return x; };
  block(); while (r.pos < b.length && block()) { /* the file header */ }
  const say = decoder('windows-1252'), nul = (x: Bytes) => { const e = x.indexOf(0); return say(e < 0 ? x : x.subarray(0, e)); }, books = new Map<string, { h: string; v: Cell[] }[]>(), grids: Sheet[] = []; let cut = false, total = 0;
  try {
    while (r.pos < b.length) {
      const h = block(); if (!h) break; const body = block(); block(); if (h.length < 0x71) continue; const d = new Reader(h), type = d.seek(0x16).u16(), rows = d.seek(0x19).u32(), from = d.u32(), to = d.u32(), size = h[0x3d], sign = h[0x3f], name = nul(h.subarray(0x58, 0x71)); if (!body || !size || !name) continue;
      const v = new DataView(body.buffer, body.byteOffset, body.byteLength), n = Math.min(Math.floor(body.length / size), Math.max(to, 0) || rows, 1e6), real = (x: number): Cell => x === x && !(x < 0 && x > -1e-290) ? x : null, out: Cell[] = []; if ((total += n) > 4e6) { cut = true; break; }
      for (let i = 0; i < n; i++) { const o = i * size; if (i < from) out.push(null); else if (type & 0x100 && size > 8) out.push(body[o] === 0 ? real(v.getFloat64(o + 2, true)) : nul(body.subarray(o + 2, o + size)) || null); else if (size === 8) out.push(type === 0x6021 || size !== 8 ? nul(body.subarray(o, o + size)) : real(v.getFloat64(o, true))); else if (size === 4) out.push(type & 0x800 ? sign === 8 ? v.getUint32(o, true) : v.getInt32(o, true) : real(+v.getFloat32(o, true).toPrecision(7))); else if (size === 2) out.push(sign === 8 ? v.getUint16(o, true) : v.getInt16(o, true)); else if (size === 1) out.push(sign === 8 ? body[o] : v.getInt8(o)); else out.push(nul(body.subarray(o, o + size)) || null); }
      const cut2 = name.lastIndexOf('_'); if (cut2 < 1) { if (out.some(x => x !== null)) grids.push({ name, header: true, rows: [[name], ...out.map(x => [x])] }); continue; } const at = /@(\d+)$/.exec(name), book = name.slice(0, cut2) + (at && at[1] !== '1' ? ` (${at[1]})` : ''); let cols = books.get(book); if (!cols) books.set(book, cols = []); cols.push({ h: name.slice(cut2 + 1).replace(/@\d+$/, ''), v: out });
    }
  } catch { cut = true; }
  const sheets = [...books].map(([name, cols]): Sheet => { for (const c of cols) while (c.v.length && c.v[c.v.length - 1] === null) c.v.pop(); const n = cols.reduce((m, c) => Math.max(m, c.v.length), 0); return { name, header: true, rows: [cols.map(c => c.h), ...Array.from({ length: n }, (_, i) => cols.map(c => c.v[i] ?? null))] }; }).filter(s => s.rows.length > 1).concat(grids); if (!sheets.length) throw new Error('No worksheets with data were found in this Origin project.');
  const drawn = plot(sheets[0]); return { view: { kind: 'table', sheets }, facts: { Worksheets: sheets.length, Note: cut ? 'Some of this project could not be read' : 'Its own graphs are not shown' }, also: drawn ? [drawn] : undefined };
}
