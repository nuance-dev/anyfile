import type { Bytes, Meta } from '../../core/types.ts';

const text = (b: Bytes) => new TextDecoder().decode(b.subarray(0, 65536));
export default [
  { id: 'calibre-highlights', name: 'Calibre highlights', ext: ['calibre_highlights'], group: 'document',
    sniff: b => { const s = text(b); return /^\s*\{/.test(s) && /"highlights"\s*:\s*\[/.test(s) && /"type"\s*:\s*"calibre_highlights"/.test(s); } },
  { id: 'calibre-collection', name: 'Calibre annotation collection', ext: ['calibre_annotation_collection'], group: 'document',
    sniff: b => { const s = text(b); return /^\s*\{/.test(s) && /"annotations"\s*:\s*\[/.test(s) && /"type"\s*:\s*"calibre_annotation_collection"/.test(s); } },
  { id: 'calibre-bookmarks', name: 'Calibre bookmarks', ext: ['calibre-bookmarks'], group: 'document',
    sniff: b => { const s = text(b); return /^\s*\{/.test(s) && /"type"\s*:\s*"bookmarks"/.test(s) && /"entries"\s*:\s*\[/.test(s) && /"pos_type"\s*:\s*"epubcfi"/.test(s); } },
] satisfies Meta[];
