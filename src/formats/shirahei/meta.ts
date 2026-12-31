import type { Meta } from '../../core/types.ts';

export default [
  { id: 'shirahei', name: 'Shirahei exposure sheet', ext: ['sts'], group: 'video', magic: [{ is: "'\x11ShiraheiTimeSheet" }] },
] satisfies Meta[];
