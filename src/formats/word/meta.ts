import type { Meta } from '../../core/types.ts';
const latin = new TextDecoder('latin1');
/** What a ZIP has to hold to be a Word file. Which of the four it is, only the name can say this early. */
const word = (ext: string) => (h: Uint8Array, name: string) => {
  if (h[0] !== 0x50 || h[1] !== 0x4b || h[2] !== 3 || h[3] !== 4) return false; const own = /\.(docx|docm|dotx|dotm)$/i.exec(name)?.[1].toLowerCase();
  return (own ?? 'docx') === ext && /PK\x03\x04[\s\S]{26}\/?word[\/\\]/.test(latin.decode(h));
};
const xml = (re: RegExp) => (h: Uint8Array) => { const s = latin.decode(h.subarray(0, 6000)); return /^(\xef\xbb\xbf)?\s*</.test(s) && re.test(s); };
export default [
  { id: 'docx', name: 'Word document', ext: ['docx'], group: 'document', sniff: word('docx') },
  { id: 'docm', name: 'Word document with macros', ext: ['docm'], group: 'document', sniff: word('docm') },
  { id: 'dotx', name: 'Word template', ext: ['dotx'], group: 'document', sniff: word('dotx') },
  { id: 'dotm', name: 'Word template with macros', ext: ['dotm'], group: 'document', sniff: word('dotm') },
  { id: 'word-flat', name: 'Word XML document', ext: ['xml'], group: 'document', sniff: xml(/<pkg:package[\s\S]*(progid="Word\.Document"|\/word\/)|progid="Word\.Document"[\s\S]*<pkg:package/) },
  { id: 'word-2003', name: 'Word 2003 XML document', ext: ['xml'], group: 'document', sniff: xml(/<(\w+:)?wordDocument[\s\S]*office\/word\/2003\/wordml/) },
] satisfies Meta[];
