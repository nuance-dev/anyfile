import { Xml, Zip, decodeText } from '../../core/bytes.ts';
import type { Cell, Bytes, Opened } from '../../core/types.ts';
import { plot, type Sheet } from './frame.ts';

const num = (s: string): Cell => { const t = s.trim(); return t === '' ? null : /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? +t : /^[-+]?\d+,\d+$/.test(t) ? +t.replace(',', '.') : t; };
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const WORDS: Record<string, string[]> = { SDN: ['SD', 'N'], SEN: ['SEM', 'N'], CVN: ['%CV', 'N'], SD: ['SD'], SE: ['SEM'], CV: ['%CV'], 'low-high': ['Upper', 'Lower'], 'upper-lower-limits': ['Upper limit', 'Lower limit'] };

/** Lays columns of unequal length side by side. */
function grid(name: string, cols: { h: string; v: Cell[] }[]): Sheet { const n = cols.reduce((a, c) => Math.max(a, c.v.length), 0), rows: Cell[][] = [cols.map(c => c.h)]; for (let i = 0; i < n; i++) rows.push(cols.map(c => c.v[i] ?? null)); while (rows.length > 2 && rows[rows.length - 1].every(v => v === null)) rows.pop(); return { name, header: true, rows }; }

/** Prism 5 to 9, saved as XML. The analyses are sealed; the tables and notes are open. */
export function pzfx(b: Bytes): Opened {
  const root = Xml.parse(decodeText(b)).find('GraphPadPrismFile'); if (!root) throw new Error('This Prism file is damaged.'); const sheets: Sheet[] = [];
  for (const t of [...root.of('Table'), ...root.of('HugeTable')]) {
    const cols: { h: string; v: Cell[] }[] = [], yf = t.attr.YFormat ?? '';
    for (const c of t.nodes) {
      if (!/^(RowTitlesColumn|XColumn|XAdvancedColumn|YColumn)$/.test(c.tag)) continue; if (c.tag === 'XAdvancedColumn' && t.one('XColumn') && t.attr.XFormat !== 'date') continue; if (c.tag === 'XColumn' && t.attr.XFormat === 'date' && t.one('XAdvancedColumn')) continue; const title = flat(c.one('Title')?.text ?? ''), subs = c.of('Subcolumn');
      subs.forEach((s, i) => { const v = s.of('d').map(d => { const x = c.tag === 'RowTitlesColumn' ? flat(d.text) || null : num(d.text); return d.attr.Excluded === '1' && x !== null ? `${x}*` : x; }); if (c.tag === 'RowTitlesColumn' && !v.some(Boolean)) return; const more = subs.length < 2 ? '' : c.tag[0] === 'X' ? ' error' : yf === 'replicates' || !WORDS[yf] ? ` ${i + 1}` : i ? ` ${WORDS[yf][i - 1] ?? i + 1}` : ' Mean'; cols.push({ h: (title || (c.tag[0] === 'X' ? 'X' : c.tag === 'YColumn' ? `Data ${cols.length + 1}` : '')) + (c.tag[0] === 'X' && !i ? '' : more), v }); });
    }
    if (cols.length) sheets.push(grid(flat(t.one('Title')?.text ?? '') || `Data ${sheets.length + 1}`, cols));
  }
  const notes = root.of('Info').flatMap(i => [...(flat(i.one('Notes')?.text ?? '') ? [[flat(i.one('Title')?.text ?? 'Notes'), i.one('Notes')!.text.trim()] as Cell[]] : []), ...i.of('Constant').filter(c => c.one('Value')?.text).map(c => [c.one('Name')?.text ?? '', c.one('Value')!.text] as Cell[])]);
  if (!sheets.length) throw new Error('This Prism file has no data tables.'); if (notes.length) sheets.push({ name: 'Project info', header: true, rows: [['Name', 'Value'], ...notes] });
  const by = root.find('MostRecentVersion')?.attr.CreatedByVersion, drawn = root.of('Table')[0]?.attr.TableType === 'XY' ? plot(sheets[0]) : null; return { view: { kind: 'table', sheets }, also: drawn ? [drawn] : undefined, facts: { Tables: sheets.length - (notes.length ? 1 : 0), 'Made with': by ? `Prism ${by.split('.')[0]}` : undefined, Note: sheets.some(s => s.rows.some(r => r.some(c => typeof c === 'string' && /^[-\d.e]+\*$/.test(c)))) ? 'A star marks a value left out of the analysis' : undefined } };
}

const csv = (s: string): string[][] => { const rows: string[][] = []; let row: string[] = [], cell = '', q = false; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows; };
/** Prism 10 and later: a ZIP of JSON and CSV. */
export async function prism(b: Bytes): Promise<Opened> {
  const z = new Zip(b), json = async (p: string) => { try { return JSON.parse(await z.text(p)); } catch { return null; } }, doc = await json('document.json'); if (!doc?.sheets) throw new Error('This Prism file is damaged.');
  const say = (t: any): string => flat(typeof t === 'string' ? t : t?.string ?? ''), sheets: Sheet[] = [], results: Sheet[] = [];
  const read = async (id: string, name?: string): Promise<Sheet | null> => {
    const s = await json(`data/sheets/${id}/sheet.json`), t = s?.table; if (!t) return null; const at = `data/tables/${t.uid}/data.csv`; if (!z.has(at)) return null; const rows = csv(await z.text(at)), cols: { h: string; v: Cell[] }[] = []; let c = 0;
    const add = async (u: string | undefined, kind: string) => { if (!u) return; const d = await json(`data/sets/${u}.json`), n = Math.max(1, d?.replicates?.length ?? (kind === 'y' && t.dataFormat === 'y_replicates' ? t.replicatesCount ?? 1 : 1)), title = say(d?.title), names = WORDS[({ y_sd_n: 'SDN', y_se_n: 'SEN', y_cv_n: 'CVN', y_sd: 'SD', y_se: 'SE', y_cv: 'CV' } as Record<string, string>)[t.dataFormat] ?? '']; for (let i = 0; i < n; i++, c++) { const k = c; cols.push({ h: kind === 'row' ? '' : `${title || (kind === 'x' ? 'X' : t.format === 'view' ? '' : `Data ${cols.length + 1}`)}${n > 1 && title + kind !== 'x' ? names ? ` ${['Mean', ...names][i] ?? i + 1}` : ` ${i + 1}` : ''}`, v: rows.map(r => kind === 'row' ? r[k] || null : num(r[k] ?? '')) }); } };
    await add(t.rowTitlesDataSet, 'row'); await add(t.xDataSet, 'x'); for (const u of (t.dataSets ?? []).slice(0, 5000)) await add(u, 'y'); const wide = rows.reduce((m, r) => Math.max(m, r.length), 0); if (c !== wide && rows.length) { cols.length = 0; for (let i = 0; i < wide; i++) cols.push({ h: `Column ${i + 1}`, v: rows.map(r => num(r[i] ?? '')) }); }
    const full = cols.filter(k => k.h || k.v.some(v => v !== null)), g = grid(name || say(s.title) || 'Data', full); if (t.format === 'view') { g.header = full.some(k => k.h); if (!g.header) g.rows.shift(); } return g;
  };
  for (const id of doc.sheets.data ?? []) { const s = await read(id, say(doc.sheetAttributesMap?.[id]?.title)); if (s) sheets.push(s); }
  for (const id of doc.sheets.analyses ?? []) for (const p of z.list().filter(e => e.path.startsWith(`analyses/${id}/result_sheets/`) && e.path.endsWith('.json'))) { const v = await json(p.path); if (!v?.dataSheet || v.isInternal || v.isVisible === false) continue; const s = await read(v.dataSheet, say(doc.sheetAttributesMap?.[id]?.title)); if (s && s.rows.length > 1) { if (results.some(r => r.name === s.name)) s.name += ` (${say(v.name)})`; results.push(s); } }
  if (!sheets.length && !results.length) throw new Error('This Prism file has no data tables.'); return { view: { kind: 'table', sheets: [...sheets, ...results] }, facts: { Tables: sheets.length, Results: results.length || undefined, 'Made with': doc.modifiedBy?.version ? `Prism ${String(doc.modifiedBy.version).split('.')[0]}` : undefined } };
}
