import { inflate, Reader, Zip } from '../../core/bytes.ts';
import { sane, uncoil } from './sane.ts';
import type { WorkBook, WorkSheet } from '@e965/xlsx';
import type { Bytes, Cell, Editor, Open, Opened } from '../../core/types.ts';
import { charts } from './charts.ts';
import { biff2 } from './biff2.ts';
import { sc, visicalc } from './early.ts';
import { corner, SPAN, square, tidy, type Format, type Grid } from './grid.ts';
import { lotus } from './lotus.ts';
import { worksdb } from './worksdb.ts';
import { page } from './page.ts';
import { qpw } from './qpw.ts';
import { xlsb } from './xlsb.ts';

const DAMAGED = 'This spreadsheet is damaged.', HIDDEN = 'Every sheet in this workbook is hidden.', EMPTY = 'This workbook has no sheets.';
// An untouched workbook has three empty sheets; empty ones after the last used one say nothing.
const trimmed = (g: Grid[]) => { while (g.length > 1 && !g[g.length - 1].rows.some(r => r?.length)) g.pop(); return g; };
const LOCKED = 'This spreadsheet is locked with a password.', OWN = /^(lotus|symphony|works-wks|quattro-w[qb]1)/, OLD = /^(xls|excel-[34]|excel-95|works|sylk|dif)/;
type Dense = WorkSheet & { '!fullref'?: string };

/** Unpacks the parts here and hands them over unpacked: the library's own unpacking never ends on a damaged file, and has no limit. */
async function unpack(b: Bytes): Promise<{ bytes: Bytes; size: number }> {
  let z: Zip; try { z = new Zip(b); } catch { throw new Error('This workbook is damaged.'); } const parts: { name: Bytes; data: Bytes }[] = []; let room = 5e8, total = 22;
  for (const e of z.list()) {
    if (e.dir || /^xl\/(media|printerSettings|embeddings|activeX|ctrlProps)\//i.test(e.path) || parts.length > 20000) continue; if (e.size > room) throw new Error('This workbook is too big to open.');
    if (e.encrypted) throw new Error(LOCKED); let data: Bytes; try { const from = new Reader(b, true, e.at + 26), at = e.at + 30 + from.u16() + from.u16(), raw = b.subarray(at, at + e.packed); data = e.method === 0 ? raw : e.method === 8 ? raw.length ? await inflate(raw, 'deflate-raw', room) : raw : new Uint8Array(); } catch { continue; }
    if ((room -= data.length) < 0) throw new Error('This workbook is too big to open.'); const name = new TextEncoder().encode(e.path); parts.push({ name, data }); total += data.length + name.length * 2 + 76;
  }
  const out = new Uint8Array(total), v = new DataView(out.buffer), at: number[] = []; let p = 0;
  const head = (n: number, sig: number, q: { name: Bytes; data: Bytes }) => { v.setUint32(p, sig, true); const o = p + n; v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint32(o + 14, q.data.length, true); v.setUint32(o + 18, q.data.length, true); v.setUint16(o + 22, q.name.length, true); };
  for (const q of parts) { at.push(p); head(4, 0x04034b50, q); out.set(q.name, p + 30); out.set(q.data, p + 30 + q.name.length); p += 30 + q.name.length + q.data.length; } const dir = p;
  parts.forEach((q, i) => { head(6, 0x02014b50, q); v.setUint32(p + 42, at[i], true); out.set(q.name, p + 46); p += 46 + q.name.length; });
  v.setUint32(p, 0x06054b50, true); v.setUint16(p + 8, parts.length, true); v.setUint16(p + 10, parts.length, true); v.setUint32(p + 12, p - dir, true); v.setUint32(p + 16, dir, true); return { bytes: out, size: total };
}

const open: Open = async (id, { bytes }) => {
  const [X, F] = await Promise.all([import('@e965/xlsx'), import('numfmt')]), format: Format = (z, v) => { try { return F.format(z, v); } catch { return String(v); } };
  const done = (list: Grid[], facts: Opened['facts'] = {}, also?: Opened['also']): Opened => { const sheets = list.map(g => square(g)), cells = sheets.reduce((a, s) => a + s.rows.length, 0); return { view: { kind: 'table', sheets }, facts: { Sheets: sheets.length > 1 ? sheets.length : undefined, Rows: cells || undefined, ...facts }, also: also?.length ? also : undefined }; };
  if (id === 'visicalc') return done([visicalc(bytes)]); if (id === 'sc') return done([sc(bytes, format)]);
  if (id === 'works-db') { let b: Bytes = bytes; if (bytes[0] === 0xd0) try { b = new Uint8Array(X.CFB.find(X.CFB.read(uncoil(bytes), { type: 'array' }), 'MN0')!.content as Uint8Array); } catch { throw new Error(DAMAGED); } const d = worksdb(b, format); return done([d.sheet], d.facts); }
  if (OWN.test(id)) { const l = lotus(bytes, format); if (l.locked) throw new Error(LOCKED); if (!l.sheets.length) throw new Error('This spreadsheet is empty.'); return done(l.sheets, l.plain ? { Note: 'Dates and amounts may show as plain numbers' } : {}); }
  if (id === 'quattro-wb3' || id === 'quattro-qpw') {
    let b: Bytes; try { b = new Uint8Array(X.CFB.find(X.CFB.read(uncoil(bytes), { type: 'array' }), id === 'quattro-wb3' ? 'PerfectOffice_MAIN' : 'NativeContent_MAIN')!.content as Uint8Array); } catch { throw new Error(DAMAGED); }
    const list = id === 'quattro-wb3' ? lotus(b, format).sheets : trimmed(qpw(b, format)); if (!list.length) throw new Error(DAMAGED); return done(list);
  }

  if (id === 'excel-2') { const g = biff2(bytes, format); if (!g) throw new Error(LOCKED); return done([g]); }
  if (id === 'excel-html') { const g = page(bytes); if (!g.length) throw new Error('This is not an Excel web page.'); return done(g); }

  const drawn = bytes[0] === 0x50 && bytes.length < 1e8 ? await charts(bytes).catch(() => []) : [], pictures: NonNullable<Opened['also']> = drawn.length ? [{ name: drawn.length > 1 ? 'Charts' : 'Chart', view: { kind: 'pages', pages: drawn } }] : [];
  const { bytes: ready, size } = bytes[0] === 0x50 && bytes[1] === 0x4b ? await unpack(bytes) : { bytes, size: bytes.length * 2 }, heavy = size > 2.5e8;
  if (OLD.test(id)) X.set_cptable(await import('@e965/xlsx/dist/cpexcel.full.mjs'));
  if (id === 'xlsb') {
    const w = await xlsb(ready, format, n => n === 14 ? 'm/d/yyyy' : F.getFormatFromId(n) ?? undefined, z => F.isDateFormat(z) && !SPAN.test(z)); if (!w.grids.length) throw new Error(w.hidden ? HIDDEN : EMPTY); return done(trimmed(w.grids), { 'Hidden sheets': w.hidden || undefined, 'Hidden rows': w.rowsOff || undefined }, pictures);
  }
  let wb: WorkBook; const cap = heavy ? 2e5 : 0;
  try { wb = X.read(sane(ready, X.CFB as never), { type: 'array', dense: true, cellStyles: true, cellNF: true, cellFormula: !heavy, cellHTML: false, dateNF: 'm/d/yyyy', sheetRows: cap }); }
  catch (e) { const m = String((e as Error)?.message ?? e); throw new Error(/password|encrypt/i.test(m) ? LOCKED : DAMAGED); }

  // Workbooks from old Macs count days from 1904. Lengths of time count from nothing.
  const mac = !!wb.Workbook?.WBProps?.date1904, days = (z: string) => mac && F.isDateFormat(z) && !SPAN.test(z) ? 1462 : 0;
  const grids: Grid[] = [], sums: Grid[] = [], kept: { name: string; rows: number[] }[] = []; let hidden = 0, rowsOff = 0, formulas = 0;
  wb.SheetNames.forEach((name, i) => {
    if (wb.Workbook?.Sheets?.[i]?.Hidden) { hidden++; return; } const ws = wb.Sheets[name] as Dense, data = ws?.['!data'] ?? []; if (!ws || ws['!type'] === 'chart' && !data.length) return;
    const rows: Cell[][] = [], code: Cell[][] = [], at: number[] = [], info = ws['!rows'] ?? []; let cols = 0, y = 0;
    for (let r = 0; r < Math.min(data.length, 1048576); r++) {
      if (info[r]?.hidden) { rowsOff++; continue; } const line = data[r], out: Cell[] = rows[y] = []; at[y] = r; const f: Cell[] = code[y++] = []; if (!line) continue;
      for (let c = 0; c < Math.min(line.length, 16384); c++) { const q = line[c]; if (!q) continue; if (c >= cols) cols = c + 1; out[c] = f[c] = value(q, format, days); if (q.f) { f[c] = '=' + q.f; formulas++; } }
    }
    const wide = (ws['!cols'] ?? []).slice(0, cols), widths: number[] = []; for (let c = 0; c < wide.length; c++) { const w = wide[c]; if (w?.hidden) widths[c] = 0; else if (w?.wpx && w.wpx > 90) widths[c] = Math.min(700, Math.round(w.wpx * 1.05 + 18)); }
    const full = ws['!fullref'] && cap ? X.utils.decode_range(ws['!fullref']).e.r + 1 : 0, filter = ws['!autofilter']?.ref, header = filter && /^\$?[A-Z]+\$?1(:|$)/.test(filter) ? true : undefined;
    const title = /[\x00-\x1f\ufffd]/.test(name) ? `Sheet${i + 1}` : name; grids.push({ name: title, rows, widths: widths.length ? Array.from(widths) : undefined, header, total: full > rows.length ? full : undefined }); sums.push({ name: title, rows: code, header }); kept.push({ name, rows: at });
  });
  if (!grids.length) throw new Error(hidden ? HIDDEN : EMPTY);
  trimmed(grids); sums.length = grids.length;
  const o = done(grids, { Formulas: formulas || undefined, 'Hidden sheets': hidden || undefined, 'Hidden rows': rowsOff || undefined, Macros: wb.vbaraw || id === 'xlsm' ? 'Not run' : undefined }, formulas && formulas < 2e5 ? [...pictures, { name: 'Formulas', view: { kind: 'table', sheets: sums.map((g, i) => square(g, corner(grids[i]))) } }] : pictures);
  if (/^xl[st][xm]$/.test(id) && !heavy && o.view.kind === 'table') {   // the reader that can also write is only fetched for the first change
    const shown = o.view.sheets.map(s => s.rows.length), corners = grids.map(corner), tools = { F, shift: mac ? 1462 : 0, value: (q: Parameters<typeof value>[0]) => value(q, format, days) }; let ed: Promise<Editor> | undefined;
    const get = () => ed ??= import('./edit.ts').then(m => m.workbook(bytes, wb, kept.slice(0, grids.length).map((k, i) => ({ name: k.name, left: corners[i][1], rows: k.rows.slice(corners[i][0], corners[i][0] + shown[i]) })), tools)); o.edit = { raw: async (...a) => (await get()).raw(...a), set: async a => (await get()).set(a), undo: async () => (await get()).undo(), redo: async () => (await get()).redo(), save: async () => (await get()).save() };
  } return o;
};
const ERR: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A', 43: '#GETTING_DATA' };
function value(q: { t: string; v?: unknown; w?: string; z?: string | number }, format: Format, days: (z: string) => number): Cell {
  if (q.t === 'z' || q.v === undefined || q.v === null) return null; if (q.t === 'b') return q.v ? 'TRUE' : 'FALSE'; if (q.t === 'e') return ERR[q.v as number] ?? '#ERROR!'; let z = String(q.z ?? 'General');
  // The short system date has no four digit year of its own; the library marks it only in the text it made.
  if (z === 'm/d/yy' && q.w && /\/\d{4}$/.test(q.w)) z = 'm/d/yyyy';
  if (q.t === 'n' && q.z === undefined && q.w?.includes('$')) return tidy(q.w);   // the money formats every Excel has built in come without their code
  if (q.t === 'n') return tidy(format(z, (q.v as number) + (mac(z) ? days(z) : 0))); const s = String(q.v); return z.includes('@') && z !== '@' || /^;;;/.test(z) ? format(z, s).trimEnd() : s;
}
const mac = (z: string) => z !== 'General';
export default open;
