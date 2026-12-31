import type { Meta } from '../../core/types.ts';
const latin = new TextDecoder('latin1'), text = (b: Uint8Array) => latin.decode(b), pdf = (h: Uint8Array) => text(h.subarray(0, 1024)).includes('%PDF-');
const paper = (h: Uint8Array, name: string) => h[0] === 0x50 && h[1] === 0x4b && !/\.dwfx$/i.test(name) && /\.fdseq|FixedDocumentSequence/i.test(text(h));
export default [
  { id: 'pdf', name: 'PDF document', ext: ['pdf', 'pdfa', 'epdf'], group: 'document', magic: [{ is: "'%PDF-" }, { at: 3, is: "'%PDF-" }] },
  { id: 'pdf-portfolio', name: 'PDF portfolio', ext: ['pdf'], group: 'document', sniff: h => pdf(h) && /\/Collection(?![A-Za-z])/.test(text(h)) },
  { id: 'ai', name: 'Illustrator artwork', ext: ['ai', 'ait'], group: 'design', sniff: (h, name) => pdf(h) && (/\.ait?$/i.test(name) || /\/AI(PrivateData|MetaData)/.test(text(h))) },
  { id: 'fdf', name: 'PDF form data', ext: ['fdf'], group: 'data', magic: [{ is: "'%FDF-" }] },
  { id: 'xfdf', name: 'PDF form data (XML)', ext: ['xfdf'], group: 'data', sniff: h => /<xfdf[\s>]/.test(text(h.subarray(0, 8192))) },
  { id: 'xps', name: 'XPS document', ext: ['xps'], group: 'document', sniff: (h, name) => paper(h, name) && !/\.oxps$/i.test(name) },
  { id: 'oxps', name: 'OpenXPS document', ext: ['oxps'], group: 'document', sniff: (h, name) => paper(h, name) && /\.oxps$/i.test(name) },
] satisfies Meta[];
