import type { Meta } from '../../core/types.ts';

export default [
  { id: 'hf2', name: 'L3DT heightfield', ext: ['hf2', 'hfz', 'hf2.gz'], group: 'map',
    magic: [{ is: '48 46 32 00' }],
    sniff: (h, name) => h[0] === 31 && h[1] === 139 && h[2] === 8 && /\.(hfz|hf2\.gz)$/i.test(name) },
] satisfies Meta[];
