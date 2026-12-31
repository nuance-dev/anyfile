import type { Meta } from '../../core/types.ts';

export default [
  { id: 'kay-nsp', name: 'Kay Computerized Speech Lab recording', ext: ['nsp'], group: 'audio', magic: [{ is: "'FORMDS16" }] },
] satisfies Meta[];
