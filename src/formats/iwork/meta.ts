import type { Meta } from '../../core/types.ts';

/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Uint8Array, ...a: A) => string) => { let last: Uint8Array | null = null, said: Record<string, string> = {}; return (h: Uint8Array, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const text = memo((b: Uint8Array) => { let s = ''; const n = Math.min(b.length, 65536); for (let i = 0; i < n; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(n, i + 8192))); return s; });
/** Which program and which generation wrote a ZIP, by the names of the files in it. */
function kind(b: Uint8Array, name: string): string {
  if (b[0] !== 0x50 || b[1] !== 0x4b) return ''; const s = text(b), ext = name.toLowerCase().split('.').pop() ?? '', by: Record<string, string> = { pages: 'pages', template: 'pages', numbers: 'numbers', nmbtemplate: 'numbers', key: 'key', kth: 'key' };
  if (/(index|presentation)\.apxl|PK\x03\x04.{26}([^\x00-\x1f]*\/)?thumbs\/((mt|st)\d|PK)/s.test(s)) return 'key-09'; if (/PK\x03\x04.{26}([^\x00-\x1f]*\/)?Index(\/(Document|ViewState|CalculationEngine|MasterSlide|TemplateSlide|Slide|Tables|DocumentStylesheet|Metadata|AnnotationAuthorStorage|ObjectContainer|ThemeStylesheet)|\.zip)/s.test(s) || /\bData\/(mt|st)-[0-9A-F-]{36}-\d+\.jpg/.test(s)) return /Index\/(Master|Template)?Slide/.test(s) || /Data\/(mt|st)-/.test(s) ? 'key' : by[ext] ?? (/\.numbers\//.test(s) ? 'numbers' : /\.key\//.test(s) ? 'key' : /\.pages\//.test(s) ? 'pages' : 'iwork');
  if (/buildVersionHistory\.plist|QuickLook\/Thumbnail\.jpg/.test(s) && by[ext]) return by[ext] + '-09'; if (/index\.xml/.test(s) && by[ext]) return by[ext] + '-09'; if (/\.iwp[hv]\d?/.test(s) && by[ext]) return by[ext]; return '';
}
const is = (k: string) => (b: Uint8Array, name: string) => { const g = kind(b, name); return g === k || g === 'iwork' && k === 'pages'; };
export default [
  { id: 'pages', name: 'Pages document', ext: ['pages', 'template'], group: 'document', sniff: is('pages') },
  { id: 'numbers', name: 'Numbers spreadsheet', ext: ['numbers', 'nmbtemplate'], group: 'table', sniff: is('numbers') },
  { id: 'keynote', name: 'Keynote presentation', ext: ['key', 'kth'], group: 'document', sniff: is('key') },
  { id: 'pages-09', name: 'Pages ’09 document', ext: ['pages', 'template'], group: 'document', sniff: is('pages-09') },
  { id: 'numbers-09', name: 'Numbers ’09 spreadsheet', ext: ['numbers', 'nmbtemplate'], group: 'table', sniff: is('numbers-09') },
  { id: 'keynote-09', name: 'Keynote ’09 presentation', ext: ['key', 'kth'], group: 'document', sniff: is('key-09') },
] satisfies Meta[];
