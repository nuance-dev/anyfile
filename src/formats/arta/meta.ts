import type { Meta } from '../../core/types.ts';

export default [
  { id: 'arta-pir', name: 'ARTA impulse response', ext: ['pir'], group: 'audio', magic: [{ is: '50 49 52 00' }] },
  { id: 'arta-dpf', name: 'ARTA directivity pattern', ext: ['dpf'], group: 'audio', magic: [{ is: '44 50 46 00' }] },
] satisfies Meta[];
