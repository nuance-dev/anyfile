import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { tidy, type Format, type Grid } from './grid.ts';
import { code, CP850, table, wrote } from './lotus.ts';

const w1252 = new TextDecoder('windows-1252'), DAY: Record<number, string> = { 2: 'm/d/yyyy', 3: 'm/d', 4: 'm/yyyy' }, DATE = ['m/d/yyyy', 'mmmm d, yyyy', 'm/yyyy', 'mmmm yyyy', 'm/d', 'mmmm d', 'm', 'mmmm'], TIME = ['h:mm AM/PM', 'h:mm:ss AM/PM', 'h:mm', 'h:mm:ss'];
interface One { v: number | string; f: number; z?: string }
/** A Microsoft Works database: the records of a Works spreadsheet, with a list of fields in front and reports behind. Every record is a number, a length and the content. */
export function worksdb(b: Bytes, format: Format): { sheet: Grid; facts: Record<string, string | number | undefined> } {
  const r = new Reader(b), modern = b[0] === 0xff, fields: string[] = [], wide: number[] = [], kinds: number[] = [], rows = new Map<number, Map<number, One>>(); let last: One | undefined, windows = modern, reports = 0, answers = false, count = 0;
  const words = (x: Bytes) => { const z = x.indexOf(0), t = z < 0 ? x : x.subarray(0, z); return (windows ? w1252.decode(t) : table(t, CP850)).replace(/[\r\n]+/g, ' '); };
  while (r.left >= 4) {
    const t = r.u16(), len = r.u16(), start = r.pos, end = Math.min(b.length, start + len); if (t === 1) break;
    try {
      // The cells of a report look just like those of the data, so reading stops where the first report starts.
      if (t === 0x5417) reports++; else if (reports) { /* counted, not drawn */ }
      else if (t === 0x5426) windows = true; else if (t === 0x5410) answers = true; else if (t === 0x5411) answers = false;
      else if (t === 0x0b && len >= 18) { const name = words(r.bytes(16)), c = r.u16(); if (c < 256) fields[c] = name.trim(); }
      else if (t === 8 && len >= 3) { const c = r.u16(), w = r.u8(); if (c < 256) wide[c] = w; }
      else if (t === 0x545a && len) kinds.push(r.u8());
      // Two bytes after a cell say more about its look than the cell itself: how to write a day or an hour.
      else if (t === 0x5402 && len >= 2 && last) { const k = r.u8() >> 5, n = r.u8() >> 2 & 7; if (k === 6) last.z = DATE[n]; else if (k === 5 && n > 1 && n < 6) last.z = TIME[n - 2]; }
      else if (!answers && (t === 0x0d || t === 0x0e || t === 0x0f || t === 0x10)) {
        let f = modern ? 0 : r.u8(); const c = r.u16(), y = r.u16(); if (modern) f = r.u16();
        if (c < 256 && count < 4e6) {
          const v = t === 0x0d ? r.i16() : t === 0x0f ? words(b.subarray(r.pos, end)) : r.f64(); let l = rows.get(y); if (!l) rows.set(y, l = new Map()); count++;
          l.set(c, last = { f, v: typeof v !== 'string' ? Number.isFinite(v) ? v : 'ERR' : modern ? v : v.replace(/^['"^]/, '') });
        }
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
    r.seek(end);
  }
  const used = fields.length ? Object.keys(fields).map(Number) : [...new Set([...rows.values()].flatMap(l => [...l.keys()]))].sort((a, z) => a - z);
  const show = (x: One | undefined): Cell => {
    if (!x) return null; if (typeof x.v === 'string') return x.v.trimEnd();
    const k = x.f & 127, z = x.z ?? (modern ? wrote(kinds[x.f] ?? 5) : k >> 4 === 7 ? DAY[k & 15] ?? code(k) ?? 'General' : code(k) ?? 'General');
    return z === 'BOOL' ? x.v ? 'TRUE' : 'FALSE' : tidy(format(z || 'General', x.v));
  };
  const body = [...rows].sort((a, z) => a[0] - z[0]).map(([, l]) => used.map(c => show(l.get(c))));
  const facts: Record<string, string | number | undefined> = { Rows: undefined, Records: body.length, Fields: used.length }; if (reports) facts.Reports = `${reports}, not shown`;
  return { sheet: { name: '', rows: [used.map(c => fields[c] || `Field ${c + 1}`), ...body], header: true, widths: used.map(c => (wide[c] || 12) * 7.5 + 16) }, facts };
}
