import { Reader, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { tidy, type Format, type Grid } from './grid.ts';
const ERR: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A', 43: '#GETTING_DATA' };
const wide = new TextDecoder('utf-16le');
/** Records of a part: number and length are both written seven bits at a time. */
function* records(b: Bytes): Generator<[number, Reader]> {
  for (let p = 0; p < b.length;) { let t = b[p++]; if (t & 128) t = t & 127 | (b[p++] & 127) << 7; let n = 0, s = 0, c: number; do { c = b[p++] ?? 0; n |= (c & 127) << s; s += 7; } while (c & 128 && s < 28); if (p + n > b.length) return; yield [t, new Reader(b.subarray(p, p + n))]; p += n; }
}
const str = (r: Reader) => { const n = r.u32(); return n === 0xffffffff ? '' : wide.decode(r.bytes(n * 2)); };
const rk = (v: number) => { let n: number; if (v & 2) n = v >> 2; else { const d = new DataView(new ArrayBuffer(8)); d.setInt32(4, v & ~3, true); n = d.getFloat64(0, true); } return v & 1 ? n / 100 : n; };

export async function xlsb(b: Bytes, format: Format, known: (id: number) => string | undefined, isDate: (z: string) => boolean): Promise<{ grids: Grid[]; hidden: number; rowsOff: number }> {
  const z = new Zip(b), part = async (p: string) => z.has(p) ? z.read(p) : new Uint8Array(), sheets: { name: string; rel: string; hidden: boolean }[] = [], text: string[] = [], formats = new Map<number, string>(), xf: string[] = [], grids: Grid[] = []; let mac = false, hidden = 0, rowsOff = 0, n = 0;
  const each = async (p: string, f: (t: number, r: Reader) => void) => { for (const [t, r] of records(await part(p))) { try { f(t, r); } catch (e) { if (!(e instanceof RangeError)) throw e; } } };
  await each('xl/workbook.bin', (t, r) => { if (t === 156) { const state = r.u32(); r.skip(4); const rel = str(r), name = str(r); sheets.push({ name: name || `Sheet${sheets.length + 1}`, rel, hidden: state !== 0 && state < 3 }); } else if (t === 153) mac = !!(r.u32() & 1); });
  await each('xl/sharedStrings.bin', (t, r) => { if (t === 19) { text.push(''); r.skip(1); text[text.length - 1] = str(r); } }); let cellXfs = false;
  await each('xl/styles.bin', (t, r) => { if (t === 44) formats.set(r.u16(), str(r)); else if (t === 617) cellXfs = true; else if (t === 618) cellXfs = false; else if (t === 47 && cellXfs) { r.skip(2); const id = r.u16(); xf.push(formats.get(id) ?? known(id) ?? 'General'); } });
  const rels = new Map(z.has('xl/_rels/workbook.bin.rels') ? Xml.parse(await z.text('xl/_rels/workbook.bin.rels')).all('Relationship').map(x => [x.attr.Id, (x.attr.Target ?? '').replace(/^\/?(xl\/)?/, 'xl/')] as const) : []), all = [...z.entries.keys()].filter(p => /^xl\/worksheets\/sheet\d+\.bin$/.test(p)).sort((a, c) => a.length - c.length || (a < c ? -1 : 1));
  if (!sheets.length) all.forEach((p, i) => { rels.set(p, p); sheets.push({ name: `Sheet${i + 1}`, rel: p, hidden: false }); });
  for (const s of sheets) {
    const path = rels.get(s.rel); if (s.hidden) { hidden++; continue; } if (!path?.includes('worksheets/')) continue; const rows: Cell[][] = [], off = new Set<number>(), widths: number[] = []; let row = 0, cols = 0, header: boolean | undefined;
    await each(path, (t, r) => {
      if (t === 0) { row = r.u32(); r.skip(7); if (r.u8() & 16) off.add(row); return; }
      if (t === 60) { const a = r.u32(), e = Math.min(r.u32(), 16383), w = r.u32() / 256; r.skip(4); const no = r.u16() & 1; if (e - a < 16384) for (let c = a; c <= e; c++) if (no) widths[c] = 0; else if (w > 12) widths[c] = Math.min(700, Math.round(w * 7.5 + 18)); return; }
      if (t === 161) { header = r.u32() === 0 || undefined; return; }
      if (!(t >= 2 && t <= 11 || t === 62) || row > 1048575 || n++ > 8e6) return; const c = r.u32(), style = r.u24(); r.skip(1); if (c > 16383) return; const code = xf[style] ?? 'General', num = (v: number): Cell => tidy(format(code, mac && isDate(code) ? v + 1462 : v)); let v: Cell = null;
      if (t === 2) v = num(rk(r.i32())); else if (t === 5 || t === 9) v = num(r.f64()); else if (t === 3 || t === 11) v = ERR[r.u8()] ?? '#ERROR!'; else if (t === 4 || t === 10) v = r.u8() ? 'TRUE' : 'FALSE'; else if (t === 7) v = text[r.u32()] ?? null; else { if (t === 62) r.skip(1); v = str(r); }
      (rows[row] ??= [])[c] = v; if (c >= cols) cols = c + 1;
    });
    if (off.size) rowsOff += off.size; widths.length = Math.min(widths.length, cols); grids.push({ name: s.name, rows: off.size ? Array.from(rows).filter((_, i) => !off.has(i)) : rows, widths: widths.length ? Array.from(widths) : undefined, header });
  }
  return { grids, hidden, rowsOff };
}
