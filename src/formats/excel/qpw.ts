import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { tidy, type Format, type Grid } from './grid.ts';
const DATES: Record<number, string> = { 5: 'dd-mmm-yy', 6: 'dd-mmm', 7: 'mmm-yy', 8: 'mm/dd/yy', 10: 'hh:mm:ss AM/PM', 11: 'hh:mm AM/PM', 14: 'dd-mmm-yyyy', 15: 'mmm-yyyy', 0x22: '0.00', 0x32: '0.00', 0x42: '0.00;(0.00)', 0x52: '0.00;(0.00)', 0xa2: '"$"#,##0.00;("$"#,##0.00)', 0x120: '0%', 0x130: '0E+00', 0x140: '# ?/?' };
/** Quattro Pro 9 and later: columns of runs, with the words kept once for the whole notebook. */
export function qpw(b: Bytes, format: Format): Grid[] {
  const r = new Reader(b), latin = new TextDecoder('windows-1252'), words: string[] = [], codes: string[] = [], out: Grid[] = []; let sheet: Grid | null = null, col = 0, n = 0;
  if (r.v.getUint32(4, true) !== 0x39575051) throw new Error('This spreadsheet is damaged.');
  while (r.left >= 4) {
    const t = r.u16(), len = r.u16(), end = Math.min(b.length, r.pos + len); if (t === 2) break;
    try {
      if (t === 0x0a) { const k = r.u32(), step = k ? Math.floor((end - r.pos) / k) : 0; if (step >= 4) for (let p = r.pos; p + step <= end; p += step) codes.push(DATES[r.v.getUint16(p + 2, true)] ?? 'General'); }
      else if (t === 0x407) { r.skip(12); while (r.pos + 3 <= end) { const k = r.u16(), rich = r.u8() & 2; words.push(latin.decode(r.bytes(k))); if (r.pos < end) r.skip(1); if (rich) r.skip(Math.max(0, r.u16() - 2)); } }
      else if (t === 0x601) { const i = r.u16(); r.skip(16); let name = ''; if (r.pos + 3 <= end) { const k = r.u16(); r.skip(1); name = latin.decode(r.bytes(k)); } out.push(sheet = { name: name || (i < 26 ? String.fromCharCode(65 + i) : `Sheet ${i + 1}`), rows: [] }); }
      else if (t === 0xa01) col = r.u16();
      else if (t === 0x602) sheet = null;   // scenarios that were not chosen come after the sheets
      else if (t === 0xc02 && sheet) { const x = r.u16(), y = r.u32(), v = words[r.u32() - 1] ?? null; if (y < 1e6 && x < 18278) (sheet.rows[y] ??= [])[x] = v; }   // what a formula says in words
      else if (t === 0xc01 && sheet && col < 18278) {
        let row = r.u32(); r.skip(4); while (r.pos < end && row < 1e6) {
          // A run: a kind, then maybe a format, a count, and either one value with a step or a value for each cell.
          const f = r.u8(), z = f & 128 ? codes[r.u16() - 1] ?? 'General' : 'General', times = f & 64 ? r.u16() : 1, kind = f & 31; if (kind === 1) { row += times; continue; }
          const read = (): number | string | null => {
            if (kind === 2) return r.u16(); if (kind === 3) return r.i16(); if (kind === 5) return r.f64(); if (kind === 7) return r.u32();
            if (kind === 4) { const x = r.i32(); let v = x >> 2; if (!(x & 2)) { const d = new DataView(new ArrayBuffer(8)); d.setInt32(4, x & ~3, true); v = d.getFloat64(0, true); } return x & 1 ? v / 100 : v; }
            if (kind === 8) { const v = r.f64(); r.skip(6); return Number.isNaN(v) ? 'ERR' : v; } throw new RangeError();
          };
          const cell = (v: number | string | null) => { const x: Cell = typeof v !== 'number' ? v : kind === 7 ? words[v - 1] ?? null : tidy(format(z, v)); if (x !== null && row < 1e6 && n++ < 5e6) (sheet!.rows[row] ??= [])[col] = x; row++; };
          if (f & 32) { const v = read(), step = kind === 7 ? r.i32() : kind === 3 || kind === 2 ? r.i16() : kind === 5 ? r.f64() : 0; for (let i = 0; i < times && row < 1e6; i++) cell(typeof v === 'number' ? v + step * i : v); } else for (let i = 0; i < times && r.pos < end; i++) cell(read());
        }
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    r.seek(end);
  }
  return out;
}
