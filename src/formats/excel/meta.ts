import type { Bytes, Meta } from '../../core/types.ts';
const text = (b: Bytes, n = 4096) => { let s = ''; for (let i = 0; i < Math.min(n, b.length); i++) if (b[i]) s += String.fromCharCode(b[i]); return s; };
/** Names of the files in a ZIP whose local headers are near the start. */
const zipped = (b: Bytes) => { const out: string[] = []; if (b[0] !== 0x50 || b[1] !== 0x4b) return out; for (let i = 0; i + 30 < b.length && out.length < 200; i++) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4) { const n = b[i + 26] | b[i + 27] << 8; out.push(text(b.subarray(i + 30, i + 30 + n), 300)); i += 29 + n; } return out; };
const book = (b: Bytes) => { const n = zipped(b); return n.some(x => x.startsWith('xl/')) && !n.some(x => /^(word|ppt)\//.test(x)); }, binary = (b: Bytes) => book(b) && zipped(b).some(x => /^xl\/.*\.bin$/.test(x) && !/printerSettings|vbaProject/i.test(x));
/** Names in the first directory block of a compound file, when it is near the start. */
const inside = (b: Bytes) => { const out: string[] = []; if (b[0] !== 0xd0 || b[1] !== 0xcf) return out; const z = 1 << Math.min(12, b[30]), p = ((b[48] | b[49] << 8 | b[50] << 16) + 1) * z; for (let i = p; i < p + z && i + 128 <= b.length; i += 128) out.push(text(b.subarray(i, i + Math.min(64, b[i + 64])), 64)); return out; };
const OLE = [{ is: 'D0 CF 11 E0 A1 B1 1A E1' }], has = (b: Bytes, ...n: string[]) => { const l = inside(b); return n.some(x => l.includes(x)); }, works = (b: Bytes) => inside(b).some(x => /^W(or)?ksSSWorkBook$/i.test(x));
export default [
  { id: 'xlsx', name: 'Excel workbook', ext: ['xlsx'], group: 'table', sniff: b => book(b) && !binary(b) },
  { id: 'xlsm', name: 'Excel workbook with macros', ext: ['xlsm', 'xlam'], group: 'table', sniff: (b, n) => book(b) && (/\.xl[as]m$/i.test(n) || zipped(b).includes('xl/vbaProject.bin')) },
  { id: 'xltx', name: 'Excel template', ext: ['xltx', 'xltm'], group: 'table', sniff: (b, n) => book(b) && /\.xlt[xm]$/i.test(n) },
  { id: 'xlsb', name: 'Excel binary workbook', ext: ['xlsb'], group: 'table', sniff: binary },
  { id: 'xls', name: 'Excel 97-2003 workbook', ext: ['xls', 'xlt', 'xla'], group: 'table', magic: OLE, sniff: b => has(b, 'Workbook', 'WORKBOOK') && !works(b) },
  { id: 'excel-95', name: 'Excel 5.0/95 workbook', ext: ['xls'], group: 'table', magic: [...OLE, { is: '09 08 ?? 00 00 05' }], sniff: b => has(b, 'Book', 'BOOK') && !has(b, 'Workbook', 'WORKBOOK') },
  { id: 'excel-4', name: 'Excel 4.0 worksheet', ext: ['xls', 'xlw'], group: 'table', magic: [{ is: '09 04 06 00 ?? ?? 10 00' }, { is: '09 04 06 00 ?? ?? 00 01' }] },
  { id: 'excel-3', name: 'Excel 3.0 worksheet', ext: ['xls'], group: 'table', magic: [{ is: '09 02 06 00 ?? ?? 10 00' }] },
  { id: 'excel-2', name: 'Excel 2.x worksheet', ext: ['xls'], group: 'table', magic: [{ is: '09 00 04 00 ?? ?? 10 00' }, { is: '09 00 06 00 ?? ?? 10 00' }] },
  { id: 'excel-xml', name: 'Excel 2003 XML spreadsheet', ext: ['xml', 'xls'], group: 'table', sniff: b => { const t = text(b); return /<(\w+:)?Workbook[\s>]/.test(t) && t.includes('urn:schemas-microsoft-com:office:spreadsheet'); } },
  { id: 'excel-html', name: 'Excel web page', ext: ['xls'], group: 'table', sniff: b => { const t = text(b); return /<html/i.test(t) && t.includes('schemas-microsoft-com:office:excel'); } },
  { id: 'lotus-wks', name: 'Lotus 1-2-3 worksheet (release 1A)', ext: ['wks'], group: 'table', magic: [{ is: '00 00 02 00 04 04' }] },
  { id: 'lotus-wk1', name: 'Lotus 1-2-3 worksheet (release 2)', ext: ['wk1', 'wk2'], group: 'table', magic: [{ is: '00 00 02 00 06 04' }] },
  { id: 'lotus-wk3', name: 'Lotus 1-2-3 worksheet (release 3)', ext: ['wk3'], group: 'table', magic: [{ is: '00 00 1A 00 00 10 04 00' }] },
  { id: 'lotus-wk4', name: 'Lotus 1-2-3 worksheet (release 4)', ext: ['wk4'], group: 'table', magic: [{ is: '00 00 1A 00 02 10 04 00' }] },
  { id: 'lotus-123', name: 'Lotus 1-2-3 97 workbook', ext: ['123'], group: 'table', magic: [{ is: '00 00 1A 00 03 10 04 00' }, { is: '00 00 1A 00 05 10 04 00' }] },
  { id: 'symphony', name: 'Lotus Symphony worksheet', ext: ['wrk', 'wr1'], group: 'table', magic: [{ is: '00 00 02 00 05 04' }] },
  { id: 'quattro-wq1', name: 'Quattro Pro for DOS spreadsheet', ext: ['wq1', 'wq2'], group: 'table', magic: [{ is: '00 00 02 00 20 51' }] },
  { id: 'quattro-wb1', name: 'Quattro Pro for Windows notebook', ext: ['wb1', 'wb2'], group: 'table', magic: [{ is: '00 00 02 00 01 10' }, { is: '00 00 02 00 02 10' }] },
  { id: 'quattro-wb3', name: 'Quattro Pro 7/8 notebook', ext: ['wb3'], group: 'table', magic: OLE, sniff: b => has(b, 'PerfectOffice_MAIN') && !has(b, 'PerfectOffice_OBJECTS') },
  { id: 'quattro-qpw', name: 'Quattro Pro notebook', ext: ['qpw'], group: 'table', magic: OLE, sniff: b => has(b, 'NativeContent_MAIN') },
  { id: 'works-wks', name: 'Microsoft Works spreadsheet', ext: ['wks'], group: 'table', magic: [{ is: 'FF 00 02 00 04 04' }, { is: 'FF 00 02 00 05 04' }] },
  { id: 'works-xlr', name: 'Microsoft Works 6-9 spreadsheet', ext: ['xlr'], group: 'table', magic: OLE, sniff: works },
  { id: 'sylk', name: 'SYLK spreadsheet', ext: ['slk', 'sylk'], group: 'table', magic: [{ is: "'ID;P" }] },
  { id: 'dif', name: 'Data Interchange Format table', ext: ['dif'], group: 'table', sniff: b => /^TABLE\r?\n0,1\r?\n/.test(text(b, 40)) },
  { id: 'socialcalc', name: 'SocialCalc spreadsheet', ext: ['eth', 'socialcalc', 'sc'], group: 'table', magic: [{ is: "'socialcalc:version:" }] },
  { id: 'visicalc', name: 'VisiCalc worksheet', ext: ['vc'], group: 'table', sniff: b => /^(>[A-Z]{1,2}\d{1,3}:[^\r\n]*[\r\n]+){2}/.test(text(b, 600)) },
  { id: 'sc', name: 'sc spreadsheet', ext: ['sc'], group: 'table', sniff: b => { const t = text(b, 2000); return /^# This data file was generated by the Spreadsheet Calculator/m.test(t) || /^let [A-Z]{1,2}\d+ = /m.test(t) && /^(leftstring|rightstring|label|format) [A-Z]/m.test(t); } },
] satisfies Meta[];
