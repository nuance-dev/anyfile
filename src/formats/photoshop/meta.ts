import type { Meta } from '../../core/types.ts';
export default [
  { id: 'psd', name: 'Photoshop document', ext: ['psd', 'psdt'], group: 'design', magic: [{ is: '38 42 50 53 00 01' }] },
  { id: 'psb', name: 'Photoshop large document', ext: ['psb'], group: 'design', magic: [{ is: '38 42 50 53 00 02' }] },
  { id: 'pdd', name: 'PhotoDeluxe document', ext: ['pdd'], group: 'design', magic: [{ is: '38 42 50 53 00 01' }] },
] satisfies Meta[];
