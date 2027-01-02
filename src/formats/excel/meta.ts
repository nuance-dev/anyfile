import type { Bytes, Meta } from '../../core/types.ts';
const text = (b: Bytes, n = 4096) => { let s = ''; for (let i = 0; i < Math.min(n, b.length); i++) if (b[i]) s += String.fromCharCode(b[i]); return s; };
/** Skip ZIP payloads, including embedded workbooks. Streaming writers put the size after the data. */
function book(b: Bytes, name: string) {
  if (b[0] !== 0x50 || b[1] !== 0x4b) return;
  const v = new DataView(b.buffer, b.byteOffset, b.length), u32 = (p: number) => v.getUint32(p, true);
  let xml = false, binary = false, macro = false;
  for (let p = 0, i = 0; i < 200 && p + 30 <= b.length && u32(p) === 0x04034b50; i++) {
    const n = v.getUint16(p + 26, true), start = p + 30 + n + v.getUint16(p + 28, true);
    if (start > b.length) break;
    const path = String.fromCharCode(...b.subarray(p + 30, p + 30 + Math.min(n, 300)));
    if (/^(word|ppt)\//.test(path)) return;
    if (/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(path)) xml = true;
    if (/^xl\/(workbook\.bin|_rels\/workbook\.bin\.rels|worksheets\/[^/]+\.bin)$/.test(path)) binary = true;
    if (path === 'xl/vbaProject.bin') macro = true;
    if (b[p + 6] & 8) {
      // With or without a descriptor signature, the packed length is eight bytes before the next header.
      p = start + 12;
      while (p + 4 <= b.length) {
        if (u32(p) === 0x04034b50) {
          const end = start + u32(p - 8);
          if (end === p - 12 || end === p - 16 && u32(end) === 0x08074b50) break;
        }
        p++;
      }
    } else p = start + u32(p + 18);
  }
  if (binary) return 'xlsb';
  if (xml) return /\.xlt[xm]$/i.test(name) ? 'xltx' : macro || /\.xl[as]m$/i.test(name) ? 'xlsm' : 'xlsx';
}

/** A storage named Workbook is a directory, not a BIFF stream. */
function inside(b: Bytes) {
  const out: string[] = [];
  if (b.length < 512 || b[0] !== 0xd0 || b[1] !== 0xcf) return out;
  const v = new DataView(b.buffer, b.byteOffset, b.length), shift = v.getUint16(30, true);
  if (v.getUint32(0) !== 0xd0cf11e0 || v.getUint32(4) !== 0xa1b11ae1 || shift !== 9 && shift !== 12) return out;
  const z = 1 << shift, p = (v.getUint32(48, true) + 1) * z;
  for (let i = p; i < p + z && i + 128 <= b.length; i += 128) {
    const n = v.getUint16(i + 64, true), type = b[i + 66];
    if (n < 4 || n > 64 || n % 2 || v.getUint16(i + n - 2, true)) continue;
    let key = '';
    for (let k = 0; k < n - 2; k += 2) key += String.fromCharCode(v.getUint16(i + k, true));
    if (type === 2 || type === 1 && key === 'PerfectOffice_OBJECTS') out.push(key);
  }
  return out;
}

/** Only the document element can declare this file a SpreadsheetML workbook. */
function spreadsheet(b: Bytes) {
  const s = text(b);
  if (!s.includes('urn:schemas-microsoft-com:office:spreadsheet')) return false;
  const skip = /\s+|<\?[^]*?\?>|<!--[^]*?-->/y;
  let i = /^(?:\xef\xbb\xbf|\xff\xfe|\xfe\xff)/.exec(s)?.[0].length ?? 0;
  skip.lastIndex = i;
  while (skip.test(s)) i = skip.lastIndex;
  const root = /^<(?:([\w.-]+):)?Workbook(?=\s)/.exec(s.slice(i));
  if (!root) return false;
  const key = root[1] ? 'xmlns:' + root[1] : 'xmlns', attr = /\s+([\w.:-]+)\s*=\s*(["'])(.*?)\2/sy;
  attr.lastIndex = i + root[0].length;
  for (let a; (a = attr.exec(s));) if (a[1] === key) return a[3] === 'urn:schemas-microsoft-com:office:spreadsheet';
  return false;
}
const OLE = [{ is: 'D0 CF 11 E0 A1 B1 1A E1' }], has = (b: Bytes, ...n: string[]) => { const l = inside(b); return n.some(x => l.includes(x)); }, works = (b: Bytes) => inside(b).some(x => /^W(or)?ksSSWorkBook$/i.test(x));
/** Works 4 keeps databases, sheets and letters in the same kind of box. Only the number of the kind, or the first record, tells them apart. */
const DATABASE = [0xc3, 0xdb, 0xcd, 0x28, 0xe2, 0x0a, 0xce, 0x11, 0xa2, 0x9a, 0, 0xaa, 0, 0x4a, 0x1a, 0x72], FIRST = [0xff, 0x54, 2, 0, 0, 0, 5, 0x54];
const worksdb = (b: Bytes) => { const at = (n: number[], from: number, step: number) => { for (let i = from; i + n.length <= b.length; i += step) if (n.every((v, k) => b[i + k] === v)) return true; return false; }; return at(DATABASE, 512 + 80, 128) || at(FIRST, 512, 64); };
export default [
  { id: 'xlsx', name: 'Excel workbook', ext: ['xlsx'], group: 'table', sniff: (b, n) => book(b, n) === 'xlsx' },
  { id: 'xlsm', name: 'Excel workbook with macros', ext: ['xlsm', 'xlam'], group: 'table', sniff: (b, n) => book(b, n) === 'xlsm' },
  { id: 'xltx', name: 'Excel template', ext: ['xltx', 'xltm'], group: 'table', sniff: (b, n) => book(b, n) === 'xltx' },
  { id: 'xlsb', name: 'Excel binary workbook', ext: ['xlsb'], group: 'table', sniff: (b, n) => book(b, n) === 'xlsb' },
  { id: 'xls', name: 'Excel 97-2003 workbook', ext: ['xls', 'xlt', 'xla'], group: 'table', magic: OLE, sniff: b => has(b, 'Workbook', 'WORKBOOK') && !works(b) },
  { id: 'excel-95', name: 'Excel 5.0/95 workbook', ext: ['xls'], group: 'table', magic: [...OLE, { is: '09 08 ?? 00 00 05' }], sniff: b => has(b, 'Book', 'BOOK') && !has(b, 'Workbook', 'WORKBOOK') },
  { id: 'excel-4', name: 'Excel 4.0 worksheet', ext: ['xls', 'xlw'], group: 'table', magic: [{ is: '09 04 06 00 ?? ?? 10 00' }, { is: '09 04 06 00 ?? ?? 00 01' }] },
  { id: 'excel-3', name: 'Excel 3.0 worksheet', ext: ['xls'], group: 'table', magic: [{ is: '09 02 06 00 ?? ?? 10 00' }] },
  { id: 'excel-2', name: 'Excel 2.x worksheet', ext: ['xls'], group: 'table', magic: [{ is: '09 00 04 00 ?? ?? 10 00' }, { is: '09 00 06 00 ?? ?? 10 00' }] },
  { id: 'excel-xml', name: 'Excel 2003 XML spreadsheet', ext: ['xml', 'xls'], group: 'table', sniff: spreadsheet },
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
  { id: 'works-db', name: 'Microsoft Works database', ext: ['wdb'], group: 'table', magic: [{ is: '20 54 02 00 00 00 05 54' }, { is: 'FF 54 02 00 00 00 05 54' }], sniff: b => b[0] === 0xd0 ? has(b, 'MN0') && worksdb(b) : b[1] === 0x54 && b[2] === 2 && b[3] === 0 && (b[0] === 0x20 || b[0] === 0xff) },
  { id: 'sylk', name: 'SYLK spreadsheet', ext: ['slk', 'sylk'], group: 'table', magic: [{ is: "'ID;P" }] },
  { id: 'dif', name: 'Data Interchange Format table', ext: ['dif'], group: 'table', sniff: b => /^TABLE\r?\n0,1\r?\n/.test(text(b, 40)) },
  { id: 'socialcalc', name: 'SocialCalc spreadsheet', ext: ['eth', 'socialcalc', 'sc'], group: 'table', magic: [{ is: "'socialcalc:version:" }] },
  { id: 'visicalc', name: 'VisiCalc worksheet', ext: ['vc'], group: 'table', sniff: b => /^(>[A-Z]{1,2}\d{1,3}:[^\r\n]*[\r\n]+){2}/.test(text(b, 600)) },
  { id: 'sc', name: 'sc spreadsheet', ext: ['sc'], group: 'table', sniff: b => { const t = text(b, 2000); return /^# This data file was generated by the Spreadsheet Calculator/m.test(t) || /^let [A-Z]{1,2}\d+ = /m.test(t) && /^(leftstring|rightstring|label|format) [A-Z]/m.test(t); } },
] satisfies Meta[];
