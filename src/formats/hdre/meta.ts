import type { Meta } from '../../core/types.ts';

export default [
  { id: 'hdre', name: 'HDRE environment map', ext: ['hdre'], group: 'image', magic: [{ is: "'HDRE" }] },
] satisfies Meta[];
