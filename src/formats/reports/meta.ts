import type { Meta } from '../../core/types.ts';
const zip = (h: Uint8Array) => h[0] === 0x50 && h[1] === 0x4b, latin = new TextDecoder('latin1'), ends = (n: string, r: RegExp) => r.test(n);
export default [
  { id: 'pbix', name: 'Power BI report', ext: ['pbix'], group: 'document', sniff: (h, n) => zip(h) && (ends(n, /\.pbix$/i) || /DiagramLayout|SecurityBindings/.test(latin.decode(h.subarray(0, 8000))) && !ends(n, /\.pbit$/i)) },
  { id: 'pbit', name: 'Power BI template', ext: ['pbit'], group: 'document', sniff: (h, n) => zip(h) && ends(n, /\.pbit$/i) },
  { id: 'twb', name: 'Tableau workbook', ext: ['twb', 'twbt'], group: 'document', sniff: h => /^(?:\uFEFF|\u00EF\u00BB\u00BF)?\s*(<\?xml[^>]*>\s*)?(<!--([^-]|-(?!->))*-->\s*)*<workbook\b/.test(latin.decode(h.subarray(0, 4000))) && /tableau|source-build|<datasources|<preferences/i.test(latin.decode(h.subarray(0, 4000))) },
  { id: 'twbx', name: 'Tableau packaged workbook', ext: ['twbx'], group: 'document', sniff: (h, n) => zip(h) && (ends(n, /\.twbx$/i) || /PK\x03\x04[^]{26}[^\x00-\x1f]{1,120}\.twb(?=[^a-z])/.test(latin.decode(h.subarray(0, 4000)))) },
] satisfies Meta[];
