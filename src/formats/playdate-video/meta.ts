import type { Meta } from '../../core/types.ts';

export default [
  { id: 'pdv', name: 'Playdate video', group: 'video', ext: ['pdv'], magic: [{ is: "'Playdate VID" }] },
] satisfies Meta[];
