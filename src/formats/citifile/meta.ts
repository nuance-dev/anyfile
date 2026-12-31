import type { Meta } from '../../core/types.ts';

export default [
  { id: 'citifile', name: 'CITIfile S-parameters', ext: ['cti'], group: 'electronics', magic: [{ is: "'CITIFILE A." }] },
] satisfies Meta[];
