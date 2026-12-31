import type { Meta } from '../../core/types.ts';

export default [
  { id: 'gwy-simple', name: 'Gwyddion simple field', ext: ['gsf'], group: 'science', magic: [{ is: "'Gwyddion Simple Field 1.0\n" }] },
  { id: 'gxyzf', name: 'Gwyddion XYZ field', ext: ['gxyzf'], group: 'science', magic: [{ is: "'Gwyddion XYZ Field 1.0\n" }] },
] satisfies Meta[];
