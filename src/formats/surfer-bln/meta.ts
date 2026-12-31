import type { Meta } from '../../core/types.ts';

// No magic. A vertex count followed by pairs of numbers also occurs in plain data tables.
export default [
  { id: 'bln', name: 'Surfer blanking map', ext: ['bln'], group: 'map' },
] satisfies Meta[];
