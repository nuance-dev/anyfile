import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { tidy, type Format, type Grid } from './grid.ts';
const ERR: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
/** Excel 2: one sheet, and every cell carries the number of its own format. */
export function biff2(b: Bytes, format: Format): Grid | null {
  const r = new Reader(b), rows: Cell[][] = [], formats: string[] = [], xf: number[] = [], raw: { row: number; col: number; v: number; f: number }[] = [], widths: number[] = []; let dec = new TextDecoder('windows-1252'), long = 0, days = 0, wait: { row: number; col: number } | null = null, n = 0;
  const put = (row: number, col: number, v: Cell) => { if (col < 256 && n++ < 5e6) (rows[row] ??= [])[col] = v; };
  while (r.left >= 4) {
    const t = r.u16(), len = r.u16(), end = Math.min(b.length, r.pos + len); if (t === 0x0a) break;
    try {
      if (t >= 1 && t <= 6) {
        const row = r.u16(), col = r.u16(), a = r.u8(), q = r.u8(); r.skip(1); const f = (a & 63) === 63 ? xf[long] ?? 0 : q & 63; wait = null;
        if (t === 2) raw.push({ row, col, v: r.u16(), f }); else if (t === 3) raw.push({ row, col, v: r.f64(), f }); else if (t === 4) put(row, col, dec.decode(r.bytes(Math.min(r.u8(), end - r.pos)))); else if (t === 5) { const v = r.u8(); put(row, col, r.u8() ? ERR[v] ?? '#ERROR!' : v ? 'TRUE' : 'FALSE'); }
        else if (t === 6) { const v = r.bytes(8); if (v[6] === 255 && v[7] === 255) { if (v[0] === 0) wait = { row, col }; else put(row, col, v[0] === 1 ? v[2] ? 'TRUE' : 'FALSE' : v[0] === 2 ? ERR[v[2]] ?? '#ERROR!' : null); } else raw.push({ row, col, v: new Reader(v).f64(), f }); }
      } else if (t === 7 && wait) { put(wait.row, wait.col, dec.decode(r.bytes(Math.min(r.u8(), end - r.pos)))); wait = null; }
      else if (t === 0x1e) formats.push(dec.decode(r.bytes(Math.min(r.u8(), end - r.pos)))); else if (t === 0x22) days = r.u16() ? 1462 : 0; else if (t === 0x43) { r.skip(2); xf.push(r.u8() & 63); } else if (t === 0x44) long = r.u16();
      else if (t === 0x24) { const a = r.u8(), z = r.u8(), w = r.u16() / 256; if (w > 12 || !w) for (let c = a; c <= z; c++) widths[c] = Math.round(w * 7.5 + 18) * +!!w; } else if (t === 0x42) { const c = r.u16(); if (c === 0x8000 || c === 10000) dec = new TextDecoder('macintosh'); } else if (t === 0x2f) return null;
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    r.seek(end);
  }
  for (const { row, col, v, f } of raw) { const z = formats[f] ?? 'General'; put(row, col, tidy(format(z, v + (days && /[dy]/i.test(z.replace(/"[^"]*"|\[[^\]]*\]/g, '')) ? days : 0)))); }
  return { name: '', rows, widths: widths.length ? Array.from(widths) : undefined };
}
