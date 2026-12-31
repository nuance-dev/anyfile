import type { Meta } from '../../core/types.ts';

// Headerless pairs have no unique signature. Validate the whole stream in open.
export default [
  { id: 'mitsubishi-mit', name: 'Mitsubishi embroidery', ext: ['mit'], group: 'design' },
] satisfies Meta[];
