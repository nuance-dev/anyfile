import type { Meta } from '../../core/types.ts';
const has = (h: Uint8Array, s: string, n = 4096) => { let t = ''; for (let i = 0; i < Math.min(h.length, n); i++) t += String.fromCharCode(h[i]); return t.includes(s); };
/** A stream name in the table of contents of an old Office style container. */
const holds = (h: Uint8Array, s: string) => h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0 && has(h, [...s].join('\0') + '\0\0', 65536);
const affinity = [{ is: '00 FF 4B 41' }];
/** Publisher 2 to 97 keep everything in one stream, so only the number of the program tells. */
const PROGRAM = [0x12, 2, 0, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0x46], publisher = (h: Uint8Array) => { if (h[0] === 0xe7 && h[1] === 0xac && h[2] === 0x2c && h[3] === 0) return true; if (h[0] !== 0xd0 || h[1] !== 0xcf) return false; for (let p = 593; p + 15 <= h.length; p += 512) if (h[p - 1] < 2 && PROGRAM.every((v, i) => h[p + i] === v)) return true; return false; };
export default [
  { id: 'indd', name: 'InDesign document', ext: ['indd', 'indt'], group: 'design', magic: [{ is: '06 06 ED F5 D8 1D 46 E5 BD 31 EF E7 FE 74 B7 1D' }] },
  { id: 'idml', name: 'InDesign Markup', ext: ['idml'], group: 'design', sniff: h => h[0] === 0x50 && has(h, 'vnd.adobe.indesign-idml-package', 200) },
  { id: 'idms', name: 'InDesign snippet', ext: ['idms'], group: 'design', sniff: h => has(h, '<?aid ') && has(h, 'SnippetType="PageItem"') },
  { id: 'icml', name: 'InCopy story', ext: ['icml'], group: 'design', sniff: h => has(h, '<?aid ') && has(h, 'SnippetType="InCopyInterchange"') },
  { id: 'afdesign', name: 'Affinity Designer document', ext: ['afdesign'], group: 'design', magic: affinity },
  { id: 'afphoto', name: 'Affinity Photo document', ext: ['afphoto'], group: 'design', magic: affinity },
  { id: 'afpub', name: 'Affinity Publisher document', ext: ['afpub'], group: 'design', magic: affinity },
  { id: 'af', name: 'Affinity document', ext: ['af'], group: 'design', magic: affinity },
  { id: 'quark', name: 'QuarkXPress document', ext: ['qxd', 'qxp', 'qxt'], group: 'design', sniff: h => (h[2] === 0x4d && h[3] === 0x4d || h[2] === 0x49 && h[3] === 0x49) && h[4] === 0x58 && h[5] === 0x50 && h[6] === 0x52 },
  { id: 'pub', name: 'Publisher document', ext: ['pub'], group: 'design', sniff: h => holds(h, 'Quill') || holds(h, 'EscherStm') || publisher(h) },
  { id: 'pagemaker', name: 'PageMaker document', ext: ['pmd', 'p65', 'pm6', 'pm5', 'pm4', 'pmt', 't65', 'pt6', 'pt5', 'pt4'], group: 'design', sniff: h => h[6] === 0xff && h[7] === 0x99 && h[11] === 2 || h[6] === 0x99 && h[7] === 0xff && h[10] === 2 || holds(h, 'PageMaker') },
  { id: 'sla', name: 'Scribus document', ext: ['sla', 'sla.gz', 'scd'], group: 'design', sniff: h => has(h, '<SCRIBUS', 300) },
  { id: 'interleaf', name: 'Interleaf document', ext: ['ildoc', 'iasc'], group: 'document', sniff: h => /^\s*<!OPS, *Version/.test(String.fromCharCode(...h.subarray(0, 64))) },
] satisfies Meta[];
