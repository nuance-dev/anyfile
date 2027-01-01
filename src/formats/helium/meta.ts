import type { Meta } from '../../core/types.ts';

// Helium also uses this extension for phenotype data.
// The first line is only a remark in older files, so the column titles count too.
export const pedigree = /^#[ \t]*heliumInput[ \t]*=[ \t]*PEDIGREE(?:\s|$)|^#[^\n]*\n(?:line|linename|name)\t(?:female ?parent|female|parent(?: ?1)?)\b/i;
export default [{
  id: 'helium', name: 'Helium plant pedigree', ext: ['helium'], group: 'science',
  sniff: h => (h[0] === 35 || h[0] === 0xef) && pedigree.test(new TextDecoder().decode(h.subarray(0, 256))),
}] satisfies Meta[];
