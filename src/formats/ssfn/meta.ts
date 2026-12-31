import type { Meta } from '../../core/types.ts';

export default [
  { id: 'ssfn', name: 'Scalable Screen Font 2.0', group: 'font', ext: ['sfn', 'sfn.gz'],
    magic: [{ is: "'SFN2" }],
    sniff: (h, name) => /\.sfn(?:\.gz)?$/i.test(name) && h[0] === 31 && h[1] === 139 && h[2] === 8 },
] satisfies Meta[];
