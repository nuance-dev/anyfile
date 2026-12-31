import type { Meta } from '../../core/types.ts';

// Helium also uses this extension for phenotype data.
export const pedigree = /^#[ \t]*heliumInput[ \t]*=[ \t]*PEDIGREE(?:\s|$)/i;
export default [{
  id: 'helium', name: 'Helium plant pedigree', ext: ['helium'], group: 'science',
  sniff: h => (h[0] === 35 || h[0] === 0xef) && pedigree.test(new TextDecoder().decode(h.subarray(0, 256))),
}] satisfies Meta[];
