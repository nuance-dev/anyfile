import type { Meta } from '../../core/types.ts';

export default [
  { id: 'ie-bam', name: 'Infinity Engine sprite', ext: ['bam'], group: 'game', magic: [{ is: "'BAM V1  " }, { is: "'BAMCV1  " }] },
  { id: 'ie-tis', name: 'Infinity Engine tileset', ext: ['tis'], group: 'game', magic: [{ is: "'TIS V1  " }], far: true },
] satisfies Meta[];
