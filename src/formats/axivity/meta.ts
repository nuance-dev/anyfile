import type { Meta } from '../../core/types.ts';

export default [
  { id: 'axivity-cwa', name: 'Axivity motion recording', ext: ['cwa'], group: 'medical', far: true,
    sniff: h => h[0] === 0x4d && h[1] === 0x44 && h[2] === 0xfc && h[3] === 3 &&
      h[1024] === 0x41 && h[1025] === 0x58 && h[1026] === 0xfc && h[1027] === 1 },
] satisfies Meta[];
