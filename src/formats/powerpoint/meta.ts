import type { Bytes, Meta } from '../../core/types.ts';
const zip = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4;
const has = (h: Bytes, s: string) => { outer: for (let i = 0, n = h.length - s.length; i <= n; i++) { for (let k = 0; k < s.length; k++) if (h[i + k] !== s.charCodeAt(k)) continue outer; return true; } return false; };
// All of these are the same ZIP inside, so the name decides which one it is, and a file without a known name is a presentation.
const KNOWN = /\.(pptm|potx|potm|ppsx|ppsm|thmx)$/i, deck = (h: Bytes) => zip(h) && has(h, 'ppt/slide');
const kin = (ext: string) => (h: Bytes, n: string) => n.toLowerCase().endsWith('.' + ext) && deck(h);
export default [
  { id: 'pptx', name: 'PowerPoint presentation', ext: ['pptx', 'sldx', 'sldm'], group: 'document', sniff: (h, n) => deck(h) && !KNOWN.test(n) },
  { id: 'pptm', name: 'PowerPoint presentation with macros', ext: ['pptm'], group: 'document', sniff: kin('pptm') },
  { id: 'potx', name: 'PowerPoint template', ext: ['potx'], group: 'document', sniff: kin('potx') },
  { id: 'potm', name: 'PowerPoint template with macros', ext: ['potm'], group: 'document', sniff: kin('potm') },
  { id: 'ppsx', name: 'PowerPoint show', ext: ['ppsx'], group: 'document', sniff: kin('ppsx') },
  { id: 'ppsm', name: 'PowerPoint show with macros', ext: ['ppsm'], group: 'document', sniff: kin('ppsm') },
  { id: 'thmx', name: 'Office theme', ext: ['thmx'], group: 'design', sniff: (h, n) => zip(h) && (/\.thmx$/i.test(n) || has(h, 'theme/theme/theme')) },
  { id: 'pptx-flat', name: 'PowerPoint XML presentation', ext: ['xml'], group: 'document', sniff: h => { const s = new TextDecoder().decode(h.subarray(0, 4096)); return s.includes('schemas.microsoft.com/office/2006/xmlPackage') && (/progid="PowerPoint\.Show"/.test(s) || has(h, '/ppt/')); } },
] satisfies Meta[];
