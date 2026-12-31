import type { Meta } from '../../core/types.ts';

export default [
  // TPED has no header or signature. A row alone can also be a PED record.
  { id: 'plink-tped', name: 'PLINK transposed genotypes', ext: ['tped'], group: 'science' },
  { id: 'plink-traw', name: 'PLINK allele dosages', ext: ['traw'], group: 'science',
    sniff: h => /^CHR[ \t]+SNP[ \t]+\(C\)M[ \t]+POS[ \t]+COUNTED[ \t]+ALT[ \t]+\S/.test(new TextDecoder().decode(h.subarray(0, 256))) },
] satisfies Meta[];
