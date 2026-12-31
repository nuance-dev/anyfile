import type { Meta } from '../../core/types.ts';

export default [
  { id: 'mar', name: 'Mozilla update archive', ext: ['mar'], group: 'archive', magic: [{ is: "'MAR1" }] },
] satisfies Meta[];
